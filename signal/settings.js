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

// A slot row gives back part of the host's padding, evenly, so its text stays centred (a fixed
// height cut the bottom only and left the text on the line below). The wider select leaves room for the longest
// widget name in either language ("Cuadrícula de actividad").
const COMPACT_TRIM = -10;
const COMPACT_SELECT_W = 240;

function selectRow(view, env, key, values, prefix, title, description) {
	const opts = [];
	for (const value of values) {
		opts.push({ value: value, label: env.t((prefix ?? key) + "." + value) });
	}
	const rowTitle = title ?? env.t("row." + key);
	const row = {
		id: "signal." + key,
		title: rowTitle,
	};
	// An empty string asks for the compact row: no description line and less padding,
	// so six widget slots take about 270 px instead of 585.
	if (description === "") {
		row.my = COMPACT_TRIM;
	} else {
		row.description = description ?? env.t("row." + key + ".description");
	}
	return ui.settingsRow(
		row,
		ui.select({
			key: "sg-select-" + key,
			label: rowTitle,
			w: description === "" ? COMPACT_SELECT_W : 170,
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

// Native range control: no manual editor sync or RTL field trick, and keyboard/AT support comes
// from the host's slider.
function sliderRow(view, env, key, min, max, step, unit) {
	const title = env.t("row." + key);
	const value = clamp(Math.floor(tonumber(env.prefs.Get()[key]) ?? min), min, max);
	const hasSlider = typeof ui.slider === "function";
	const control = hasSlider
		? ui.slider({
				key: "sg-slider-" + key,
				label: title,
				w: 190,
				value: value,
				min: min,
				max: max,
				step: step,
				showValue: true,
				onChange: (event) => {
					const n = tonumber(event.numberValue);
					if (n === undefined) {
						return;
					}
					const next = clamp(Math.floor(n + 0.5), min, max);
					if (env.prefs.Get()[key] !== next) {
						env.patch({ [key]: next });
					}
				},
			})
		: ui.text(String(value) + " " + unit, { size: 11, color: "text-muted", noWrap: true });
	const children = hasSlider
		? [control, ui.text(unit, { size: 11, color: "text-muted", noWrap: true })]
		: [control];
	return ui.settingsRow(
		{ id: "signal." + key, title: title, description: env.t("row." + key + ".description") },
		ui.row({ gap: 6, align: "center", justify: "end", w: 240 }, children),
	);
}

const HEX_KEYS = ["motionHex", "statusHex"];

// Text settings save as you type: no Apply button, nothing lost when focus moves away.
function textRow(view, env, key, placeholder) {
	const id = "text:" + key;
	const isNew = env.editors[id] === undefined;
	const editor = editorFor(env, id, String(env.prefs.Get()[key] ?? ""));
	if (isNew) {
		editor.Changed.Connect((text) => {
			// A colour half typed is not a colour yet: saving it would replace the one in use with the default.
			if (HEX_KEYS.includes(key) && Prefs.hex(text, null) === null) {
				return;
			}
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
	// One line per slot: repeating the hint under all six rows doubled the section's height.
	for (let i = 1; i <= Prefs.SLOTS[screen]; i++) {
		rows.push(selectRow(view, env, screen + "W" + i, values, "widget", env.t("row.widget", { n: i }), ""));
	}
}

function colorRows(view, env, rows, key, hexKey) {
	rows.push(selectRow(view, env, key, Prefs.COLOR_NAMES, "color"));
	if (env.prefs.Get()[key] === "custom") {
		rows.push(textRow(view, env, hexKey, "#3FB950"));
	}
}

// Live preview of Home or New session. Its two tabs also choose whose settings show under it.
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

// The preview redraws this page while something moves in it; a list is built again only when a setting,
// a text field, the language or the theme changes.
function calm(view, env, key, build) {
	return view != null && typeof view.Memo === "function" ? view.Memo(key, env.version(), build) : build();
}

function render(view, env) {
	const p = env.prefs.Get();
	// One screen at a time: the tabs over the preview choose which one the page is about.
	const home = env.previewScreen !== "draft";
	const homeList = () => {
		const homeRows = [switchRow(view, env, "home")];
		if (p.home) {
			homeRows.push(textRow(view, env, "userName", "Ada"));
			homeRows.push(textRow(view, env, "titleText", env.t("row.titleText.placeholder")));
			homeRows.push(selectRow(view, env, "homeCenter", Prefs.CENTERS, "center", env.t("row.center"), env.t("row.center.description")));
			homeRows.push(selectRow(view, env, "homeMotion", Prefs.MOTIONS, "motion", env.t("row.motion"), env.t("row.motion.description")));
			widgetRows(view, env, homeRows, "home");
		}
		return ui.settingsList({ key: "sg-home", title: env.t("section.home") }, homeRows);
	};
	const draftList = () => {
		const draftRows = [switchRow(view, env, "newSession")];
		if (p.newSession) {
			draftRows.push(selectRow(view, env, "draftCenter", Prefs.CENTERS, "center", env.t("row.center"), env.t("row.center.description")));
			draftRows.push(selectRow(view, env, "draftMotion", Prefs.MOTIONS, "motion", env.t("row.motion"), env.t("row.motion.description")));
			draftRows.push(selectRow(view, env, "draftLayout", Prefs.LAYOUTS, "layout", env.t("row.layout"), env.t("row.layout.description")));
			draftRows.push(selectRow(view, env, "draftRows", Prefs.ROWS, "rows", env.t("row.rows"), env.t("row.rows.description")));
			widgetRows(view, env, draftRows, "draft");
		}
		return ui.settingsList({ key: "sg-draft", title: env.t("section.newSession") }, draftRows);
	};
	const styleList = () => {
		const styleRows = [
			selectRow(view, env, "theme", Prefs.THEMES, "theme"),
			switchRow(view, env, "fullPage"),
			switchRow(view, env, "depth"),
			switchRow(view, env, "separators"),
			sliderRow(view, env, "motionIntensity", 0, 200, 10, "%"),
		];
		colorRows(view, env, styleRows, "motionColor", "motionHex");
		colorRows(view, env, styleRows, "statusColor", "statusHex");
		styleRows.push(sliderRow(view, env, "fadeSeconds", 0, 60, 1, "s"));
		styleRows.push(switchRow(view, env, "respectReducedMotion"));
		return ui.settingsList({ key: "sg-style", title: env.t("section.style") }, styleRows);
	};
	return ui.col({ w: "full", gap: 16 }, [
		previewBlock(view, env),
		home ? calm(view, env, "sg-home-memo", homeList) : calm(view, env, "sg-draft-memo", draftList),
		calm(view, env, "sg-style-memo", styleList),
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
	for (const key of ["home", "userName", "titleText", "newSession", "theme", "fullPage", "depth", "separators", "motionIntensity", "motionColor", "statusColor", "fadeSeconds", "respectReducedMotion"]) {
		out.push({ id: "signal." + key, title: env.t("row." + key), keywords: "signal " + key });
	}
	return out;
}

M.render = render;
M.entries = entries;

module.exports = M;
