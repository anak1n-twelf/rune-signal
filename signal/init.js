// Signal for official OpenCode Rune 1.22.
//
// Two slots and nothing else: the Home block (home.main, above the session list) and a living
// dot-matrix field under the New session composer (new-session.composer.after, the only slot on
// that screen). Official APIs only: Sessions, Models, Images.CreateSurface, App route/data files
// and the Store.

const plugin = require("@opencode/plugin");
const Prefs = require("./prefs");
const Signal = require("./signal");
const Settings = require("./settings");
const Backdrop = require("./backdrop");
const Light = require("./light");
const Planner = require("./planner");

const FRAME = 1 / 60;
const BUSY_MS = 1000 / 30; // between two builds of the block while its square breathes
const IDLE_MS = 500;
const STILL_MS = 1000; // less motion
const LOOK_MS = 1000; // a screen that should be up and has not drawn is asked again

module.exports = plugin.defineWindow((ctx) => {
	const i18n = ctx.GetService("I18n");
	const store = ctx.GetService("Store");
	const theme = ctx.GetService("Theme");
	const app = ctx.GetService("App");
	const images = ctx.GetService("Images");
	const system = ctx.GetService("System");
	const layout = ctx.GetService("Layout");
	const sessions = ctx.GetService("Sessions");
	const models = ctx.GetService("Models");
	const servers = ctx.GetService("Servers");
	const planner = Planner.create();
	const backdrop = Backdrop.create(
		ctx,
		// The ship is 120 KB of text: read only once a theme needs it.
		{ v: 1, wgsl: Light.WGSL, art: () => require("./art").SHIP },
		{ shown: () => signal.draftVisible() || signal.homeVisible() },
		planner,
	);

	function t(key, args) {
		return i18n.T(key, args);
	}

	const prefs = store.Value("prefs", Prefs.DEFAULTS);
	prefs.Set(Prefs.resolve(prefs.Get()));
	const changed = ctx.CreateSignal();
	const tick = ctx.CreateSignal();
	let visible = true;
	let tickAt = 0;
	let askedAt = 0;
	let warned = "";

	// App.Route() names the screen actually on screen, so the animation can sleep outside Signal's
	// screens. Hosts without Route keep the render-time heuristic.
	const routed = app != null && typeof app.Route === "function";

	// One of Signal's screens is open, and its settings keep it on.
	function routeShowsSignal(p) {
		try {
			const route = app.Route();
			const off = route && ((route.kind === "home" && !p.home) || (route.kind === "draft" && !p.newSession));
			return !off && Signal.routeShowsSignal(route);
		} catch (_e) {
			return true;
		}
	}

	// A slot drawn in the last 1.5 s is on screen, whatever the route says: it may not have caught up yet.
	function signalDrawn(p) {
		return (p.newSession && signal.draftVisible()) || (p.home && signal.homeVisible()) || signal.previewVisible();
	}

	function patch(values) {
		const nextValue = Object.assign({}, prefs.Get());
		for (const [key, value] of Object.entries(values)) {
			nextValue[key] = value;
		}
		prefs.Set(Prefs.resolve(nextValue));
		changed.Fire();
	}

	const signal = Signal.new({
		images: images,
		system: system,
		theme: theme,
		sessions: sessions,
		models: models,
		servers: servers,
		i18n: i18n,
		t: t,
		tick: tick,
		changed: changed,
		prefs: prefs,
		layout: layout,
		server: ctx.GetService("Server"),
		app: app,
		backdrop: backdrop,
		planner: planner,
	});

	prefs.Changed.Connect(() => {
		changed.Fire();
	});
	// Only takes note: a session that streams says so many times a second (see signal.scanDue).
	sessions.Changed.Connect((session) => {
		signal.sessionChanged(session);
	});
	models.Changed.Connect(() => {
		signal.sessionChanged(undefined);
	});
	servers.Changed.Connect(() => {
		signal.sessionChanged(undefined);
	});
	theme.Changed.Connect(() => {
		signal.themeChanged();
		changed.Fire();
	});
	app.VisibilityChanged.Connect((on) => {
		visible = on !== false;
		if (visible) {
			tick.Fire();
		}
	});

	let step = 0;
	let stepPrefs = null;
	function currentPrefs() {
		const version = prefs.Version();
		if (stepPrefs === null || version !== step) {
			step = version;
			stepPrefs = prefs.Get();
		}
		return stepPrefs;
	}

	// Two beats. The moving field is repainted 60 times a second straight into its surface, without
	// rebuilding the block around it. The block itself (numbers, clock, "ago" times) is rebuilt twice a
	// second, or 30 times while a session works and its square breathes, and only the parts whose
	// content changed are drawn again (view.Memo in signal.js). Once a second under reduced motion.
	// Off Signal's screens, or with the window hidden, it only looks four times a second whether one is back.
	function animate() {
		signal.housekeep();
		if (!visible) {
			return Planner.NAP;
		}
		const p = currentPrefs();
		const at = Date.now();
		if (!signalDrawn(p)) {
			if (routed && at - tickAt >= LOOK_MS && routeShowsSignal(p)) {
				tickAt = at;
				tick.Fire();
			}
			return Planner.NAP;
		}
		if (signal.scanDue() && at - askedAt >= 250) {
			askedAt = at;
			changed.Fire();
		}
		const reduced = p.respectReducedMotion && app.ReducedMotion();
		const busy = !reduced && signal.wantsFrames();
		// True when the block was built for other surfaces, or other cards, than the ones there are now.
		const stale = !reduced && signal.paint();
		const moving = !reduced && signal.animates();
		if (at - tickAt >= (reduced ? STILL_MS : busy ? BUSY_MS : IDLE_MS) - 4 || (stale && at - tickAt >= 50)) {
			tickAt = at;
			tick.Fire();
		}
		return moving ? FRAME : busy ? BUSY_MS / 1000 : Planner.NAP;
	}
	planner.add(animate, 0, (e) => {
		const text = String((e && e.message) || e);
		if (text !== warned) {
			warned = text;
			console.warn("signal: " + text);
		}
		return 1;
	});

	ctx.Disposing.Connect(() => {
		planner.dispose();
		signal.reset();
		backdrop.dispose();
	});

	ctx.AddSlot({
		id: "signal-home",
		at: "home.main",
		order: 0,
		render: (view, props) => {
			const p = prefs.Get();
			if (!p.home) {
				return null;
			}
			return signal.home(p, { directory: props ? props.directory : undefined }, view);
		},
	});

	ctx.AddSlot({
		id: "signal-new-session",
		at: "new-session.composer.after",
		order: 0,
		render: (view, _props) => {
			const p = prefs.Get();
			if (!p.newSession) {
				return null;
			}
			return signal.newSession(p, view);
		},
	});

	const settingsEnv = {
		ctx: ctx,
		prefs: prefs,
		patch: patch,
		t: t,
		editors: {},
		previewScreen: "home",
		previewChanged: ctx.CreateSignal(),
		// Everything the settings rows show, what is being typed included.
		version: () =>
			[prefs.Version(), i18n.Locale().id, theme.Current().id, theme.IsDark()].concat(Object.values(settingsEnv.editors).map((editor) => editor.Version())).join(":"),
		preview: (view, screen) => {
			return signal.preview(prefs.Get(), view, screen);
		},
		onReset: () => {
			prefs.Set(Prefs.resolve(Prefs.DEFAULTS));
			changed.Fire();
		},
	};

	// A change to one screen's settings turns the preview to that screen.
	settingsEnv.patch = (values) => {
		for (const key of Object.keys(values)) {
			const screen =
				key.slice(0, 5) === "draft" || key === "newSession"
					? "draft"
					: key.slice(0, 4) === "home" || key === "userName" || key === "titleText"
						? "home"
						: undefined;
			if (screen && screen !== settingsEnv.previewScreen) {
				settingsEnv.previewScreen = screen;
				settingsEnv.previewChanged.Fire();
			}
		}
		patch(values);
	};

	ctx.AddSettingsPage({
		id: "signal",
		title: t("page.title"),
		description: t("page.description"),
		icon: "window-analytics",
		entries: Settings.entries(settingsEnv),
		render: (view) => {
			return Settings.render(view, settingsEnv);
		},
	});

	ctx.AddCommand({
		id: "toggle",
		title: t("command.toggle"),
		description: t("command.toggle.description"),
		group: t("group.appearance"),
		section: "general",
		run: () => {
			const p = prefs.Get();
			const on = !(p.home || p.newSession);
			patch({ home: on, newSession: on });
		},
	});

	ctx.AddCommand({
		id: "settings",
		title: t("command.settings"),
		description: t("command.settings.description"),
		group: t("group.appearance"),
		section: "general",
		run: () => {
			layout.OpenSettings("signal");
		},
	});
});
