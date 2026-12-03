--!strict
-- Signal for official OpenCode Rune 1.15.
--
-- Two slots and nothing else: the Home block (home.main, above the session list) and a living
-- dot-matrix field under the New session composer (new-session.composer.after, the only slot on
-- that screen). Official APIs only: Sessions, Models, Images:CreateSurface, the Store.

local plugin = require("@opencode/plugin")
local Prefs = require("@self/prefs")
local Signal = require("@self/signal")
local Settings = require("@self/settings")

return plugin.defineWindow(function(ctx: any)
	local i18n = ctx:GetService("I18n")
	local store = ctx:GetService("Store")
	local theme = ctx:GetService("Theme")
	local app = ctx:GetService("App")
	local images = ctx:GetService("Images")
	local system = ctx:GetService("System")
	local layout = ctx:GetService("Layout")
	local sessions = ctx:GetService("Sessions")
	local models = ctx:GetService("Models")

	local function t(key: string, args: any?): string
		return i18n:T(key, args)
	end

	local prefs = store:Value("prefs", Prefs.DEFAULTS)
	prefs:Set(Prefs.resolve(prefs:Get()))
	local changed = ctx:CreateSignal()
	local tick = ctx:CreateSignal()
	local running = true

	local function patch(values: any)
		local nextValue = table.clone(prefs:Get())
		for key, value in values do
			nextValue[key] = value
		end
		prefs:Set(Prefs.resolve(nextValue))
		changed:Fire()
	end

	local signal = Signal.new({
		images = images,
		system = system,
		theme = theme,
		sessions = sessions,
		models = models,
		i18n = i18n,
		t = t,
		tick = tick,
		changed = changed,
		prefs = prefs,
		layout = layout,
		composer = ctx:GetService("Composer"),
		server = ctx:GetService("Server"),
	})

	prefs.Changed:Connect(function()
		changed:Fire()
	end)
	sessions.Changed:Connect(function()
		changed:Fire()
	end)

	-- One driver: 30 fps for the ink mist while Home or New session was just drawn, a tick a
	-- second under reduced motion (clock and "ago" times), an idle 2 Hz check otherwise.
	task.spawn(function()
		while running do
			local p = prefs:Get()
			local reduced = p.respectReducedMotion and app:ReducedMotion()
			local shown = (p.newSession and signal.draftVisible()) or (p.home and signal.homeVisible()) or signal.previewVisible()
			if shown and not reduced then
				tick:Fire()
				task.wait(1 / 30)
			elseif shown then
				tick:Fire()
				task.wait(1)
			else
				task.wait(0.5)
			end
		end
	end)

	ctx.Disposing:Connect(function()
		running = false
		signal.reset()
	end)

	ctx:AddSlot({
		id = "signal-home",
		at = "home.main",
		order = 0,
		render = function(view: any, props: any): any
			local p = prefs:Get()
			if not p.home then
				return nil
			end
			return signal.home(p, { directory = props and props.directory }, view)
		end,
	})

	ctx:AddSlot({
		id = "signal-new-session",
		at = "new-session.composer.after",
		order = 0,
		render = function(view: any, _props: any): any
			local p = prefs:Get()
			if not p.newSession then
				return nil
			end
			return signal.newSession(p, view)
		end,
	})

	local settingsEnv = {
		ctx = ctx,
		prefs = prefs,
		patch = patch,
		t = t,
		editors = {},
		previewScreen = "home",
		previewChanged = ctx:CreateSignal(),
		preview = function(view: any, screen: string): any
			return signal.preview(prefs:Get(), view, screen)
		end,
		onReset = function()
			prefs:Set(Prefs.resolve(Prefs.DEFAULTS))
			changed:Fire()
		end,
	}

	-- A change to one screen's settings turns the preview to that screen.
	settingsEnv.patch = function(values: any)
		for key in values do
			local screen = if string.sub(key, 1, 5) == "draft" or key == "newSession"
				then "draft"
				elseif string.sub(key, 1, 4) == "home" or key == "userName" or key == "titleText" then "home"
				else nil
			if screen and screen ~= settingsEnv.previewScreen then
				settingsEnv.previewScreen = screen
				settingsEnv.previewChanged:Fire()
			end
		end
		patch(values)
	end

	ctx:AddSettingsPage({
		id = "signal",
		title = t("page.title"),
		description = t("page.description"),
		icon = "window-analytics",
		entries = Settings.entries(settingsEnv),
		render = function(view: any): any
			return Settings.render(view, settingsEnv)
		end,
	})

	ctx:AddCommand({
		id = "toggle",
		title = t("command.toggle"),
		description = t("command.toggle.description"),
		group = t("group.appearance"),
		section = "general",
		run = function()
			local p = prefs:Get()
			local on = not (p.home or p.newSession)
			patch({ home = on, newSession = on })
		end,
	})

	ctx:AddCommand({
		id = "settings",
		title = t("command.settings"),
		description = t("command.settings.description"),
		group = t("group.appearance"),
		section = "general",
		run = function()
			layout:OpenSettings("signal")
		end,
	})
end)
