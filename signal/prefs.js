// Signal preferences. Plain data, saved by the host's Store.

const Widgets = require("./widgets");
const utf8 = require("./utf8");

const M = {};

M.COLORS = {
	green: "#3FB950",
	mint: "#2DD4BF",
	cyan: "#22D3EE",
	blue: "#60A5FA",
	violet: "#A78BFA",
	amber: "#F59E0B",
	rose: "#FB7185",
};
M.COLOR_NAMES = ["green", "mint", "cyan", "blue", "violet", "amber", "rose", "ink", "custom"];
M.MOTIONS = ["aurora", "swarm", "contours", "halftone", "dither", "ripple", "constellation", "rain", "lattice", "scan", "orbits", "trails", "synapse", "plexus", "globe", "none"];
// Widget slots per screen: Home has room for six, New session sits under the composer.
M.SLOTS = { home: 6, draft: 4 };
M.LAYOUTS = ["flank", "stack"];
// New session rows: every card, or only the first row (short windows cut the second).
M.ROWS = ["all", "one"];
// Surfaces, not layouts: `ink` adds nothing over the page (the lists call it None), `aurora` sets the
// field in colour and the cards in glass. The living field is a setting of its own, whatever the theme.
// Add an id here and its name in both locales to offer another one.
M.THEMES = ["ink", "aurora", "lava", "blood", "jump", "stars", "terminator1"];
M.CENTERS = ["tokens", "sessions", "cost", "tokensWeek", "sessionsWeek", "costWeek", "streak", "limits", "clock", "none"];

M.DEFAULTS = {
	home: true,
	newSession: true,
	userName: "",
	titleText: "",
	homeMotion: "aurora",
	homeCenter: "tokens",
	homeW1: "models",
	homeW2: "heatmap",
	homeW3: "rhythm",
	homeW4: "none",
	homeW5: "none",
	homeW6: "none",
	draftMotion: "swarm",
	draftLayout: "flank",
	draftRows: "all",
	draftCenter: "tokens",
	draftW1: "models",
	draftW2: "active",
	draftW3: "none",
	draftW4: "none",
	separators: false,
	theme: "ink",
	fullPage: true,
	depth: true,
	motionIntensity: 100,
	motionColor: "ink",
	motionHex: "#7C86FF",
	statusColor: "green",
	statusHex: "#3FB950",
	fadeSeconds: 4,
	respectReducedMotion: true,
};

// Luau tostring(x or ""): nil and false become "".
function str(value) {
	if (value === undefined || value === null || value === false) {
		return "";
	}
	return String(value);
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

function oneOf(value, list, fallback) {
	for (const item of list) {
		if (value === item) {
			return item;
		}
	}
	return fallback;
}

function hex(value, fallback) {
	const h = str(value).replace(/[#\s]/g, "").toUpperCase();
	if (h.length === 6 && /^[0-9A-F]+$/.test(h)) {
		return "#" + h;
	}
	return fallback;
}

function clamp(x, a, b) {
	return Math.min(Math.max(x, a), b);
}

function resolve(value) {
	const out = { ...M.DEFAULTS };
	if (typeof value === "object" && value !== null) {
		for (const [key, def] of Object.entries(M.DEFAULTS)) {
			const v = value[key];
			if (v !== undefined && v !== null && typeof v === typeof def) {
				out[key] = v;
			}
		}
	}
	out.homeMotion = oneOf(out.homeMotion, M.MOTIONS, M.DEFAULTS.homeMotion);
	out.draftMotion = oneOf(out.draftMotion, M.MOTIONS, M.DEFAULTS.draftMotion);
	out.homeCenter = oneOf(out.homeCenter, M.CENTERS, "tokens");
	out.draftCenter = oneOf(out.draftCenter, M.CENTERS, "tokens");
	out.draftLayout = oneOf(out.draftLayout, M.LAYOUTS, M.DEFAULTS.draftLayout);
	out.draftRows = oneOf(out.draftRows, M.ROWS, M.DEFAULTS.draftRows);
	out.theme = oneOf(out.theme, M.THEMES, "ink");
	out.motionColor = oneOf(out.motionColor, M.COLOR_NAMES, "ink");
	out.statusColor = oneOf(out.statusColor, M.COLOR_NAMES, "green");
	out.motionHex = hex(out.motionHex, M.DEFAULTS.motionHex);
	out.statusHex = hex(out.statusHex, M.DEFAULTS.statusHex);
	for (const screen of ["home", "draft"]) {
		for (let i = 1; i <= M.SLOTS[screen]; i++) {
			const key = screen + "W" + i;
			if (out[key] !== "none" && !Widgets.byId[out[key]]) {
				out[key] = "none";
			}
		}
	}
	out.motionIntensity = clamp(Math.floor(tonumber(out.motionIntensity) ?? 100), 0, 200);
	out.fadeSeconds = clamp(Math.floor(tonumber(out.fadeSeconds) ?? 4), 0, 60);
	// Luau string.sub counted bytes: keep the byte budget, never half a character.
	out.userName = utf8.cut(str(out.userName), 40);
	out.titleText = utf8.cut(str(out.titleText), 80);
	return out;
}

M.resolve = resolve;
M.hex = hex;

module.exports = M;
