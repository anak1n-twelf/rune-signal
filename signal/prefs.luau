--!strict
-- Signal preferences. Plain data, saved by the host's Store.

local Widgets = require("./widgets")

local M = {}

M.COLORS = {
	green = "#3FB950",
	mint = "#2DD4BF",
	cyan = "#22D3EE",
	blue = "#60A5FA",
	violet = "#A78BFA",
	amber = "#F59E0B",
	rose = "#FB7185",
}
M.COLOR_NAMES = { "green", "mint", "cyan", "blue", "violet", "amber", "rose", "ink", "custom" }
M.MOTIONS = { "aurora", "swarm", "contours", "halftone", "dither", "ripple", "constellation", "rain", "lattice", "scan", "orbits", "trails", "synapse", "plexus", "globe", "none" }
-- Widget slots per screen: Home has room for six, New session sits under the composer.
M.SLOTS = { home = 6, draft = 4 }
M.LAYOUTS = { "flank", "stack" }
-- New session rows: every card, or only the first row (short windows cut the second).
M.ROWS = { "all", "one" }
-- Surfaces, not layouts: `ink` is the e-ink look, `aurora` sets the field in colour and the
-- cards in glass. Add an id here and its name in both locales to offer another one.
M.THEMES = { "ink", "aurora", "lava" }
M.CENTERS = { "tokens", "sessions", "cost", "none" }

M.DEFAULTS = {
	home = true,
	newSession = true,
	userName = "",
	titleText = "",
	homeMotion = "aurora",
	homeCenter = "tokens",
	homeW1 = "models",
	homeW2 = "heatmap",
	homeW3 = "rhythm",
	homeW4 = "none",
	homeW5 = "none",
	homeW6 = "none",
	draftMotion = "swarm",
	draftLayout = "flank",
	draftRows = "all",
	draftCenter = "tokens",
	draftW1 = "models",
	draftW2 = "active",
	draftW3 = "none",
	draftW4 = "none",
	separators = false,
	theme = "ink",
	depth = true,
	motionIntensity = 100,
	motionColor = "ink",
	motionHex = "#7C86FF",
	statusColor = "green",
	statusHex = "#3FB950",
	fadeSeconds = 4,
	respectReducedMotion = true,
}

local function oneOf(value: any, list: { string }, fallback: string): string
	for _, item in list do
		if value == item then
			return item
		end
	end
	return fallback
end

local function hex(value: any, fallback: string): string
	local h = string.upper(string.gsub(tostring(value or ""), "[#%s]", ""))
	if #h == 6 and string.match(h, "^%x+$") then
		return "#" .. h
	end
	return fallback
end

function M.resolve(value: any?): any
	local out = table.clone(M.DEFAULTS)
	if type(value) == "table" then
		for key, default in M.DEFAULTS do
			local v = value[key]
			if v ~= nil and type(v) == type(default) then
				out[key] = v
			end
		end
	end
	out.homeMotion = oneOf(out.homeMotion, M.MOTIONS, M.DEFAULTS.homeMotion)
	out.draftMotion = oneOf(out.draftMotion, M.MOTIONS, M.DEFAULTS.draftMotion)
	out.homeCenter = oneOf(out.homeCenter, M.CENTERS, "tokens")
	out.draftCenter = oneOf(out.draftCenter, M.CENTERS, "tokens")
	out.draftLayout = oneOf(out.draftLayout, M.LAYOUTS, M.DEFAULTS.draftLayout)
	out.draftRows = oneOf(out.draftRows, M.ROWS, M.DEFAULTS.draftRows)
	out.theme = oneOf(out.theme, M.THEMES, "ink")
	out.motionColor = oneOf(out.motionColor, M.COLOR_NAMES, "ink")
	out.statusColor = oneOf(out.statusColor, M.COLOR_NAMES, "green")
	out.motionHex = hex(out.motionHex, M.DEFAULTS.motionHex)
	out.statusHex = hex(out.statusHex, M.DEFAULTS.statusHex)
	for _, screen in { "home", "draft" } do
		for i = 1, M.SLOTS[screen] do
			local key = screen .. "W" .. i
			if out[key] ~= "none" and not Widgets.byId[out[key]] then
				out[key] = "none"
			end
		end
	end
	out.motionIntensity = math.clamp(math.floor(tonumber(out.motionIntensity) or 100), 0, 200)
	out.fadeSeconds = math.clamp(math.floor(tonumber(out.fadeSeconds) or 4), 0, 60)
	out.userName = string.sub(tostring(out.userName or ""), 1, 40)
	out.titleText = string.sub(tostring(out.titleText or ""), 1, 80)
	return out
end

return M
