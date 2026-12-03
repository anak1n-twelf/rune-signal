// "Signal": the Home block and the New session screen in the OpenCode voice. Official 1.15
// only (home.main and new-session.composer.after, ui.* nodes and Images.CreateSurface).
//
// Monochrome, e-ink style: one ink, OpenMono and the app's icons. Both screens share a hero:
// a faded number over a living background (ink aurora, a swarm of fine dots or contour lines)
// with up to six widgets on Home and four on New session from widgets.js. The session square is the only colour: it glows
// while sessions think and fades to grey when they stop.
//
// Port notes: Luau `buffer` pixels are a Uint8Array here (RGBA bytes, the little-endian layout
// buffer.writeu32 produced). Lua's `%` is floored, so `fmod` stands in wherever an operand can be
// negative or fractional. `s.days` stays 1-based (index 0 unused) so the day arithmetic is unchanged.

const ui = require("@opencode/ui");
const Widgets = require("./widgets");
const Prefs = require("./prefs");

const M = {};

const DAY = 86400000;
const N = 84; // 12 weeks of days kept for the grid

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

function pad2(n) {
	return String(n).padStart(2, "0");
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

	const state = { cache: null, fieldId: null, fieldBuf: null, lastDraft: 0, lastHome: 0 };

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

	const server = env.server;
	const LEDGER_DAYS = 14;
	state.ledger = new Map();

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

	async function fetchDay(from, to) {
		const path = `/api/experimental/session/stats?from=${Math.trunc(from)}&to=${Math.trunc(to)}&tools=none`;
		let res;
		try {
			res = await server.RequestAsync("GET", path);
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
		return { tokens: tokens, cost: cost };
	}

	function dayStart(nowMs) {
		const offset = tonumber(system.UtcOffset(nowMs)) ?? 0;
		return Math.floor((nowMs + offset * 1000) / DAY) * DAY - offset * 1000;
	}

	async function refreshLedger() {
		if (state.ledgerBusy) {
			return;
		}
		state.ledgerBusy = true;
		try {
			const nowMs = now();
			const today = dayStart(nowMs);
			for (let i = 0; i <= LEDGER_DAYS - 1; i++) {
				if (state.disposed) {
					break;
				}
				const from = today - i * DAY;
				if (i === 0 || !state.ledger.has(from)) {
					const entry = await fetchDay(from, i === 0 ? nowMs : from + DAY);
					if (entry) {
						state.ledger.set(from, entry);
					} else if (i === 0) {
						break; // endpoint missing or server down: try again next round
					}
				}
			}
		} finally {
			state.ledgerBusy = false;
		}
		state.cache = null;
		changed.Fire();
	}

	if (server) {
		task.spawn(async () => {
			let lastAt = -Infinity;
			let lastBusy = 0;
			while (!state.disposed) {
				const t0 = now();
				const shown = t0 - state.lastHome < 1500 || t0 - state.lastDraft < 1500 || t0 - (state.lastPreview ?? 0) < 1500;
				const busy = state.busyCount ?? 0;
				if (t0 - lastAt > (shown ? 15000 : 120000) || busy < lastBusy) {
					lastAt = t0;
					await refreshLedger();
				}
				lastBusy = busy;
				await task.wait(1);
			}
		});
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

	// One scan of root sessions, cached for a second.
	function scan(nowMs, offset) {
		const cache = state.cache;
		if (cache && nowMs >= cache.at && nowMs - cache.at < 1000) {
			return cache;
		}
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
		const recent = [];
		for (const session of listOf(sessions.List({ server: "*" }))) {
			if (session.parentId === undefined || session.parentId === null) {
				const updated = tonumber(session.updated) ?? 0;
				if (session.busy === true) {
					busy += 1;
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
				recent.push({
					id: String(session.id),
					serverId: session.serverId,
					title: str(session.title),
					directory: str(session.directory),
					updated: updated,
					busy: session.busy === true,
					context: ctxTokens,
					status: status,
					usageProvider: luaOr(session.usageProviderId, session.providerId),
					usageModel: luaOr(session.usageModelId, session.modelId),
					provider: session.providerId,
					modelId: session.modelId,
				});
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
			const entry = state.ledger.get(days[i].at);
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
		recent.sort((a, b) => {
			if (a.busy !== b.busy) {
				return a.busy ? -1 : 1;
			}
			return b.updated - a.updated;
		});
		if (recent.length > 12) {
			recent.length = 12;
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
		state.cache = {
			recent: recent,
			statuses: statuses,
			todayMarks: todayMarks,
			projects: projectList,
			weekdays: weekdays,
			context: context,
			at: nowMs,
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

	function greeting(p, hour) {
		if (p.titleText !== "") {
			return p.titleText;
		}
		if (p.userName !== "") {
			return t("greeting." + timeOfDay(hour)) + ", " + p.userName;
		}
		return i18n.Date(now(), "monthDay");
	}

	function ago(nowMs, at) {
		const mins = Math.max(0, Math.floor((nowMs - at) / 60000));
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
		s = { id: id, w: w, h: h, buf: new Uint8Array(w * h * 4), sig: "" };
		state.surf[key] = s;
		return s;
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
		const parts = [`${ir},${ig},${ib}`, spec.kind];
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
					spans.push({ from: acc + gap / 2, to: acc + v - gap / 2, a: Math.max(70, 255 - i0 * 55) });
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
	const BODY_H = 112;
	const CELL_GAP = 28;
	const ROW_GAP = 30;
	// Depth: each card sits on a soft raised plate above the living field.
	const PLATE_PX = 14;
	const PLATE_PY = 16;
	const PLATE_GAP = 14;
	const PLATE_RADIUS = 14;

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
		const content = ui.col({ w: CELL_W, gap: 12, align: "center" }, [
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
			ui.row({ w: "full", h: 14, justify: "center" }, foot),
		]);
		if (!state.depth) {
			return content;
		}
		const lift = { pin: { left: 0, top: 0, right: 0, bottom: 0 }, radius: PLATE_RADIUS };
		// Dark themes lift the plate a step above the page; light ones stay paper white.
		if (theme.IsDark()) {
			lift.fill = "surface-hover";
		}
		return ui.box({ w: CELL_W + PLATE_PX * 2 }, [
			ui.box({
				pin: { left: 0, top: 0, right: 0, bottom: 0 },
				radius: PLATE_RADIUS,
				fill: "bg-base",
				opacity: 0.86,
				border: "border-weak",
				shadow: "floating",
			}),
			ui.box(lift),
			ui.box({ px: PLATE_PX, py: PLATE_PY }, [content]),
		]);
	}

	function dialBlock(key, spec, value, sub, icon, title, caption) {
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
					opacity: 0.8,
					noWrap: true,
				}),
				ui.text(sub, { size: 9, mono: true, color: "text-muted", noWrap: true }),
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
		const aspect = ((state.bgW || 560) / (state.bgH || 180)) * 0.77;
		for (const c of centers) {
			const dx = (u - c.x) * aspect;
			const dy = v - c.y;
			w += Math.exp(-(dx * dx + dy * dy) * 8) * c.k;
		}
		return clamp(w, 0, 1);
	}

	// Depth: the field melts away toward the block's edges, so it reads as far behind the cards.
	function depthFade(u, v) {
		if (!state.depth) {
			return 1;
		}
		const fu = clamp(Math.min(u, 1 - u) / 0.18, 0, 1);
		const fv = clamp(Math.min(v, 1 - v) / 0.24, 0, 1);
		return fu * fu * (3 - 2 * fu) * fv * fv * (3 - 2 * fv);
	}

	function edge(u, v) {
		return Math.pow(Math.sin(u * Math.PI), 0.8) * Math.pow(Math.sin(clamp(v, 0, 1) * Math.PI), 1.4) * depthFade(u, v);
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
		const buf = s.buf;
		for (let y = 0; y <= AUR_H - 1; y++) {
			const v = (y + 0.5) / AUR_H;
			for (let x = 0; x <= AUR_W - 1; x++) {
				const u = (x + 0.5) / AUR_W;
				const a = clamp(cloud(centers, u, v) * edge(u, v) * maxA, 0, 255);
				writeu32(buf, (y * AUR_W + x) * 4, r + g * 256 + b * 65536 + Math.floor(a) * 16777216);
			}
		}
		images.UpdateRgba(s.id, buf, AUR_W, AUR_H);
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
		const base = r + g * 256 + b * 65536;
		function put(x, y, a) {
			if (y >= 0 && y < CT_H && a >= 1) {
				const at = (y * CT_W + x) * 4;
				const old = buf[at + 3];
				writeu32(buf, at, base + Math.floor(Math.min(255, Math.max(old, a))) * 16777216);
			}
		}
		for (let line = 1; line <= CT_LINES; line++) {
			const v0 = (line - 0.5) / CT_LINES;
			for (let x = 0; x <= CT_W - 1; x++) {
				const u = (x + 0.5) / CT_W;
				const lift = cloud(centers, u, v0);
				const v =
					v0 +
					Math.sin(u * 6.2 + time * 0.5 + line * 0.7) * 0.035 +
					Math.sin(u * 13.0 - time * 0.3 + line) * 0.012 -
					lift * 0.09;
				const y = v * CT_H;
				const yi = Math.floor(y);
				const f = y - yi;
				const a = (0.25 + 0.75 * lift) * edge(u, v0) * maxA;
				put(x, yi, a * (1 - f));
				put(x, yi + 1, a * f);
			}
		}
		images.UpdateRgba(s.id, buf, CT_W, CT_H);
		return s.id;
	}

	// Writes ink at (x, y), keeping the stronger of the old and new alpha.
	function plot(buf, w, h, base, x, y, a) {
		if (state.depth) {
			a *= depthFade((x + 0.5) / w, (y + 0.5) / h);
		}
		if (x >= 0 && x < w && y >= 0 && y < h && a >= 1) {
			const at = (y * w + x) * 4;
			const old = buf[at + 3];
			if (a > old) {
				writeu32(buf, at, base + Math.floor(Math.min(255, a)) * 16777216);
			}
		}
	}

	// Halftone: a print dot screen whose dots swell where the clouds pass.
	const HT_STEP = 8;
	function halftone(key, time, strength, r, g, b) {
		const HT_W = state.bgW;
		const HT_H = state.bgH;
		const s = surface("halftone:" + key, HT_W, HT_H);
		if (!s) {
			return null;
		}
		const buf = s.buf;
		buf.fill(0);
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 80 : 70) * strength;
		const base = r + g * 256 + b * 65536;
		for (let cy = HT_STEP / 2; cy <= HT_H; cy += HT_STEP) {
			const v = cy / HT_H;
			for (let cx = HT_STEP / 2; cx <= HT_W; cx += HT_STEP) {
				const u = cx / HT_W;
				const e = edge(u, v);
				const rad = (0.3 + cloud(centers, u, v) * 2.6) * e;
				if (rad > 0.3) {
					const x0 = Math.floor(cx - rad);
					const x1 = Math.ceil(cx + rad);
					const y0 = Math.floor(cy - rad);
					const y1 = Math.ceil(cy + rad);
					for (let y = y0; y <= y1; y++) {
						for (let x = x0; x <= x1; x++) {
							const dx = x + 0.5 - cx;
							const dy = y + 0.5 - cy;
							const cover = clamp(rad - Math.sqrt(dx * dx + dy * dy) + 0.5, 0, 1);
							plot(buf, HT_W, HT_H, base, x, y, cover * maxA);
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
		const centers = cloudCenters(time);
		const px = r + g * 256 + b * 65536 + Math.floor(clamp((theme.IsDark() ? 60 : 50) * strength, 0, 255)) * 16777216;
		for (let cy = 0; cy <= DT_ROWS - 1; cy++) {
			const v = (cy + 0.5) / DT_ROWS;
			for (let cx = 0; cx <= DT_COLS - 1; cx++) {
				const u = (cx + 0.5) / DT_COLS;
				const value = cloud(centers, u, v) * edge(u, v) * 0.9;
				if (value > (BAYER[(cy % 4) * 4 + (cx % 4)] + 0.5) / 16) {
					for (let y = cy * DT_CELL; y <= cy * DT_CELL + DT_CELL - 1; y++) {
						for (let x = cx * DT_CELL; x <= cx * DT_CELL + DT_CELL - 1; x++) {
							writeu32(buf, (y * w + x) * 4, px);
						}
					}
				}
			}
		}
		images.UpdateRgba(s.id, buf, w, h);
		return s.id;
	}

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
		const buf = s.buf;
		const centers = cloudCenters(time * 0.6);
		const maxA = (theme.IsDark() ? 110 : 90) * strength;
		const base = r + g * 256 + b * 65536;
		const phase = time * 2.4;
		const k = (Math.PI * 2) / 13; // one ring every 13 canvas pixels
		const reach = RP_H * 0.55;
		const src = [];
		for (let i = 1; i <= 3; i++) {
			src.push({ x: centers[i - 1].x * RP_W, y: centers[i - 1].y * RP_H, p: phase + i * 2.1 });
		}
		for (let y = 0; y <= RP_H - 1; y++) {
			const v = (y + 0.5) / RP_H;
			for (let x = 0; x <= RP_W - 1; x++) {
				const u = (x + 0.5) / RP_W;
				let best = 0;
				for (let i = 0; i < 3; i++) {
					const c = src[i];
					const dx = x - c.x;
					const dy = y - c.y;
					const d = Math.sqrt(dx * dx + dy * dy);
					if (d < reach) {
						const ring = clamp((Math.sin(d * k - c.p) - 0.82) / 0.18, 0, 1);
						const fade = 1 - d / reach;
						best = Math.max(best, ring * fade * fade);
					}
				}
				const a = best * edge(u, v) * maxA;
				writeu32(buf, (y * RP_W + x) * 4, base + Math.floor(a) * 16777216);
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
		state.stars = state.stars || {};
		let st = state.stars[key];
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
			state.stars[key] = st;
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
		const centers = cloudCenters(time);
		const maxA = (theme.IsDark() ? 110 : 95) * strength;
		const base = r + g * 256 + b * 65536;
		const band = (fmod(time * 0.18, 1.3) - 0.15) * H;
		for (let y = 0; y <= H - 1; y += 3) {
			const v = (y + 0.5) / H;
			const glow = Math.exp(-Math.pow((y - band) / (H * 0.09), 2));
			for (let x = 0; x <= W - 1; x++) {
				const u = (x + 0.5) / W;
				const a = (0.18 + 0.4 * cloud(centers, u, v) + 0.8 * glow) * edge(u, v) * maxA;
				plot(buf, W, H, base, x, y, a);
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
			for (let at = 0; at <= W * H * 4 - 4; at += 4) {
				if (buf[at] !== 0 || buf[at + 1] !== 0 || buf[at + 2] !== 0 || buf[at + 3] !== 0) {
					const a = Math.floor(buf[at + 3] * keep);
					writeu32(buf, at, a > 0 ? base + a * 16777216 : 0);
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

	function background(key, kind, p, busy, still, tall) {
		// Canvas shaped like the block it fills, so dots stay round: wide beside the number, taller under it.
		state.bgW = 560;
		state.bgH = tall ? 400 : 180;
		if (kind === "none") {
			return null;
		}
		const clock = osClock();
		const time = still ? 3 : clock * (busy ? 1.5 : 0.6);
		const strength = ((busy && !still ? 0.85 + 0.15 * Math.sin(clock * 3) : 0.8) * p.motionIntensity) / 100;
		const [r, g, b] = pickColor(p.motionColor, p.motionHex);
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

	function renderWidgets(s, screen, p, nowMs, still) {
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
		kit.dial = (spec, value, sub, icon, title, cap) => {
			return dialBlock(kit.key, spec, value, sub, icon, title, cap);
		};
		kit.statusDot = (busy, size) => {
			return statusDot(p, busy, size ?? 6, false, still);
		};
		const out = [];
		for (let i = 1; i <= Prefs.SLOTS[screen]; i++) {
			const def = Widgets.byId[p[screen + "W" + i]];
			if (def) {
				kit.key = screen + ":" + i + ":" + def.id;
				let node;
				try {
					node = def.render(kit);
				} catch (e) {
					console.log("[signal] widget " + def.id + ": " + String(e));
					out.push(label("! " + def.id, { color: "text-weak" }));
					continue;
				}
				if (node) {
					out.push(node);
				}
			}
		}
		return out;
	}

	// ── Hero ────────────────────────────────────────────────────────────────────────────────
	// A faded OpenMono number with facts, 14-day bars and the session square, over a living
	// background, with the screen's widgets beside it (flank) or under it (stack).

	function hero(s, screen, p, view, nowMs) {
		const still = p.respectReducedMotion === true && view != null && view.reducedMotion === true;
		const busy = s.busy > 0;
		// The big number is a choice: tokens (falls back to sessions until the server answers),
		// sessions, spend, or nothing at all so the widgets carry the hero alone.
		let mode = screen === "home" ? p.homeCenter : p.draftCenter;
		if (mode === "tokens" && s.today.tokens <= 0) {
			mode = "sessions";
		}
		let bigText;
		let bigLabel;
		if (mode === "tokens") {
			bigText = compact(s.today.tokens);
			bigLabel = t("signal.tokensToday");
		} else if (mode === "cost") {
			bigText = money(s.today.cost);
			bigLabel = t("signal.costToday");
		} else {
			bigText = String(s.today.count);
			bigLabel = t("signal.sessionsTodayLower");
		}

		const facts = [];
		function fact(value, name) {
			if (facts.length > 0 && p.separators) {
				facts.push(ui.text("/", { size: 11, mono: true, color: "text-faint", noWrap: true }));
			}
			facts.push(
				ui.row({ gap: 5, align: "center" }, [
					ui.text(value, { size: 11, weight: "medium", mono: true, tabular: true, color: INK, opacity: 0.75, noWrap: true }),
					ui.text(name, { size: 11, mono: true, color: "text-muted", noWrap: true }),
				]),
			);
		}
		if (mode !== "sessions") {
			fact(String(s.today.count), t("signal.factSessions"));
		}
		if (s.streak > 0) {
			fact(String(s.streak) + "d", t("signal.factStreak"));
		}
		if (s.today.cost > 0 && mode !== "cost") {
			fact(money(s.today.cost), t("signal.factCost"));
		}

		const center = [
			label(bigLabel, { tracking: 0.32 }),
			ui.text(bigText, {
				size: 56,
				weight: "regular",
				mono: true,
				tabular: true,
				color: INK,
				opacity: 0.62,
				noWrap: true,
				lineHeight: 64,
			}),
		];
		if (facts.length > 0) {
			center.push(ui.row({ gap: p.separators ? 8 : 16, align: "center", justify: "center" }, facts));
		}
		center.push(ui.box({ h: 8 }));
		center.push(miniBars(s));
		center.push(
			ui.row({ gap: 7, align: "center", pt: 8 }, [
				statusDot(p, busy, 7, true, still),
				ui.text(busy ? t("signal.thinking", { count: s.busy }) : t("signal.quiet"), {
					size: 11,
					mono: true,
					color: busy ? "text-base" : "text-muted",
					noWrap: true,
				}),
			]),
		);
		const centerCol = mode === "none" ? null : ui.col({ minW: 280, align: "center", justify: "center", gap: 4 }, center);

		state.depth = p.depth === true;
		const ws = renderWidgets(s, screen, p, nowMs, still);
		const layout = screen === "home" ? p.homeLayout : p.draftLayout;
		// Balanced rows of equal cells: 4 -> 2+2, 5 -> 3+2, 6 -> 3+3, so columns line up.
		function grid(list) {
			const n = list.length;
			const cols = screen === "home" ? 3 : 4;
			const rowsN = Math.ceil(n / cols);
			let i = 0;
			const rows = [];
			for (let r = 1; r <= rowsN; r++) {
				const take = Math.ceil((n - i) / (rowsN - r + 1));
				const row = [];
				for (let c = 1; c <= take; c++) {
					row.push(list[i]);
					i += 1;
				}
				rows.push(ui.row({ align: "start", justify: "center", gap: state.depth ? PLATE_GAP : CELL_GAP, wrap: true }, row));
			}
			return ui.col({ w: "full", align: "center", gap: state.depth ? PLATE_GAP : ROW_GAP }, rows);
		}

		const flank = layout === "flank" && ws.length >= 2 && centerCol !== null;
		const stack = [];
		if (flank) {
			// Mirrored: one card each side of the number; any others in a balanced row beneath.
			stack.push(ui.row({ w: "full", align: "center", justify: "center", gap: 48, wrap: true }, [ws[0], centerCol, ws[1]]));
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
		const inner = ui.col({ w: "full", align: "center", gap: 34, py: 26 }, stack);

		const body = [];
		const kind = screen === "home" ? p.homeMotion : p.draftMotion;
		const tall = !(flank && ws.length === 2);
		const bg = background(screen, kind, p, busy, still, tall);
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
				label(i18n.Date(nowMs, "monthDay") + "  " + `${pad2(hour)}:${pad2(minute)}`),
			]),
			hero(s, "home", p, view, nowMs),
		];
		if (s.latest && s.latest.title !== "") {
			if (p.separators) {
				children.push(rule());
			}
			children.push(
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
		return ui.box({ w: "full", mt: 18, px: 6 }, [hero(s, "draft", p, view, nowMs)]);
	}

	// ── Settings preview ────────────────────────────────────────────────────────────────────
	// The same Home block or New session hero, live, inside a framed card at the top of the
	// settings page, so every change shows up without leaving settings.

	function preview(p, view, screen) {
		tick.Version();
		changed.Version();
		const [s, nowMs] = scanNow();
		state.lastPreview = nowMs;
		let content;
		if (screen === "home") {
			content = p.home ? homeBody(p, view, s, nowMs) : null;
		} else {
			content = p.newSession ? hero(s, "draft", p, view, nowMs) : null;
		}
		if (!content) {
			content = ui.box({ w: "full", py: 40, align: "center", justify: "center" }, [label(t("preview.off"))]);
		}
		return ui.box({ w: "full", radius: 12, border: "border-weak", fill: "bg-base", clip: true, py: 8, px: 8 }, [content]);
	}

	function reset() {
		if (state.surf) {
			for (const s of Object.values(state.surf)) {
				images.Release(s.id);
			}
		}
		state.surf = null;
		state.swarm = null;
		state.stars = null;
		state.rain = null;
		state.trails = null;
		state.synapse = null;
		state.cache = null;
		state.disposed = true;
	}

	return {
		home: homeSignal,
		newSession: newSession,
		reset: reset,
		preview: preview,
		previewVisible: () => {
			return now() - (state.lastPreview ?? 0) < 1500;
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

module.exports = M;
