--!strict
-- Signal settings: native rows only.

local ui = require("@opencode/ui")
local Prefs = require("./prefs")
local Widgets = require("./widgets")

local M = {}

local function switchRow(view: any, env: any, key: string): any
	local title = env.t("row." .. key)
	return ui.settingsRow({ id = "signal." .. key, title = title, description = env.t("row." .. key .. ".description") }, ui.switch({
		key = "sg-switch-" .. key,
		checked = env.prefs:Get()[key] == true,
		label = title,
		onChange = view:Handler(function(event: any)
			env.patch({ [key] = event.checked == true })
		end),
	}))
end

-- A slot row keeps the host's shortest height; the wider select leaves room for the longest
-- widget name in either language ("Cuadrícula de actividad").
local COMPACT_ROW_H = 44
local COMPACT_SELECT_W = 240

local function selectRow(view: any, env: any, key: string, values: { string }, prefix: string?, title: string?, description: string?): any
	local opts = {}
	for _, value in values do
		table.insert(opts, { value = value, label = env.t((prefix or key) .. "." .. value) })
	end
	local rowTitle = title or env.t("row." .. key)
	local props: any = {
		id = "signal." .. key,
		title = rowTitle,
	}
	-- An empty string asks for the compact row: no description line, and the shortest height the
	-- host gives a row, so six widget slots take 270 px instead of 585.
	if description == "" then
		props.h = COMPACT_ROW_H
	else
		props.description = description or env.t("row." .. key .. ".description")
	end
	return ui.settingsRow(props, ui.select({
		key = "sg-select-" .. key,
		label = rowTitle,
		w = if description == "" then COMPACT_SELECT_W else 170,
		options = opts,
		value = tostring(env.prefs:Get()[key]),
		onChange = view:Handler(function(event: any)
			if event.value then
				env.patch({ [key] = event.value })
			end
		end),
	}))
end

local function editorFor(env: any, key: string, value: string): any
	local editor = env.editors[key]
	if not editor then
		editor = env.ctx:CreateEditor(value)
		env.editors[key] = editor
	end
	local focused = editor.Focused ~= nil and editor:Focused()
	if not focused and editor:Text() ~= value then
		task.defer(function()
			if not (editor.Focused ~= nil and editor:Focused()) then
				editor:SetText(value)
			end
		end)
	end
	return editor
end

local function numberRow(view: any, env: any, key: string, min: number, max: number, step: number, unit: string): any
	local title = env.t("row." .. key)
	local value = tonumber(env.prefs:Get()[key]) or min
	local editor = editorFor(env, "num:" .. key, tostring(value))
	local function set(n: number)
		env.patch({ [key] = math.clamp(math.floor(n + 0.5), min, max) })
	end
	return ui.settingsRow({ id = "signal." .. key, title = title, description = env.t("row." .. key .. ".description") }, ui.row({ gap = 2, align = "center", justify = "end" }, {
		ui.iconButton({
			key = "sg-dec-" .. key,
			icon = "minus",
			label = title .. " -",
			variant = "ghost",
			size = "small",
			onPress = view:Handler(function()
				set(value - step)
			end),
		}),
		ui.field({
			key = "sg-num-" .. key,
			editor = editor,
			variant = "bare",
			w = 48,
			label = title,
			dir = "rtl",
			onSubmit = view:Handler(function(event: any)
				local n = tonumber((string.gsub(event.text or "", ",", ".")))
				if n then
					set(n)
				end
			end),
		}),
		ui.text(unit, { size = 11, color = "text-muted", noWrap = true }),
		ui.iconButton({
			key = "sg-inc-" .. key,
			icon = "plus",
			label = title .. " +",
			variant = "ghost",
			size = "small",
			onPress = view:Handler(function()
				set(value + step)
			end),
		}),
	}))
end

-- Text settings save as you type: no Apply button, nothing lost when focus moves away.
local function textRow(view: any, env: any, key: string, placeholder: string): any
	local id = "text:" .. key
	local isNew = env.editors[id] == nil
	local editor = editorFor(env, id, tostring(env.prefs:Get()[key] or ""))
	if isNew then
		editor.Changed:Connect(function(text: string)
			if env.prefs:Get()[key] ~= text then
				env.patch({ [key] = text })
			end
		end)
	end
	return ui.settingsRow({ id = "signal." .. key, title = env.t("row." .. key), description = env.t("row." .. key .. ".description") }, ui.field({
		key = "sg-field-" .. key,
		editor = editor,
		w = 200,
		placeholder = placeholder,
	}))
end

local function widgetRows(view: any, env: any, rows: { any }, screen: string)
	local values = { "none" }
	for _, id in Widgets.ids do
		table.insert(values, id)
	end
	-- One line per slot: repeating the hint under all six rows doubled the section's height.
	for i = 1, Prefs.SLOTS[screen] do
		table.insert(rows, selectRow(view, env, screen .. "W" .. i, values, "widget", env.t("row.widget", { n = i }), ""))
	end
end

local function colorRows(view: any, env: any, rows: { any }, key: string, hexKey: string)
	table.insert(rows, selectRow(view, env, key, Prefs.COLOR_NAMES, "color"))
	if env.prefs:Get()[key] == "custom" then
		table.insert(rows, textRow(view, env, hexKey, "#3FB950"))
	end
end

-- Live preview of Home or New session, with a two-button switch between them.
local function previewBlock(view: any, env: any): any
	env.previewChanged:Version()
	local function tab(screen: string, text: string): any
		return ui.button({
			key = "sg-preview-" .. screen,
			text = text,
			size = "small",
			variant = if env.previewScreen == screen then "neutral" else "ghost",
			onPress = view:Handler(function()
				if env.previewScreen ~= screen then
					env.previewScreen = screen
					env.previewChanged:Fire()
				end
			end),
		})
	end
	return ui.col({ w = "full", gap = 10 }, {
		ui.row({ w = "full", gap = 6, align = "center" }, {
			ui.text(env.t("preview.title"), { size = 13, weight = "medium", color = "text-strong" }),
			ui.spacer({ grow = 1 }),
			tab("home", env.t("section.home")),
			tab("draft", env.t("section.newSession")),
		}),
		env.preview(view, env.previewScreen),
	})
end

function M.render(view: any, env: any): any
	local p = env.prefs:Get()
	local homeRows = { switchRow(view, env, "home") }
	if p.home then
		table.insert(homeRows, textRow(view, env, "userName", "Jala"))
		table.insert(homeRows, textRow(view, env, "titleText", env.t("row.titleText.placeholder")))
		table.insert(homeRows, selectRow(view, env, "homeCenter", Prefs.CENTERS, "center", env.t("row.center"), env.t("row.center.description")))
		table.insert(homeRows, selectRow(view, env, "homeMotion", Prefs.MOTIONS, "motion", env.t("row.motion"), env.t("row.motion.description")))
		widgetRows(view, env, homeRows, "home")
	end
	local draftRows = { switchRow(view, env, "newSession") }
	if p.newSession then
		table.insert(draftRows, selectRow(view, env, "draftCenter", Prefs.CENTERS, "center", env.t("row.center"), env.t("row.center.description")))
		table.insert(draftRows, selectRow(view, env, "draftMotion", Prefs.MOTIONS, "motion", env.t("row.motion"), env.t("row.motion.description")))
		table.insert(draftRows, selectRow(view, env, "draftLayout", Prefs.LAYOUTS, "layout", env.t("row.layout"), env.t("row.layout.description")))
		table.insert(draftRows, selectRow(view, env, "draftRows", Prefs.ROWS, "rows", env.t("row.rows"), env.t("row.rows.description")))
		widgetRows(view, env, draftRows, "draft")
	end
	local styleRows = {
		selectRow(view, env, "theme", Prefs.THEMES, "theme"),
		switchRow(view, env, "depth"),
		switchRow(view, env, "separators"),
		numberRow(view, env, "motionIntensity", 0, 200, 10, "%"),
	}
	colorRows(view, env, styleRows, "motionColor", "motionHex")
	colorRows(view, env, styleRows, "statusColor", "statusHex")
	table.insert(styleRows, numberRow(view, env, "fadeSeconds", 0, 60, 1, "s"))
	table.insert(styleRows, switchRow(view, env, "respectReducedMotion"))
	return ui.col({ w = "full", gap = 16 }, {
		previewBlock(view, env),
		ui.settingsList({ title = env.t("section.style") }, styleRows),
		ui.settingsList({ title = env.t("section.home") }, homeRows),
		ui.settingsList({ title = env.t("section.newSession") }, draftRows),
		ui.row({ w = "full" }, {
			ui.button({
				text = env.t("action.reset"),
				variant = "neutral",
				size = "small",
				onPress = view:Handler(function()
					env.onReset()
				end),
			}),
		}),
	})
end

function M.entries(env: any): any
	local entries = {}
	for _, key in { "home", "userName", "titleText", "newSession", "theme", "depth", "separators", "motionIntensity", "motionColor", "statusColor", "fadeSeconds", "respectReducedMotion" } do
		table.insert(entries, { id = "signal." .. key, title = env.t("row." .. key), keywords = "signal " .. key })
	end
	return entries
end

return M
