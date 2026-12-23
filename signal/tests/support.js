// A Rune small enough for node, for tests/overhaul.js: the plugin runs whole on a clock moved by hand.
const Module = require("node:module");
const path = require("node:path");
const fs = require("node:fs");

const DAY = 86400000;
const START = Date.UTC(2026, 11, 22, 10, 0, 0);

const pure = new Proxy({}, {
	get: (_, name) => {
		if (typeof name !== "string" || name === "__esModule") return undefined;
		if (name === "hex") return (h) => h;
		if (name === "text" || name === "icon") return (value, props) => ({ name, value, props: props ?? {} });
		return (props, children) => ({ name, props: props ?? {}, children });
	},
});
const loadOrig = Module._load;
Module._load = function (req, ...rest) {
	if (req === "@opencode/ui") return pure;
	if (req === "@opencode/plugin") return { defineWindow: (setup) => setup };
	return loadOrig.call(this, req, ...rest);
};
const resolveOrig = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
	return req.startsWith("@opencode/") ? req : resolveOrig.call(this, req, ...rest);
};

function signalOf(onFire) {
	const calls = [];
	let version = 0;
	return {
		Connect: (fn) => (calls.push(fn), { Disconnect: () => calls.splice(calls.indexOf(fn), 1) }),
		Fire: (...args) => {
			version += 1;
			if (onFire) onFire();
			for (const fn of calls.slice()) fn(...args);
		},
		Version: () => version,
	};
}

// The clock: Date.now and task.wait, both moved only by run().
const clock = { now: START, waiting: [], wakes: 0 };
const realNow = Date.now;
Date.now = () => clock.now;
global.task = {
	spawn: (fn, ...args) => { fn(...args); },
	defer: (fn) => { fn(); },
	wait: (seconds) => {
		const from = clock.now;
		return new Promise((done) => clock.waiting.push({ at: from + Math.max(seconds ?? 0, 0) * 1000, done: () => done((clock.now - from) / 1000) }));
	},
};
const settle = async () => { for (let i = 0; i < 40; i++) await null; };

// view.Memo as the host has it. check: build it again and see that the cached one is not out of date.
function viewOf(options) {
	const cache = new Map();
	const view = { dark: true, reducedMotion: options.reduced === true, builds: 0, stale: [] };
	view.Memo = (key, version, build) => {
		const old = cache.get(key);
		if (old && old.version === version) {
			if (options.check && JSON.stringify(build()) !== old.text) view.stale.push(key);
			return old.node;
		}
		view.builds += 1;
		const node = build();
		cache.set(key, { version, node, text: options.check ? JSON.stringify(node) : "" });
		return node;
	};
	return view;
}

function host(root, options = {}) {
	clock.now = options.now ?? START;
	clock.waiting = [];
	for (const file of Object.keys(require.cache)) if (file.startsWith(path.resolve(root) + path.sep)) delete require.cache[file];
	const count = { dates: 0, lists: 0, renders: 0, uploads: 0, loads: 0, provided: [], requests: [], ticks: 0 };
	const h = { count, sessions: options.sessions ?? [], server: "local", route: { kind: "home" }, dark: true, locale: "en", surfaces: new Map(), files: options.files ?? {}, breaks: null, usage: options.usage ?? (() => ({ input: 100 })), art: "loaded", limits: () => ({ go: { rolling: { percent: 12, resetsAt: new Date(clock.now + 3600000).toISOString() } } }) };
	let dirty = false;
	const redraw = () => { dirty = true; };
	let ids = 0;
	let saved = Object.assign({}, options.prefs);
	const prefsChanged = signalOf();
	let prefsVersion = 1;
	const slots = [];
	const pages = [];
	const editors = [];
	const contracts = options.contracts ?? {};
	const services = {
		I18n: { T: (k, args) => h.locale + ":" + k + (args ? JSON.stringify(args) : ""), Date: (ms, style) => { count.dates++; return h.locale + new Date(ms).toISOString().slice(0, 10) + style; }, Number: String, Locale: () => ({ id: h.locale }) },
		Store: { Value: () => ({ Get: () => saved, Set: (v) => { saved = v; prefsVersion++; redraw(); prefsChanged.Fire(v); }, Version: () => prefsVersion, Changed: prefsChanged }) },
		Theme: { Current: () => ({ id: "opencode" }), IsDark: () => h.dark, Resolve: (c) => (c === "bg-base" ? "#171717FF" : h.dark ? "#E8E8E8FF" : "#202020FF"), Changed: signalOf(redraw) },
		App: {
			Route: () => h.route, RouteChanged: signalOf(), VisibilityChanged: signalOf(), ReducedMotion: () => options.reduced === true, Locale: () => h.locale,
			ReadDataFileAsync: async (name) => h.files[name] ?? null, WriteDataFileAsync: async (name, text) => { h.files[name] = text; },
		},
		Images: {
			CreateSurface: (w, ht) => { const id = "surface" + ++ids; h.surfaces.set(id, { w, h: ht, pixels: null }); return id; },
			UpdateRgba: (id, pixels) => { if (h.breaks) h.breaks(id); count.uploads++; h.surfaces.get(id).pixels = pixels; return true; },
			Release: (id) => h.surfaces.delete(id),
			Load: () => { count.loads++; return "art" + ++ids; }, State: (id) => ({ status: String(id).startsWith("art") ? h.art : "loaded" }),
		},
		System: { Now: () => clock.now, UtcOffset: () => 0 },
		Layout: { Narrow: () => false, RegionOpen: () => false, SideWidth: () => 0, OpenSettings: () => {} },
		Sessions: { List: () => { count.lists++; return h.sessions; }, Changed: signalOf() },
		Models: { Get: (_p, m) => ({ name: m, contextLimit: 200000 }), Changed: signalOf() },
		Servers: { Current: () => h.server, Changed: signalOf() },
		Server: {
			RequestAsync: async (method, url, _body, opts) => {
				count.requests.push({ method, url, server: opts ? opts.server : undefined, at: clock.now });
				if (url.includes("/usage/limits")) return { ok: true, json: { data: h.limits(opts ? opts.server : h.server) } };
				const q = new URLSearchParams(url.split("?")[1]);
				const tokens = h.usage(Number(q.get("from")), Number(q.get("to")), opts && opts.server ? opts.server : h.server);
				return { ok: true, json: { data: { models: [{ tokens, cost: 1 }] } } };
			},
		},
		Contracts: {
			Use: (id) => ({ Get: () => contracts[id] ?? null, Changed: signalOf() }),
			Provide: (id, value) => { count.provided.push({ id, value, rendering: h.rendering === true }); return { Withdraw: () => {} }; },
		},
		Composer: {},
	};
	if (options.shaders) {
		services.Shaders = { Create: () => "shader", Release: () => {}, Uniforms: () => "block", ReleaseUniforms: () => {}, SetUniforms: () => { count.uniforms = (count.uniforms ?? 0) + 1; return true; }, Status: () => "ready", SetWindowShader: () => ({ Withdraw: () => {} }) };
	}
	const disposing = signalOf();
	const ctx = {
		GetService: (name) => { if (!services[name]) throw new Error("no " + name); return services[name]; },
		CreateSignal: () => signalOf(redraw),
		CreateEditor: (text) => {
			const changed = signalOf();
			let version = 1;
			const editor = { focused: false, Text: () => text, SetText: (t) => { text = t; version++; redraw(); changed.Fire(t); }, Version: () => version, Focused: () => editor.focused, Changed: changed };
			editors.push(editor);
			return editor;
		},
		AddSlot: (spec) => slots.push(spec), AddSettingsPage: (spec) => pages.push(spec), AddCommand: () => {}, Disposing: disposing,
	};
	const warnings = [];
	const warn = console.warn;
	console.warn = (...args) => warnings.push(args.join(" "));
	const views = { home: viewOf(options), draft: viewOf(options), settings: viewOf(options) };
	Object.assign(h, { ctx, services, slots, pages, editors, warnings, views, clock, prefs: () => saved, setPrefs: (v) => { services.Store.Value().Set(Object.assign({}, saved, v)); } });

	// What the window would draw now: the slot of the route.
	h.render = () => {
		count.renders++;
		h.rendering = true;
		try {
			const kind = h.route.kind;
			if (kind === "home") h.tree = slots[0].render(views.home, {});
			else if (kind === "draft") h.tree = slots[1].render(views.draft, {});
			else if (kind === "settings") h.tree = pages[0].render(views.settings);
			else h.tree = null;
		} finally {
			h.rendering = false;
		}
		return h.tree;
	};
	h.run = async (seconds) => {
		const end = clock.now + seconds * 1000;
		await settle();
		while (true) {
			if (dirty) { dirty = false; h.render(); await settle(); }
			const next = clock.waiting.reduce((least, w) => (w.at < least ? w.at : least), Infinity);
			if (next > end) break;
			clock.now = Math.max(clock.now, next);
			const due = clock.waiting.filter((w) => w.at <= clock.now + 0.0001);
			clock.waiting = clock.waiting.filter((w) => !due.includes(w));
			clock.wakes += 1;
			for (const w of due) w.done();
			await settle();
		}
		clock.now = end;
	};
	h.close = () => { disposing.Fire(); console.warn = warn; };
	h.start = () => { require(path.join(path.resolve(root), "init.js"))(ctx); dirty = true; return h; };
	return h;
}

function session(id, more) {
	return Object.assign({ id, serverId: "local", title: "Session " + id, directory: "/work/" + id, busy: false, status: "idle", updated: START - 60000, cost: 0.5, providerId: "p", modelId: "model-" + (id.length % 3), usage: { input: 1000 } }, more);
}

module.exports = { host, session, clock, settle, viewOf, DAY, START, realNow, read: (root, f) => fs.readFileSync(path.join(root, f), "utf8") };