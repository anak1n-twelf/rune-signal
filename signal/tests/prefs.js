// Offline checks for the pure modules: node tests/prefs.js (no Rune needed).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
// The modules import the host UI module; answer it with recording and permissive stubs so the
// pure logic and the settings tree load under node.
const Module = require("node:module");
const calls = [];
const ui = new Proxy({}, {
  get: (_, k) => {
    if (k === "__esModule") return false;
    if (typeof k !== "string") return undefined;
    return (props, children) => {
      calls.push({ name: k, props: props ?? {}, children: children });
      return { name: k, props: props ?? {}, children: children };
    };
  },
});
const stub = new Proxy(function () {}, { get: (_, k) => (k === "__esModule" ? false : stub), apply: () => stub });
const resolveOrig = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) { return req.startsWith("@opencode/") ? req : resolveOrig.call(this, req, ...rest); };
const loadOrig = Module._load;
Module._load = function (req, ...rest) {
  if (req === "@opencode/ui") return ui;
  return req.startsWith("@opencode/") ? stub : loadOrig.call(this, req, ...rest);
};
const utf8 = require("../utf8.js");
const prefs = require("../prefs.js");

let n = 0;
function check(name, fn) { fn(); n++; console.log("ok  " + name); }

check("byteLength counts UTF-8 bytes", () => {
  assert.equal(utf8.byteLength("abc"), 3);
  assert.equal(utf8.byteLength("é"), 2);
  assert.equal(utf8.byteLength("€"), 3);
  assert.equal(utf8.byteLength("😀"), 4);
});
check("cut never splits a character", () => {
  const out = utf8.cut("aé€😀", 4);
  assert.ok(utf8.byteLength(out) <= 4);
  assert.ok(Buffer.from(out, "utf8").toString("utf8") === out);
});
check("resolve fills defaults and clamps", () => {
  const out = prefs.resolve({ motionIntensity: 9999, fadeSeconds: -5, userName: "x".repeat(200) });
  assert.equal(out.motionIntensity, 200);
  assert.equal(out.fadeSeconds, 0);
  assert.ok(utf8.byteLength(out.userName) <= 40);
});
check("theme and moving field are independent", () => {
  for (const theme of prefs.THEMES) {
    const out = prefs.resolve({ theme: theme, homeMotion: "swarm", draftMotion: "none" });
    assert.deepEqual([out.theme, out.homeMotion, out.draftMotion], [theme, "swarm", "none"]);
  }
  assert.equal(prefs.resolve({ theme: "none" }).theme, "ink");
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function pageChecks() {
  const Page = require("../page.js");
  const made = { shader: 0, block: 0 };
  let win = null, last = [], taken = false, dark = true, picker = null, modal = false;
  const host = {
    Shaders: {
      Create: (src) => { assert.ok(src.length < 65536); made.shader++; return "s"; }, Release: () => made.shader--,
      Uniforms: () => { made.block++; return "u"; }, ReleaseUniforms: () => made.block--,
      SetUniforms: (_id, v) => { last = v; return true; }, Status: () => "ready",
      SetWindowShader: (target, spec) => { assert.equal(target, "content"); win = spec; return { Withdraw: () => (win = null) }; },
    },
    Images: { Load: () => "i", State: () => ({ status: "loaded" }), Release: () => {} },
    Theme: { IsDark: () => dark, Resolve: () => "#171717" },
    Layout: { RegionOpen: () => false, SideWidth: () => 0 },
    Composer: { Picker: () => picker },
    Dialog: { AnyOpen: () => modal },
    App: { VisibilityChanged: { Connect: () => {} } },
  };
  global.task = { spawn: (fn) => { fn(); }, wait: (s) => wait(s > 1 ? 1 : s * 100) };
  const light = { kind: 5, art: true, from: 39.4, rest: 44, palette: ["#FFFFFF"], strength: 1, mist: 0, ink: "#FFFFFF", busy: false, still: false, area: null };
  const page = Page.create({ GetService: (n) => host[n] }, { taken: () => taken, shown: () => true }, "data:image/webp;base64,AA");
  page.light(light);
  await wait(300);
  check("Signal fills the page with no other plugin", () => {
    assert.ok(win !== null && page.over() !== null && last[0] === 1 && last[55] === 5 && last[61] === 1 && last[23] === 0);
    assert.notEqual(page.over().card.toLowerCase(), "#171717");
  });
  taken = true;
  check("another painter gets the page at once", () => assert.equal(page.over(), null));
  await wait(200);
  check("and Signal's shader is gone", () => assert.equal(win, null));
  taken = false;
  await wait(200);
  check("the page comes back when the other one leaves", () => assert.ok(win !== null && page.over() !== null));
  picker = "model";
  await wait(400);
  check("an open picker puts the light out, the shader stays", () => assert.ok(win !== null && last[0] === 1 && last[56] === 0));
  picker = null;
  await wait(400);
  check("and it comes back", () => assert.equal(last[56], 1));
  modal = true;
  await wait(400);
  check("a dialog does the same", () => assert.equal(last[56], 0));
  modal = false;
  await wait(400);
  page.light({ ...light, area: [0.5, 160, 500, 145] });
  await wait(100);
  check("Full page off keeps the light around the block", () => assert.deepEqual([last[15], last[19], last[23], last[27]], [0.5, 160, 500, 145]));
  page.light({ ...light, kind: 0 });
  await wait(500);
  check("no light, no shader", () => assert.ok(win === null && page.over() === null));
  page.light(light);
  dark = false;
  check("a light theme keeps the block", () => assert.equal(page.over(), null));
  page.dispose();
  await wait(50);
  check("everything is released at the end", () => assert.deepEqual([win, made], [null, { shader: 0, block: 0 }]));
}
check("every theme has a name in every locale", () => {
  for (const f of ["en.json", "es.json", "zh.json"]) {
    const words = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "locales", f), "utf8"));
    for (const id of prefs.THEMES) assert.ok(words["theme." + id], f + " " + id);
  }
});
check("the big number has a value and a name for every choice", () => {
  const Center = require("../center.js");
  const words = ["en.json", "es.json", "zh.json"].map((f) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "locales", f), "utf8")));
  const s = { today: { tokens: 5, count: 2, cost: 1 }, cur: { tokens: 50, count: 20, cost: 10 }, streak: 7 };
  let go = { status: "ready", remaining: 6, tightest: { key: "monthly" } };
  const asked = new Set();
  const kit = { compact: (n) => "c" + n, money: (n) => "$" + n, t: (k) => { asked.add(k); return k; }, time: () => "20:50", limits: () => go };
  const text = (id, on = s) => Center.value(id, on, kit).text;
  const want = { tokens: "c5", sessions: "2", cost: "$1", tokensWeek: "c50", sessionsWeek: "20", costWeek: "$10", streak: "7", limits: "6%", clock: "20:50", none: "" };
  assert.deepEqual(Object.keys(want).sort(), [...prefs.CENTERS].sort());
  for (const id of prefs.CENTERS) {
    assert.equal(text(id), want[id], id);
    for (const w of words) assert.ok(w["center." + id], id);
  }
  for (const status of ["loading", "none", "error"]) { go = { status: status }; assert.equal(text("limits"), "–"); }
  const quiet = { today: { tokens: 0, count: 0, cost: 0 }, cur: { tokens: 0, count: 3, cost: 0 }, streak: 0 };
  assert.equal(text("tokens", quiet), "0");
  assert.equal(text("tokensWeek", quiet), "3");
  for (const k of asked) for (const w of words) assert.ok(w[k], "no text for " + k);
});
check("resolve survives junk", () => {
  assert.doesNotThrow(() => prefs.resolve(undefined));
  assert.doesNotThrow(() => prefs.resolve({ motionIntensity: "abc" }));
});
check("empty states of recent, context and projects use their own keys", () => {
  const Widgets = require("../widgets.js");
  const words = ["en.json", "es.json", "zh.json"].map((f) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "locales", f), "utf8")));
  const empty = {
    recent: { today: { count: 0 }, recent: [] },
    context: { context: null },
    projects: { projects: [] },
  };
  const asked = {};
  let active = "";
  const kit = {
    s: null, N: 84, now: 0, hour: 0, minute: 0, clock: 0, reduced: false, ink: "x", cellW: 188,
    limits: {}, t: (k) => { (asked[active] ??= []).push(k); return k; },
    i18n: { Date: () => "" }, compact: String, money: String, delta: () => "", duration: () => "",
    label: (x) => x, iconLabel: (x) => x, caption: (x) => x, big: (x) => x, card: (x) => x,
    dial: (x) => x, statusDot: (x) => x, ago: () => "",
  };
  for (const [id, state] of Object.entries(empty)) {
    active = id;
    kit.s = state;
    kit.widget = Widgets.byId[id];
    Widgets.byId[id].render(kit);
  }
  for (const [id, key] of Object.entries({ recent: "widget.recent.empty", context: "widget.context.empty", projects: "widget.projects.empty" })) {
    assert.ok(asked[id] && asked[id].includes(key), id + " uses " + key);
    assert.ok(!asked[id].includes("signal.noModels"), id + " does not borrow the models key");
    for (const w of words) assert.ok(w[key], key + " missing translation");
  }
});

check("locales have the same keys", () => {
  const load = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "locales", f), "utf8"));
  const keys = (o, p = "") => Object.entries(o).flatMap(([k, v]) => typeof v === "object" ? keys(v, p + k + ".") : [p + k]);
  assert.deepEqual(keys(load("en.json")).sort(), keys(load("es.json")).sort());
  assert.deepEqual(keys(load("en.json")).sort(), keys(load("zh.json")).sort());
});
check("manifest declares contract 1.22", () => {
  const toml = fs.readFileSync(path.join(__dirname, "..", "plugin.toml"), "utf8");
  assert.match(toml, /^contract = "1\.22"\r?$/m);
  const manifest = path.join(__dirname, "..", "..", "package.json");
  const version = /^version = "([^"]+)"\r?$/m.exec(toml);
  assert.ok(version, "plugin.toml has a version");
  // The published repo keeps a package.json beside the plugin; this workspace does not.
  if (fs.existsSync(manifest)) assert.equal(JSON.parse(fs.readFileSync(manifest, "utf8")).version, version[1]);
});
check("routeShowsSignal gates on Signal screens", () => {
  const Signal = require("../signal.js");
  assert.equal(Signal.routeShowsSignal({ kind: "home" }), true);
  assert.equal(Signal.routeShowsSignal({ kind: "draft" }), true);
  assert.equal(Signal.routeShowsSignal({ kind: "settings", settingsPage: "signal" }), true);
  assert.equal(Signal.routeShowsSignal({ kind: "settings", settingsPage: "signal.signal" }), true);
  assert.equal(Signal.routeShowsSignal({ kind: "settings", settingsPage: "other" }), false);
  assert.equal(Signal.routeShowsSignal({ kind: "session", sessionId: "s1" }), false);
  assert.equal(Signal.routeShowsSignal({ kind: "automations" }), false);
  assert.equal(Signal.routeShowsSignal(undefined), true);
});
check("hourly history round-trips and filters old readings", () => {
  const Signal = require("../signal.js");
  const nowMs = 1000000000000;
  const text = Signal.serializeHourly([
    { t: nowMs - 3600000, used: 12.5 },
    { t: nowMs - 1000, used: 150 },
  ]);
  assert.deepEqual(Signal.parseHourly(text, nowMs), [
    { t: nowMs - 3600000, used: 12.5 },
    { t: nowMs - 1000, used: 100 },
  ]);
  const junk = JSON.stringify({
    version: 1,
    samples: [
      { t: nowMs - 6 * 3600000, used: 90 },
      { t: "bad", used: 1 },
      { t: nowMs - 2000, used: "40" },
      null,
    ],
  });
  assert.deepEqual(Signal.parseHourly(junk, nowMs), [{ t: nowMs - 2000, used: 40 }]);
  assert.deepEqual(Signal.parseHourly("not json", nowMs), []);
  assert.deepEqual(Signal.parseHourly("null", nowMs), []);
});
check("settings show one screen at a time", () => {
  const Settings = require("../settings.js");
  const env = {
    ctx: { CreateEditor: () => ({ Text: () => "", SetText: () => {}, Changed: { Connect: () => {} } }) },
    prefs: { Get: () => ({ ...prefs.DEFAULTS }) }, patch: () => {}, t: (key) => key, editors: {},
    previewScreen: "home", previewChanged: { Version: () => 0, Fire: () => {} }, preview: () => null, onReset: () => {},
  };
  const rows = () => { calls.length = 0; Settings.render(null, env); return calls.filter((c) => c.name === "settingsRow").map((c) => c.props.id); };
  const home = rows();
  assert.ok(home.includes("signal.homeW6") && !home.includes("signal.draftCenter"));
  env.previewScreen = "draft";
  const draft = rows();
  assert.ok(draft.includes("signal.draftCenter") && !draft.includes("signal.homeW1"));
  assert.ok(home.includes("signal.theme") && draft.includes("signal.theme"));
});
check("settings use native sliders for numeric style rows", () => {
  calls.length = 0;
  const Settings = require("../settings.js");
  const state = Object.assign({}, prefs.DEFAULTS, { home: false, newSession: false });
  const patches = [];
  const env = {
    ctx: { CreateEditor: () => { throw new Error("numeric rows must not create editors"); } },
    prefs: { Get: () => ({ ...state }) },
    patch: (values) => { patches.push(values); Object.assign(state, values); },
    t: (key) => key,
    editors: {},
    previewScreen: "home",
    previewChanged: { Version: () => 0, Fire: () => {} },
    preview: () => null,
    onReset: () => {},
  };
  Settings.render(null, env);
  const sliders = calls.filter((c) => c.name === "slider").map((c) => c.props);
  assert.equal(sliders.length, 2);
  const allowed = new Set(["key", "w", "h", "minW", "minH", "maxW", "maxH", "grow", "shrink", "pad", "px", "py", "pt", "pr", "pb", "pl", "m", "mx", "my", "mt", "mr", "mb", "ml", "pin", "opacity", "role", "label", "help", "helpSide", "helpOpen", "dir", "cursor", "value", "min", "max", "step", "showValue", "disabled", "size", "onChange"]);
  for (const s of sliders) {
    for (const key of Object.keys(s)) {
      assert.ok(allowed.has(key), "unexpected slider prop " + key);
    }
  }
  const intensity = sliders.find((s) => s.key === "sg-slider-motionIntensity");
  assert.ok(intensity);
  assert.equal(intensity.value, 100);
  assert.equal(intensity.min, 0);
  assert.equal(intensity.max, 200);
  assert.equal(intensity.step, 10);
  assert.equal(intensity.showValue, true);
  intensity.onChange({ numberValue: 137, committed: true });
  assert.deepEqual(patches[0], { motionIntensity: 137 });
  intensity.onChange({ numberValue: 999 });
  assert.deepEqual(patches[1], { motionIntensity: 200 });
  const fade = sliders.find((s) => s.key === "sg-slider-fadeSeconds");
  assert.ok(fade);
  assert.equal(fade.value, 4);
  assert.equal(fade.min, 0);
  assert.equal(fade.max, 60);
  assert.equal(fade.step, 1);
  fade.onChange({ numberValue: 7 });
  assert.deepEqual(patches[2], { fadeSeconds: 7 });
  assert.equal(calls.some((c) => c.name === "iconButton" && String(c.props.key ?? "").startsWith("sg-dec-")), false);
  assert.equal(calls.some((c) => c.name === "field" && c.props.dir === "rtl"), false);
});
pageChecks().then(() => console.log(n + " checks passed"), (e) => { console.error(e); process.exitCode = 1; });
