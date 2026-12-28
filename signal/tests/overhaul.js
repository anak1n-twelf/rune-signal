// The plugin whole, on a small Rune with a clock moved by hand (support.js): node tests/overhaul.js
const assert = require("node:assert/strict");
const path = require("node:path");
const root = process.env.SIGNAL_ROOT ?? path.join(__dirname, "..");
const { host, session, DAY, START, clock } = require("./support.js");
const Prefs = require(path.join(root, "prefs.js"));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const open = (options) => host(root, options).start();
const field = (h) => [...h.surfaces.values()].filter((s) => s.w !== 176 && s.pixels);
const WIDGETS = require(path.join(root, "widgets.js"));
const six = (from) => Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => ["homeW" + n, WIDGETS.ids[from + n - 1] ?? "none"]));

test("every theme goes with every moving field (S1)", async () => {
	const h = open({ prefs: { theme: "ink", homeMotion: "constellation" } });
	await h.run(1);
	for (const motion of Prefs.MOTIONS) {
		for (const theme of Prefs.THEMES) {
			h.setPrefs({ theme, homeMotion: motion, draftMotion: motion });
			for (const kind of ["home", "draft", "settings"]) {
				h.route = kind === "settings" ? { kind, settingsPage: "signal" } : { kind };
				h.render();
			}
			h.route = { kind: "home" };
			await h.run(0.2);
		}
	}
	h.close();
	assert.deepEqual(h.warnings, []);
});

test("a background that fails stops alone and says so once (S2)", async () => {
	const h = open({ prefs: { homeMotion: "swarm" } });
	await h.run(1);
	h.breaks = (id) => { if (h.surfaces.get(id).w === 560) throw new Error("no canvas"); };
	const before = h.count.renders;
	await h.run(5);
	assert.equal(h.warnings.length, 1);
	assert.ok(h.count.renders - before >= 8, "the block goes on");
	h.breaks = null;
	h.setPrefs({ homeMotion: "contours" });
	const uploads = h.count.uploads;
	await h.run(1);
	h.close();
	assert.ok(h.count.uploads - uploads > 30, "another background moves");
});

test("a busy block draws again only what moves (S3)", async () => {
	const h = open({ prefs: {}, sessions: [session("a", { busy: true }), session("b")] });
	await h.run(3);
	const [dates, builds, renders] = [h.count.dates, h.views.home.builds, h.count.renders];
	await h.run(10);
	h.close();
	assert.ok(h.count.renders - renders > 200, "the square breathes: " + (h.count.renders - renders));
	assert.ok(h.count.dates - dates < 200, "dates asked: " + (h.count.dates - dates));
	assert.ok(h.views.home.builds - builds < 20, "cards built: " + (h.views.home.builds - builds));
});

test("no memo shows old data (S3)", async () => {
	for (let from = 0; from < WIDGETS.ids.length; from += 6) {
		const h = open({ check: true, prefs: Object.assign({ theme: "aurora", homeMotion: "none", draftMotion: "none", draftLayout: "stack" }, six(from), { draftW1: WIDGETS.ids[from], draftW2: WIDGETS.ids[from + 1] }), sessions: [session("a"), session("bb")] });
		const step = async (what, change) => {
			change();
			await h.run(1.5);
			for (const view of Object.values(h.views)) assert.deepEqual(view.stale, [], what);
		};
		const touch = (s, more) => { Object.assign(s, more); h.services.Sessions.Changed.Fire(s); };
		await step("start", () => {});
		await step("a session works", () => touch(h.sessions[0], { busy: true, status: "busy", updated: clock.now }));
		await step("another title", () => touch(h.sessions[0], { title: "Renamed", usage: { input: 90000 }, cost: 3 }));
		await step("it stops", () => touch(h.sessions[0], { busy: false, status: "error" }));
		await step("one more", () => { h.sessions.push(session("ccc", { updated: clock.now })); touch(h.sessions[2]); });
		await step("language", () => { h.locale = "es"; h.render(); });
		await step("theme", () => { h.dark = false; h.services.Theme.Changed.Fire({}); });
		await step("settings", () => h.setPrefs({ separators: true, depth: false, statusColor: "rose", homeCenter: "limits" }));
		await step("clock", () => h.setPrefs({ homeCenter: "clock" }));
		await step("New session", () => { h.route = { kind: "draft" }; });
		await step("settings page", () => { h.route = { kind: "settings", settingsPage: "signal" }; });
		await step("typing", () => { for (const e of h.editors) { e.focused = true; e.SetText("abc"); e.focused = false; } });
		await step("home", () => { h.route = { kind: "home" }; });
		await step("tokens", () => { h.usage = () => ({ input: 5000 }); });
		for (const hours of [0.01, 0.3, 1.2, 14]) {
			clock.now += hours * 3600000;
			await step(hours + " h later", () => {});
		}
		h.close();
	}
});

test("widgets name all they read", () => {
	const asked = { now: ["@day", "@minute"], hour: ["@hour", "@minute"], minute: ["@minute"], clock: ["@dot"], statusDot: ["@dot"], ago: ["@ago"], limits: ["@limits"] };
	const node = () => ({});
	const L = { status: "ready", stale: false, windows: [], budgets: [], hourly: { current: 1, buckets: [], samples: 1 } };
	const days = Array.from({ length: 85 }, (_, i) => ({ at: START - (84 - i) * DAY, count: i % 3, tokens: i, cost: i }));
	const scan = { days, hours: Array(24).fill(1), cur: { tokens: 1, cost: 1, count: 1 }, prev: { tokens: 1, cost: 1, count: 1 }, today: days[84], streak: 1, best: 2, busy: 1, models: [{ name: "m", count: 1 }], recent: [{ title: "t", updated: START, busy: true }], activeDays: 3, maxCount: 2, maxHour: 1, weekday: 2, weekdays: Array(7).fill(1), statuses: { busy: 1 }, todayMarks: [{ at: 0.5, busy: true }], projects: [{ name: "p", count: 1 }], context: { used: 1, limit: 2 }, avg: 1, offset: 0, latest: null };
	const known = ["recent", "statuses", "todayMarks", "projects", "weekdays", "context", "offset", "weekday", "days", "hours", "cur", "prev", "today", "streak", "best", "busy", "activeDays", "maxCount", "maxHour", "models", "avg", "latest", "@day", "@hour", "@minute", "@ago", "@limits", "@dot"];
	for (const def of WIDGETS.list) {
		assert.deepEqual(def.needs.filter((need) => !known.includes(need)), [], def.id + " names only what a memo version can show");
		const missing = [];
		const s = new Proxy(scan, { get: (o, key) => { if (!def.needs.includes(key)) missing.push("s." + String(key)); return o[key]; } });
		const kit = { s, N: 84, now: START, hour: 10, minute: 0, clock: 1, reduced: false, ink: "x", cellW: 188, widget: def, limits: L, t: (k) => k, i18n: { Date: () => "" }, compact: String, money: String, delta: () => "", duration: () => "", label: node, iconLabel: node, caption: node, big: node, card: node, dial: node, statusDot: node, ago: () => "" };
		def.render(new Proxy(kit, { get: (o, key) => { if (asked[key] && !asked[key].some((n) => def.needs.includes(n))) missing.push(String(key)); return o[key]; } }));
		assert.deepEqual(missing, [], def.id);
	}
});

test("a storm of session events is read once a second, a stop at once (S5)", async () => {
	const a = session("a", { busy: true });
	const h = open({ prefs: {}, sessions: [a, session("b", { busy: true })] });
	await h.run(3);
	const lists = h.count.lists;
	for (let i = 0; i < 100; i++) { a.updated += 1; h.services.Sessions.Changed.Fire(a); await h.run(0.05); }
	assert.ok(h.count.lists - lists <= 7, "lists: " + (h.count.lists - lists));
	a.busy = false;
	h.services.Sessions.Changed.Fire(a);
	await h.run(0.4);
	assert.ok(JSON.stringify(h.tree).includes('signal.running{\\"count\\":1}'), "the stop shows");
	h.sessions.forEach((s) => (s.busy = false));
	h.services.Sessions.Changed.Fire(h.sessions[1]);
	await h.run(20);
	const calm = h.count.lists;
	await h.run(20);
	h.close();
	assert.ok(h.count.lists - calm <= 3, "nothing happens: " + (h.count.lists - calm));
});

test("tokens belong to the server of the tab (S6)", async () => {
	const h = open({ prefs: { homeCenter: "tokens", homeW1: "limits" }, sessions: [session("a")], usage: (_f, _t, server) => ({ input: server === "local" ? 111 : 777 }) });
	h.limits = (server) => ({ go: { rolling: { percent: server === "local" ? 11 : 77, resetsAt: new Date(clock.now + 3600000).toISOString() } } });
	const shows = (text) => JSON.stringify([...h.tree.children]).includes('"' + text + '"');
	await h.run(3);
	assert.ok(shows("111") && shows("11%"));
	h.server = "http://far";
	h.services.Servers.Changed.Fire();
	await h.run(1);
	assert.ok(shows("777") && shows("77%") && !shows("111") && !shows("11%"));
	assert.ok(h.count.requests.every((r) => r.server), "each request names its server");
	h.server = "local";
	await h.run(1);
	h.close();
	assert.ok(shows("111") && shows("11%"));
	const kept = JSON.parse(h.files["hourly.json"]).samples;
	assert.deepEqual([...new Set(kept.map((r) => r.server + r.used))].sort(), ["http://far77", "local11"]);
});

test("the hourly readings saved by 0.8 still count (S6)", async () => {
	const old = [{ t: START - 3600000, used: 40 }, { t: START - 1800000, used: 50 }];
	const h = open({ prefs: { homeW1: "hourly" }, sessions: [session("a")], files: { "hourly.json": JSON.stringify({ version: 1, samples: old }) } });
	await h.run(2);
	h.close();
	assert.deepEqual(JSON.parse(h.files["hourly.json"]).samples.map((r) => [r.used, r.server]), [[40, "local"], [50, "local"], [12, "local"]]);
	assert.ok(JSON.stringify(h.tree).includes('count\\":\\"3'));
});

test("off its screens Signal wakes a few times and asks nothing (S7)", async () => {
	const h = open({ prefs: {}, sessions: [session("a")], shaders: true });
	await h.run(3);
	h.route = { kind: "session", sessionId: "a" };
	await h.run(5);
	const [wakes, requests, uploads] = [clock.wakes, h.count.requests.length, h.count.uploads];
	await h.run(600);
	const perSecond = (clock.wakes - wakes) / 600;
	assert.ok(perSecond <= 4.1, perSecond + " wakes a second");
	assert.equal(h.count.requests.length, requests);
	assert.equal(h.count.uploads, uploads);
	h.route = { kind: "home" };
	h.render();
	await h.run(1);
	h.close();
	assert.ok(h.count.requests.length > requests, "back on screen it asks at once");
});

test("yesterday is read whole after midnight (S8)", async () => {
	const midnight = START - (START % DAY) + DAY;
	const h = open({ now: midnight - 60000, prefs: { homeW1: "tokens" }, sessions: [session("a")], usage: (from, to) => ({ input: Math.round((to - from) / 60000) }) });
	await h.run(130);
	h.close();
	const last = h.count.requests.filter((r) => r.url.includes("from=" + (midnight - DAY) + "&")).pop();
	assert.ok(last.url.includes("to=" + midnight + "&"), last.url);
	const again = h.count.requests.filter((r) => r.url.includes("from=" + (midnight - 2 * DAY) + "&")).length;
	assert.equal(again, 1, "a finished day is read once");
});

test("a picture that fails is tried three times, and again when the window is back (S9)", async () => {
	const h = open({ prefs: { theme: "stars" }, shaders: true });
	h.art = "failed";
	await h.run(60);
	const tried = h.count.loads;
	assert.ok(tried <= 2 * 3 + 1, "loads: " + tried);
	h.art = "loaded";
	h.services.App.VisibilityChanged.Fire(false);
	h.services.App.VisibilityChanged.Fire(true);
	await h.run(5);
	h.close();
	assert.equal(h.count.loads, tried + 2);
});

test("the ship is read only for its theme (S10)", async () => {
	const h = open({ prefs: { theme: "aurora" }, shaders: true });
	const loaded = () => Object.keys(require.cache).includes(path.join(path.resolve(root), "art.js"));
	const scenes = () => h.count.provided.filter((c) => c.id === "signal.scene");
	await h.run(3);
	assert.equal(loaded(), false);
	assert.equal(scenes().pop().value.art, "");
	h.setPrefs({ theme: "stars" });
	await h.run(3);
	h.close();
	assert.ok(loaded() && scenes().pop().value.art.startsWith("data:image/"));
});

test("backgrounds left behind give their surface back (S11)", async () => {
	const h = open({ prefs: {} });
	for (const motion of ["swarm", "halftone", "lattice", "ripple", "scan"]) { h.setPrefs({ homeMotion: motion }); await h.run(1); }
	h.setPrefs({ homeMotion: "globe" });
	await h.run(15);
	assert.equal(field(h).length, 1);
	h.close();
	assert.equal(h.surfaces.size, 0);
	const kept = open({ prefs: { homeMotion: "swarm" } });
	await kept.run(20);
	assert.equal(field(kept).length, 1);
	kept.close();
	assert.equal(kept.surfaces.size, 0);
});

test("a colour half typed leaves the one in use (S12)", async () => {
	const h = open({ prefs: { motionColor: "custom", motionHex: "#112233" } });
	h.route = { kind: "settings", settingsPage: "signal" };
	h.render();
	const editor = h.editors.find((e) => e.Text() === "#112233");
	editor.focused = true;
	editor.SetText("#12");
	assert.equal(h.prefs().motionHex, "#112233");
	editor.SetText("#abcdef");
	assert.equal(h.prefs().motionHex, "#ABCDEF");
	h.close();
});

test("a render only draws: contracts are handed over outside it (S13)", async () => {
	const h = open({ prefs: { theme: "aurora" }, contracts: { "minimal-pond.backdrop": { v: 1, key: "#00FF00", card: "#222222", frame: ["#010203", "#040506"] } } });
	await h.run(2);
	h.route = { kind: "settings", settingsPage: "signal" };
	h.render();
	await h.run(3);
	h.route = { kind: "home" };
	h.render();
	await h.run(3);
	h.close();
	const lights = h.count.provided.filter((c) => c.id === "signal.light");
	assert.deepEqual(lights.map((c) => c.value.preview === true), [false, true, false]);
	assert.ok(lights.every((c) => !c.rendering));
	assert.equal(lights[2].value.kind, lights[0].value.kind);
});

test("a hidden window paints nothing and comes back moving", async () => {
	const h = open({ prefs: { theme: "aurora", homeMotion: "swarm" }, sessions: [session("a", { busy: true })], shaders: true });
	await h.run(3);
	h.services.App.VisibilityChanged.Fire(false);
	await h.run(0.5);
	const uploads = h.count.uploads;
	const uniforms = h.count.uniforms ?? 0;
	assert.ok(uniforms > 20, "the page shader was painting: " + uniforms);
	await h.run(30);
	assert.equal(h.count.uploads, uploads, "no surface is uploaded");
	assert.equal(h.count.uniforms, uniforms, "the page shader is sent nothing");
	h.services.App.VisibilityChanged.Fire(true);
	await h.run(2);
	h.close();
	assert.ok(h.count.uploads - uploads > 60);
	assert.ok(h.count.uniforms - uniforms > 30);
});

test("with less motion a still picture is painted once", async () => {
	const h = open({ reduced: true, prefs: { homeMotion: "swarm", theme: "aurora" }, sessions: [session("a")] });
	await h.run(3);
	const uploads = h.count.uploads;
	await h.run(10);
	h.close();
	assert.equal(h.count.uploads, uploads);
});

test("one job that fails does not stop the others (S7)", async () => {
	const Planner = require(path.join(root, "planner.js"));
	const { run, close } = host(root);
	const planner = Planner.create();
	let good = 0;
	let bad = 0;
	planner.add(() => { bad += 1; throw new Error("no"); }, 0, () => (bad < 3 ? 0.1 : null));
	planner.add(() => { good += 1; return 0.1; }, 0, () => null);
	await run(2);
	planner.dispose();
	close();
	assert.equal(bad, 3);
	assert.ok(good >= 15);
});

test("bounded recent sessions equal a full stable sort", () => {
	let seed = 1234567;
	const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
	for (let trial = 0; trial < 40; trial++) {
		const sessions = [];
		for (let i = 0; i < 30; i++) {
			sessions.push(session("s" + i, { busy: rnd(2) === 0, updated: START - rnd(4) * 1000 }));
		}
		const expected = sessions.slice().sort((a, b) => {
			if (a.busy !== b.busy) return a.busy ? -1 : 1;
			return b.updated - a.updated;
		}).slice(0, 12).map((s) => [s.id, s.busy, s.updated]);
		const h = host(root, { prefs: { homeW1: "recent" }, sessions: sessions });
		h.start();
		const def = require(path.join(root, "widgets.js")).byId.recent;
		const render = def.render;
		let got = null;
		def.render = (k) => { got = k.s.recent.map((s) => [s.id, s.busy, s.updated]); return render(k); };
		h.render();
		h.close();
		assert.deepEqual(got, expected, "trial " + trial);
	}
});

(async () => {
	let failed = 0;
	const only = process.argv[2];
	for (const [name, fn] of tests) {
		if (only && !name.includes(only)) continue;
		const warn = console.warn;
		try {
			await fn();
			console.log("ok  " + name);
		} catch (e) {
			failed += 1;
			console.log("BAD " + name + "\n    " + String((e && (process.env.STACK ? e.stack : e.message)) || e).split("\n").slice(0, 14).join("\n    "));
		} finally {
			console.warn = warn;
		}
	}
	console.log(tests.length - failed + " of " + tests.length + " checks passed");
	process.exitCode = failed ? 1 : 0;
})();