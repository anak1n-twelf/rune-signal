// "Signal": the Home block and the New session screen in the OpenCode voice. Official 1.22
// only (home.main and new-session.composer.after, ui.* nodes, Images.CreateSurface and App data
// files).
//
// One ink, OpenMono and the app's icons, with two themes over it: `ink` is the e-ink look the
// plugin shipped with, `aurora` puts colour under the field and glass in the cards. Both
// screens share a hero: a faded number over a living background (ink aurora, a swarm of fine
// dots or contour lines) with up to six widgets on Home and four on New session from
// widgets.js. In ink the session square is the only colour: it glows while sessions think
// and fades to grey when they stop.
//
// Port notes: Luau `buffer` pixels are a Uint8Array here (RGBA bytes, the little-endian layout
// buffer.writeu32 produced). Lua's `%` is floored, so `fmod` stands in wherever an operand can be
// negative or fractional. `s.days` stays 1-based (index 0 unused) so the day arithmetic is unchanged.

const ui = require("@opencode/ui");
const Widgets = require("./widgets");
const Prefs = require("./prefs");
const Light = require("./light");
const Center = require("./center");
const Planner = require("./planner");

const M = {};

const DAY = 86400000;
const HOUR = 3600000;
const N = 84; // 12 weeks of days kept for the grid
const ON_SCREEN_MS = 1500; // a screen drawn this recently is still up

// os.clock() stand-in: seconds since this module loaded (Psychoscript has no `performance`).
const CLOCK0 = Date.now();
function osClock() {
	return (Date.now() - CLOCK0) / 1000;
}

function clamp(x, a, b) {
	return Math.min(Math.max(x, a), b);
}

// Lua's floored modulo (the sign follows the divisor).
function fmod(a, b) {
	return a - Math.floor(a / b) * b;
}

// Luau tonumber: numbers and numeric strings only, otherwise undefined.
function tonumber(value) {
	if (typeof value === "number") {
		return Number.isNaN(value) ? undefined : value;
	}
	if (typeof value === "string" && value.trim() !== "") {
		const n = Number(value);
		return Number.isNaN(n) ? undefined : n;
	}
	return undefined;
}

function str(value) {
	if (value === undefined || value === null || value === false) {
		return "";
	}
	return String(value);
}

// Luau `a or b`: only nil and false fall through ("" and 0 are kept).
function luaOr(a, b) {
	return a === undefined || a === null || a === false ? b : a;
}

function isTable(value) {
	return typeof value === "object" && value !== null;
}

function pad2(n) {
	return String(n).padStart(2, "0");
}

// Balanced rows of at most `cols`: 4 -> 2+2, 5 -> 3+2, 6 -> 3+3, so columns line up.
function balancedChunks(list, cols) {
	const total = list.length;
	const rowsN = Math.ceil(total / cols);
	let i = 0;
	const rows = [];
	for (let r = 1; r <= rowsN; r++) {
		const take = Math.ceil((total - i) / (rowsN - r + 1));
		rows.push(list.slice(i, i + take));
		i += take;
	}
	return rows;
}

function hex2(n) {
	return n.toString(16).toUpperCase().padStart(2, "0");
}

// buffer.writeu32 (little-endian) into a Uint8Array.
function writeu32(buf, at, v) {
	buf[at] = v & 255;
	buf[at + 1] = (v >>> 8) & 255;
	buf[at + 2] = (v >>> 16) & 255;
	buf[at + 3] = (v >>> 24) & 255;
}

// exp(-x) for x in [0, 32) in 1/32 steps. The living field evaluates thousands of gaussians per
// tick, and Math.exp in that inner loop is most of a 20 ms rebuild; a table lookup is exact to
// within a third of a percent on a soft, low-alpha field.
const EXP_N = 1024;
const EXP = (() => {
	const table = new Array(EXP_N);
	for (let i = 0; i < EXP_N; i++) {
		table[i] = Math.exp(-i / 32);
	}
	return table;
})();

function expNeg(x) {
	const i = (x * 32) | 0;
	return i < EXP_N ? EXP[i] : 0;
}

function parseByte(h, i, fallback) {
	const part = h.slice(i, i + 2);
	if (part !== "" && /^[0-9a-fA-F]+$/.test(part)) {
		return parseInt(part, 16);
	}
	return fallback;
}

function parseHex(hex) {
	const h = str(hex).replace(/#/g, "");
	const r = parseByte(h, 0, 124);
	const g = parseByte(h, 2, 134);
	const b = parseByte(h, 4, 255);
	return [r, g, b];
}

// True when a RouteInfo (App.Route, 1.22) is a screen Signal draws on, or when the host gives no
// usable route (older hosts keep the render-time heuristic).
function routeShowsSignal(route) {
	if (!isTable(route) || typeof route.kind !== "string") {
		return true;
	}
	if (route.kind === "home" || route.kind === "draft") {
		return true;
	}
	// Newer hosts put the plugin id before the page id: "signal.signal".
	return route.kind === "settings" && (route.settingsPage === "signal" || route.settingsPage === "signal.signal");
}

// hourly.json: { version: 2, samples: [{ t, used, server }] }. Only readings from the last five hours are
// kept, parsed defensively because the file is plain JSON on disk. Version 1 did not say which server a
// reading came from: those have no `server` until adoptHistory gives them one.
const SERVER_READINGS = 1000;
function parseHourlyHistory(text, nowMs) {
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch (_e) {
		return [];
	}
	const list = Array.isArray(parsed) ? parsed : isTable(parsed) && Array.isArray(parsed.samples) ? parsed.samples : [];
	const out = [];
	for (const item of list) {
		if (!isTable(item)) {
			continue;
		}
		const t = tonumber(item.t);
		const used = tonumber(item.used);
		if (t === undefined || used === undefined || t <= 0) {
			continue;
		}
		if (nowMs - t >= 5 * HOUR) {
			continue;
		}
		const reading = { t: t, used: clamp(used, 0, 100) };
		if (typeof item.server === "string") {
			reading.server = item.server;
		}
		out.push(reading);
	}
	out.sort((a, b) => b.t - a.t);
	const counts = new Map();
	return out
		.filter((reading) => {
			const count = (counts.get(reading.server) ?? 0) + 1;
			counts.set(reading.server, count);
			return count <= SERVER_READINGS;
		})
		.reverse();
}

function serializeHourlyHistory(samples) {
	return JSON.stringify({ version: 2, samples: samples });
}

function newSignal(env) {
	const images = env.images;
	const system = env.system;
	const theme = env.theme;
	const sessions = env.sessions;
	const models = env.models;
	const i18n = env.i18n;
	const t = env.t;
	const tick = env.tick;
	const changed = env.changed;
	const layoutService = env.layout;
	const app = env.app;
	const planner = env.planner || Planner.create();

	// Rune gives a plugin no window size, only Layout:Narrow (the phone-width layout). Narrow windows
	// get a two-column grid and no flank, so the cards never pile up in a wrapped row.
	function narrowWindow() {
		try {
			return layoutService != null && layoutService.Narrow() === true;
		} catch (_e) {
			return false;
		}
	}

	const state = { cache: null, lastDraft: 0, lastHome: 0, lastPreview: 0, broken: {}, marks: {}, busyIds: new Map(), dirty: false, urgent: false, themes: 0, scenes: {} };

	function now() {
		return tonumber(system.Now()) ?? 0;
	}

	function hexA(r, g, b, a) {
		return ui.hex("#" + hex2(r) + hex2(g) + hex2(b) + hex2(clamp(Math.floor(a), 0, 255)));
	}

	function modelName(provider, modelId) {
		let info;
		try {
			info = models.Get(str(provider), str(modelId));
		} catch (e) {
			info = undefined;
		}
		if (info && info.modelName) {
			return info.modelName;
		}
		return String(luaOr(luaOr(modelId, provider), "?"));
	}

	function compact(value) {
		return i18n.Number(value, { notation: "compact", style: "decimal", maxFraction: 1 });
	}

	function money(value) {
		return i18n.Number(value, {
			style: "currency",
			currency: "USD",
			maxFraction: 2,
			localePattern: true,
		});
	}

	// ── Token ledger ────────────────────────────────────────────────────────────────────────
	// Session.usage is the context size at a session's last step, not a running total, so
	// summing it jumps up and down. Real per-day totals come from the server's stats endpoint
	// (the one go-usage reads): finished days once, today every 15 s while shown and right
	// after a session stops thinking. Tokens are everything the provider processed: input,
	// output, reasoning and cache traffic, as go-usage counts them.

	// Each server keeps its own books: every reading is asked of the server this window works with, by
	// name, and kept under that name, so a tab of another server never shows these numbers as its own.
	const server = env.server;
	const LEDGER_DAYS = 14;
	const LEDGER_EVERY = 15000;
	state.ledger = new Map(); // "<server>|<start of day>" -> { from, tokens, cost, complete }

	function serverKey() {
		try {
			return str(env.servers.Current());
		} catch (_e) {
			return "";
		}
	}
	function read(path, key) {
		return server.RequestAsync("GET", path, undefined, key !== "" ? { server: key } : undefined);
	}
	function onScreen(t0) {
		return t0 - state.lastHome < ON_SCREEN_MS || t0 - state.lastDraft < ON_SCREEN_MS || t0 - state.lastPreview < ON_SCREEN_MS;
	}

	function processed(tokens) {
		if (typeof tokens !== "object" || tokens === null) {
			return 0;
		}
		const cache = typeof tokens.cache === "object" && tokens.cache !== null ? tokens.cache : {};
		return (
			(tonumber(tokens.input) ?? 0) +
			(tonumber(tokens.output) ?? 0) +
			(tonumber(tokens.reasoning) ?? 0) +
			(tonumber(cache.read) ?? 0) +
			(tonumber(cache.write) ?? 0)
		);
	}

	async function fetchDay(from, to, key) {
		const path = `/api/experimental/session/stats?from=${Math.trunc(from)}&to=${Math.trunc(to)}&tools=none`;
		let res;
		try {
			res = await read(path, key);
		} catch (e) {
			return null;
		}
		if (
			typeof res !== "object" ||
			res === null ||
			!res.ok ||
			typeof res.json !== "object" ||
			res.json === null ||
			typeof res.json.data !== "object" ||
			res.json.data === null
		) {
			return null;
		}
		let tokens = 0;
		let cost = 0;
		const list = res.json.data.models;
		if (typeof list === "object" && list !== null) {
			for (const usage of Object.values(list)) {
				if (typeof usage !== "object" || usage === null) {
					continue;
				}
				tokens += processed(usage.tokens);
				cost += tonumber(usage.cost) ?? 0;
			}
		}
		return { from: from, tokens: tokens, cost: cost, complete: to >= from + DAY };
	}

	function dayStart(nowMs) {
		const offset = tonumber(system.UtcOffset(nowMs)) ?? 0;
		return Math.floor((nowMs + offset * 1000) / DAY) * DAY - offset * 1000;
	}

	async function refreshLedger(key) {
		state.ledgerBusy = true;
		let news = false;
		try {
			const nowMs = now();
			const today = dayStart(nowMs);
			for (let i = 0; i <= LEDGER_DAYS - 1; i++) {
				if (state.disposed || serverKey() !== key) {
					break;
				}
				const from = today - i * DAY;
				const id = key + "|" + from;
				const old = state.ledger.get(id);
				// A day last read before it was over is read once more.
				if (old && old.complete) {
					continue;
				}
				const entry = await fetchDay(from, i === 0 ? nowMs : from + DAY, key);
				if (entry) {
					news = news || !old || old.tokens !== entry.tokens || old.cost !== entry.cost;
					state.ledger.set(id, entry);
				} else if (i === 0) {
					break; // endpoint missing or server down: try again next round
				}
			}
			for (const [id, entry] of Array.from(state.ledger.entries())) {
				if (entry.from < today - LEDGER_DAYS * DAY) {
					state.ledger.delete(id);
				}
			}
		} finally {
			state.ledgerBusy = false;
		}
		if (news && !state.disposed) {
			state.cache = null;
			changed.Fire();
		}
	}

	function complain(what, wait) {
		return (e) => {
			const text = what + ": " + String((e && e.message) || e);
			if (state.warned !== text) {
				state.warned = text;
				console.warn("signal: " + text);
			}
			return wait;
		};
	}

	if (server) {
		let ledgerAt = -Infinity;
		let ledgerKey = "";
		let lastBusy = 0;
		planner.add(
			() => {
				const t0 = now();
				// Read once at the start, so the first screen opens with its numbers, and then only on screen.
				if (!state.ledgerBusy && (ledgerAt === -Infinity || onScreen(t0))) {
					const busy = state.busyCount ?? 0;
					const key = serverKey();
					if (t0 - ledgerAt > LEDGER_EVERY || busy < lastBusy || key !== ledgerKey) {
						ledgerAt = t0;
						ledgerKey = key;
						refreshLedger(key).catch(complain("token stats", 0));
					}
					lastBusy = busy;
				}
				return state.disposed ? null : Planner.NAP;
			},
			0,
			complain("token stats", 1),
		);
	}

	// ── Go limits ───────────────────────────────────────────────────────────────────────────
	// The OpenCode Go allowance, read once for the whole plugin the way go-usage's store does it:
	// one request in flight, every 30 s while a visible Signal screen holds a quota or limits widget and none otherwise,
	// the last good reading kept (and marked stale) when a read fails, never an await in render.
	// The endpoint is the OpenCode server this plugin already talks to; no Http and no keys. The arithmetic
	// is go-usage's model.js: windowStart, viewWindow, viewWindows, tightest, shownPercent and level.

	const LIMITS_PATH = "/api/experimental/usage/limits";
	const LIMITS_EVERY = 30000;
	const LIMIT_KEYS = ["rolling", "weekly", "monthly"];

	state.limits = new Map(); // server -> { info, failed, updatedAt }
	state.limitsBusy = false;
	state.limitsView = null;
	state.limitsBucket = "";
	state.limitsGen = 0; // counts the views, for the memos of the cards that draw one
	state.limitsWanted = -Infinity; // the last render that drew a quota, limits or hourly widget
	// Our own readings of the five-hour window, newest last: the endpoint only gives the current
	// reading, so the Hourly widget draws the history this plugin has sampled (persisted to
	// hourly.json inside the plugin data folder through App.ReadDataFileAsync/WriteDataFileAsync).
	state.hourHist = [];
	state.hourHistLoading = false;
	state.hourHistSaving = false;
	state.hourHistDirty = false;
	function limitsOf(key) {
		let L = state.limits.get(key);
		if (!L) {
			L = { info: undefined, failed: false, updatedAt: 0 };
			state.limits.set(key, L);
		}
		return L;
	}
	const HOUR_BUCKETS = 20; // 20 bars of 15 minutes over the five hours
	const BUCKET_MS = 15 * 60000;

	function daysInMonth(year, month) {
		if (month < 1) {
			year -= 1;
			month += 12;
		}
		const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
		if (month === 2 && ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0)) {
			return 29;
		}
		return lengths[month - 1];
	}

	// Days since the Unix epoch for a proleptic Gregorian date (Howard Hinnant's days_from_civil).
	function daysFromCivil(y, m, d) {
		if (m <= 2) {
			y -= 1;
		}
		const era = Math.floor((y >= 0 ? y : y - 399) / 400);
		const yoe = y - era * 400;
		const mp = fmod(m + 9, 12);
		const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
		const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
		return era * 146097 + doe - 719468;
	}

	// When a window started: 5 hours or 7 days before its reset, one UTC calendar month for the
	// monthly one (clamped to the shorter month's last day).
	function limitStart(key, resetsAt) {
		if (key === "rolling") {
			return resetsAt - 5 * HOUR;
		}
		if (key === "weekly") {
			return resetsAt - 7 * DAY;
		}
		const at = new Date(Math.floor(resetsAt / 1000) * 1000);
		let year = at.getUTCFullYear();
		let month = at.getUTCMonth() + 1 - 1;
		if (month < 1) {
			year -= 1;
			month += 12;
		}
		const day = Math.min(at.getUTCDate(), daysInMonth(year, month));
		return daysFromCivil(year, month, day) * DAY + fmod(resetsAt, DAY);
	}

	// One window with its pace: usage compared with how much of the window has passed.
	function windowView(key, meter, nowMs) {
		const used = clamp(tonumber(meter.percent) ?? 0, 0, 100);
		const resetsAt = tonumber(meter.resetsAt) ?? nowMs;
		const limited = meter.limited === true;
		const start = limitStart(key, resetsAt);
		const length = Math.max(1, resetsAt - start);
		const elapsed = clamp(((nowMs - start) / length) * 100, 0, 100);
		const delta = used - elapsed;
		const pace = limited ? "limited" : used < 1 ? "idle" : delta > 10 ? "ahead" : delta < -10 ? "under" : "even";
		// Projecting from the first sliver of a window is noise, so only project past 10% elapsed and 20% used.
		let runsOutAt;
		if (!limited && used >= 20 && used < 100 && elapsed >= 10) {
			const perMs = used / Math.max(1, nowMs - start);
			const at = nowMs + (100 - used) / perMs;
			if (at < resetsAt) {
				runsOutAt = at;
			}
		}
		const level = limited || used >= 90 ? 2 : used >= 75 || (runsOutAt !== undefined && used >= 50) ? 1 : 0;
		return { key: key, used: used, left: 100 - used, elapsed: elapsed, limited: limited, resetsAt: resetsAt, pace: pace, runsOutAt: runsOutAt, level: level };
	}

	// The window that binds first: a limited one, else the highest level, else the most used, else
	// the one that runs out soonest.
	function tightestWindow(windows) {
		const list = windows.slice();
		function less(a, b) {
			if (a.limited !== b.limited) {
				return a.limited;
			}
			if (a.level !== b.level) {
				return a.level > b.level;
			}
			if (a.used !== b.used) {
				return a.used > b.used;
			}
			return (a.runsOutAt ?? Infinity) < (b.runsOutAt ?? Infinity);
		}
		list.sort((a, b) => (less(a, b) ? -1 : less(b, a) ? 1 : 0));
		return list[0];
	}

	// Console budgets (`data.budgets[]`): label plus spent of limit, as go-usage's report row.
	function budgetViews(info) {
		const out = [];
		for (const b of listOf(isTable(info) ? info.budgets : undefined)) {
			if (!isTable(b)) {
				continue;
			}
			const limit = tonumber(b.limit) ?? 0;
			const spent = tonumber(b.spent) ?? 0;
			const used = limit > 0 ? clamp((spent / limit) * 100, 0, 100) : 0;
			let name = "";
			if (b.coverage === "all") {
				const vendors = [];
				for (const vendor of listOf(b.vendors)) {
					vendors.push(str(vendor));
				}
				name = vendors.join(", ");
			} else {
				const names = [];
				for (const model of listOf(b.models)) {
					if (isTable(model)) {
						names.push(str(luaOr(luaOr(model.name, model.modelID), "")));
					}
				}
				name = names.join(", ");
			}
			if (name === "") {
				name = "—";
			}
			out.push({ name: name, spent: spent, limit: limit, used: used, level: used >= 90 ? 2 : used >= 75 ? 1 : 0 });
		}
		return out;
	}

	// The reading the widgets draw, computed once and not per widget: the three windows with their
	// pace, the one that binds first, its remaining percentage and the budgets.
	function normalizeLimits(nowMs, key) {
		const L = limitsOf(key);
		const view = {
			status: "loading",
			stale: L.failed === true && isTable(L.info),
			windows: [],
			tightest: null,
			remaining: 0,
			arcs: [],
			budgets: [],
			updatedAt: L.updatedAt,
		};
		const go = isTable(L.info) ? L.info.go : undefined;
		if (!isTable(go)) {
			// No reading yet is "loading"; a read that failed with nothing cached is "error"; a
			// server that answers without a Go entitlement is "none".
			view.status = isTable(L.info) ? "none" : L.failed ? "error" : "loading";
			return view;
		}
		for (const name of LIMIT_KEYS) {
			if (isTable(go[name])) {
				view.windows.push(windowView(name, go[name], nowMs));
			}
		}
		view.budgets = budgetViews(L.info);
		view.hourly = hourlyView(nowMs, key);
		if (view.windows.length === 0) {
			view.status = "none";
			return view;
		}
		view.status = "ready";
		const top = tightestWindow(view.windows);
		view.tightest = top;
		// shownPercent(tightest, "remaining"): a limited window is all used.
		view.remaining = Math.floor((top.limited ? 0 : clamp(top.left, 0, 100)) + 0.5);
		// Three arcs in one turn: each window's headroom, scaled together so a full ring means
		// fully fresh and an empty one means spent.
		let sum = 0;
		const raw = [];
		for (const w of view.windows) {
			const share = (w.limited ? 0 : clamp(w.left, 0, 100)) / 100;
			raw.push(share);
			sum += share;
		}
		const scale = sum > 1 ? 1 / sum : 1;
		for (const share of raw) {
			view.arcs.push(share * scale);
		}
		return view;
	}

	// The five-hour window as 20 bars: each 15-minute bucket takes the latest reading in it, or null
	// when this plugin has not sampled that stretch. Newest bar last.
	function hourlyView(nowMs, key) {
		adoptHistory(key);
		const buckets = [];
		for (let i = 0; i < HOUR_BUCKETS; i++) {
			buckets.push(null);
		}
		let current = null;
		let samples = 0;
		for (const p of state.hourHist) {
			if ((p.server ?? "") !== key) {
				continue;
			}
			samples += 1;
			const age = nowMs - p.t;
			if (age < 0 || age >= 5 * HOUR) {
				continue;
			}
			const index = HOUR_BUCKETS - 1 - Math.floor(age / BUCKET_MS);
			if (index >= 0 && index < HOUR_BUCKETS) {
				buckets[index] = p.used;
			}
			current = p.used;
		}
		return { buckets: buckets, current: current, samples: samples };
	}

	// Readings saved before servers were told apart go to the first server asked about: for whoever has
	// only one, that is where they came from.
	function adoptHistory(key) {
		if (key === "") {
			return;
		}
		for (const p of state.hourHist) {
			if (p.server === undefined) {
				p.server = key;
			}
		}
	}

	// Keep one reading per refresh of the five-hour window, and forget the ones older than five hours.
	function recordHour(data, nowMs, key) {
		const go = isTable(data) ? data.go : undefined;
		const rolling = isTable(go) ? go.rolling : undefined;
		if (!isTable(rolling)) {
			return;
		}
		const used = clamp(tonumber(rolling.percent) ?? 0, 0, 100);
		adoptHistory(key);
		state.hourHist.push(key !== "" ? { t: nowMs, used: used, server: key } : { t: nowMs, used: used });
		while (state.hourHist.length > 0 && nowMs - state.hourHist[0].t >= 5 * HOUR) {
			state.hourHist.shift();
		}
		saveHourHistory();
	}

	// Load the persisted readings on startup and merge them with any sampled before the read
	// finished. Hosts without the data-file API simply stay in memory.
	async function loadHourHistory() {
		state.hourHistLoading = true;
		try {
			if (app == null || typeof app.ReadDataFileAsync !== "function") {
				return;
			}
			let text;
			try {
				text = await app.ReadDataFileAsync("hourly.json", { createDirs: true });
			} catch (_e) {
				return;
			}
			if (state.disposed || typeof text !== "string" || text === "") {
				return;
			}
			const nowMs = now();
			const loaded = parseHourlyHistory(text, nowMs);
			if (loaded.length === 0) {
				return;
			}
			const merged = new Map();
			for (const p of loaded.concat(state.hourHist)) {
				merged.set(p.t + "|" + (p.server ?? ""), p);
			}
			const hist = [];
			for (const p of merged.values()) {
				if (nowMs - p.t < 5 * HOUR) {
					hist.push(p);
				}
			}
			hist.sort((a, b) => a.t - b.t);
			state.hourHist = hist;
			state.limitsView = null;
			changed.Fire();
		} catch (_e) {
			// A malformed or unavailable file never blocks the plugin.
		} finally {
			state.hourHistLoading = false;
			if (state.hourHistDirty && !state.disposed) {
				saveHourHistory();
			}
		}
	}

	// Writes are serialised: at most one in flight, with one follow-up when more readings arrive.
	async function saveHourHistory() {
		if (app == null || typeof app.WriteDataFileAsync !== "function" || state.disposed) {
			return;
		}
		if (state.hourHistLoading || state.hourHistSaving) {
			state.hourHistDirty = true;
			return;
		}
		state.hourHistSaving = true;
		try {
			do {
				state.hourHistDirty = false;
				try {
					await app.WriteDataFileAsync("hourly.json", serializeHourlyHistory(state.hourHist), { createDirs: true });
				} catch (_e) {
					// Keep the readings in memory; the next refresh tries again.
				}
			} while (state.hourHistDirty && !state.disposed);
		} finally {
			state.hourHistSaving = false;
		}
	}

	loadHourHistory();

	// Memoised on a 15 s bucket: pace and the reset timer move with the clock, but no render pays
	// for the window arithmetic twice inside one tick of it.
	function limitsFor(nowMs) {
		const key = serverKey();
		const bucket = key + "|" + Math.floor(nowMs / 15000);
		if (state.limitsView !== null && state.limitsBucket === bucket) {
			return state.limitsView;
		}
		state.limitsView = normalizeLimits(nowMs, key);
		state.limitsBucket = bucket;
		state.limitsGen += 1;
		return state.limitsView;
	}

	async function refreshLimits(key) {
		state.limitsBusy = true;
		let res;
		try {
			res = await read(LIMITS_PATH, key);
		} catch (e) {
			res = undefined;
		}
		state.limitsBusy = false;
		if (state.disposed) {
			return;
		}
		const L = limitsOf(key);
		if (isTable(res) && res.ok === true && isTable(res.json)) {
			L.info = res.json.data;
			L.failed = false;
			L.updatedAt = now();
			recordHour(res.json.data, L.updatedAt, key);
		} else {
			// Keep the last good reading; `stale` dims both cards until a read succeeds again.
			L.failed = true;
			if (L.updatedAt === 0) {
				L.updatedAt = now();
			}
		}
		state.limitsView = null;
		changed.Fire();
	}

	if (server) {
		let limitsAt = -Infinity;
		let limitsKey = "";
		planner.add(
			() => {
				const t0 = now();
				// Only a render that drew a Go widget asks for a reading, so nothing is read for users who never pick one.
				if (!state.limitsBusy && t0 - state.limitsWanted < ON_SCREEN_MS) {
					const key = serverKey();
					if (t0 - limitsAt > LIMITS_EVERY || key !== limitsKey) {
						limitsAt = t0;
						limitsKey = key;
						refreshLimits(key).catch(complain("Go limits", 0));
					}
				}
				return state.disposed ? null : Planner.NAP;
			},
			0,
			complain("Go limits", 1),
		);
	}

	// "3h 12m", "2d 4h", "45m", "<1m".
	function duration(ms) {
		if (ms < 60000) {
			return "<1m";
		}
		const minutes = Math.floor(ms / 60000 + 0.5);
		const days = Math.floor(minutes / 1440);
		const hours = Math.floor((minutes % 1440) / 60);
		const mins = minutes % 60;
		if (days > 0) {
			return hours > 0 ? days + "d " + hours + "h" : days + "d";
		}
		if (hours > 0) {
			return mins > 0 ? hours + "h " + mins + "m" : hours + "h";
		}
		return mins + "m";
	}

	function listOf(value) {
		if (Array.isArray(value)) {
			return value;
		}
		if (typeof value === "object" && value !== null) {
			return Object.values(value);
		}
		return [];
	}

	// One scan of root sessions. Kept until a session changes (then once a second at most, and at once
	// when one starts or stops working), the day turns, the ledger has news or the server is another.
	// SCAN_MAX is for what no event announces, such as a deleted session.
	const SCAN_GAP = 1000;
	const SCAN_URGENT = 100;
	const SCAN_MAX = 10000;

	function scanDue() {
		const cache = state.cache;
		if (cache === null) {
			return false; // the render that needs it makes it
		}
		const age = now() - cache.at;
		return age < 0 || age >= SCAN_MAX || (state.dirty && age >= SCAN_GAP) || (state.urgent && age >= SCAN_URGENT);
	}

	function sessionChanged(session) {
		state.dirty = true;
		if (isTable(session) && (session.parentId === undefined || session.parentId === null)) {
			if ((session.busy === true) !== (state.busyIds.get(session.serverId + "|" + session.id) === true)) {
				state.urgent = true;
			}
		}
	}

	// A number per field of the scan that moves only when its content does: what the memos are built on.
	function mark(scanned) {
		for (const [field, value] of Object.entries(scanned)) {
			const text = JSON.stringify(value);
			const old = state.marks[field];
			if (!old || old.text !== text) {
				state.marks[field] = { text: text, n: old ? old.n + 1 : 1 };
			}
		}
	}

	function scan(nowMs, offset) {
		const key = serverKey();
		const cache = state.cache;
		if (cache && cache.key === key && cache.offset === offset && nowMs < cache.dayEnd && !scanDue()) {
			return cache;
		}
		state.dirty = false;
		state.urgent = false;
		const busyIds = new Map();
		const localNow = nowMs + offset * 1000;
		const todayLocal = Math.floor(localNow / DAY) * DAY;
		const today = todayLocal - offset * 1000;
		const weekday = fmod(Math.floor(todayLocal / DAY) + 4, 7); // 0 = Sunday
		const days = new Array(N + 1); // 1-based: days[1..N]
		for (let i = 1; i <= N; i++) {
			days[i] = { at: today - (N - i) * DAY, count: 0, tokens: 0, cost: 0 };
		}
		const hours = [];
		for (let h = 0; h <= 23; h++) {
			hours[h] = 0;
		}
		const windowStart = today - (N - 1) * DAY;
		const hourStart = today - 29 * DAY;
		const byModel = Object.create(null);
		const statuses = Object.create(null);
		const todayMarks = [];
		const projects = Object.create(null);
		const weekdays = [];
		for (let d = 0; d <= 6; d++) {
			weekdays[d] = 0;
		}
		let busy = 0;
		let latest = null;
		const RECENT_MAX = 12;
		const recent = [];
		const keepRecent = (entry) => {
			let at = recent.length;
			for (let i = 0; i < recent.length; i++) {
				const other = recent[i];
				if (entry.busy !== other.busy ? entry.busy : entry.updated > other.updated) {
					at = i;
					break;
				}
			}
			if (at >= RECENT_MAX) {
				return;
			}
			recent.splice(at, 0, entry);
			if (recent.length > RECENT_MAX) {
				recent.pop();
			}
		};
		for (const session of listOf(sessions.List({ server: "*" }))) {
			if (session.parentId === undefined || session.parentId === null) {
				const updated = tonumber(session.updated) ?? 0;
				if (session.busy === true) {
					busy += 1;
					busyIds.set(session.serverId + "|" + session.id, true);
				}
				// Context in use at the last step (what the Context tab shows), not a total.
				let ctxTokens = 0;
				const u = session.usage;
				if (typeof u === "object" && u !== null) {
					ctxTokens =
						(tonumber(u.input) ?? 0) +
						(tonumber(u.output) ?? 0) +
						(tonumber(u.reasoning) ?? 0) +
						(tonumber(u.cacheRead) ?? 0) +
						(tonumber(u.cacheWrite) ?? 0);
				}
				const rawStatus = session.status;
				const status = String(rawStatus === undefined || rawStatus === null || rawStatus === false ? (session.busy === true ? "busy" : "idle") : rawStatus);
				statuses[status] = (statuses[status] ?? 0) + 1;
				const isBusy = session.busy === true;
				const last = recent.length >= RECENT_MAX ? recent[RECENT_MAX - 1] : null;
				if (!last || (isBusy !== last.busy ? isBusy : updated > last.updated)) {
					keepRecent({
						id: String(session.id),
						serverId: session.serverId,
						title: str(session.title),
						directory: str(session.directory),
						updated: updated,
						busy: isBusy,
						context: ctxTokens,
						status: status,
						usageProvider: luaOr(session.usageProviderId, session.providerId),
						usageModel: luaOr(session.usageModelId, session.modelId),
						provider: session.providerId,
						modelId: session.modelId,
					});
				}
				if (!latest || updated > latest.updated) {
					latest = { title: str(session.title), updated: updated };
				}
				if (updated >= windowStart) {
					const index = clamp(Math.floor((updated - windowStart) / DAY) + 1, 1, N);
					const day = days[index];
					day.count += 1;
					day.cost += tonumber(session.cost) ?? 0;
					if (index === N) {
						todayMarks.push({ at: fmod(updated + offset * 1000, DAY) / DAY, busy: session.busy === true });
					}
					const wd = fmod(Math.floor((updated + offset * 1000) / DAY + 4), 7);
					weekdays[wd] += 1;
					if (index > N - 7) {
						const dir = str(session.directory);
						const m = dir.match(/([^/\\]+)[/\\]*$/);
						const name = m ? m[1] : dir;
						if (name !== "") {
							projects[name] = (projects[name] ?? 0) + 1;
						}
					}
					if (updated >= hourStart) {
						const hr = Math.floor(fmod(updated + offset * 1000, DAY) / 3600000);
						hours[hr] += 1;
					}
					if (index > N - 7) {
						const key = str(session.providerId) + "/" + str(session.modelId);
						let entry = byModel[key];
						if (!entry) {
							entry = { name: modelName(session.providerId, session.modelId), count: 0 };
							byModel[key] = entry;
						}
						entry.count += 1;
					}
				}
			}
		}
		// Tokens (and cost, when known) come from the server's per-day ledger, never from
		// Session.usage, which is only the context at a session's last step.
		for (let i = 1; i <= N; i++) {
			const entry = state.ledger.get(key + "|" + days[i].at);
			if (entry) {
				days[i].tokens = entry.tokens;
				days[i].cost = entry.cost;
			}
		}
		const cur = { tokens: 0, cost: 0, count: 0 };
		const prev = { tokens: 0, cost: 0, count: 0 };
		for (let i = N - 6; i <= N; i++) {
			cur.tokens += days[i].tokens;
			cur.cost += days[i].cost;
			cur.count += days[i].count;
		}
		for (let i = N - 13; i <= N - 7; i++) {
			prev.tokens += days[i].tokens;
			prev.cost += days[i].cost;
			prev.count += days[i].count;
		}
		// Streak: consecutive active days ending today, or yesterday if today is still empty.
		let streak = 0;
		const from = days[N].count > 0 ? N : N - 1;
		for (let i = from; i >= 1; i--) {
			if (days[i].count > 0) {
				streak += 1;
			} else {
				break;
			}
		}
		let best = 0;
		let run = 0;
		let maxCount = 0;
		for (let i = 1; i <= N; i++) {
			if (days[i].count > 0) {
				run += 1;
				best = Math.max(best, run);
			} else {
				run = 0;
			}
			maxCount = Math.max(maxCount, days[i].count);
		}
		let maxHour = 0;
		for (let h = 0; h <= 23; h++) {
			maxHour = Math.max(maxHour, hours[h]);
		}
		const list = [];
		for (const entry of Object.values(byModel)) {
			list.push(entry);
		}
		list.sort((a, b) => b.count - a.count);
		let activeDays = 0;
		for (let i = N - 29; i <= N; i++) {
			if (days[i].count > 0) {
				activeDays += 1;
			}
		}
		for (const item of recent) {
			item.model = modelName(item.provider, item.modelId);
		}
		const projectList = [];
		for (const [name, count] of Object.entries(projects)) {
			projectList.push({ name: name, count: count });
		}
		projectList.sort((a, b) => b.count - a.count);
		let context = null;
		const top = recent[0];
		if (top && top.context > 0) {
			let info;
			try {
				info = models.Get(str(top.usageProvider), str(top.usageModel));
			} catch (e) {
				info = undefined;
			}
			const limit = info && info.contextLimit ? tonumber(info.contextLimit) ?? 0 : 0;
			context = { used: top.context, limit: limit, title: top.title, model: top.model };
		}
		let avgSum = 0;
		for (let i = N - 29; i <= N - 1; i++) {
			avgSum += days[i].count;
		}
		const found = {
			recent: recent,
			statuses: statuses,
			todayMarks: todayMarks,
			projects: projectList,
			weekdays: weekdays,
			context: context,
			offset: offset,
			weekday: weekday,
			days: days,
			hours: hours,
			maxHour: maxHour,
			maxCount: maxCount,
			cur: cur,
			prev: prev,
			today: days[N],
			streak: streak,
			best: best,
			busy: busy,
			latest: latest,
			models: list,
			avg: (days[N].count + avgSum) / 30,
			activeDays: activeDays,
		};
		mark(found);
		state.busyIds = busyIds;
		state.cache = Object.assign({ at: nowMs, key: key, dayEnd: today + DAY }, found);
		return state.cache;
	}

	function localParts(nowMs, offset) {
		const ms = fmod(nowMs + offset * 1000, DAY);
		return [Math.floor(ms / 3600000), Math.floor(fmod(ms, 3600000) / 60000)];
	}

	function timeOfDay(hour) {
		if (hour < 5) {
			return "night";
		} else if (hour < 12) {
			return "morning";
		} else if (hour < 19) {
			return "afternoon";
		}
		return "evening";
	}

	// What the big number says; center.js has the choices.
	function centerValue(choice, s, nowMs) {
		return Center.value(choice, s, {
			compact: compact,
			money: money,
			t: t,
			time: () => localParts(nowMs, s.offset).map(pad2).join(":"),
			limits: () => limitsFor(nowMs),
		});
	}

	// ── Memos ───────────────────────────────────────────────────────────────────────────────
	// The block is rebuilt up to 30 times a second for one square that breathes. Everything else sits in
	// a memo, whose version names all it is drawn with.

	function memo(view, key, version, build) {
		return view != null && typeof view.Memo === "function" ? view.Memo(key, version, build) : build();
	}
	function prefsStamp(p) {
		return env.prefs && typeof env.prefs.Version === "function" ? env.prefs.Version() : JSON.stringify(p);
	}
	// The theme and the language.
	function look() {
		return [theme.Current().id, theme.IsDark(), state.themes, theme.Resolve(INK), theme.Resolve("surface-1"), theme.Resolve("text-muted"), i18n.Locale().id].join(",");
	}
	function marksOf(fields) {
		return fields.map((field) => (state.marks[field] ? state.marks[field].n : 0)).join(",");
	}
	// The tick while a square breathes, so what holds it is drawn on every beat. Otherwise nothing.
	function breath(s, still) {
		return s.busy > 0 && !still ? "t" + tick.Version() : "";
	}
	function minutesAgo(nowMs, at) {
		return Math.max(0, Math.floor((nowMs - at) / 60000));
	}
	// What a widget may ask for in `needs` besides the fields of the scan.
	const NEEDS = {
		"@day": (c) => Math.floor((c.now + c.s.offset * 1000) / DAY),
		"@hour": (c) => c.hour,
		"@minute": (c) => c.hour * 60 + c.minute,
		"@ago": (c) => c.s.recent.map((item) => minutesAgo(c.now, item.updated)).join(","),
		"@limits": (c) => {
			limitsFor(c.now);
			return state.limitsGen;
		},
		"@dot": (c) => breath(c.s, c.still),
	};
	function needsVersion(needs, c) {
		if (!needs) {
			state.loose = (state.loose ?? 0) + 1; // a widget that does not say is drawn every time
			return "l" + state.loose;
		}
		return needs.map((need) => (NEEDS[need] ? NEEDS[need](c) : marksOf([need]))).join(";");
	}
	// The date as the headers show it: asked of the host once a minute.
	function dateTime(nowMs, hour, minute, seen) {
		const version = [Math.floor(nowMs / 60000), hour, minute, seen].join("|");
		if (state.dateVersion !== version) {
			state.dateVersion = version;
			state.dateText = i18n.Date(nowMs, "monthDay") + "  " + pad2(hour) + ":" + pad2(minute);
		}
		return state.dateText;
	}

	function greeting(p, hour) {
		if (p.titleText !== "") {
			return p.titleText;
		}
		if (p.userName !== "") {
			return t("greeting.withName", { greeting: t("greeting." + timeOfDay(hour)), name: p.userName });
		}
		return i18n.Date(now(), "monthDay");
	}

	function ago(nowMs, at) {
		const mins = minutesAgo(nowMs, at);
		if (mins < 60) {
			return t("signal.ago.m", { n: Math.max(1, mins) });
		} else if (mins < 1440) {
			return t("signal.ago.h", { n: Math.floor(mins / 60) });
		}
		return t("signal.ago.d", { n: Math.floor(mins / 1440) });
	}

	function delta(cur, prev) {
		if (prev <= 0) {
			return "–";
		}
		const pct = Math.floor(((cur - prev) / prev) * 100 + 0.5);
		if (pct >= 1000) {
			return ">999%";
		}
		return (pct > 0 ? "+" : "") + String(pct) + "%";
	}

	const INK = "text-strong";

	function label(text, extra) {
		const props = {
			size: 10,
			weight: "medium",
			tracking: 0.16,
			mono: true,
			color: "text-muted",
			noWrap: true,
		};
		if (extra) {
			for (const [k, v] of Object.entries(extra)) {
				props[k] = v;
			}
		}
		return ui.text(text, props);
	}

	function iconLabel(icon, text) {
		return ui.row({ gap: 6, align: "center" }, [ui.icon(icon, { size: 12, color: "text-muted" }), label(text)]);
	}

	function rule() {
		return ui.box({ w: "full", h: 1, fill: "border-weak" });
	}

	function inkRgb() {
		return parseHex(str(theme.Resolve(INK) || "#202020"));
	}

	// Plugin-owned GPU surfaces, one per key.
	function surface(key, w, h) {
		state.surf = state.surf || {};
		let s = state.surf[key];
		if (s && s.w === w && s.h === h) {
			s.used = osClock();
			return s;
		}
		if (s) {
			images.Release(s.id);
		}
		const id = images.CreateSurface(w, h);
		if (!id) {
			delete state.surf[key];
			return null;
		}
		s = { id: id, w: w, h: h, buf: new Uint8Array(w * h * 4), sig: "", used: osClock() };
		state.surf[key] = s;
		return s;
	}

	// Says a surface is still on screen though nothing was drawn into it, and names it for a memo.
	function held(key) {
		const s = state.surf ? state.surf[key] : undefined;
		if (!s) {
			return "-";
		}
		s.used = osClock();
		return s.id + ":" + str((images.State(s.id) || {}).status);
	}

	// Gives back the surfaces of backgrounds and dials nobody has drawn for a while. "A while" counts from
	// the last one drawn, not from now: with the window hidden nothing is drawn and all of it is kept.
	const SURFACE_KEEP = 8; // seconds
	function dropSpare() {
		const all = Object.entries(state.surf || {});
		const last = all.reduce((most, [, s]) => Math.max(most, s.used), 0);
		for (const [key, s] of all) {
			if (last - s.used > SURFACE_KEEP) {
				images.Release(s.id);
				delete state.surf[key];
			}
		}
	}

	// ── Dials ───────────────────────────────────────────────────────────────────────────────
	// Instrument dials drawn at 2x in one ink: a hairline track plus either ink arcs (shares) or
	// tick marks (one per day). Redrawn only when their data or the theme changes.

	const DIAL_PX = 176;
	const DIAL_PT = 88;

	function dial(key, spec) {
		const s = surface("dial:" + key, DIAL_PX, DIAL_PX);
		if (!s) {
			return null;
		}
		const [ir, ig, ib] = inkRgb();
		// `alpha` fades the whole reading, for a stale source.
		const shade = clamp(spec.alpha ?? 1, 0, 1);
		const parts = [`${ir},${ig},${ib}`, spec.kind, shade.toFixed(2)];
		for (const v of spec.values) {
			parts.push(Number(v).toFixed(3));
		}
		const sig = parts.join("|");
		if (s.sig === sig) {
			return s.id;
		}
		const size = DIAL_PX;
		const c = (size - 1) / 2;
		const radius = size * 0.4;
		const buf = s.buf;
		// Arc spans for "arcs": cumulative shares with a hairline gap, each a lighter ink.
		const spans = [];
		if (spec.kind === "arcs") {
			let acc = 0;
			for (const [i0, v] of spec.values.entries()) {
				if (v > 0) {
					const gap = spec.values.length > 1 ? 0.014 : 0;
					spans.push({ from: acc + gap / 2, to: acc + v - gap / 2, a: Math.max(70, 255 - i0 * 55) * shade });
				}
				acc += v;
			}
		}
		const ticks = spec.ticks ?? 30;
		const filled = spec.filled ?? 0;
		for (let y = 0; y <= size - 1; y++) {
			for (let x = 0; x <= size - 1; x++) {
				const dx = x - c;
				const dy = y - c;
				const d = Math.sqrt(dx * dx + dy * dy);
				let ang = Math.atan2(dx, -dy);
				if (ang < 0) {
					ang += Math.PI * 2;
				}
				const at = ang / (Math.PI * 2);
				let a = 0;
				if (spec.kind === "arcs") {
					const track = clamp(1.2 - Math.abs(d - radius), 0, 1) * 40;
					a = track;
					const cover = clamp(size * 0.022 - Math.abs(d - radius) + 0.5, 0, 1);
					if (cover > 0) {
						for (const sp of spans) {
							if (at >= sp.from && at <= sp.to) {
								a = Math.max(a, cover * sp.a);
								break;
							}
						}
					}
				} else {
					// Ticks: short radial strokes; filled ones are long and solid.
					const slot = at * ticks;
					const idx = fmod(Math.floor(slot + 0.5), ticks);
					const off = Math.abs(slot - Math.floor(slot + 0.5)) * ((2 * Math.PI * radius) / ticks);
					const width = clamp(1.6 - off, 0, 1);
					const on = idx < filled;
					const inner = on ? radius - size * 0.07 : radius - size * 0.03;
					const radial = clamp(Math.min(d - inner, radius + 1 - d) + 0.5, 0, 1);
					a = width * radial * (on ? 255 : 60);
				}
				writeu32(buf, (y * size + x) * 4, ir + ig * 256 + ib * 65536 + clamp(Math.floor(a), 0, 255) * 16777216);
			}
		}
		images.UpdateRgba(s.id, buf, size, size);
		s.sig = sig;
		return s.id;
	}

	// ── Cards ───────────────────────────────────────────────────────────────────────────────
	// Every widget is the same card: title on top, a body of one fixed height and one caption
	// line. Equal widths and heights are what make a mixed grid read as one calm surface.

	const CELL_W = 188;
	const BODY_H = 96;
	const CELL_GAP = 20;
	const ROW_GAP = 20;
	// Depth: each card sits on a soft raised plate above the living field.
	const PLATE_PX = 14;
	const PLATE_PY = 12;
	const PLATE_GAP = 10;
	const PLATE_RADIUS = 14;
	const DRAFT_TOP = 72; // points from the middle of the window to the block under the composer
	const HOME_TOP = 158; // points from the top of the window to the block on Home
	const HOME_RIGHT = 132; // and from the window's middle to the block's, because of the list of projects

	function card(c) {
		const v = c.valign || "center";
		const foot = [];
		if (c.caption && c.caption !== "") {
			foot.push(
				ui.text(c.caption, {
					size: 11,
					mono: true,
					color: "text-weak",
					noWrap: true,
					truncate: true,
					maxW: CELL_W,
					textAlign: "center",
				}),
			);
		}
		// Everything centred in its cell: narrow bodies (a dial, the month) keep the same
		// margins to their neighbours as wide ones, so no card looks set apart.
		const content = ui.col({ w: CELL_W, gap: 10, align: "center" }, [
			iconLabel(c.icon || "status", c.title || ""),
			ui.col(
				{
					w: "full",
					h: BODY_H,
					align: "center",
					justify: v === "top" ? "start" : v === "bottom" ? "end" : "center",
				},
				[c.body],
			),
			ui.row({ w: "full", h: 12, justify: "center" }, foot),
		]);
		if (!state.depth) {
			return content;
		}
		const over = state.over;
		if (over) {
			// One opaque plate in the colour agreed with Pond, which draws the glass there.
			return ui.box({ w: CELL_W + PLATE_PX * 2, radius: PLATE_RADIUS, fill: over.card, border: "border-weak", shadow: "raised", px: PLATE_PX, py: PLATE_PY }, [content]);
		}
		const glassed = state.glass;
		const dark = theme.IsDark();
		// One rounded plate, never a lifted copy stacked on another box. The card uses the
		// "raised" elevation, not "floating": Rune's floating shadow leaves a dark dotted
		// hairline inside the right edge of wide rounded boxes on Windows.
		// Dark themes lift the plate a step above the page; light ones stay paper white.
		return ui.box(
			{
				w: CELL_W + PLATE_PX * 2,
				radius: PLATE_RADIUS,
				fill: glassed ? glassed.fill : dark ? "surface-hover" : "bg-base",
				opacity: glassed ? 1 : dark ? 1 : 0.86,
				border: glassed ? glassed.edge : "border-weak",
				shadow: "raised",
				px: PLATE_PX,
				py: PLATE_PY,
			},
			[content],
		);
	}

	function dialBlock(key, spec, value, sub, icon, title, caption, dim) {
		const fade = dim ?? 1;
		const id = dial(key, spec);
		const face = [];
		if (id) {
			face.push(ui.image({ image: id, w: DIAL_PT, h: DIAL_PT, fit: "fill", pin: { left: 0, top: 0 } }));
		}
		face.push(
			ui.col({ w: DIAL_PT, h: DIAL_PT, align: "center", justify: "center", gap: 0, pin: { left: 0, top: 0 } }, [
				ui.text(value, {
					size: value.length >= 5 ? 13 : 16,
					weight: "medium",
					mono: true,
					tabular: true,
					color: INK,
					opacity: 0.8 * fade,
					noWrap: true,
				}),
				ui.text(sub, { size: 9, mono: true, color: "text-muted", opacity: fade, noWrap: true }),
			]),
		);
		return card({ icon: icon, title: title, body: ui.box({ w: DIAL_PT, h: DIAL_PT }, face), caption: caption });
	}

	// 14 days as hairline bars in ink; today solid.
	function miniBars(s) {
		let maxV = 0;
		for (let i = N - 13; i <= N; i++) {
			maxV = Math.max(maxV, s.days[i].count);
		}
		const bars = [];
		for (let i = N - 13; i <= N; i++) {
			const day = s.days[i];
			const hgt = maxV > 0 && day.count > 0 ? Math.max(3, Math.floor((day.count / maxV) * 24 + 0.5)) : 1;
			bars.push(
				ui.box({
					w: 3,
					h: hgt,
					fill: INK,
					opacity: i === N ? 0.9 : day.count > 0 ? 0.35 : 0.15,
					help: i18n.Date(day.at, "monthDay") + " · " + t("content.sessions", { count: day.count }),
				}),
			);
		}
		return ui.row({ gap: 5, h: 24, align: "end", justify: "center" }, bars);
	}

	// ── Colour ──────────────────────────────────────────────────────────────────────────────

	function pickColor(name, custom) {
		if (name === "ink") {
			return inkRgb();
		} else if (name === "custom") {
			return parseHex(custom);
		}
		return parseHex(Prefs.COLORS[name] || "#3FB950");
	}

	// ── Themes ──────────────────────────────────────────────────────────────────────────────
	// `ink` is the e-ink look the plugin shipped with, unchanged. `aurora` changes surfaces
	// only: a colour wash under the living field and glass cards the page shows through. Type,
	// sizes and placement are identical in both, so switching never moves a widget. To add a
	// theme, add its id to Prefs.THEMES and its name to every locale, then branch here and in
	// `wash`.

	const AURORA = [parseHex("#A78BFA"), parseHex("#22D3EE"), parseHex("#2DD4BF")];

	// `lava` is aurora's sibling: the same glass cards, with warm wax blobs that rise, sink and
	// merge under the field instead of the cool washes.
	const LAVA = [parseHex("#FF6A1A"), parseHex("#FF2E63"), parseHex("#FFB020"), parseHex("#FF4D2E"), parseHex("#E0307A")];

	// `blood` moves like lava, but as a thick dark liquid with a wet shine instead of a glow.
	const BLOOD = [parseHex("#9A0A10"), parseHex("#7E060D"), parseHex("#A80D14"), parseHex("#88080F"), parseHex("#A00B16")];

	// `terminator1` is liquid metal: steel, silver, the blue it mirrors, its dark and its glint.
	const METAL = [parseHex("#8A97A6"), parseHex("#E6ECF3"), parseHex("#35597E"), parseHex("#07090D"), parseHex("#FFFFFF")];

	// `jump` is the jump to light speed, calm: lines that meet behind the number and stand still, while
	// a slow glint runs out along each. Nothing in the picture travels, so it does not make you dizzy.
	const JUMP = [parseHex("#E2EEFF"), parseHex("#86B6FF"), parseHex("#4480FF")];
	// `stars` is a living night sky: twinkling stars that slide by. A ship comes, crosses it and leaves (see ship).
	const STARS = [parseHex("#E2EEFF"), parseHex("#86A6D8"), parseHex("#3C5CA0")];
	const PALETTES = { aurora: AURORA, lava: LAVA, blood: BLOOD, jump: JUMP, stars: STARS, terminator1: METAL };
	const LIGHT_AMOUNT = { aurora: 0.345, lava: 0.47, blood: 1, jump: 0.9, stars: 1, terminator1: 1 }; // the strength each wash has when painted here

	// Pond is painting the window: it takes the light, and the page only holds what sits on it.
	function handedOver() {
		return env.backdrop ? env.backdrop.active() : null;
	}
	const css = (rgb) => "#" + rgb.map((v) => clamp(Math.floor(v), 0, 255).toString(16).padStart(2, "0")).join("");
	// Where the light stays when it does not fill the page: around the block, with soft edges. A plugin cannot
	// ask where its own block is, so this follows the two layouts: under the composer, which stands in the
	// middle of the window, and at the top of Home.
	function lightArea(screen, rows, flank) {
		if (screen === "home") {
			return [HOME_RIGHT, HOME_TOP + 90 + rows * 87, 400, 130 + rows * 92];
		}
		const tall = (flank ? 170 : 160) + (rows - (flank ? 1 : 0)) * 178;
		return [0.5, DRAFT_TOP + tall / 2, flank && rows <= 1 ? 500 : 600, tall / 2 + 60];
	}
	// Leaves the light ready for housekeep() to hand over: a render only draws.
	function describeLight(p, kind, busy, still, area, stamp) {
		if (!env.backdrop) {
			return;
		}
		const version = [stamp, kind, busy, still, area.join(",")].join("|");
		if (state.lightVersion === version) {
			return;
		}
		state.lightVersion = version;
		const palette = PALETTES[p.theme] ?? [];
		state.light = {
			v: 2,
			kind: palette.length > 0 ? Light.KINDS[p.theme] : 0,
			art: p.theme === "stars",
			from: p.theme === "stars" ? Light.SCENE.from : null,
			rest: p.theme === "stars" ? Light.SCENE.rest : null,
			palette: palette.map(css),
			strength: (LIGHT_AMOUNT[p.theme] ?? 0) * state.intensity,
			mist: kind === "aurora" ? 0.22 * state.intensity : 0,
			ink: css(pickColor(p.motionColor, p.motionHex)),
			busy: busy,
			still: still,
			area: p.fullPage ? null : area,
		};
	}

	// The preview paints its own light, so Minimal Pond must leave it alone: it is told while the
	// preview shows, and the preview stands between the two strips Pond looks for.
	function handOver() {
		if (!env.backdrop) {
			return;
		}
		const t0 = now();
		const say = (on) => {
			env.backdrop.offer({ v: 2, kind: 0, palette: [], strength: 0, mist: 0, ink: "#000000", busy: false, still: true, preview: on });
			state.lightVersion = ""; // the next screen drawn describes its light again
		};
		const framed = state.previewFramed === true && t0 - state.lastPreview < ON_SCREEN_MS;
		if (framed && !state.previewTold) {
			state.previewTold = true;
			state.light = null;
			say(true);
		} else if (!framed && state.previewTold) {
			state.previewTold = false;
			// A screen drawn since then has already described its own light.
			if (t0 - state.lastHome > ON_SCREEN_MS && t0 - state.lastDraft > ON_SCREEN_MS) {
				say(false);
			}
		}
		if (state.light && t0 - (state.refusedAt ?? 0) >= 1000) {
			if (env.backdrop.offer(state.light) === false) {
				state.refusedAt = t0;
			} else {
				state.light = null;
			}
		}
	}

	// What a render must not do itself. Called on every turn of the planner.
	function housekeep() {
		if (state.disposed) {
			return;
		}
		handOver();
		if (osClock() - (state.keptAt ?? 0) >= 2) {
			state.keptAt = osClock();
			dropSpare();
		}
	}

	// The themes made of blobs that rise, sink and merge.
	function melts(p) {
		return p.theme === "lava" || p.theme === "blood" || p.theme === "terminator1";
	}

	function hasGlass(p) {
		return PALETTES[p.theme] !== undefined;
	}

	// The theme's light when nobody else paints it: the image behind the field.
	function ownLight(p, key, still, aspect, tall, busy) {
		if (p.theme === "jump") {
			return jump(key, state.intensity, still, tall, busy);
		}
		if (p.theme === "stars") {
			return stars(key, state.intensity, still, tall, busy);
		}
		return melts(p) ? lava(key, state.intensity, still, aspect, p.theme) : wash(key, state.intensity, still);
	}

	// The glass a card sits on: the theme's surface, mostly opaque, with a hairline edge. The
	// dark themes' faint white sheen is folded into the fill colour, keeping the card one box.
	function glass() {
		const base = parseHex(str(theme.Resolve("surface-1") || "#262626"));
		const dark = theme.IsDark();
		let rgba = hexA(base[0], base[1], base[2], dark ? 160 : 200);
		if (dark) {
			const under = 160 / 255;
			const sheen = 12 / 255;
			const alpha = sheen + under * (1 - sheen);
			const mix = (v) => Math.round((255 * sheen + v * under * (1 - sheen)) / alpha);
			rgba = hexA(mix(base[0]), mix(base[1]), mix(base[2]), Math.round(alpha * 255));
		}
		return {
			fill: rgba,
			edge: dark ? hexA(255, 255, 255, 40) : hexA(0, 0, 0, 26),
		};
	}

	// The session square: the status colour while busy (breathing), fading to grey once
	// the last session stops; plain grey when idle.
	function statusDot(p, busy, size, fade, still) {
		const [cr, cg, cb] = pickColor(p.statusColor, p.statusHex);
		const [gr, gg, gb] = parseHex(str(theme.Resolve("text-muted") || "#808080"));
		let mix = 0;
		if (busy) {
			mix = 1;
		} else if (fade && state.lastBusyAt && p.fadeSeconds > 0) {
			mix = clamp(1 - (now() - state.lastBusyAt) / (p.fadeSeconds * 1000), 0, 1);
		}
		function lerp(a, b) {
			return a + (b - a) * mix;
		}
		let opacity = 1;
		if (busy && !still) {
			opacity = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(osClock() * 4));
		}
		return ui.box({
			w: size,
			h: size,
			radius: 1,
			fill: hexA(Math.floor(lerp(gr, cr)), Math.floor(lerp(gg, cg)), Math.floor(lerp(gb, cb)), 255),
			opacity: opacity,
		});
	}

	// ── Living backgrounds ──────────────────────────────────────────────────────────────────
	// All three share the same drifting "clouds" (a few moving gaussians), so they move alike:
	// aurora draws the clouds as soft mist, swarm lights fine dots that ride a flow field where
	// the clouds pass, contours bend hairlines around them.

	const CLOUDS = [
		{ sx: 0.21, sy: 0.37, px: 0.0, py: 1.1, k: 1.0 },
		{ sx: 0.17, sy: 0.29, px: 2.1, py: 0.4, k: 0.7 },
		{ sx: 0.26, sy: 0.33, px: 4.2, py: 2.6, k: 0.85 },
		{ sx: 0.13, sy: 0.41, px: 5.3, py: 3.7, k: 0.55 },
	];

	// 0-based: centers[0..3] are Luau's centers[1..4].
	function cloudCenters(time) {
		const centers = [];
		for (const c of CLOUDS) {
			centers.push({
				x: 0.5 + 0.38 * Math.sin(time * c.sx + c.px),
				y: 0.5 + 0.24 * Math.sin(time * c.sy + c.py),
				k: c.k,
			});
		}
		return centers;
	}

	function cloud(centers, u, v) {
		let w = 0;
		const aspect = state.bgAspect;
		for (let i = 0; i < centers.length; i++) {
			const c = centers[i];
			const dx = (u - c.x) * aspect;
			const dy = v - c.y;
			w += expNeg((dx * dx + dy * dy) * 8) * c.k;
		}
		return w > 1 ? 1 : w;
	}

	// Depth: the field melts away toward the block's edges, so it reads as far behind the cards (here, and
	// in `fades` for what is plotted dot by dot).
	// `edge` is separable: a curve of u times a curve of v, so two 256-entry tables answer it with one
	// multiply per call instead of four trig calls and a pow pair. They only depend on Depth.
	const EDGE_N = 256;

	function edgeTables() {
		if (state.edge && state.edge.depth === state.depth) {
			return state.edge;
		}
		const eu = new Float64Array(EDGE_N);
		const ev = new Float64Array(EDGE_N);
		for (let i = 0; i < EDGE_N; i++) {
			const t = (i + 0.5) / EDGE_N;
			const s = Math.sin(t * Math.PI);
			let fu = 1;
			let fv = 1;
			if (state.depth) {
				const a = clamp(Math.min(t, 1 - t) / 0.18, 0, 1);
				const b = clamp(Math.min(t, 1 - t) / 0.24, 0, 1);
				fu = a * a * (3 - 2 * a);
				fv = b * b * (3 - 2 * b);
			}
			eu[i] = Math.pow(s, 0.8) * fu;
			ev[i] = Math.pow(s, 1.4) * fv;
		}
		state.edge = { depth: state.depth, eu: eu, ev: ev };
		return state.edge;
	}

	function edge(u, v) {
		const t = edgeTables();
		const iu = clamp((u * EDGE_N) | 0, 0, EDGE_N - 1);
		const iv = clamp((v * EDGE_N) | 0, 0, EDGE_N - 1);
		return t.eu[iu] * t.ev[iv];
	}

	// ── Tables ──────────────────────────────────────────────────────────────────────────────
	// The clouds and the edge are products of a curve of u and a curve of v, so over a grid they cost one
	// row and one column of numbers a frame instead of four gaussians a pixel.

	// Work arrays, kept between frames.
	const work = {};
	function scratch(name, n) {
		if (!work[name] || work[name].length !== n) {
			work[name] = new Float64Array(n);
		}
		return work[name];
	}

	// The points first, first + step, ... of a side `size` long, as shares of it, with their edge.
	const axes = {};
	function axis(size, first, step) {
		const name = [size, first, step, state.depth].join(":");
		if (!axes[name]) {
			const t = edgeTables();
			const n = Math.floor((size - first) / step) + 1;
			const out = { n: n, at: new Float64Array(n), eu: new Float64Array(n), ev: new Float64Array(n) };
			for (let i = 0; i < n; i++) {
				const u = (first + i * step) / size;
				const cell = clamp((u * EDGE_N) | 0, 0, EDGE_N - 1);
				out.at[i] = u;
				out.eu[i] = t.eu[cell];
				out.ev[i] = t.ev[cell];
			}
			axes[name] = out;
		}
		return axes[name];
	}

	// The clouds over a grid, with expNeg's own table: expNeg((dx² + dy²) * 8) is
	// EXP[floor((dx² + dy²) * 256)]. Each side keeps its share of that number, so a pixel adds the
	// column's share to the row's and looks it up: what cloud() gives, without calling it per pixel.
	function cloudGrid(centers, across, down) {
		const aspect = state.bgAspect;
		const gx = [];
		const gy = [];
		for (let c = 0; c < centers.length; c++) {
			const col = scratch("gx" + c, across.n);
			const row = scratch("gy" + c, down.n);
			for (let x = 0; x < across.n; x++) {
				const dx = (across.at[x] - centers[c].x) * aspect;
				col[x] = dx * dx * 256;
			}
			for (let y = 0; y < down.n; y++) {
				const dy = down.at[y] - centers[c].y;
				row[y] = dy * dy * 256;
			}
			gx.push(col);
			gy.push(row);
		}
		return { gx: gx, gy: gy };
	}

	// depthFade for every column and row of a surface.
	function fades(w, h) {
		const f = state.fades;
		if (f && f.w === w && f.h === h) {
			return f;
		}
		const curve = (n, soft) => {
			const out = new Float64Array(n);
			for (let i = 0; i < n; i++) {
				const t = (i + 0.5) / n;
				const q = clamp(Math.min(t, 1 - t) / soft, 0, 1);
				out[i] = q * q * (3 - 2 * q);
			}
			return out;
		};
		state.fades = { w: w, h: h, u: curve(w, 0.18), v: curve(h, 0.24) };
		return state.fades;
	}

	// A surface of one ink: its colour is written once and each frame moves only the alpha.
	function inked(s, r, g, b) {
		const ink = r + "," + g + "," + b;
		if (s.ink !== ink) {
			s.ink = ink;
			const buf = s.buf;
			for (let at = 0; at < buf.length; at += 4) {
				buf[at] = r;
				buf[at + 1] = g;
				buf[at + 2] = b;
			}
		}
		return s.buf;
	}

	function aurora(key, time, strength, r, g, b) {
		const AUR_W = Math.floor(state.bgW / 4);
		const AUR_H = Math.floor(state.bgH / 4);
		const s = surface("aurora:" + key, AUR_W, AUR_H);
		if (!s) {
			return null;
		}
		const maxA = (theme.IsDark() ? 70 : 52) * strength;
		const centers = cloudCenters(time);
		const across = axis(AUR_W, 0.5, 1);
		const down = axis(AUR_H, 0.5, 1);
		const { gx, gy } = cloudGrid(centers, across, down);
		const [g0, g1, g2, g3] = gx;
		const c0 = centers[0].k;
		const c1 = centers[1].k;
		const c2 = centers[2].k;
		const c3 = centers[3].k;
		const buf = inked(s, r, g, b);
		let at = 3;
		for (let y = 0; y < AUR_H; y++) {
			const y0 = gy[0][y];
			const y1 = gy[1][y];
			const y2 = gy[2][y];
			const y3 = gy[3][y];
			for (let x = 0; x < AUR_W; x++, at += 4) {
				let i = (g0[x] + y0) | 0;
				let w = (i < EXP_N ? EXP[i] : 0) * c0;
				i = (g1[x] + y1) | 0;
				w += (i < EXP_N ? EXP[i] : 0) * c1;
				i = (g2[x] + y2) | 0;
				w += (i < EXP_N ? EXP[i] : 0) * c2;
				i = (g3[x] + y3) | 0;
				w += (i < EXP_N ? EXP[i] : 0) * c3;
				const a = (w > 1 ? 1 : w) * (across.eu[x] * down.ev[y]) * maxA;
				buf[at] = a > 255 ? 255 : a | 0;
			}
		}
		images.UpdateRgba(s.id, buf, AUR_W, AUR_H);
		return s.id;
	}

	// A soft edge for the wash in every case: Depth off must not turn the theme into a hard
	// rectangle of colour, so this fade does not depend on `depthFade`.
	function washFade(u, v) {
		const fu = clamp(Math.min(u, 1 - u) / 0.16, 0, 1);
		const fv = clamp(Math.min(v, 1 - v) / 0.22, 0, 1);
		return fu * fu * (3 - 2 * fu) * fv * fv * (3 - 2 * fv);
	}

	function washTables(w, h) {
		if (!state.washTab || state.washTab.w !== w || state.washTab.h !== h) {
			const fu = new Float64Array(w);
			const fv = new Float64Array(h);
			for (let x = 0; x < w; x++) {
				fu[x] = washFade((x + 0.5) / w, 0.5);
			}
			for (let y = 0; y < h; y++) {
				fv[y] = washFade(0.5, (y + 0.5) / h);
			}
			state.washTab = { w: w, h: h, fu: fu, fv: fv };
		}
		return state.washTab;
	}

	// Aurora's colour: three drifting washes under the field, at low alpha so the ink on top
	// stays readable. Drawn at 1/4 scale like the mist (it is a gradient, not detail) and faded
	// at its own edges always (see `washFade`), so Depth off cannot make it a hard rectangle.
	function wash(key, strength, still) {
		const WASH_W = 96;
		const WASH_H = 64;
		const s = surface("wash:" + key, WASH_W, WASH_H);
		if (!s) {
			return null;
		}
		const time = still ? 2.4 : osClock() * 0.4;
		const maxA = (theme.IsDark() ? 88 : 46) * strength;
		const buf = s.buf;
		// The three washes drift with time alone: their centres were being recomputed for every
		// pixel of the surface (18k sin/cos pairs a tick) for a value that never varies per pixel.
		const cx = [];
		const cy = [];
		for (let i = 0; i < AURORA.length; i++) {
			const phase = i * 2.1;
			cx[i] = 0.5 + 0.4 * Math.sin(time * (0.53 + i * 0.11) + phase);
			cy[i] = 0.5 + 0.3 * Math.cos(time * (0.37 + i * 0.09) + phase * 1.6);
		}
		// The three gaussians factor into a column part and a row part, and so does the edge fade:
		// 3 * (96 + 64) Math.exp calls a tick instead of 6144 pixels x 3 table lookups.
		const NA = AURORA.length;
		const { fu, fv } = washTables(WASH_W, WASH_H);
		const gxs = [];
		const gys = [];
		for (let i = 0; i < NA; i++) {
			const gxi = scratch("wx" + i, WASH_W);
			const gyi = scratch("wy" + i, WASH_H);
			for (let x = 0; x < WASH_W; x++) {
				const dx = ((x + 0.5) / WASH_W - cx[i]) * 1.35;
				gxi[x] = Math.exp(-dx * dx * 4);
			}
			for (let y = 0; y < WASH_H; y++) {
				const dy = (y + 0.5) / WASH_H - cy[i];
				gyi[y] = Math.exp(-dy * dy * 4);
			}
			gxs.push(gxi);
			gys.push(gyi);
		}
		const A0 = AURORA[0];
		const A1 = AURORA[1];
		const A2 = AURORA[2];
		const gx0 = gxs[0];
		const gx1 = gxs[1];
		const gx2 = gxs[2];
		for (let y = 0; y < WASH_H; y++) {
			const gy0 = gys[0][y];
			const gy1 = gys[1][y];
			const gy2 = gys[2][y];
			const fvy = fv[y] * maxA;
			let at = y * WASH_W * 4;
			for (let x = 0; x < WASH_W; x++, at += 4) {
				const k0 = gx0[x] * gy0;
				const k1 = gx1[x] * gy1;
				const k2 = gx2[x] * gy2;
				const sum = k0 + k1 + k2;
				const alpha = sum < 0.0001 ? 0 : sum * fvy * fu[x];
				if (alpha < 1) {
					buf[at] = 0;
					buf[at + 1] = 0;
					buf[at + 2] = 0;
					buf[at + 3] = 0;
				} else {
					const inv = 1 / sum;
					buf[at] = Math.floor((A0[0] * k0 + A1[0] * k1 + A2[0] * k2) * inv);
					buf[at + 1] = Math.floor((A0[1] * k0 + A1[1] * k1 + A2[1] * k2) * inv);
					buf[at + 2] = Math.floor((A0[2] * k0 + A1[2] * k1 + A2[2] * k2) * inv);
					buf[at + 3] = alpha > 255 ? 255 : Math.floor(alpha);
				}
			}
		}
		images.UpdateRgba(s.id, buf, WASH_W, WASH_H);
		return s.id;
	}

	// Lava lamp: metaballs. Each blob climbs and sinks on its own slow beat with a little sway;
	// where their fields add past a threshold the wax is solid, with a soft glow around it, so
	// two blobs that pass each other melt together and pull apart. Same 96 x 64 gradient surface
	// and edge fade as the wash.
	const LAVA_BLOBS = [
		{ x: 0.14, r: 0.12, rate: 0.16, phase: 0.0, sway: 0.05 },
		{ x: 0.32, r: 0.09, rate: 0.23, phase: 2.2, sway: 0.04 },
		{ x: 0.5, r: 0.14, rate: 0.12, phase: 4.1, sway: 0.06 },
		{ x: 0.68, r: 0.1, rate: 0.2, phase: 1.3, sway: 0.05 },
		{ x: 0.86, r: 0.12, rate: 0.15, phase: 3.4, sway: 0.04 },
	];

	// One pixel of a thick wet liquid: a drop is a dome (1 - 1/f) whose slope gives the shine. Bright
	// red where it is thin, almost black where it is deep. Minimal Pond's shader draws the same.
	function wet(r, g, b, f, sx, sy, maxA) {
		const edge = clamp((f - 0.93) / 0.15, 0, 1);
		const alpha = clamp(edge * edge * (3 - 2 * edge) * maxA, 0, 255);
		if (alpha < 1) {
			return 0;
		}
		const nx = (sx / (f * f)) * 0.16;
		const ny = (sy / (f * f)) * 0.16;
		const long = Math.sqrt(nx * nx + ny * ny + 1);
		const d = clamp((1 - 1 / Math.max(f, 1) - 0.05) / 0.7, 0, 1);
		const rim = clamp((f - 1) / 0.16, 0, 1);
		const deep = (0.92 - 0.56 * d * d * (3 - 2 * d)) * (0.45 + 0.55 * rim);
		const shine = 110 * Math.pow(Math.max((1 - 0.42 * nx - 0.6 * ny) / (long * 1.24), 0), 110);
		const c = (x, k) => Math.floor(clamp(x * deep + shine * k, 0, 255));
		return c(r, 1) + c(g, 0.8) * 256 + c(b, 0.78) * 65536 + Math.floor(alpha) * 16777216;
	}

	// One pixel of liquid metal: the drop's slope and slow ripples bend a mirrored sky, horizon and
	// floor. The page shader (light.js) draws the same.
	function chrome(f, sx, sy, maxA, x, y, time) {
		const edge = clamp((f - 0.93) / 0.15, 0, 1);
		const alpha = clamp(edge * edge * (3 - 2 * edge) * maxA, 0, 255);
		if (alpha < 1) {
			return 0;
		}
		let nx = (sx / (f * f)) * 0.24 + 0.3 * Math.sin(x * 9 + time * 0.5 + Math.sin(y * 7 - time * 0.3));
		let ny = (sy / (f * f)) * 0.24 + 0.3 * Math.cos(y * 11 - time * 0.4 + Math.sin(x * 6));
		const long = Math.sqrt(nx * nx + ny * ny + 1);
		nx /= long;
		ny /= long;
		const nz = 1 / long;
		const mx = 2 * nz * nx;
		const e = 2 * nz * ny + 0.25 * mx;
		const step = (a, b, v) => {
			const t = clamp((v - a) / (b - a), 0, 1);
			return t * t * (3 - 2 * t);
		};
		const [steel, silver, blue, dark, glint] = METAL;
		const shine = step(0.2, 0.7, Math.pow(Math.max((nz - 0.42 * nx - 0.6 * ny) / 1.24, 0), 120));
		const side = step(0.1, 0.9, mx) * 0.3;
		const c = (i) => {
			let v = steel[i];
			const to = (colour, k) => (v += (colour[i] - v) * k);
			to(silver, step(0.15, -0.75, e));
			to(dark, step(-0.1, 0.2, e));
			to(steel, step(0.18, 0.8, e));
			to(glint, 1 - step(0.02, 0.12, Math.abs(e + 0.3)));
			to(dark, 1 - step(0.04, 0.2, Math.abs(mx + 0.45 + 0.2 * e)));
			to(glint, 1 - step(0.02, 0.12, Math.abs(mx - 0.55)));
			v += blue[i] * side;
			to(dark, (1 - step(1.05, 1.11, f)) * 0.8);
			to(silver, 1 - step(1.01, 1.04, f));
			return Math.floor(clamp(v + glint[i] * shine, 0, 255));
		};
		return c(0) + c(1) * 256 + c(2) * 65536 + Math.floor(alpha) * 16777216;
	}

	function lava(key, strength, still, aspect, look) {
		const metal = look === "terminator1";
		const blood = look === "blood" || metal; // both move as a heavy liquid
		const palette = metal ? METAL : blood ? BLOOD : LAVA;
		const LAVA_W = 96;
		const LAVA_H = 64;
		const s = surface("lava:" + key, LAVA_W, LAVA_H);
		if (!s) {
			return null;
		}
		const time = still ? 3.1 : osClock() * 0.45;
		const maxA = (metal ? 225 : blood ? 200 : theme.IsDark() ? 120 : 64) * strength;
		const buf = s.buf;
		const n = LAVA_BLOBS.length;
		const bx = [];
		const by = [];
		const r2 = [];
		const run = [];
		const way = [];
		for (let i = 0; i < n; i++) {
			const b = LAVA_BLOBS[i];
			bx[i] = b.x + b.sway * Math.sin(time * 0.3 + b.phase * 1.7);
			// Lingers at the top and bottom like warm wax: a sine pushed toward its ends.
			const t = Math.sin(time * b.rate + b.phase);
			by[i] = 0.5 - 0.44 * Math.sign(t) * Math.pow(Math.abs(t), 0.7);
			// A short strip (New session) would shrink them to dots: half again as big there.
			const r = aspect > 2 ? b.r * 1.5 : b.r;
			r2[i] = r * r;
			// A heavy drop leaves a tail while it travels and rounds off where it rests.
			run[i] = blood ? 1 - Math.abs(t) : 0;
			way[i] = Math.cos(time * b.rate + b.phase) > 0 ? -1 : 1;
		}
		// The wash and the lava share their size, and so their soft edge.
		const { fu, fv } = washTables(LAVA_W, LAVA_H);
		for (let y = 0; y <= LAVA_H - 1; y++) {
			const v = (y + 0.5) / LAVA_H;
			for (let x = 0; x <= LAVA_W - 1; x++) {
				const u = (x + 0.5) / LAVA_W;
				let r = 0;
				let g = 0;
				let b = 0;
				let f = 0;
				let sx = 0;
				let sy = 0;
				for (let i = 0; i < n; i++) {
					// The surface is stretched over the block: scale x by its aspect to keep blobs round.
					let dx = (u - bx[i]) * aspect;
					let dy = v - by[i];
					if (blood) {
						const q = clamp((-dy * way[i]) / 0.3, 0, 1);
						const tail = q * q * (3 - 2 * q) * run[i];
						dx *= 1 + 1.1 * tail;
						dy /= 1 + 0.25 * run[i] + 1.1 * tail;
					}
					const k = r2[i] / (dx * dx + dy * dy + 0.0004);
					sx += (dx * k * k) / r2[i];
					sy += (dy * k * k) / r2[i];
					r += palette[i][0] * k;
					g += palette[i][1] * k;
					b += palette[i][2] * k;
					f += k;
				}
				if (metal) {
					// The pool along the bottom.
					const px = u * aspect;
					const level = 0.82 + 0.012 * Math.sin(px * 7 + time * 0.9) + 0.008 * Math.sin(px * 17 - time * 0.6);
					const above = Math.max(level - v, 0);
					const pool = 0.0025 / (above * above + 0.0004);
					f += pool;
					sy -= (above * pool * pool) / 0.0025;
					// Now and then a shape stands up out of it, head and shoulders, and melts back.
					const up = Math.pow(Math.max(Math.sin(time * 0.35), 0), 0.6);
					if (up > 0.001) {
						const fx = 0.76 * aspect;
						const h = 0.36 * up;
						const drop = (dx, dy, r) => {
							const k = (r * r) / (dx * dx + dy * dy + 0.0004);
							f += k;
							sx += (dx * k * k) / (r * r);
							sy += (dy * k * k) / (r * r);
						};
						drop(px - fx, v - level + h, 0.058 * up);
						drop(px - fx + 0.062 * up, v - level + h * 0.64, 0.042 * up);
						drop(px - fx - 0.062 * up, v - level + h * 0.64, 0.042 * up);
						drop(px - fx, v - clamp(v, level - h * 0.68, level), 0.04 * up);
					}
					writeu32(buf, (y * LAVA_W + x) * 4, chrome(f, sx, sy, maxA * fu[x] * fv[y], px, v, time));
					continue;
				}
				if (blood) {
					writeu32(buf, (y * LAVA_W + x) * 4, wet(r / f, g / f, b / f, f, sx, sy, maxA * fu[x] * fv[y]));
					continue;
				}
				const solid = clamp((f - 0.75) / 0.35, 0, 1);
				const body = solid * solid * (3 - 2 * solid);
				const glow = Math.min(f, 1) * 0.28;
				const alpha = clamp((body * 0.85 + glow) * maxA * fu[x] * fv[y], 0, 255);
				if (alpha < 1) {
					writeu32(buf, (y * LAVA_W + x) * 4, 0);
				} else {
					writeu32(
						buf,
						(y * LAVA_W + x) * 4,
						Math.floor(r / f) + Math.floor(g / f) * 256 + Math.floor(b / f) * 65536 + Math.floor(alpha) * 16777216,
					);
				}
			}
		}
		images.UpdateRgba(s.id, buf, LAVA_W, LAVA_H);
		return s.id;
	}

	const STAR_COUNT = 170;
	function stars(key, strength, still, tall, busy) {
		const W = 560;
		const H = tall ? 400 : 180;
		const s = surface("stars:" + key, W, H);
		if (!s) {
			return null;
		}
		if (!state.sky) {
			const rnd = seeded(1138);
			const list = [];
			for (let i = 0; i < STAR_COUNT; i++) {
				const near = rnd();
				list.push({ x: rnd(), y: rnd(), pace: 0.6 + 0.9 * near, lit: 0.2 + 0.8 * near * near, beat: 0.5 + rnd(), at: rnd() * 6, rgb: STARS[i % 3 === 0 ? 1 : 0] });
			}
			state.sky = { list: list, time: 40, speed: 1, last: osClock() };
		}
		const j = state.sky;
		const clock = osClock();
		const dt = clamp(clock - j.last, 0, 0.1);
		j.last = clock;
		j.speed += ((busy ? 1.5 : 1) - j.speed) * Math.min(dt * 1.5, 1);
		j.time += still ? 0 : dt * 0.4 * j.speed;
		const buf = s.buf;
		buf.fill(0);
		const maxA = 230 * strength;
		const word = (c) => Math.floor(c[0]) + Math.floor(c[1]) * 256 + Math.floor(c[2]) * 65536;
		for (const st of j.list) {
			const x = Math.floor(fmod(st.x + j.time * 0.004 * st.pace, 1) * W);
			const y = Math.floor(st.y * H);
			const a = st.lit * 0.6 * (0.7 + 0.3 * Math.sin(j.time * st.beat * 2 + st.at)) * maxA * washFade(x / W, y / H);
			plot(buf, W, H, word(st.rgb), x, y, a);
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	// The ship over Signal's own sky, on the sky's clock. The block is redrawn twice a second: it fades
	// in and out and drifts so slowly that no step shows. It is away about ten seconds between visits.
	const SHIP_W = 170;
	function ship(still) {
		const Art = require("./art"); // 120 KB of text: read only for this theme
		if (!state.ship) {
			state.ship = images.Load(Art.SHIP, { maxSize: 512 });
		}
		if (!state.ship || !state.sky) {
			return null;
		}
		const S = Light.SCENE;
		const turn = still ? S.rest : state.sky.time;
		const s = fmod((turn - S.from) / S.span + 8, 1) * S.seconds;
		const seen = clamp((s - S.in) / 1, 0, 1) * clamp((S.out + 1 - s) / 1, 0, 1);
		if (seen <= 0) {
			return null;
		}
		return ui.row({ w: "full", h: "full", align: "center", justify: "center", pin: { left: 0, top: 0, right: 0, bottom: 0 } }, [
			ui.box({ w: Math.max(272 - s, 0) }),
			ui.image({ image: state.ship, w: SHIP_W, h: Math.floor((SHIP_W * Art.HEIGHT) / Art.WIDTH), fit: "contain", opacity: 0.6 * seen * Math.min(state.intensity, 1) }),
		]);
	}

	// Where the lines are never changes, only how far along each the glint has got. So all that depends on
	// the place is worked out once per size: the pixel, how late the glint gets there and how bright it can be.
	function jumpSteps(j, W, H) {
		const name = H + ":" + state.depth;
		if (j.steps[name]) {
			return j.steps[name];
		}
		const size = 420; // points of the block, so the lines keep their pace in a short strip
		const reach = Math.hypot(W, H) / 2;
		const soft = state.depth ? fades(W, H) : null;
		j.steps[name] = j.lines.map((l) => {
			const at = [];
			const late = [];
			const gain = [];
			for (let d = 0.08 * size; d < reach; d += 0.8) {
				const x = W / 2 + l.dx * d;
				const y = H / 2 + l.dy * d;
				if (x < 0 || y < 0 || x >= W || y >= H) {
					break;
				}
				const r = d / size;
				const px = Math.floor(x);
				const py = Math.floor(y);
				const lit = l.lit * clamp((r - 0.08) / 0.3, 0, 1) * washFade(x / W, y / H) * (soft ? soft.u[px] * soft.v[py] : 1);
				if (lit * JUMP_MOST >= 1) {
					at.push((py * W + px) * 4);
					late.push((Math.log(r / 0.07) / 2.96) * l.pull);
					gain.push(lit);
				}
			}
			return { at: at, late: late, gain: gain };
		});
		return j.steps[name];
	}

	// The glint by how far behind its head a point is, 0..1.
	const GLINT_N = 4096;
	function glintTable() {
		if (!state.glint) {
			state.glint = new Float64Array(GLINT_N);
			for (let i = 0; i < GLINT_N; i++) {
				const behind = (i + 0.5) / GLINT_N;
				state.glint[i] = 0.1 + 0.9 * clamp(behind / 0.05, 0, 1) * Math.exp(-behind * 4.2);
			}
		}
		return state.glint;
	}

	const JUMP_MOST = 420; // the strongest alpha there is: 210 at an intensity of 200 %
	const JUMP_LINES = 130;
	function jump(key, strength, still, tall, busy) {
		const W = 560;
		const H = tall ? 400 : 180;
		const s = surface("jump:" + key, W, H);
		if (!s) {
			return null;
		}
		if (!state.jump) {
			const rnd = seeded(1977);
			const lines = [];
			for (let i = 0; i < JUMP_LINES; i++) {
				const angle = ((i + 0.2 + 0.6 * rnd()) / JUMP_LINES) * Math.PI * 2;
				lines.push({ dx: Math.cos(angle), dy: Math.sin(angle), at: rnd(), rate: 0.13 + 0.07 * rnd(), pull: 0.8 + 0.5 * rnd(), lit: 0.35 + 0.65 * rnd(), rgb: JUMP[i % 3] });
			}
			state.jump = { lines: lines, steps: {}, time: 40, speed: 1, last: osClock() };
		}
		const j = state.jump;
		const clock = osClock();
		const dt = clamp(clock - j.last, 0, 0.1);
		j.last = clock;
		j.speed += ((busy ? 1.5 : 1) - j.speed) * Math.min(dt * 1.5, 1);
		j.time += still ? 0 : dt * 0.4 * j.speed;
		const buf = s.buf;
		buf.fill(0);
		const maxA = (theme.IsDark() ? 210 : 130) * strength;
		const steps = jumpSteps(j, W, H);
		const glint = glintTable();
		for (let i = 0; i < j.lines.length; i++) {
			const l = j.lines[i];
			const { at, late, gain } = steps[i];
			const head = l.at + j.time * l.rate;
			for (let k = 0; k < at.length; k++) {
				const turn = head - late[k];
				const a = glint[((turn - Math.floor(turn)) * GLINT_N) | 0] * gain[k] * maxA;
				const p = at[k];
				if (a >= 1 && a > buf[p + 3]) {
					buf[p] = l.rgb[0];
					buf[p + 1] = l.rgb[1];
					buf[p + 2] = l.rgb[2];
					buf[p + 3] = a > 255 ? 255 : a | 0;
				}
			}
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	function swarm(key, time, strength, r, g, b, still) {
		const SW_W = state.bgW;
		const SW_H = state.bgH;
		const SW_N = Math.floor((1500 * SW_H) / 180);
		const s = surface("swarm:" + key, SW_W, SW_H);
		if (!s) {
			return null;
		}
		state.swarm = state.swarm || {};
		let sw = state.swarm[key];
		if (sw && sw.n !== SW_N) {
			sw = undefined;
		}
		if (!sw) {
			sw = { x: [], y: [], n: 0, last: osClock(), seed: 12345 };
			state.swarm[key] = sw;
		}
		function rnd() {
			sw.seed = fmod(sw.seed * 16807, 2147483647);
			return sw.seed / 2147483647;
		}
		if (sw.n === 0) {
			for (let i = 1; i <= SW_N; i++) {
				sw.x[i] = rnd() * SW_W;
				sw.y[i] = rnd() * SW_H;
			}
			sw.n = SW_N;
		}
		const clock = osClock();
		const dt = still ? 0 : clamp(clock - sw.last, 0, 0.1);
		sw.last = clock;
		const buf = s.buf;
		buf.fill(0);
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 230 : 200) * strength;
		const base = r + g * 256 + b * 65536;
		const speed = 5 * (state.busyNow ? 2.2 : 1);
		// Each dot lives about 12 s, then reappears somewhere random, so the spread stays even.
		const respawn = dt / 12;
		const xs = sw.x;
		const ys = sw.y;
		const t1 = time * 0.35;
		const t2 = time * 0.27;
		const t3 = time * 0.19;
		for (let i = 1; i <= SW_N; i++) {
			let x = xs[i];
			let y = ys[i];
			// Curl noise: the velocity is the rotated gradient of a drifting potential, so the flow
			// has no sinks and dots swirl in eddies instead of piling up on one side.
			const px = x / SW_H;
			const py = y / SW_H;
			const a1 = 3.1 * px + t1;
			const b1 = 2.3 * py - t2;
			const a2 = 1.7 * (px + py) + t3;
			const a3 = 4.3 * py + 1.3 * px - t1;
			const dpx = 3.1 * Math.cos(a1) * Math.cos(b1) + 1.7 * Math.cos(a2) * 0.8 - 1.3 * Math.sin(a3) * 0.5;
			const dpy = -2.3 * Math.sin(a1) * Math.sin(b1) + 1.7 * Math.cos(a2) * 0.8 - 4.3 * Math.sin(a3) * 0.5;
			x = fmod(x + dpy * speed * dt, SW_W);
			y = fmod(y - dpx * speed * dt, SW_H);
			if (rnd() < respawn) {
				x = rnd() * SW_W;
				y = rnd() * SW_H;
			}
			xs[i] = x;
			ys[i] = y;
			const u = x / SW_W;
			const v = y / SW_H;
			const a = (0.12 + 0.88 * cloud(centers, u, v)) * edge(u, v) * maxA;
			if (a >= 1) {
				writeu32(buf, (Math.floor(y) * SW_W + Math.floor(x)) * 4, base + Math.floor(Math.min(a, 255)) * 16777216);
			}
		}
		images.UpdateRgba(s.id, buf, SW_W, SW_H);
		return s.id;
	}

	// Per-column tables that depend only on the canvas width (and Depth for the edge): the two sine
	// phases of a line's wobble split with sin(A + B) = sinA cosB + cosA sinB, so each pixel pays two
	// multiply-adds instead of two sin calls.
	function contourCols(W) {
		const c = state.ctCols;
		if (c && c.W === W && c.depth === state.depth) {
			return c;
		}
		const t = edgeTables();
		const cols = {
			W: W,
			depth: state.depth,
			s1: new Float64Array(W),
			c1: new Float64Array(W),
			s2: new Float64Array(W),
			c2: new Float64Array(W),
			eu: new Float64Array(W),
			u: new Float64Array(W),
		};
		for (let x = 0; x < W; x++) {
			const u = (x + 0.5) / W;
			cols.u[x] = u;
			cols.s1[x] = Math.sin(u * 6.2);
			cols.c1[x] = Math.cos(u * 6.2);
			cols.s2[x] = Math.sin(u * 13.0);
			cols.c2[x] = Math.cos(u * 13.0);
			cols.eu[x] = t.eu[clamp((u * EDGE_N) | 0, 0, EDGE_N - 1)];
		}
		state.ctCols = cols;
		return cols;
	}

	function contours(key, time, strength, r, g, b) {
		const CT_W = state.bgW;
		const CT_H = state.bgH;
		const CT_LINES = Math.floor((13 * CT_H) / 180 + 0.5);
		const s = surface("contours:" + key, CT_W, CT_H);
		if (!s) {
			return null;
		}
		const buf = s.buf;
		buf.fill(0);
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 120 : 100) * strength;
		const cols = contourCols(CT_W);
		const et = edgeTables();
		const NC = centers.length;
		// Each cloud's gaussian factors into a column part (time only) and a line part (per line),
		// so cloud(u, v0) = sum_c ey[c] * gx[c][x] with one Math.exp per column per cloud per frame.
		const k8 = 8 * state.bgAspect * state.bgAspect;
		const gx = [];
		for (let c = 0; c < NC; c++) {
			const row = scratch("ct" + c, CT_W);
			const cxc = centers[c].x;
			for (let x = 0; x < CT_W; x++) {
				const dx = cols.u[x] - cxc;
				row[x] = Math.exp(-dx * dx * k8);
			}
			gx.push(row);
		}
		const ey = scratch("cy", NC);
		const g0 = gx[0];
		const g1 = gx[1];
		const g2 = gx[2];
		const g3 = gx[3];
		for (let line = 1; line <= CT_LINES; line++) {
			const v0 = (line - 0.5) / CT_LINES;
			for (let c = 0; c < NC; c++) {
				const dy = v0 - centers[c].y;
				ey[c] = Math.exp(-dy * dy * 8) * centers[c].k;
			}
			const e0 = ey[0];
			const e1 = ey[1];
			const e2 = ey[2];
			const e3 = ey[3];
			const evLine = et.ev[clamp((v0 * EDGE_N) | 0, 0, EDGE_N - 1)] * maxA;
			const B1 = time * 0.5 + line * 0.7;
			const B2 = -time * 0.3 + line;
			const sB1 = Math.sin(B1);
			const cB1 = Math.cos(B1);
			const sB2 = Math.sin(B2);
			const cB2 = Math.cos(B2);
			const rowBase = v0 * CT_H;
			for (let x = 0; x < CT_W; x++) {
				let lift = e0 * g0[x] + e1 * g1[x] + e2 * g2[x] + e3 * g3[x];
				if (lift > 1) {
					lift = 1;
				}
				const a = (0.25 + 0.75 * lift) * cols.eu[x] * evLine;
				if (a < 1) {
					continue;
				}
				const wob = 0.035 * (cols.s1[x] * cB1 + cols.c1[x] * sB1) + 0.012 * (cols.s2[x] * cB2 + cols.c2[x] * sB2);
				const y = rowBase + (wob - lift * 0.09) * CT_H;
				const yi = Math.floor(y);
				const f = y - yi;
				if (yi >= 0 && yi < CT_H) {
					const a0 = a * (1 - f);
					if (a0 >= 1) {
						const at = (yi * CT_W + x) * 4;
						const na = a0 > 255 ? 255 : Math.floor(a0);
						if (na > buf[at + 3]) {
							buf[at] = r;
							buf[at + 1] = g;
							buf[at + 2] = b;
							buf[at + 3] = na;
						}
					}
				}
				const y1 = yi + 1;
				if (y1 >= 0 && y1 < CT_H) {
					const a1 = a * f;
					if (a1 >= 1) {
						const at = (y1 * CT_W + x) * 4;
						const na = a1 > 255 ? 255 : Math.floor(a1);
						if (na > buf[at + 3]) {
							buf[at] = r;
							buf[at + 1] = g;
							buf[at + 2] = b;
							buf[at + 3] = na;
						}
					}
				}
			}
		}
		images.UpdateRgba(s.id, buf, CT_W, CT_H);
		return s.id;
	}

	// Writes ink at (x, y), keeping the stronger of the old and new alpha.
	function plot(buf, w, h, base, x, y, a) {
		if (!(a >= 1) || x < 0 || x >= w || y < 0 || y >= h) {
			return;
		}
		if (state.depth) {
			const f = fades(w, h);
			a *= f.u[x] * f.v[y];
			if (a < 1) {
				return;
			}
		}
		const at = (y * w + x) * 4;
		if (a > buf[at + 3]) {
			writeu32(buf, at, base + Math.floor(Math.min(255, a)) * 16777216);
		}
	}

	// Halftone: a print dot screen whose dots swell where the clouds pass.
	const HT_STEP = 8;
	// From the middle of a dot to the middle of each pixel up to 3 away.
	const HT_FAR = new Float64Array(49);
	for (let i = 0; i < 49; i++) {
		HT_FAR[i] = Math.hypot((i % 7) - 2.5, Math.floor(i / 7) - 2.5);
	}
	function halftone(key, time, strength, r, g, b) {
		const HT_W = state.bgW;
		const HT_H = state.bgH;
		const s = surface("halftone:" + key, HT_W, HT_H);
		if (!s) {
			return null;
		}
		const buf = s.buf;
		buf.fill(0);
		const maxA = (theme.IsDark() ? 80 : 70) * strength;
		const centers = cloudCenters(time);
		const across = axis(HT_W, HT_STEP / 2, HT_STEP);
		const down = axis(HT_H, HT_STEP / 2, HT_STEP);
		const { gx, gy } = cloudGrid(centers, across, down);
		const [g0, g1, g2, g3] = gx;
		const c0 = centers[0].k;
		const c1 = centers[1].k;
		const c2 = centers[2].k;
		const c3 = centers[3].k;
		const soft = state.depth ? fades(HT_W, HT_H) : null;
		for (let j = 0; j < down.n; j++) {
			const cy = HT_STEP / 2 + j * HT_STEP;
			const y0 = gy[0][j];
			const y1 = gy[1][j];
			const y2 = gy[2][j];
			const y3 = gy[3][j];
			for (let i = 0; i < across.n; i++) {
				let n = (g0[i] + y0) | 0;
				let w = (n < EXP_N ? EXP[n] : 0) * c0;
				n = (g1[i] + y1) | 0;
				w += (n < EXP_N ? EXP[n] : 0) * c1;
				n = (g2[i] + y2) | 0;
				w += (n < EXP_N ? EXP[n] : 0) * c2;
				n = (g3[i] + y3) | 0;
				w += (n < EXP_N ? EXP[n] : 0) * c3;
				const rad = (0.3 + (w > 1 ? 1 : w) * 2.6) * (across.eu[i] * down.ev[j]);
				if (rad <= 0.3) {
					continue;
				}
				// The centre is a whole number and the radius never reaches 3, so the distances are always
				// the same few. Dots never touch: each pixel is written once.
				const cx = HT_STEP / 2 + i * HT_STEP;
				const far = Math.ceil(rad);
				for (let oy = -far; oy <= far; oy++) {
					const y = cy + oy;
					if (y < 0 || y >= HT_H) {
						continue;
					}
					const fy = soft ? soft.v[y] : 1;
					for (let ox = -far; ox <= far; ox++) {
						const x = cx + ox;
						const cover = rad + 0.5 - HT_FAR[(oy + 3) * 7 + ox + 3];
						if (cover <= 0 || x < 0 || x >= HT_W) {
							continue;
						}
						const a = (cover > 1 ? 1 : cover) * maxA;
						const faded = soft ? a * (soft.u[x] * fy) : a;
						if (faded >= 1) {
							const at = (y * HT_W + x) * 4;
							buf[at] = r;
							buf[at + 1] = g;
							buf[at + 2] = b;
							buf[at + 3] = faded > 255 ? 255 : faded | 0;
						}
					}
				}
			}
		}
		images.UpdateRgba(s.id, buf, HT_W, HT_H);
		return s.id;
	}

	// Dither: the clouds through a 4x4 Bayer matrix in chunky 1-bit pixels, risograph style.
	const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
	const DT_CELL = 3;
	function dither(key, time, strength, r, g, b) {
		const DT_COLS = Math.floor(state.bgW / DT_CELL);
		const DT_ROWS = Math.floor(state.bgH / DT_CELL);
		const w = DT_COLS * DT_CELL;
		const h = DT_ROWS * DT_CELL;
		const s = surface("dither:" + key, w, h);
		if (!s) {
			return null;
		}
		const buf = s.buf;
		buf.fill(0);
		const alpha = Math.floor(clamp((theme.IsDark() ? 60 : 50) * strength, 0, 255));
		const centers = cloudCenters(time);
		const across = axis(DT_COLS, 0.5, 1);
		const down = axis(DT_ROWS, 0.5, 1);
		const { gx, gy } = cloudGrid(centers, across, down);
		const [g0, g1, g2, g3] = gx;
		const c0 = centers[0].k;
		const c1 = centers[1].k;
		const c2 = centers[2].k;
		const c3 = centers[3].k;
		for (let cy = 0; cy < DT_ROWS; cy++) {
			const y0 = gy[0][cy];
			const y1 = gy[1][cy];
			const y2 = gy[2][cy];
			const y3 = gy[3][cy];
			const bayer = (cy % 4) * 4;
			for (let cx = 0; cx < DT_COLS; cx++) {
				let n = (g0[cx] + y0) | 0;
				let lift = (n < EXP_N ? EXP[n] : 0) * c0;
				n = (g1[cx] + y1) | 0;
				lift += (n < EXP_N ? EXP[n] : 0) * c1;
				n = (g2[cx] + y2) | 0;
				lift += (n < EXP_N ? EXP[n] : 0) * c2;
				n = (g3[cx] + y3) | 0;
				lift += (n < EXP_N ? EXP[n] : 0) * c3;
				if ((lift > 1 ? 1 : lift) * (across.eu[cx] * down.ev[cy]) * 0.9 <= (BAYER[bayer + (cx % 4)] + 0.5) / 16) {
					continue;
				}
				for (let y = 0; y < DT_CELL; y++) {
					let at = ((cy * DT_CELL + y) * w + cx * DT_CELL) * 4;
					for (let x = 0; x < DT_CELL; x++, at += 4) {
						buf[at] = r;
						buf[at + 1] = g;
						buf[at + 2] = b;
						buf[at + 3] = alpha;
					}
				}
			}
		}
		images.UpdateRgba(s.id, buf, w, h);
		return s.id;
	}

	const RP_FINE = 32;
	// Ripple: wavefronts from three drifting sources that cross and interfere, like rain on ink.
	function ripple(key, time, strength, r, g, b) {
		// Each source draws its own thin rings that fade with distance; where they overlap the
		// stronger ring wins, so crossings read as clean moiré instead of blotches.
		const RP_W = Math.floor(state.bgW / 2);
		const RP_H = Math.floor(state.bgH / 2);
		const s = surface("ripple:" + key, RP_W, RP_H);
		if (!s) {
			return null;
		}
		const buf = inked(s, r, g, b);
		const centers = cloudCenters(time * 0.6);
		const maxA = (theme.IsDark() ? 110 : 90) * strength;
		const phase = time * 2.4;
		const k = (Math.PI * 2) / 13; // one ring every 13 canvas pixels
		const reach = RP_H * 0.55;
		// How strong a ring is depends only on the distance to its source: a table of it per source, 16
		// steps a pixel, whose sines come from turning the one before.
		const steps = Math.floor(reach * RP_FINE) + 2;
		const cosStep = Math.cos(k / RP_FINE);
		const sinStep = Math.sin(k / RP_FINE);
		const src = [];
		for (let i = 0; i < 3; i++) {
			const rings = scratch("ring" + i, steps);
			const p = phase + (i + 1) * 2.1;
			let sn = Math.sin(-p);
			let cs = Math.cos(p);
			for (let j = 0; j < steps; j++) {
				const fade = Math.max(1 - j / RP_FINE / reach, 0);
				rings[j] = clamp((sn - 0.82) / 0.18, 0, 1) * fade * fade;
				const next = sn * cosStep + cs * sinStep;
				cs = cs * cosStep - sn * sinStep;
				sn = next;
			}
			src.push({ x: centers[i].x * RP_W, y: centers[i].y * RP_H, rings: rings });
		}
		const across = axis(RP_W, 0.5, 1);
		const down = axis(RP_H, 0.5, 1);
		const best = scratch("best", RP_W);
		let at = 3;
		for (let y = 0; y < RP_H; y++) {
			best.fill(0);
			for (let i = 0; i < 3; i++) {
				const c = src[i];
				const dy = y - c.y;
				const span = reach * reach - dy * dy;
				if (span <= 0) {
					continue;
				}
				const half = Math.sqrt(span);
				const rings = c.rings;
				const to = Math.min(RP_W - 1, Math.floor(c.x + half));
				for (let x = Math.max(0, Math.ceil(c.x - half)); x <= to; x++) {
					const dx = x - c.x;
					const d = Math.sqrt(dx * dx + dy * dy) * RP_FINE;
					const j = d | 0;
					const ring = rings[j] + (rings[j + 1] - rings[j]) * (d - j);
					if (ring > best[x]) {
						best[x] = ring;
					}
				}
			}
			const e = down.ev[y] * maxA;
			for (let x = 0; x < RP_W; x++, at += 4) {
				buf[at] = (best[x] * across.eu[x] * e) | 0;
			}
		}
		images.UpdateRgba(s.id, buf, RP_W, RP_H);
		return s.id;
	}

	// Constellation: slow points joined by hairlines when they drift close; brighter in the clouds.
	const CN_LINK = 78;
	function constellation(key, time, strength, r, g, b, still) {
		const CN_W = state.bgW;
		const CN_H = state.bgH;
		const CN_N = Math.floor((56 * CN_H) / 180);
		const s = surface("constellation:" + key, CN_W, CN_H);
		if (!s) {
			return null;
		}
		state.constellation = state.constellation || {};
		let st = state.constellation[key];
		if (st && st.n !== CN_N) {
			st = undefined;
		}
		if (!st) {
			let seed = 4242;
			const rnd = () => {
				seed = fmod(seed * 16807, 2147483647);
				return seed / 2147483647;
			};
			st = { x: [], y: [], vx: [], vy: [], n: CN_N, last: osClock() };
			for (let i = 1; i <= CN_N; i++) {
				st.x[i] = rnd() * CN_W;
				st.y[i] = rnd() * CN_H;
				const ang = rnd() * Math.PI * 2;
				st.vx[i] = Math.cos(ang) * 6;
				st.vy[i] = Math.sin(ang) * 3.5;
			}
			state.constellation[key] = st;
		}
		const clock = osClock();
		const dt = still ? 0 : clamp(clock - st.last, 0, 0.1) * (state.busyNow ? 2 : 1);
		st.last = clock;
		const buf = s.buf;
		buf.fill(0);
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 200 : 170) * strength;
		const base = r + g * 256 + b * 65536;
		const xs = st.x;
		const ys = st.y;
		const glow = [];
		for (let i = 1; i <= CN_N; i++) {
			xs[i] = fmod(xs[i] + st.vx[i] * dt, CN_W);
			ys[i] = fmod(ys[i] + st.vy[i] * dt, CN_H);
			const u = xs[i] / CN_W;
			const v = ys[i] / CN_H;
			glow[i] = (0.3 + 0.7 * cloud(centers, u, v)) * edge(u, v);
		}
		for (let i = 1; i <= CN_N - 1; i++) {
			for (let j = i + 1; j <= CN_N; j++) {
				const dx = xs[j] - xs[i];
				const dy = ys[j] - ys[i];
				const d = Math.sqrt(dx * dx + dy * dy);
				if (d < CN_LINK) {
					const a = (1 - d / CN_LINK) * Math.min(glow[i], glow[j]) * maxA * 0.45;
					if (a >= 1) {
						const steps = Math.ceil(d);
						for (let k = 0; k <= steps; k++) {
							const f = k / steps;
							plot(buf, CN_W, CN_H, base, Math.floor(xs[i] + dx * f), Math.floor(ys[i] + dy * f), a);
						}
					}
				}
			}
		}
		for (let i = 1; i <= CN_N; i++) {
			const x = Math.floor(xs[i]);
			const y = Math.floor(ys[i]);
			const a = glow[i] * maxA;
			plot(buf, CN_W, CN_H, base, x, y, a);
			plot(buf, CN_W, CN_H, base, x + 1, y, a);
			plot(buf, CN_W, CN_H, base, x, y + 1, a);
			plot(buf, CN_W, CN_H, base, x + 1, y + 1, a);
		}
		images.UpdateRgba(s.id, buf, CN_W, CN_H);
		return s.id;
	}

	// Seeded random numbers kept per effect, so a layer looks the same each time it opens.
	function seeded(seed) {
		let s = seed;
		return () => {
			s = fmod(s * 16807, 2147483647);
			return s / 2147483647;
		};
	}

	// Ink rain: thin streaks fall at their own pace, a bright head and a fading tail, heavier
	// where the clouds pass.
	function rain(key, time, strength, r, g, b) {
		const W = state.bgW;
		const H = state.bgH;
		const s = surface("rain:" + key, W, H);
		if (!s) {
			return null;
		}
		state.rain = state.rain || {};
		const count = Math.floor((110 * W) / 560);
		let drops = state.rain[key];
		if (!drops || drops.length !== count) {
			const rnd = seeded(777);
			drops = [];
			for (let i = 1; i <= count; i++) {
				drops.push({ x: Math.floor(rnd() * W), speed: 30 + rnd() * 55, len: 10 + rnd() * 26, phase: rnd() * 400 });
			}
			state.rain[key] = drops;
		}
		const buf = s.buf;
		buf.fill(0);
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 150 : 125) * strength;
		const base = r + g * 256 + b * 65536;
		for (const d of drops) {
			const span = H + d.len;
			const head = fmod(time * d.speed + d.phase, span) - d.len * 0.2;
			const u = (d.x + 0.5) / W;
			const weight = 0.25 + 0.75 * cloud(centers, u, clamp(head / H, 0, 1));
			for (let k = 0; k <= Math.floor(d.len); k++) {
				const y = Math.floor(head - k);
				if (y >= 0 && y < H) {
					const fade = Math.pow(1 - k / d.len, 1.6);
					plot(buf, W, H, base, d.x, y, fade * weight * edge(u, y / H) * maxA);
				}
			}
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	// Lattice: a fine even grid of points that the clouds pull and bend, like cloth over weights.
	function lattice(key, time, strength, r, g, b) {
		const W = state.bgW;
		const H = state.bgH;
		const s = surface("lattice:" + key, W, H);
		if (!s) {
			return null;
		}
		const buf = s.buf;
		buf.fill(0);
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 170 : 150) * strength;
		const base = r + g * 256 + b * 65536;
		const step = 10;
		for (let gy = step / 2; gy <= H; gy += step) {
			for (let gx = step / 2; gx <= W; gx += step) {
				let x = gx;
				let y = gy;
				let pull = 0;
				for (const c of centers) {
					const cx = c.x * W;
					const cy = c.y * H;
					const dx = cx - gx;
					const dy = cy - gy;
					const w = Math.exp(-(dx * dx + dy * dy) / (H * H * 0.08)) * c.k;
					x += dx * w * 0.35;
					y += dy * w * 0.35;
					pull += w;
				}
				const u = gx / W;
				const v = gy / H;
				const a = (0.3 + 0.7 * clamp(pull, 0, 1)) * edge(u, v) * maxA;
				// Bilinear splat: the point lands between pixels, so it glides instead of hopping.
				const ix = Math.floor(x);
				const iy = Math.floor(y);
				const fx = x - ix;
				const fy = y - iy;
				plot(buf, W, H, base, ix, iy, a * (1 - fx) * (1 - fy));
				plot(buf, W, H, base, ix + 1, iy, a * fx * (1 - fy));
				plot(buf, W, H, base, ix, iy + 1, a * (1 - fx) * fy);
				plot(buf, W, H, base, ix + 1, iy + 1, a * fx * fy);
			}
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	// Scan: faint CRT hairlines with a soft bright band that sweeps down, brighter in the clouds.
	function scanlines(key, time, strength, r, g, b) {
		const W = Math.floor(state.bgW / 2);
		const H = Math.floor(state.bgH / 2);
		const s = surface("scan:" + key, W, H);
		if (!s) {
			return null;
		}
		const buf = s.buf;
		buf.fill(0);
		const maxA = (theme.IsDark() ? 110 : 95) * strength;
		const band = (fmod(time * 0.18, 1.3) - 0.15) * H;
		const centers = cloudCenters(time);
		const across = axis(W, 0.5, 1);
		const down = axis(H, 0.5, 1);
		const { gx, gy } = cloudGrid(centers, across, down);
		const [g0, g1, g2, g3] = gx;
		const c0 = centers[0].k;
		const c1 = centers[1].k;
		const c2 = centers[2].k;
		const c3 = centers[3].k;
		const soft = state.depth ? fades(W, H) : null;
		for (let y = 0; y <= H - 1; y += 3) {
			const y0 = gy[0][y];
			const y1 = gy[1][y];
			const y2 = gy[2][y];
			const y3 = gy[3][y];
			const glow = 0.8 * Math.exp(-Math.pow((y - band) / (H * 0.09), 2));
			let at = y * W * 4;
			for (let x = 0; x < W; x++, at += 4) {
				let n = (g0[x] + y0) | 0;
				let w = (n < EXP_N ? EXP[n] : 0) * c0;
				n = (g1[x] + y1) | 0;
				w += (n < EXP_N ? EXP[n] : 0) * c1;
				n = (g2[x] + y2) | 0;
				w += (n < EXP_N ? EXP[n] : 0) * c2;
				n = (g3[x] + y3) | 0;
				w += (n < EXP_N ? EXP[n] : 0) * c3;
				const a = (0.18 + 0.4 * (w > 1 ? 1 : w) + glow) * (across.eu[x] * down.ev[y]) * maxA;
				const faded = soft ? a * (soft.u[x] * soft.v[y]) : a;
				if (faded >= 1) {
					buf[at] = r;
					buf[at + 1] = g;
					buf[at + 2] = b;
					buf[at + 3] = faded > 255 ? 255 : faded | 0;
				}
			}
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	// Orbits: nested hairline ellipses around a drifting centre, each with a dot riding it;
	// inner dots run faster, like a quiet orrery.
	function orbits(key, time, strength, r, g, b) {
		const W = state.bgW;
		const H = state.bgH;
		const s = surface("orbits:" + key, W, H);
		if (!s) {
			return null;
		}
		const buf = s.buf;
		buf.fill(0);
		const maxA = (theme.IsDark() ? 120 : 100) * strength;
		const base = r + g * 256 + b * 65536;
		const cx = W * (0.5 + 0.06 * Math.sin(time * 0.13));
		const cy = H * (0.5 + 0.08 * Math.cos(time * 0.11));
		const squash = Math.min((((0.42 * 560) / W) * H) / 180, 0.9);
		for (let i = 1; i <= 7; i++) {
			const rx = W * 0.07 * i;
			const ry = rx * squash;
			const tilt = 0.12 * Math.sin(time * 0.05 + i);
			const ct = Math.cos(tilt);
			const st = Math.sin(tilt);
			const steps = Math.floor(2 * Math.PI * rx);
			for (let k = 0; k <= steps; k++) {
				const ang = (k / steps) * Math.PI * 2;
				const ex = Math.cos(ang) * rx;
				const ey = Math.sin(ang) * ry;
				const x = cx + ex * ct - ey * st;
				const y = cy + ex * st + ey * ct;
				plot(buf, W, H, base, Math.floor(x), Math.floor(y), 0.32 * edge(x / W, y / H) * maxA);
			}
			const ang = (time * 1.6) / i + i * 1.7;
			const ex = Math.cos(ang) * rx;
			const ey = Math.sin(ang) * ry;
			const x = cx + ex * ct - ey * st;
			const y = cy + ex * st + ey * ct;
			const a = 2.2 * edge(x / W, y / H) * maxA;
			for (let dy = -1; dy <= 1; dy++) {
				for (let dx = -1; dx <= 1; dx++) {
					plot(buf, W, H, base, Math.floor(x) + dx, Math.floor(y) + dy, a * (dx === 0 && dy === 0 ? 1 : 0.45));
				}
			}
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	// Trails: a few hundred dots on the swarm's curl flow that leave fading ink trails, like
	// long-exposure photos of fireflies.
	function trails(key, time, strength, r, g, b, still) {
		const W = state.bgW;
		const H = state.bgH;
		const s = surface("trails:" + key, W, H);
		if (!s) {
			return null;
		}
		state.trails = state.trails || {};
		const count = Math.floor((420 * H) / 180);
		let tr = state.trails[key];
		if (!tr || tr.n !== count) {
			const rnd = seeded(31337);
			tr = { x: [], y: [], n: count, last: osClock(), rnd: rnd };
			for (let i = 1; i <= count; i++) {
				tr.x[i] = rnd() * W;
				tr.y[i] = rnd() * H;
			}
			s.buf.fill(0);
			state.trails[key] = tr;
		}
		const clock = osClock();
		const dt = still ? 0 : clamp(clock - tr.last, 0, 0.1);
		tr.last = clock;
		const buf = s.buf;
		const base = r + g * 256 + b * 65536;
		// Fade what is there: alpha drops by about two thirds a second.
		const keep = Math.exp(-dt * 1.1);
		if (dt > 0) {
			// A pixel without alpha has no colour either, so its alpha says whether there is a trail.
			for (let at = 3; at < W * H * 4; at += 4) {
				const old = buf[at];
				if (old !== 0) {
					const a = Math.floor(old * keep);
					writeu32(buf, at - 3, a > 0 ? base + a * 16777216 : 0);
				}
			}
		}
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 200 : 170) * strength;
		const speed = 9 * (state.busyNow ? 2 : 1);
		const t1 = time * 0.35;
		const t2 = time * 0.27;
		const t3 = time * 0.19;
		const rnd = tr.rnd;
		for (let i = 1; i <= count; i++) {
			const x = tr.x[i];
			const y = tr.y[i];
			const px = x / H;
			const py = y / H;
			const a1 = 3.1 * px + t1;
			const b1 = 2.3 * py - t2;
			const a2 = 1.7 * (px + py) + t3;
			const a3 = 4.3 * py + 1.3 * px - t1;
			const dpx = 3.1 * Math.cos(a1) * Math.cos(b1) + 1.36 * Math.cos(a2) - 0.65 * Math.sin(a3);
			const dpy = -2.3 * Math.sin(a1) * Math.sin(b1) + 1.36 * Math.cos(a2) - 2.15 * Math.sin(a3);
			let nx = x + dpy * speed * dt;
			let ny = y - dpx * speed * dt;
			if (nx < 0 || nx >= W || ny < 0 || ny >= H || rnd() < dt / 10) {
				nx = rnd() * W;
				ny = rnd() * H;
			}
			tr.x[i] = nx;
			tr.y[i] = ny;
			const u = nx / W;
			const v = ny / H;
			plot(buf, W, H, base, Math.floor(nx), Math.floor(ny), (0.3 + 0.7 * cloud(centers, u, v)) * edge(u, v) * maxA);
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	// ── Constellation family ────────────────────────────────────────────────────────────────

	function line(buf, W, H, base, x0, y0, x1, y1, a) {
		const dx = x1 - x0;
		const dy = y1 - y0;
		const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
		for (let k = 0; k <= steps; k++) {
			const f = k / steps;
			plot(buf, W, H, base, Math.floor(x0 + dx * f), Math.floor(y0 + dy * f), a);
		}
	}

	function dot(buf, W, H, base, x, y, a) {
		const ix = Math.floor(x);
		const iy = Math.floor(y);
		plot(buf, W, H, base, ix, iy, a);
		plot(buf, W, H, base, ix + 1, iy, a);
		plot(buf, W, H, base, ix, iy + 1, a);
		plot(buf, W, H, base, ix + 1, iy + 1, a);
	}

	// Synapses: the constellation, with sparks of light running along some of its links.
	function synapse(key, time, strength, r, g, b, still) {
		const W = state.bgW;
		const H = state.bgH;
		const s = surface("synapse:" + key, W, H);
		if (!s) {
			return null;
		}
		state.synapse = state.synapse || {};
		const n = Math.floor((48 * H) / 180);
		let st = state.synapse[key];
		if (!st || st.n !== n) {
			const rnd = seeded(9001);
			st = { x: [], y: [], vx: [], vy: [], n: n, last: osClock() };
			for (let i = 1; i <= n; i++) {
				st.x[i] = rnd() * W;
				st.y[i] = rnd() * H;
				const ang = rnd() * Math.PI * 2;
				st.vx[i] = Math.cos(ang) * 5;
				st.vy[i] = Math.sin(ang) * 3;
			}
			state.synapse[key] = st;
		}
		const clock = osClock();
		const dt = still ? 0 : clamp(clock - st.last, 0, 0.1);
		st.last = clock;
		const buf = s.buf;
		buf.fill(0);
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 200 : 170) * strength;
		const base = r + g * 256 + b * 65536;
		const glow = [];
		for (let i = 1; i <= n; i++) {
			st.x[i] = fmod(st.x[i] + st.vx[i] * dt, W);
			st.y[i] = fmod(st.y[i] + st.vy[i] * dt, H);
			const u = st.x[i] / W;
			const v = st.y[i] / H;
			glow[i] = (0.3 + 0.7 * cloud(centers, u, v)) * edge(u, v);
		}
		const link = 92;
		const pulseSpeed = state.busyNow ? 0.9 : 0.35;
		for (let i = 1; i <= n - 1; i++) {
			for (let j = i + 1; j <= n; j++) {
				const dx = st.x[j] - st.x[i];
				const dy = st.y[j] - st.y[i];
				const d = Math.sqrt(dx * dx + dy * dy);
				if (d < link) {
					const near = 1 - d / link;
					const a = near * Math.min(glow[i], glow[j]) * maxA;
					line(buf, W, H, base, st.x[i], st.y[i], st.x[j], st.y[j], a * 0.4);
					// About a third of the links carry a spark, each on its own clock.
					const h = fmod(i * 928371 + j * 123457, 997) / 997;
					if (h < 0.34) {
						let f = fmod(time * pulseSpeed + h * 7, 1);
						if (fmod(Math.floor(time * pulseSpeed + h * 7), 2) === 1) {
							f = 1 - f;
						}
						dot(buf, W, H, base, st.x[i] + dx * f, st.y[i] + dy * f, near * maxA * 1.2);
					}
				}
			}
		}
		for (let i = 1; i <= n; i++) {
			dot(buf, W, H, base, st.x[i], st.y[i], glow[i] * maxA);
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	// Plexus: a jittered grid of points joined into triangles that slowly breathe, a wireframe
	// sheet that brightens where the clouds pass.
	function plexus(key, time, strength, r, g, b) {
		const W = state.bgW;
		const H = state.bgH;
		const s = surface("plexus:" + key, W, H);
		if (!s) {
			return null;
		}
		const buf = s.buf;
		buf.fill(0);
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 150 : 125) * strength;
		const base = r + g * 256 + b * 65536;
		const cell = 46;
		const cols = Math.ceil(W / cell) + 1;
		const rows = Math.ceil(H / cell) + 1;
		const rnd = seeded(2024);
		const px = [];
		const py = [];
		const pw = [];
		for (let row = 0; row <= rows; row++) {
			for (let col = 0; col <= cols; col++) {
				const ph1 = rnd() * 6.28;
				const ph2 = rnd() * 6.28;
				const jx = (rnd() - 0.5) * cell * 0.7;
				const jy = (rnd() - 0.5) * cell * 0.7;
				const id = row * (cols + 1) + col;
				const x = col * cell + jx + Math.sin(time * 0.5 + ph1) * cell * 0.22;
				const y = row * cell + jy + Math.cos(time * 0.43 + ph2) * cell * 0.22;
				px[id] = x;
				py[id] = y;
				const u = clamp(x / W, 0, 1);
				const v = clamp(y / H, 0, 1);
				pw[id] = (0.2 + 0.8 * cloud(centers, u, v)) * edge(u, v);
			}
		}
		function link(a, c) {
			const w = Math.min(pw[a], pw[c]);
			if (w > 0.02) {
				line(buf, W, H, base, px[a], py[a], px[c], py[c], w * maxA * 0.5);
			}
		}
		for (let row = 0; row <= rows; row++) {
			for (let col = 0; col <= cols; col++) {
				const id = row * (cols + 1) + col;
				if (col < cols) {
					link(id, id + 1);
				}
				if (row < rows) {
					link(id, id + cols + 1);
					if (col < cols) {
						link(id, id + cols + 2);
					}
				}
				dot(buf, W, H, base, px[id], py[id], pw[id] * maxA);
			}
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	// Wire globe: points spread evenly on a sphere, joined to their neighbours, turning slowly;
	// the far side fades so it reads as depth.
	function globe(key, time, strength, r, g, b) {
		const W = state.bgW;
		const H = state.bgH;
		const s = surface("globe:" + key, W, H);
		if (!s) {
			return null;
		}
		if (!state.globePts) {
			const n = 150;
			const pts = [];
			const golden = Math.PI * (3 - Math.sqrt(5));
			for (let i = 0; i <= n - 1; i++) {
				const y = 1 - ((i + 0.5) / n) * 2;
				const rad = Math.sqrt(1 - y * y);
				const th = golden * i;
				pts.push([Math.cos(th) * rad, y, Math.sin(th) * rad]);
			}
			const links = [];
			for (let i = 0; i < n - 1; i++) {
				for (let j = i + 1; j < n; j++) {
					const a = pts[i];
					const c = pts[j];
					const dx = a[0] - c[0];
					const dy = a[1] - c[1];
					const dz = a[2] - c[2];
					if (dx * dx + dy * dy + dz * dz < 0.075) {
						links.push([i, j]);
					}
				}
			}
			state.globePts = { pts: pts, pairs: links };
		}
		const buf = s.buf;
		buf.fill(0);
		const maxA = (theme.IsDark() ? 190 : 160) * strength;
		const base = r + g * 256 + b * 65536;
		const R = H * 0.4;
		const cx = W * 0.5;
		const cy = H * 0.5;
		const spin = time * (state.busyNow ? 0.5 : 0.22);
		const cs = Math.cos(spin);
		const sn = Math.sin(spin);
		const tilt = 0.38;
		const ct = Math.cos(tilt);
		const stl = Math.sin(tilt);
		const sx = [];
		const sy = [];
		const depth = [];
		for (const [i, p] of state.globePts.pts.entries()) {
			const x = p[0] * cs + p[2] * sn;
			let z = -p[0] * sn + p[2] * cs;
			const y = p[1] * ct - z * stl;
			z = p[1] * stl + z * ct;
			sx[i] = cx + x * R;
			sy[i] = cy + y * R;
			depth[i] = 0.18 + (0.82 * (z + 1)) / 2;
		}
		for (const pr of state.globePts.pairs) {
			const i = pr[0];
			const j = pr[1];
			line(buf, W, H, base, sx[i], sy[i], sx[j], sy[j], Math.min(depth[i], depth[j]) * maxA * 0.42);
		}
		for (let i = 0; i < sx.length; i++) {
			dot(buf, W, H, base, sx[i], sy[i], depth[i] * maxA);
		}
		images.UpdateRgba(s.id, buf, W, H);
		return s.id;
	}

	// The field runs on a clock of its own that adds up small steps: when a session starts working it
	// speeds up little by little instead of jumping to another place.
	function flow(busy, still) {
		const at = osClock();
		const f = state.flow || (state.flow = { time: at * 0.6, speed: 0.6, last: at });
		const dt = clamp(at - f.last, 0, 0.1);
		f.last = at;
		f.speed += ((busy ? 1.5 : 0.6) - f.speed) * Math.min(dt * 1.5, 1);
		f.time += dt * f.speed;
		return still ? 3 : f.time;
	}

	function background(key, kind, p, busy, still, tall, over) {
		// Canvas shaped like the block it fills, so dots stay round: wide beside the number, taller under it.
		state.bgW = 560;
		state.bgH = tall ? 400 : 180;
		state.bgAspect = (state.bgW / state.bgH) * 0.77;
		// The ink clouds are a light, not a drawing: Pond paints them.
		if (kind === "none" || (over && kind === "aurora")) {
			return null;
		}
		const clock = osClock();
		const time = flow(busy, still);
		const fade = over ? over.fade : 1;
		const strength = (((busy && !still ? 0.85 + 0.15 * Math.sin(clock * 3) : 0.8) * p.motionIntensity) / 100) * fade;
		const [r, g, b] = over ? over.key : pickColor(p.motionColor, p.motionHex);
		if (kind === "swarm") {
			return swarm(key, time, strength, r, g, b, still);
		} else if (kind === "contours") {
			return contours(key, time, strength, r, g, b);
		} else if (kind === "halftone") {
			return halftone(key, time, strength, r, g, b);
		} else if (kind === "dither") {
			return dither(key, time, strength, r, g, b);
		} else if (kind === "ripple") {
			return ripple(key, time, strength, r, g, b);
		} else if (kind === "constellation") {
			return constellation(key, time, strength, r, g, b, still);
		} else if (kind === "rain") {
			return rain(key, time, strength, r, g, b);
		} else if (kind === "lattice") {
			return lattice(key, time, strength, r, g, b);
		} else if (kind === "scan") {
			return scanlines(key, time, strength, r, g, b);
		} else if (kind === "orbits") {
			return orbits(key, time, strength, r, g, b);
		} else if (kind === "trails") {
			return trails(key, time, strength, r, g, b, still);
		} else if (kind === "synapse") {
			return synapse(key, time, strength, r, g, b, still);
		} else if (kind === "plexus") {
			return plexus(key, time, strength, r, g, b);
		} else if (kind === "globe") {
			return globe(key, time, strength, r, g, b);
		}
		return aurora(key, time, strength, r, g, b);
	}

	// ── Widgets ─────────────────────────────────────────────────────────────────────────────

	function caption(text) {
		return ui.text(text, {
			size: 11,
			mono: true,
			color: "text-weak",
			noWrap: true,
			truncate: true,
			maxW: CELL_W,
		});
	}

	function renderWidgets(s, screen, p, nowMs, still, view, stamp) {
		const [hour, minute] = localParts(nowMs, s.offset);
		const kit = {
			s: s,
			N: N,
			now: nowMs,
			hour: hour,
			minute: minute,
			clock: osClock(),
			reduced: still,
			ink: INK,
			t: t,
			i18n: i18n,
			compact: compact,
			money: money,
			delta: delta,
			duration: duration,
			limits: limitsFor(nowMs),
			label: label,
			iconLabel: iconLabel,
			caption: caption,
			key: "",
			cellW: CELL_W,
			card: card,
		};
		kit.ago = (at) => {
			return ago(nowMs, at);
		};
		kit.big = (text, size) => {
			return ui.text(text, {
				size: size ?? 40,
				weight: "regular",
				mono: true,
				tabular: true,
				color: INK,
				opacity: 0.7,
				noWrap: true,
				lineHeight: (size ?? 40) + 6,
			});
		};
		kit.dial = (spec, value, sub, icon, title, cap, dim) => {
			return dialBlock(kit.key, spec, value, sub, icon, title, cap, dim);
		};
		kit.statusDot = (busy, size) => {
			return statusDot(p, busy, size ?? 6, false, still);
		};
		const out = [];
		const defs = screenWidgets(p, screen);
		for (let i = 0; i < defs.length; i++) {
			const def = defs[i];
			kit.key = screen + ":" + i + ":" + def.id;
			kit.widget = def;
			const context = { s: s, now: nowMs, hour: hour, minute: minute, still: still };
			const version = [stamp, needsVersion(def.needs, context), held("dial:" + kit.key)].join("|");
			const node = memo(view, "sg-card:" + kit.key, version, () => {
				try {
					return def.render(kit);
				} catch (e) {
					console.log("[signal] widget " + def.id + ": " + String(e));
					return label("! " + def.id, { color: "text-weak" });
				}
			});
			if (node) {
				out.push(node);
			}
		}
		return out;
	}

	// "One row" on New session keeps the cards that fit beside or under the number in a single
	// row and drops the rest, so a short window never cuts a second row.
	function firstRow(p, screen, list, flank, cols) {
		if (screen !== "draft" || p.draftRows !== "one") {
			return list;
		}
		return list.slice(0, flank ? 2 : cols);
	}

	function screenWidgets(p, screen) {
		const out = [];
		for (let i = 1; i <= Prefs.SLOTS[screen]; i++) {
			const def = Widgets.byId[p[screen + "W" + i]];
			if (def) {
				if (def.id === "limits" || def.id === "hourly") {
					state.limitsWanted = now();
				}
				out.push(def);
			}
		}
		return out;
	}

	// ── Hero ────────────────────────────────────────────────────────────────────────────────
	// A faded OpenMono number with facts, 14-day bars and the session square, over a living
	// background, with the screen's widgets beside it (flank) or under it (stack).

	// The hero's centre at two sizes: label, number, facts, 14-day bars and the session
	// square. `mini` uses the same structure at roughly half the type, so a change here shows
	// up in both the screen and its map.
	const HERO_CENTER = {
		factSize: 11,
		factGap: 5,
		sepGap: 8,
		spacer: 8,
		statusGap: 7,
		statusTop: 8,
		dot: 7,
		minW: 280,
		colGap: 4,
		label: { tracking: 0.32 },
		number: { size: 44, lineHeight: 50 },
	};

	const MINI_CENTER = {
		factSize: 9,
		factGap: 4,
		sepGap: 6,
		spacer: 4,
		statusGap: 6,
		statusTop: 4,
		dot: 5,
		minW: 220,
		colGap: 2,
		label: { size: 9, tracking: 0.3 },
		number: { size: 25, lineHeight: 28 },
	};

	const CENTER_NEEDS = ["today", "cur", "streak", "days"];

	function centerBlock(p, s, screen, sizes, still, view, stamp, nowMs) {
		const choice = screen === "home" ? p.homeCenter : p.draftCenter;
		if (choice === "none") {
			return null;
		}
		if (choice === "limits") {
			state.limitsWanted = nowMs;
		}
		const [hour, minute] = localParts(nowMs, s.offset);
		const needs = choice === "limits" ? CENTER_NEEDS.concat("@limits") : choice === "clock" ? CENTER_NEEDS.concat("@minute") : CENTER_NEEDS;
		const version = [stamp, needsVersion(needs, { s: s, now: nowMs, hour: hour, minute: minute, still: still })].join("|");
		const busy = s.busy > 0;
		return ui.col({ minW: sizes.minW, align: "center", justify: "center", gap: sizes.colGap }, [
			memo(view, "sg-center:" + screen + ":" + sizes.dot, version, () => centerFacts(p, s, choice, sizes, nowMs)),
			ui.row({ gap: sizes.statusGap, align: "center", pt: sizes.statusTop }, [
				statusDot(p, busy, sizes.dot, true, still),
				ui.text(busy ? t("signal.thinking", { count: s.busy }) : t("signal.quiet"), {
					size: sizes.factSize,
					mono: true,
					color: busy ? "text-base" : "text-muted",
					noWrap: true,
				}),
			]),
		]);
	}

	// The part of the centre that holds still: label, number, facts and bars.
	function centerFacts(p, s, choice, sizes, nowMs) {
		const centerNow = centerValue(choice, s, nowMs);
		const facts = [];
		function fact(value, name) {
			if (facts.length > 0 && p.separators) {
				facts.push(ui.text("/", { size: sizes.factSize, mono: true, color: "text-faint", noWrap: true }));
			}
			const parts = [ui.text(value, { size: sizes.factSize, weight: "medium", mono: true, tabular: true, color: INK, opacity: 0.75, noWrap: true })];
			if (name !== "") {
				parts.push(ui.text(name, { size: sizes.factSize, mono: true, color: "text-muted", noWrap: true }));
			}
			facts.push(ui.row({ gap: sizes.factGap, align: "center" }, parts));
		}
		const week = centerNow.span === "week";
		const span = week ? s.cur : s.today;
		if (centerNow.hides !== "sessions") {
			fact(String(span.count), t("signal.factSessions"));
		}
		if (s.streak > 0 && centerNow.hides !== "streak") {
			// One translated phrase, so each language puts the count and "streak" in its own order.
			fact(t("signal.streakFact", { count: s.streak }), "");
		}
		if (span.cost > 0 && centerNow.hides !== "cost") {
			fact(money(span.cost), t(week ? "signal.factSpent" : "signal.factCost"));
		}
		const parts = [
			label(centerNow.label, sizes.label),
			ui.text(
				centerNow.text,
				Object.assign({ weight: "regular", mono: true, tabular: true, color: INK, opacity: 0.62, noWrap: true }, sizes.number),
			),
		];
		if (facts.length > 0) {
			parts.push(ui.row({ gap: p.separators ? sizes.sepGap : sizes.sepGap * 2, align: "center", justify: "center" }, facts));
		}
		parts.push(ui.box({ h: sizes.spacer }));
		parts.push(miniBars(s));
		return ui.col({ align: "center", justify: "center", gap: sizes.colGap }, parts);
	}

	// One background that fails is taken out, not tried again on every frame. A change of settings gives
	// it another chance.
	function attempt(name, stamp, draw) {
		if (state.broken[name] === stamp) {
			return null;
		}
		try {
			return draw();
		} catch (e) {
			state.broken[name] = stamp;
			console.warn("signal: the background " + name + " stopped: " + String((e && e.message) || e));
			return null;
		}
	}

	// The moving part of a screen, drawn into its surfaces. Called when the block is built and, between
	// builds, by paint() on every frame: the surfaces on screen change in place.
	function paintScene(sc) {
		const over = sc.preview ? null : handedOver();
		state.depth = sc.depth;
		state.glass = sc.glass;
		state.intensity = sc.intensity;
		const last = sc.painted;
		// Standing still, the same picture is not drawn twice.
		const still = sc.still ? [sc.id, sc.stamp, over ? over.fade + over.card + over.key.join(",") : ""].join("|") : "";
		if (still !== "" && last && last.still === still && last.keys.every((key) => held(key) !== "-")) {
			return last;
		}
		const wash =
			sc.glass && !over ? attempt("theme " + sc.p.theme, sc.stamp, () => ownLight(sc.p, sc.screen, sc.still, sc.aspect, sc.tall, sc.busy)) : null;
		const field = attempt("field " + sc.kind, sc.stamp, () => background(sc.screen, sc.kind, sc.p, sc.busy, sc.still, sc.tall, over));
		const drawn = [wash, field].filter((id) => id !== null);
		sc.painted = {
			id: sc.id,
			still: still,
			at: osClock(),
			wash: wash,
			field: field,
			keys: still === "" ? [] : Object.keys(state.surf || {}).filter((key) => drawn.includes(state.surf[key].id)),
			shows: shows(wash, field, over),
		};
		return sc.painted;
	}
	// What the block around the surfaces was built for.
	function shows(wash, field, over) {
		return [wash, field, over ? over.card : ""].join("|");
	}
	// The scenes on screen now. The settings may lie over Home, so the preview is not always the only one.
	function scenesUp() {
		const t0 = now();
		return state.disposed ? [] : Object.values(state.scenes).filter((sc) => t0 - sc.at < ON_SCREEN_MS);
	}
	// True when a block has to be built again: it shows other surfaces, or other cards.
	function paint() {
		let stale = false;
		for (const sc of scenesUp()) {
			stale = paintScene(sc).shows !== sc.built || stale;
		}
		return stale;
	}
	// A render takes the picture the animation has just painted. It paints only what nobody has yet.
	function sceneNow(sc, over) {
		sc.id = [sc.screen, sc.kind, sc.p.theme, sc.tall].join("|");
		const before = state.scenes[sc.screen];
		const last = before ? before.painted : null;
		sc.painted = last;
		state.scenes[sc.screen] = sc;
		const drawn = last && !sc.still && last.id === sc.id && last.still === "" && osClock() - last.at < 0.1 ? last : paintScene(sc);
		sc.built = shows(drawn.wash, drawn.field, over);
		return drawn;
	}
	function dress(p, over) {
		state.over = over;
		state.depth = p.depth === true;
		state.glass = hasGlass(p) ? glass() : null;
		state.intensity = clamp((tonumber(p.motionIntensity) ?? 100) / 100, 0, 2);
	}

	function hero(s, screen, p, view, nowMs) {
		const still = p.respectReducedMotion === true && view != null && view.reducedMotion === true;
		const busy = s.busy > 0;
		const over = handedOver();
		dress(p, over);
		const own = [prefsStamp(p), look()].join("|");
		const stamp = [own, still, over ? over.card : ""].join("|");
		const centerCol = centerBlock(p, s, screen, HERO_CENTER, still, view, stamp, nowMs);
		let ws = renderWidgets(s, screen, p, nowMs, still, view, stamp);
		// Flank only on New session: the Home block is ~686 px and two cards beside the number
		// need ~808, so they wrapped. Home always stacks.
		const narrow = narrowWindow();
		const layout = screen === "home" || narrow ? "stack" : p.draftLayout;
		// Balanced rows of equal cells, in the screen's column count (3 on Home, 4 on New session,
		// 2 in a narrow window).
		function grid(list) {
			const cols = narrow ? 2 : screen === "home" ? 3 : 4;
			// New session rows never wrap: a wrapped row piled its cards one per line. A row wider
			// than the window scrolls sideways instead (Home keeps wrapping inside its fixed block).
			const rows = balancedChunks(list, cols).map((row) =>
				ui.row({ align: "start", justify: "center", gap: state.depth ? PLATE_GAP : CELL_GAP, wrap: screen === "home" }, row),
			);
			return ui.col({ w: "full", align: "center", gap: state.depth ? PLATE_GAP : ROW_GAP }, rows);
		}

		const flank = layout === "flank" && ws.length >= 2 && centerCol !== null;
		ws = firstRow(p, screen, ws, flank, narrow ? 2 : 4);
		const stack = [];
		if (flank) {
			// Mirrored: one card each side of the number; any others in a balanced row beneath. The
			// row does not wrap (a wrapped flank stacked its cards one per line).
			stack.push(ui.row({ align: "center", justify: "center", gap: 32 }, [ws[0], centerCol, ws[1]]));
			const rest = ws.slice(2);
			if (rest.length > 0) {
				stack.push(grid(rest));
			}
		} else {
			if (centerCol) {
				stack.push(centerCol);
			}
			if (ws.length > 0) {
				stack.push(grid(ws));
			}
		}
		const inner =
			screen === "home"
				? ui.col({ w: "full", align: "center", gap: 18, py: 12 }, stack)
				: ui.box({ w: "full", scrollX: true }, [ui.col({ w: "full", align: "center", gap: 18, py: 12 }, stack)]);

		const body = [];
		const kind = screen === "home" ? p.homeMotion : p.draftMotion;
		const tall = !(flank && ws.length === 2);
		const cells = narrow ? 2 : screen === "home" ? 3 : 4;
		const rows = flank ? 1 + Math.ceil((ws.length - 2) / cells) : Math.ceil(ws.length / cells);
		describeLight(p, kind, busy, still, lightArea(screen, rows, flank), own);
		const drawn = sceneNow(
			{
				screen: screen,
				kind: kind,
				p: p,
				busy: busy,
				still: still,
				tall: tall,
				aspect: (560 / (tall ? 400 : 180)) * 0.77,
				depth: state.depth,
				glass: state.glass,
				intensity: state.intensity,
				stamp: own,
				at: nowMs,
			},
			over,
		);
		if (drawn.wash) {
			const id = drawn.wash;
			{
				body.push(ui.image({ image: id, w: "full", h: "full", fit: "fill", pin: { left: 0, top: 0, right: 0, bottom: 0 } }));
			}
			const craft = p.theme === "stars" ? ship(still) : null;
			if (craft) {
				body.push(craft);
			}
		}
		const bg = drawn.field;
		if (bg) {
			body.push(
				ui.image({
					image: bg,
					w: "full",
					h: "full",
					fit: "fill",
					pin: { left: 0, top: 0, right: 0, bottom: 0 },
				}),
			);
		}
		body.push(inner);
		const parts = [];
		if (p.separators) {
			parts.push(rule());
		}
		parts.push(ui.box({ w: "full" }, body));
		if (p.separators) {
			parts.push(rule());
		}
		return ui.col({ key: "sg-hero-" + screen, w: "full", gap: 0 }, parts);
	}

	function scanNow() {
		const nowMs = now();
		const offset = tonumber(system.UtcOffset(nowMs)) ?? 0;
		const s = scan(nowMs, offset);
		state.busyNow = s.busy > 0;
		state.busyCount = s.busy;
		if (s.busy > 0) {
			state.lastBusyAt = nowMs;
		}
		return [s, nowMs];
	}

	// ── Home ────────────────────────────────────────────────────────────────────────────────

	function homeBody(p, view, s, nowMs) {
		const [hour, minute] = localParts(nowMs, s.offset);
		const still = p.respectReducedMotion === true && view != null && view.reducedMotion === true;

		const status = ui.row({ gap: 6, align: "center" }, [
			statusDot(p, s.busy > 0, 6, true, still),
			s.busy > 0 ? label(t("signal.running", { count: s.busy }), { color: "text-base" }) : label(t("signal.idle")),
		]);

		const title = p.titleText !== "" || p.userName !== "" ? greeting(p, hour) : "SIGNAL";
		const children = [
			ui.row({ w: "full", gap: 10, align: "center" }, [
				ui.box({ w: 8, h: 8, fill: INK }),
				label(title, { color: INK, size: 11, weight: "bold" }),
				ui.spacer({ grow: 1 }),
				status,
				label(dateTime(nowMs, hour, minute, i18n.Locale().id)),
			]),
			hero(s, "home", p, view, nowMs),
		];
		if (s.latest && s.latest.title !== "") {
			if (p.separators) {
				children.push(rule());
			}
			const version = [prefsStamp(p), look(), marksOf(["latest"]), minutesAgo(nowMs, s.latest.updated)].join("|");
			children.push(
				memo(view, "sg-latest", version, () =>
					ui.row({ w: "full", align: "center", gap: 10 }, [
						ui.icon("speech-bubble", { size: 12, color: "text-muted" }),
						label(t("signal.last")),
						ui.text(s.latest.title, {
							size: 11,
							mono: true,
							color: "text-weak",
							noWrap: true,
							truncate: true,
							shrink: true,
							minW: 0,
						}),
						ui.spacer({ grow: 1 }),
						label(ago(nowMs, s.latest.updated), { weight: "regular" }),
					]),
				),
			);
		}
		return ui.col({ w: "full", gap: 20, px: 18, py: 10 }, children);
	}

	function homeSignal(p, _opts, view) {
		tick.Version();
		changed.Version();
		const [s, nowMs] = scanNow();
		state.lastHome = nowMs;
		return homeBody(p, view, s, nowMs);
	}

	// ── New session ─────────────────────────────────────────────────────────────────────────

	function newSession(p, view) {
		changed.Version();
		tick.Version();
		const [s, nowMs] = scanNow();
		state.lastDraft = nowMs;
		// A tall block in the flow pushed the composer down and off a short window. Pinned, the
		// block leaves the flow: the composer keeps the place it has without Signal and the block
		// hangs below it. Any height left in the flow also pushes the composer down, so none is.
		return ui.box({ w: "full", h: 0 }, [
			ui.box({ pin: { left: 0, right: 0, top: 18 }, px: 6 }, [hero(s, "draft", p, view, nowMs)]),
		]);
	}

	// ── Settings preview ────────────────────────────────────────────────────────────────────
	// A miniature map of the screen, not a second copy of it. Rendering the block itself made
	// the cards wrap inside the narrower settings page into an arrangement the app never shows
	// (two cards, a lonesome third, two more) and it took over the whole page. This keeps the
	// screen's real geometry — three columns on Home, four on New session, the flank beside the
	// number there — in flexible columns that hold at any window width, with the plates, the
	// rules and the living field following their own settings.

	const MINI_GAP = 8;
	// The real card is CELL_W plus the card padding (14 each side) = 216 on Home; the draft
	// block is wider and lays four, so its plates are proportionally smaller.
	const MINI_CELL = 216;
	const MINI_CELL_DRAFT = 150;
	const MINI_TILE_H = 26;

	// One plate per widget. Home grows its plates to share the frame (its real block keeps three
	// columns at every window size); New session fixes their width so the row wraps exactly where
	// the real flank row does.
	function miniTile(def, width, grow) {
		const glassed = state.glass;
		const props = {
			w: grow ? 0 : width,
			maxW: width,
			h: MINI_TILE_H,
			align: "center",
			justify: "center",
		};
		if (grow) {
			props.grow = 1;
			props.shrink = true;
		}
		if (state.depth) {
			props.radius = 6;
			props.fill = glassed ? glassed.fill : "bg-base";
			props.opacity = glassed ? 1 : 0.86;
			props.border = glassed ? glassed.edge : "border-weak";
			props.shadow = "raised";
		}
		return ui.box(props, [
			ui.row({ w: "full", gap: 5, align: "center", justify: "center" }, [
				ui.icon(def.icon, { size: 10, color: "text-muted" }),
				ui.text(t(def.title), {
					size: 9,
					mono: true,
					color: "text-weak",
					noWrap: true,
					truncate: true,
					shrink: true,
					minW: 0,
				}),
			]),
		]);
	}

	function miniGrid(defs, cols, width, grow) {
		const rows = balancedChunks(defs, cols).map((chunk) =>
			ui.row(
				{ w: "full", align: "center", justify: "center", gap: MINI_GAP, wrap: !grow },
				chunk.map((def) => miniTile(def, width, grow)),
			),
		);
		return ui.col({ w: "full", align: "center", gap: MINI_GAP }, rows);
	}

	function miniBody(p, s, nowMs, screen, still, view, stamp) {
		const busy = s.busy > 0;
		const [hour, minute] = localParts(nowMs, s.offset);
		const title = p.titleText !== "" || p.userName !== "" ? greeting(p, hour) : "SIGNAL";
		const header = ui.row({ w: "full", gap: 8, align: "center" }, [
			ui.box({ w: 6, h: 6, fill: INK }),
			label(title, { color: INK, size: 9, weight: "bold", tracking: 0.14 }),
			ui.spacer({ grow: 1 }),
			ui.row({ gap: 5, align: "center" }, [
				statusDot(p, busy, 5, true, still),
				label(busy ? t("signal.running", { count: s.busy }) : t("signal.idle"), { size: 9 }),
			]),
			label(dateTime(nowMs, hour, minute, i18n.Locale().id), { size: 9 }),
		]);
		const center = centerBlock(p, s, screen, MINI_CENTER, still, view, stamp, nowMs);
		const layout = screen === "home" ? "stack" : p.draftLayout;
		const cols = screen === "home" ? 3 : 4;
		const all = screenWidgets(p, screen);
		const defs = firstRow(p, screen, all, layout === "flank" && all.length >= 2 && center !== null, cols);
		const tileW = screen === "home" ? MINI_CELL : MINI_CELL_DRAFT;
		// Home scales its grid; the New session block is wider than this frame, so its plates keep
		// their width and wrap (at 820 the real flank row wraps too).
		const grow = screen === "home";
		const stack = [];
		if (layout === "flank" && defs.length >= 2 && center !== null) {
			stack.push(
				ui.row({ w: "full", align: "center", justify: "center", gap: 14, wrap: !grow }, [
					miniTile(defs[0], tileW, grow),
					center,
					miniTile(defs[1], tileW, grow),
				]),
			);
			if (defs.length > 2) {
				stack.push(miniGrid(defs.slice(2), cols, tileW, grow));
			}
		} else {
			if (center) {
				stack.push(center);
			}
			if (defs.length > 0) {
				stack.push(miniGrid(defs, cols, tileW, grow));
			}
		}
		const parts = [header];
		if (p.separators) {
			parts.push(rule());
		}
		parts.push(ui.col({ w: "full", align: "center", gap: 10 }, stack));
		if (p.separators) {
			parts.push(rule());
		}
		return ui.col({ w: "full", align: "center", gap: 12 }, parts);
	}

	function preview(p, view, screen) {
		tick.Version();
		changed.Version();
		const [s, nowMs] = scanNow();
		state.lastPreview = nowMs;
		const still = p.respectReducedMotion === true && view != null && view.reducedMotion === true;
		dress(p, null);
		const own = [prefsStamp(p), look()].join("|");
		const live = screen === "home" ? p.home : p.newSession;
		const kids = [];
		if (!live) {
			delete state.scenes.preview;
			kids.push(ui.box({ w: "full", py: 24, align: "center", justify: "center" }, [label(t("preview.off"))]));
		} else {
			const kind = screen === "home" ? p.homeMotion : p.draftMotion;
			const drawn = sceneNow(
				{
					screen: "preview",
					preview: true,
					kind: kind,
					p: p,
					busy: s.busy > 0,
					still: still,
					tall: false,
					aspect: 2.2,
					depth: state.depth,
					glass: state.glass,
					intensity: state.intensity,
					stamp: own,
					at: nowMs,
				},
				null,
			);
			for (const id of [drawn.wash, drawn.field]) {
				if (id) {
					kids.push(ui.image({ image: id, w: "full", h: "full", fit: "fill", pin: { left: 0, top: 0, right: 0, bottom: 0 } }));
				}
			}
			kids.push(miniBody(p, s, nowMs, screen, still, view, own + "|" + still));
		}
		const frame = env.backdrop ? env.backdrop.frame() : null;
		state.previewFramed = frame !== null;
		if (frame !== null) {
			kids.push(ui.box({ w: 3, fill: ui.hex(frame[0]), pin: { left: 0, top: 0, bottom: 0 } }));
			kids.push(ui.box({ w: 3, fill: ui.hex(frame[1]), pin: { right: 0, top: 0, bottom: 0 } }));
			// A shade off the page's colour, so nothing in the preview reads as bare page.
			return ui.box({ w: "full", fill: ui.hex("#0F1116"), clip: true, px: 16, py: 14 }, kids);
		}
		return ui.box({ w: "full", radius: 12, border: "border-weak", fill: "bg-base", clip: true, px: 16, py: 14 }, kids);
	}

	function reset() {
		if (state.surf) {
			for (const s of Object.values(state.surf)) {
				images.Release(s.id);
			}
		}
		if (state.ship) {
			images.Release(state.ship);
		}
		state.ship = null;
		state.surf = null;
		state.scenes = {};
		state.swarm = null;
		state.sky = null;
		state.constellation = null;
		state.rain = null;
		state.trails = null;
		state.synapse = null;
		state.jump = null;
		state.cache = null;
		state.disposed = true;
	}

	return {
		home: homeSignal,
		newSession: newSession,
		reset: reset,
		preview: preview,
		paint: paint,
		housekeep: housekeep,
		scanDue: scanDue,
		sessionChanged: sessionChanged,
		themeChanged: () => {
			state.themes += 1;
		},
		// The block itself moves: a session is working, or its square still fades.
		wantsFrames: () => scenesUp().some((sc) => state.busyNow === true || now() - (state.lastBusyAt ?? 0) < sc.p.fadeSeconds * 1000),
		// Something is drawn behind it.
		animates: () => scenesUp().some((sc) => sc.painted !== null && (sc.painted.wash !== null || sc.painted.field !== null)),
		previewVisible: () => {
			return now() - state.lastPreview < 1500;
		},
		homeVisible: () => {
			return now() - state.lastHome < 1500;
		},
		draftVisible: () => {
			return now() - state.lastDraft < 1500;
		},
	};
}

M.new = newSignal;
M.routeShowsSignal = routeShowsSignal;
M.parseHourly = parseHourlyHistory;
M.serializeHourly = serializeHourlyHistory;

module.exports = M;
