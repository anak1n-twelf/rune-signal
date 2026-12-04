// Signal for official OpenCode Rune 1.15.
//
// Two slots and nothing else: the Home block (home.main, above the session list) and a living
// dot-matrix field under the New session composer (new-session.composer.after, the only slot on
// that screen). Official APIs only: Sessions, Models, Images.CreateSurface, the Store.

const plugin = require("@opencode/plugin");
const Prefs = require("./prefs");
const Signal = require("./signal");
const Settings = require("./settings");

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

	function t(key, args) {
		return i18n.T(key, args);
	}

	const prefs = store.Value("prefs", Prefs.DEFAULTS);
	prefs.Set(Prefs.resolve(prefs.Get()));
	const changed = ctx.CreateSignal();
	const tick = ctx.CreateSignal();
	let running = true;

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
	});

	prefs.Changed.Connect(() => {
		changed.Fire();
	});
	sessions.Changed.Connect(() => {
		changed.Fire();
	});

	// One driver: 30 fps for the ink mist while Home or New session was just drawn, a tick a
	// second under reduced motion (clock and "ago" times), an idle 2 Hz check otherwise.
	task.spawn(async () => {
		while (running) {
			const p = prefs.Get();
			const reduced = p.respectReducedMotion && app.ReducedMotion();
			const shown = (p.newSession && signal.draftVisible()) || (p.home && signal.homeVisible()) || signal.previewVisible();
			if (shown && !reduced) {
				tick.Fire();
				await task.wait(1 / 30);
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
		signal.reset();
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
