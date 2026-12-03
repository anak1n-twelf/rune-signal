// Signal settings: native rows only.

const ui = require("@opencode/ui");
const Prefs = require("./prefs");
const Widgets = require("./widgets");

const M = {};

function clamp(x, a, b) {
	return Math.min(Math.max(x, a), b);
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

function isFocused(editor) {
	return typeof editor.Focused === "function" && editor.Focused() === true;
}

function switchRow(view, env, key) {
	const title = env.t("row." + key);
	return ui.settingsRow(
		{ id: "signal." + key, title: title, description: env.t("row." + key + ".description") },
		ui.switch({
			key: "sg-switch-" + key,
			checked: env.prefs.Get()[key] === true,
			label: title,
			onChange: (event) => {
				env.patch({ [key]: event.checked === true });
			},
		}),
	);
}

function selectRow(view, env, key, values, prefix, title, description) {
	const opts = [];
	for (const value of values) {
		opts.push({ value: value, label: env.t((prefix ?? key) + "." + value) });
	}
	return ui.settingsRow(
		{
			id: "signal." + key,
			title: title ?? env.t("row." + key),
			description: description ?? env.t("row." + key + ".description"),
		},
		ui.select({
			key: "sg-select-" + key,
			w: 170,
			options: opts,
			value: String(env.prefs.Get()[key]),
			onChange: (event) => {
				if (event.value) {
					env.patch({ [key]: event.value });
				}
			},
		}),
	);
}

function editorFor(env, key, value) {
	let editor = env.editors[key];
	if (!editor) {
		editor = env.ctx.CreateEditor(value);
		env.editors[key] = editor;
	}
	const focused = isFocused(editor);
	if (!focused && editor.Text() !== value) {
		task.defer(() => {
			if (!isFocused(editor)) {
				editor.SetText(value);
			}
		});
	}
	return editor;
}

function numberRow(view, env, key, min, max, step, unit) {
	const title = env.t("row." + key);
	const value = tonumber(env.prefs.Get()[key]) ?? min;
	const editor = editorFor(env, "num:" + key, String(value));
	function set(n) {
		env.patch({ [key]: clamp(Math.floor(n + 0.5), min, max) });
	}
	return ui.settingsRow(
		{ id: "signal." + key, title: title, description: env.t("row." + key + ".description") },
		ui.row({ gap: 2, align: "center", justify: "end" }, [
			ui.iconButton({
				key: "sg-dec-" + key,
				icon: "minus",
				label: title + " -",
				variant: "ghost",
				size: "small",
				onPress: () => {
					set(value - step);
				},
			}),
			ui.field({
				key: "sg-num-" + key,
				editor: editor,
				variant: "bare",
				w: 48,
				label: title,
				dir: "rtl",
				onSubmit: (event) => {
					const n = tonumber(String(event.text ?? "").replace(/,/g, "."));
					if (n !== undefined) {
						set(n);
					}
				},
			}),
			ui.text(unit, { size: 11, color: "text-muted", noWrap: true }),
			ui.iconButton({
				key: "sg-inc-" + key,
				icon: "plus",
				label: title + " +",
				variant: "ghost",
				size: "small",
				onPress: () => {
					set(value + step);
				},
			}),
		]),
	);
}

// Text settings save as you type: no Apply button, nothing lost when focus moves away.
function textRow(view, env, key, placeholder) {
	const id = "text:" + key;
	const isNew = env.editors[id] === undefined;
	const editor = editorFor(env, id, String(env.prefs.Get()[key] ?? ""));
	if (isNew) {
		editor.Changed.Connect((text) => {
			if (env.prefs.Get()[key] !== text) {
				env.patch({ [key]: text });
			}
		});
	}
	return ui.settingsRow(
		{ id: "signal." + key, title: env.t("row." + key), description: env.t("row." + key + ".description") },
		ui.field({
			key: "sg-field-" + key,
			editor: editor,
			w: 200,
			placeholder: placeholder,
		}),
	);
}

function widgetRows(view, env, rows, screen) {
	const values = ["none"];
	for (const id of Widgets.ids) {
		values.push(id);
	}
	for (let i = 1; i <= Prefs.SLOTS[screen]; i++) {
		rows.push(selectRow(view, env, screen + "W" + i, values, "widget", env.t("row.widget", { n: i }), env.t("row.widget.description")));
	}
}

function colorRows(view, env, rows, key, hexKey) {
	rows.push(selectRow(view, env, key, Prefs.COLOR_NAMES, "color"));
	if (env.prefs.Get()[key] === "custom") {
		rows.push(textRow(view, env, hexKey, "#3FB950"));
	}
}

// Live preview of Home or New session, with a two-button switch between them.
function previewBlock(view, env) {
	env.previewChanged.Version();
	function tab(screen, text) {
		return ui.button({
			key: "sg-preview-" + screen,
			text: text,
			size: "small",
			variant: env.previewScreen === screen ? "neutral" : "ghost",
			onPress: () => {
				if (env.previewScreen !== screen) {
					env.previewScreen = screen;
					env.previewChanged.Fire();
				}
			},
		});
	}
	return ui.col({ w: "full", gap: 10 }, [
		ui.row({ w: "full", gap: 6, align: "center" }, [
			ui.text(env.t("preview.title"), { size: 13, weight: "medium", color: "text-strong" }),
			ui.spacer({ grow: 1 }),
			tab("home", env.t("section.home")),
			tab("draft", env.t("section.newSession")),
		]),
		env.preview(view, env.previewScreen),
	]);
}

function render(view, env) {
	const p = env.prefs.Get();
	const homeRows = [switchRow(view, env, "home")];
	if (p.home) {
		homeRows.push(textRow(view, env, "userName", "Jala"));
		homeRows.push(textRow(view, env, "titleText", env.t("row.titleText.placeholder")));
		homeRows.push(selectRow(view, env, "homeCenter", Prefs.CENTERS, "center", env.t("row.center"), env.t("row.center.description")));
		homeRows.push(selectRow(view, env, "homeMotion", Prefs.MOTIONS, "motion", env.t("row.motion"), env.t("row.motion.description")));
		homeRows.push(selectRow(view, env, "homeLayout", Prefs.LAYOUTS, "layout", env.t("row.layout"), env.t("row.layout.description")));
		widgetRows(view, env, homeRows, "home");
	}
	const draftRows = [switchRow(view, env, "newSession")];
	if (p.newSession) {
		draftRows.push(selectRow(view, env, "draftCenter", Prefs.CENTERS, "center", env.t("row.center"), env.t("row.center.description")));
		draftRows.push(selectRow(view, env, "draftMotion", Prefs.MOTIONS, "motion", env.t("row.motion"), env.t("row.motion.description")));
		draftRows.push(selectRow(view, env, "draftLayout", Prefs.LAYOUTS, "layout", env.t("row.layout"), env.t("row.layout.description")));
		widgetRows(view, env, draftRows, "draft");
	}
	const styleRows = [
		switchRow(view, env, "depth"),
		switchRow(view, env, "separators"),
		numberRow(view, env, "motionIntensity", 0, 200, 10, "%"),
	];
	colorRows(view, env, styleRows, "motionColor", "motionHex");
	colorRows(view, env, styleRows, "statusColor", "statusHex");
	styleRows.push(numberRow(view, env, "fadeSeconds", 0, 60, 1, "s"));
	styleRows.push(switchRow(view, env, "respectReducedMotion"));
	return ui.col({ w: "full", gap: 16 }, [
		previewBlock(view, env),
		ui.settingsList({ title: env.t("section.home") }, homeRows),
		ui.settingsList({ title: env.t("section.newSession") }, draftRows),
		ui.settingsList({ title: env.t("section.style") }, styleRows),
		ui.row({ w: "full" }, [
			ui.button({
				text: env.t("action.reset"),
				variant: "neutral",
				size: "small",
				onPress: () => {
					env.onReset();
				},
			}),
		]),
	]);
}

function entries(env) {
	const out = [];
	for (const key of ["home", "userName", "titleText", "newSession", "depth", "separators", "motionIntensity", "motionColor", "statusColor", "fadeSeconds", "respectReducedMotion"]) {
		out.push({ id: "signal." + key, title: env.t("row." + key), keywords: "signal " + key });
	}
	return out;
}

M.render = render;
M.entries = entries;

module.exports = M;
