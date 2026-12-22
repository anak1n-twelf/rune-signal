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
const Art = require("./art");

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
	const backdrop = Backdrop.create(
		ctx,
		{ v: 1, wgsl: Light.WGSL, art: Art.SHIP },
		{ shown: () => signal.draftVisible() || signal.homeVisible() },
	);

	function t(key, args) {
		return i18n.T(key, args);
	}

	const prefs = store.Value("prefs", Prefs.DEFAULTS);
	prefs.Set(Prefs.resolve(prefs.Get()));
	const changed = ctx.CreateSignal();
	const tick = ctx.CreateSignal();
	let running = true;
	let sleeping = false;
	let woken = false;
	let routeGated = false;
	let beat = 0;

	// Route-gated animation: App.Route() (1.22) names the screen actually on screen, so the loop
	// can sleep outside Signal's screens; RouteChanged or a slot render wakes it. Hosts without Route keep the
	// render-time heuristic.
	if (app != null && typeof app.Route === "function") {
		try {
			if (app.RouteChanged != null && typeof app.RouteChanged.Connect === "function") {
				app.RouteChanged.Connect(() => {
					if (sleeping) {
						woken = true;
					}
				});
				routeGated = true;
			}
		} catch (_e) {
			routeGated = false;
		}
	}

	function routeShowsSignal() {
		if (!routeGated) {
			return true;
		}
		try {
			return Signal.routeShowsSignal(app.Route());
		} catch (_e) {
			return true;
		}
	}

	// A slot render means Signal is on screen, whatever the route said a moment ago.
	function wakeLoop() {
		if (sleeping) {
			woken = true;
		}
	}

	function signalDrawn() {
		return signal.draftVisible() || signal.homeVisible() || signal.previewVisible();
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
		i18n: i18n,
		t: t,
		tick: tick,
		changed: changed,
		prefs: prefs,
		layout: layout,
		composer: ctx.GetService("Composer"),
		server: ctx.GetService("Server"),
		app: app,
		backdrop: backdrop,
	});

	prefs.Changed.Connect(() => {
		changed.Fire();
	});
	sessions.Changed.Connect(() => {
		changed.Fire();
	});

	// One driver, two beats. The moving field is repainted 60 times a second straight into its
	// surface, without rebuilding the block around it. The block itself (numbers, clock, "ago" times)
	// is rebuilt twice a second, or 30 times while a session works and its square breathes. A tick a
	// second under reduced motion, an idle 2 Hz check otherwise. With a
	// route it naps (a route check every 0.25 s, no ticks) while Signal's screens are off screen.
	task.spawn(async () => {
		while (running) {
			if (routeGated) {
				// RouteChanged alone is not enough: the host does not always fire it on the way back
				// to Home or New session, and a loop waiting only on it slept through the screen it
				// animates. Sleep in quarter-second naps that re-read the route; a render of one of
				// Signal's slots (or RouteChanged) ends the sleep on the next nap, and a slot drawn in the
				// last 1.5 s outranks a route that has not caught up yet.
				woken = false;
				while (running && !woken && !routeShowsSignal() && !signalDrawn()) {
					sleeping = true;
					await task.wait(0.25);
				}
				sleeping = false;
				woken = false;
				if (!running) {
					break;
				}
			}
			const p = prefs.Get();
			const reduced = p.respectReducedMotion && app.ReducedMotion();
			const shown = (p.newSession && signal.draftVisible()) || (p.home && signal.homeVisible()) || signal.previewVisible();
			if (shown && !reduced) {
				beat += 1;
				if (signal.wantsFrames() ? beat % 2 === 0 : beat % 30 === 0) {
					tick.Fire();
				} else {
					signal.paint();
				}
				await task.wait(1 / 60);
			} else if (shown) {
				tick.Fire();
				await task.wait(1);
			} else {
				await task.wait(0.5);
			}
		}
	});

	ctx.Disposing.Connect(() => {
		running = false;
		sleeping = false;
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
			wakeLoop();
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
			wakeLoop();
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
