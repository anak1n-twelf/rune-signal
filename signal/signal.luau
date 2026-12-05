--!strict
-- "Signal": the Home block and the New session screen in the OpenCode voice. Official 1.15
-- only (home.main and new-session.composer.after, ui.* nodes and Images:CreateSurface).
--
-- One ink, OpenMono and the app's icons, with two themes over it: `ink` is the e-ink look the
-- plugin shipped with, `aurora` puts colour under the field and glass in the cards. Both
-- screens share a hero: a faded number over a living background (ink aurora, a swarm of fine
-- dots or contour lines) with up to six widgets on Home and four on New session from
-- widgets.luau. In ink the session square is the only colour: it glows while sessions
-- think and fades to grey when they stop.

local ui = require("@opencode/ui")
local Widgets = require("./widgets")
local Prefs = require("./prefs")

local M = {}

local DAY = 86400000
local HOUR = 3600000
local N = 84 -- 12 weeks of days kept for the grid

local function parseHex(hex: string): (number, number, number)
	local h = string.gsub(tostring(hex or ""), "#", "")
	local r = tonumber(string.sub(h, 1, 2), 16) or 124
	local g = tonumber(string.sub(h, 3, 4), 16) or 134
	local b = tonumber(string.sub(h, 5, 6), 16) or 255
	return r, g, b
end

function M.new(env: any)
	local images = env.images
	local system = env.system
	local theme = env.theme
	local sessions = env.sessions
	local models = env.models
	local i18n = env.i18n
	local t = env.t
	local tick = env.tick
	local changed = env.changed
	local layoutService = env.layout

	-- Rune gives a plugin no window size, only Layout:Narrow (the phone-width layout). Narrow windows
	-- get a two-column grid and no flank, so the cards never pile up in a wrapped row.
	local function narrowWindow(): boolean
		local ok, narrow = pcall(function()
			return layoutService ~= nil and layoutService:Narrow() == true
		end)
		return ok and narrow == true
	end
	local prefs = env.prefs

	local state: any = { cache = nil, fieldId = nil, fieldBuf = nil, lastDraft = 0, lastHome = 0 }

	local function now(): number
		return tonumber(system:Now()) or 0
	end

	local function accent(): (number, number, number)
		return parseHex(tostring(theme:Resolve("accent") or "#7C86FF"))
	end

	local function hexA(r: number, g: number, b: number, a: number): any
		return ui.hex(string.format("#%02X%02X%02X%02X", r, g, b, math.clamp(math.floor(a), 0, 255)))
	end

	local function modelName(provider: any, modelId: any): string
		local ok, info = pcall(function()
			return models:Get(tostring(provider or ""), tostring(modelId or ""))
		end)
		if ok and info and info.modelName then
			return info.modelName
		end
		return tostring(modelId or provider or "?")
	end

	local function compact(value: number): string
		return i18n:Number(value, { notation = "compact", style = "decimal", maxFraction = 1 })
	end

	local function money(value: number): string
		return i18n:Number(value, {
			style = "currency",
			currency = "USD",
			maxFraction = 2,
			localePattern = true,
		})
	end

	-- ── Token ledger ────────────────────────────────────────────────────────────────────────
	-- Session.usage is the context size at a session's last step, not a running total, so
	-- summing it jumps up and down. Real per-day totals come from the server's stats endpoint
	-- (the one go-usage reads): finished days once, today every 15 s while shown and right
	-- after a session stops thinking. Tokens are everything the provider processed: input,
	-- output, reasoning and cache traffic, as go-usage counts them.

	local server = env.server
	local LEDGER_DAYS = 14
	state.ledger = {}

	local function processed(tokens: any): number
		if type(tokens) ~= "table" then
			return 0
		end
		local cache = if type(tokens.cache) == "table" then tokens.cache else {}
		return (tonumber(tokens.input) or 0)
			+ (tonumber(tokens.output) or 0)
			+ (tonumber(tokens.reasoning) or 0)
			+ (tonumber(cache.read) or 0)
			+ (tonumber(cache.write) or 0)
	end

	local function fetchDay(from: number, to: number): any
		local path = string.format("/api/experimental/session/stats?from=%d&to=%d&tools=none", from, to)
		local ok, res = pcall(server.RequestAsync, server, "GET", path)
		if not ok or type(res) ~= "table" or not res.ok or type(res.json) ~= "table" or type(res.json.data) ~= "table" then
			return nil
		end
		local tokens, cost = 0, 0
		local list = res.json.data.models
		if type(list) == "table" then
			for _, usage in list do
				tokens += processed(usage.tokens)
				cost += tonumber(usage.cost) or 0
			end
		end
		return { tokens = tokens, cost = cost }
	end

	local function dayStart(nowMs: number): number
		local offset = tonumber(system:UtcOffset(nowMs)) or 0
		return math.floor((nowMs + offset * 1000) / DAY) * DAY - offset * 1000
	end

	local function refreshLedger()
		if state.ledgerBusy then
			return
		end
		state.ledgerBusy = true
		local nowMs = now()
		local today = dayStart(nowMs)
		for i = 0, LEDGER_DAYS - 1 do
			if state.disposed then
				break
			end
			local from = today - i * DAY
			if i == 0 or not state.ledger[from] then
				local entry = fetchDay(from, if i == 0 then nowMs else from + DAY)
				if entry then
					state.ledger[from] = entry
				elseif i == 0 then
					break -- endpoint missing or server down: try again next round
				end
			end
		end
		state.ledgerBusy = false
		state.cache = nil
		changed:Fire()
	end

	if server then
		task.spawn(function()
			local lastAt = -math.huge
			local lastBusy = 0
			while not state.disposed do
				local t0 = now()
				local shown = t0 - state.lastHome < 1500 or t0 - state.lastDraft < 1500 or t0 - (state.lastPreview or 0) < 1500
				local busy = state.busyCount or 0
				if t0 - lastAt > (if shown then 15000 else 120000) or busy < lastBusy then
					lastAt = t0
					refreshLedger()
				end
				lastBusy = busy
				task.wait(1)
			end
		end)
	end

	-- ── Go limits ───────────────────────────────────────────────────────────────────────────
	-- The OpenCode Go allowance, read once for the whole plugin the way go-usage's store does it:
	-- one request in flight, every 30 s while a visible Signal screen holds a limits or hourly widget and none otherwise,
	-- the last good reading kept (and marked stale) when a read fails, never a yield in render.
	-- The endpoint is the local OpenCode server this plugin already talks to; no Http, no keys and
	-- nothing leaves the machine. The arithmetic is go-usage's model: windowStart, viewWindow,
	-- viewWindows, tightest, shownPercent and level.

	local LIMITS_PATH = "/api/experimental/usage/limits"
	local LIMITS_EVERY = 30000
	local LIMIT_KEYS = { "rolling", "weekly", "monthly" }

	state.limits = { info = nil, failed = false, updatedAt = 0 }
	state.limitsBusy = false
	state.limitsView = nil
	state.limitsBucket = -1
	state.limitsWanted = -math.huge
	-- Our own readings of the five-hour window, newest last: the endpoint only gives the current
	-- reading, so the Hourly widget draws the history this plugin has sampled while it was on screen.
	state.hourHist = {}
	local HOUR_BUCKETS = 20 -- 20 bars of 15 minutes over the five hours
	local BUCKET_MS = 15 * 60000

	-- Luau does not hoist the two generic helpers signal.js keeps further down the file, so they
	-- live here: a table read as a list (arrays and JSON objects alike) and the JS `str` (nil and
	-- false read as "", everything else as tostring).
	local function str(value: any): string
		if value == nil or value == false then
			return ""
		end
		return tostring(value)
	end

	local function listOf(value: any): { any }
		if type(value) ~= "table" then
			return {}
		end
		local out = {}
		for _, item in value do
			table.insert(out, item)
		end
		return out
	end

	local function daysInMonth(year: number, month: number): number
		if month < 1 then
			year -= 1
			month += 12
		end
		local lengths = { 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 }
		if month == 2 and ((year % 4 == 0 and year % 100 ~= 0) or year % 400 == 0) then
			return 29
		end
		return lengths[month]
	end

	-- Days since the Unix epoch for a proleptic Gregorian date (Howard Hinnant's days_from_civil).
	local function daysFromCivil(y: number, m: number, d: number): number
		if m <= 2 then
			y -= 1
		end
		local era = math.floor((if y >= 0 then y else y - 399) / 400)
		local yoe = y - era * 400
		local mp = (m + 9) % 12 -- Lua's % is already floored: it is the fmod signal.js spells out
		local doy = math.floor((153 * mp + 2) / 5) + d - 1
		local doe = yoe * 365 + math.floor(yoe / 4) - math.floor(yoe / 100) + doy
		return era * 146097 + doe - 719468
	end

	-- When a window started: 5 hours or 7 days before its reset, one UTC calendar month for the
	-- monthly one (clamped to the shorter month's last day).
	local function limitStart(key: string, resetsAt: number): number
		if key == "rolling" then
			return resetsAt - 5 * HOUR
		end
		if key == "weekly" then
			return resetsAt - 7 * DAY
		end
		local at = os.date("!*t", math.floor(resetsAt / 1000)) :: any
		local year = at.year
		local month = at.month - 1
		if month < 1 then
			year -= 1
			month += 12
		end
		local day = math.min(at.day, daysInMonth(year, month))
		return daysFromCivil(year, month, day) * DAY + resetsAt % DAY
	end

	-- One window with its pace: usage compared with how much of the window has passed.
	local function windowView(key: string, meter: any, nowMs: number): any
		local used = math.clamp(tonumber(meter.percent) or 0, 0, 100)
		local reset = tonumber(meter.resetsAt)
		local resetsAt = if reset ~= nil then reset else nowMs
		local limited = meter.limited == true
		local start = limitStart(key, resetsAt)
		local length = math.max(1, resetsAt - start)
		local elapsed = math.clamp(((nowMs - start) / length) * 100, 0, 100)
		local delta = used - elapsed
		local pace = if limited
			then "limited"
			elseif used < 1 then "idle"
			elseif delta > 10 then "ahead"
			elseif delta < -10 then "under"
			else "even"
		-- Projecting from the first sliver of a window is noise, so only project past 10% elapsed and 20% used.
		local runsOutAt: number? = nil
		if not limited and used >= 20 and used < 100 and elapsed >= 10 then
			local perMs = used / math.max(1, nowMs - start)
			local at = nowMs + (100 - used) / perMs
			if at < resetsAt then
				runsOutAt = at
			end
		end
		local level = if limited or used >= 90 then 2 elseif used >= 75 or (runsOutAt ~= nil and used >= 50) then 1 else 0
		return {
			key = key,
			used = used,
			left = 100 - used,
			elapsed = elapsed,
			limited = limited,
			resetsAt = resetsAt,
			pace = pace,
			runsOutAt = runsOutAt,
			level = level,
		}
	end

	-- The window that binds first: a limited one, else the highest level, else the most used, else
	-- the one that runs out soonest.
	local function tightestWindow(windows: { any }): any
		local list = {}
		for _, w in windows do
			table.insert(list, w)
		end
		local function less(a: any, b: any): boolean
			if a.limited ~= b.limited then
				return a.limited == true
			end
			if a.level ~= b.level then
				return a.level > b.level
			end
			if a.used ~= b.used then
				return a.used > b.used
			end
			return (a.runsOutAt or math.huge) < (b.runsOutAt or math.huge)
		end
		table.sort(list, less)
		return list[1]
	end

	-- Console budgets (`data.budgets[]`): label plus spent of limit, as go-usage's report row.
	local function budgetViews(info: any): { any }
		local out = {}
		local budgets = if type(info) == "table" then info.budgets else nil
		for _, b in listOf(budgets) do
			if type(b) == "table" then
				local limit = tonumber(b.limit) or 0
				local spent = tonumber(b.spent) or 0
				local used = if limit > 0 then math.clamp((spent / limit) * 100, 0, 100) else 0
				local name = ""
				if b.coverage == "all" then
					local vendors = {}
					for _, vendor in listOf(b.vendors) do
						table.insert(vendors, str(vendor))
					end
					name = table.concat(vendors, ", ")
				else
					local names = {}
					for _, model in listOf(b.models) do
						if type(model) == "table" then
							table.insert(names, str((model.name or model.modelID) or ""))
						end
					end
					name = table.concat(names, ", ")
				end
				if name == "" then
					name = "—"
				end
				table.insert(out, {
					name = name,
					spent = spent,
					limit = limit,
					used = used,
					level = if used >= 90 then 2 elseif used >= 75 then 1 else 0,
				})
			end
		end
		return out
	end

	-- The five-hour window as 20 bars: each 15-minute bucket takes the latest reading in it, or nil
	-- when this plugin has not sampled that stretch. Newest bar last.
	local function hourlyView(nowMs: number): any
		local buckets = {}
		local current = nil
		for _, p in state.hourHist do
			local age = nowMs - p.t
			if age >= 0 and age < 5 * HOUR then
				local index = HOUR_BUCKETS - math.floor(age / BUCKET_MS)
				if index >= 1 and index <= HOUR_BUCKETS then
					buckets[index] = p.used
				end
				current = p.used
			end
		end
		return { buckets = buckets, current = current, samples = #state.hourHist }
	end

	-- Keep one reading per refresh of the five-hour window, and forget the ones older than five hours.
	local function recordHour(data: any, nowMs: number)
		local go = if type(data) == "table" then data.go else nil
		local rolling = if type(go) == "table" then go.rolling else nil
		if type(rolling) ~= "table" then
			return
		end
		local used = math.clamp(tonumber(rolling.percent) or 0, 0, 100)
		table.insert(state.hourHist, { t = nowMs, used = used })
		while #state.hourHist > 0 and nowMs - state.hourHist[1].t >= 5 * HOUR do
			table.remove(state.hourHist, 1)
		end
	end

	-- The reading the widgets draw, computed once and not per widget: the three windows with their
	-- pace, the one that binds first, its remaining percentage and the budgets.
	local function normalizeLimits(nowMs: number): any
		local L = state.limits
		local view: any = {
			status = "loading",
			stale = L.failed == true and type(L.info) == "table",
			windows = {},
			tightest = nil,
			remaining = 0,
			arcs = {},
			budgets = {},
			updatedAt = L.updatedAt,
		}
		local go = if type(L.info) == "table" then L.info.go else nil
		if type(go) ~= "table" then
			-- No reading yet is "loading"; a read that failed with nothing cached is "error"; a
			-- server that answers without a Go entitlement is "none".
			view.status = if type(L.info) == "table" then "none" elseif L.failed then "error" else "loading"
			return view
		end
		for _, key in LIMIT_KEYS do
			if type(go[key]) == "table" then
				table.insert(view.windows, windowView(key, go[key], nowMs))
			end
		end
		view.budgets = budgetViews(L.info)
		view.hourly = hourlyView(nowMs)
		if #view.windows == 0 then
			view.status = "none"
			return view
		end
		view.status = "ready"
		local top = tightestWindow(view.windows)
		view.tightest = top
		-- shownPercent(tightest, "remaining"): a limited window is all used.
		view.remaining = math.floor((if top.limited then 0 else math.clamp(top.left, 0, 100)) + 0.5)
		-- Three arcs in one turn: each window's headroom, scaled together so a full ring means
		-- fully fresh and an empty one means spent.
		local sum = 0
		local raw = {}
		for _, w in view.windows do
			local share = (if w.limited then 0 else math.clamp(w.left, 0, 100)) / 100
			table.insert(raw, share)
			sum += share
		end
		local scale = if sum > 1 then 1 / sum else 1
		for _, share in raw do
			table.insert(view.arcs, share * scale)
		end
		return view
	end

	-- Memoised on a 15 s bucket: pace and the reset timer move with the clock, but no render pays
	-- for the window arithmetic twice inside one tick of it.
	local function limitsFor(nowMs: number): any
		local bucket = math.floor(nowMs / 15000)
		if state.limitsView ~= nil and state.limitsBucket == bucket then
			return state.limitsView
		end
		state.limitsView = normalizeLimits(nowMs)
		state.limitsBucket = bucket
		return state.limitsView
	end

	local function refreshLimits()
		if not server or state.limitsBusy then
			return
		end
		state.limitsBusy = true
		local ok, res = pcall(server.RequestAsync, server, "GET", LIMITS_PATH)
		state.limitsBusy = false
		if state.disposed then
			return
		end
		if ok and type(res) == "table" and res.ok == true and type(res.json) == "table" then
			state.limits.info = res.json.data
			state.limits.failed = false
			state.limits.updatedAt = now()
			recordHour(res.json.data, state.limits.updatedAt)
		else
			-- Keep the last good reading; `stale` dims both cards until a read succeeds again.
			state.limits.failed = true
			if state.limits.updatedAt == 0 then
				state.limits.updatedAt = now()
			end
		end
		state.limitsView = nil
		changed:Fire()
	end

	if server then
		task.spawn(function()
			local lastAt = -math.huge
			while not state.disposed do
				local t0 = now()
				-- Only a render that drew a Go widget asks for a reading, so nothing is read for users who never pick one.
				local wanted = t0 - state.limitsWanted < 1500
				if wanted and t0 - lastAt > LIMITS_EVERY then
					lastAt = t0
					refreshLimits()
				end
				task.wait(1)
			end
		end)
	end

	-- "3h 12m", "2d 4h", "45m", "<1m".
	local function duration(ms: number): string
		if ms < 60000 then
			return "<1m"
		end
		local minutes = math.floor(ms / 60000 + 0.5)
		local days = math.floor(minutes / 1440)
		local hours = math.floor((minutes % 1440) / 60)
		local mins = minutes % 60
		if days > 0 then
			return (if hours > 0 then tostring(days) .. "d " .. tostring(hours) .. "h" else tostring(days) .. "d")
		end
		if hours > 0 then
			return (if mins > 0 then tostring(hours) .. "h " .. tostring(mins) .. "m" else tostring(hours) .. "h")
		end
		return tostring(mins) .. "m"
	end

	-- One scan of root sessions, cached for a second.
	local function scan(nowMs: number, offset: number): any
		local cache = state.cache
		if cache and nowMs >= cache.at and nowMs - cache.at < 1000 then
			return cache
		end
		local localNow = nowMs + offset * 1000
		local todayLocal = math.floor(localNow / DAY) * DAY
		local today = todayLocal - offset * 1000
		local weekday = (math.floor(todayLocal / DAY) + 4) % 7 -- 0 = Sunday
		local days = {}
		for i = 1, N do
			days[i] = { at = today - (N - i) * DAY, count = 0, tokens = 0, cost = 0 }
		end
		local hours = {}
		for h = 0, 23 do
			hours[h] = 0
		end
		local windowStart = today - (N - 1) * DAY
		local hourStart = today - 29 * DAY
		local byModel: any = {}
		local statuses: any = {}
		local todayMarks = {}
		local projects: any = {}
		local weekdays = {}
		for d = 0, 6 do
			weekdays[d] = 0
		end
		local busy = 0
		local latest: any = nil
		local recent = {}
		for _, session in sessions:List({ server = "*" }) do
			if session.parentId == nil then
				local updated = tonumber(session.updated) or 0
				if session.busy == true then
					busy += 1
				end
				-- Context in use at the last step (what the Context tab shows), not a total.
				local ctxTokens = 0
				local u = session.usage
				if type(u) == "table" then
					ctxTokens = (tonumber(u.input) or 0) + (tonumber(u.output) or 0) + (tonumber(u.reasoning) or 0)
						+ (tonumber(u.cacheRead) or 0) + (tonumber(u.cacheWrite) or 0)
				end
				local status = tostring(session.status or (if session.busy == true then "busy" else "idle"))
				statuses[status] = (statuses[status] or 0) + 1
				table.insert(recent, {
					id = tostring(session.id),
					serverId = session.serverId,
					title = tostring(session.title or ""),
					directory = tostring(session.directory or ""),
					updated = updated,
					busy = session.busy == true,
					context = ctxTokens,
					status = status,
					usageProvider = session.usageProviderId or session.providerId,
					usageModel = session.usageModelId or session.modelId,
					provider = session.providerId,
					modelId = session.modelId,
				})
				if not latest or updated > latest.updated then
					latest = { title = tostring(session.title or ""), updated = updated }
				end
				if updated >= windowStart then
					local index = math.clamp(math.floor((updated - windowStart) / DAY) + 1, 1, N)
					local day = days[index]
					day.count += 1
					day.cost += tonumber(session.cost) or 0
					if index == N then
						table.insert(todayMarks, { at = ((updated + offset * 1000) % DAY) / DAY, busy = session.busy == true })
					end
					local wd = math.floor((updated + offset * 1000) / DAY + 4) % 7
					weekdays[wd] += 1
					if index > N - 7 then
						local dir = tostring(session.directory or "")
						local name = string.match(dir, "([^/\\]+)[/\\]*$") or dir
						if name ~= "" then
							projects[name] = (projects[name] or 0) + 1
						end
					end
					if updated >= hourStart then
						local hr = math.floor(((updated + offset * 1000) % DAY) / 3600000)
						hours[hr] += 1
					end
					if index > N - 7 then
						local key = tostring(session.providerId or "") .. "/" .. tostring(session.modelId or "")
						local entry = byModel[key]
						if not entry then
							entry = { name = modelName(session.providerId, session.modelId), count = 0 }
							byModel[key] = entry
						end
						entry.count += 1
					end
				end
			end
		end
		-- Tokens (and cost, when known) come from the server's per-day ledger, never from
		-- Session.usage, which is only the context at a session's last step.
		for i = 1, N do
			local entry = state.ledger[days[i].at]
			if entry then
				days[i].tokens = entry.tokens
				days[i].cost = entry.cost
			end
		end
		local cur = { tokens = 0, cost = 0, count = 0 }
		local prev = { tokens = 0, cost = 0, count = 0 }
		for i = N - 6, N do
			cur.tokens += days[i].tokens
			cur.cost += days[i].cost
			cur.count += days[i].count
		end
		for i = N - 13, N - 7 do
			prev.tokens += days[i].tokens
			prev.cost += days[i].cost
			prev.count += days[i].count
		end
		-- Streak: consecutive active days ending today, or yesterday if today is still empty.
		local streak = 0
		local from = if days[N].count > 0 then N else N - 1
		for i = from, 1, -1 do
			if days[i].count > 0 then
				streak += 1
			else
				break
			end
		end
		local best, run = 0, 0
		local maxCount = 0
		for i = 1, N do
			if days[i].count > 0 then
				run += 1
				best = math.max(best, run)
			else
				run = 0
			end
			maxCount = math.max(maxCount, days[i].count)
		end
		local maxHour = 0
		for h = 0, 23 do
			maxHour = math.max(maxHour, hours[h])
		end
		local list = {}
		for _, entry in byModel do
			table.insert(list, entry)
		end
		table.sort(list, function(a: any, b: any)
			return a.count > b.count
		end)
		local activeDays = 0
		for i = N - 29, N do
			if days[i].count > 0 then
				activeDays += 1
			end
		end
		table.sort(recent, function(a: any, b: any)
			if a.busy ~= b.busy then
				return a.busy
			end
			return a.updated > b.updated
		end)
		while #recent > 12 do
			table.remove(recent)
		end
		for _, item in recent do
			item.model = modelName(item.provider, item.modelId)
		end
		local projectList = {}
		for name, count in projects do
			table.insert(projectList, { name = name, count = count })
		end
		table.sort(projectList, function(a: any, b: any)
			return a.count > b.count
		end)
		local context = nil
		local top = recent[1]
		if top and top.context > 0 then
			local ok, info = pcall(function()
				return models:Get(tostring(top.usageProvider or ""), tostring(top.usageModel or ""))
			end)
			local limit = if ok and info and info.contextLimit then tonumber(info.contextLimit) or 0 else 0
			context = { used = top.context, limit = limit, title = top.title, model = top.model }
		end
		state.cache = {
			recent = recent,
			statuses = statuses,
			todayMarks = todayMarks,
			projects = projectList,
			weekdays = weekdays,
			context = context,
			at = nowMs,
			offset = offset,
			weekday = weekday,
			days = days,
			hours = hours,
			maxHour = maxHour,
			maxCount = maxCount,
			cur = cur,
			prev = prev,
			today = days[N],
			streak = streak,
			best = best,
			busy = busy,
			latest = latest,
			models = list,
			avg = (days[N].count + (function()
				local sum = 0
				for i = N - 29, N - 1 do
					sum += days[i].count
				end
				return sum
			end)()) / 30,
			activeDays = activeDays,
		}
		return state.cache
	end

	-- Balanced rows of at most `cols`: 4 -> 2+2, 5 -> 3+2, 6 -> 3+3, so columns line up.
	local function balancedChunks(list: { any }, cols: number): { { any } }
		local total = #list
		local rowsN = math.ceil(total / cols)
		local i = 1
		local rows = {}
		for r = 1, rowsN do
			local take = math.ceil((total - i + 1) / (rowsN - r + 1))
			local row = {}
			for _ = 1, take do
				table.insert(row, list[i])
				i += 1
			end
			table.insert(rows, row)
		end
		return rows
	end

	local function localParts(nowMs: number, offset: number): (number, number)
		local ms = (nowMs + offset * 1000) % DAY
		return math.floor(ms / 3600000), math.floor((ms % 3600000) / 60000)
	end

	local function timeOfDay(hour: number): string
		if hour < 5 then
			return "night"
		elseif hour < 12 then
			return "morning"
		elseif hour < 19 then
			return "afternoon"
		end
		return "evening"
	end

	-- What the big number says: tokens (falls back to sessions until the server answers),
	-- sessions, spend, or nothing at all so the widgets carry the hero alone.
	local function centerValue(p: any, s: any, screen: string): any
		local mode = if screen == "home" then p.homeCenter else p.draftCenter
		if mode == "tokens" and s.today.tokens <= 0 then
			mode = "sessions"
		end
		if mode == "tokens" then
			return { mode = mode, text = compact(s.today.tokens), label = t("signal.tokensToday") }
		end
		if mode == "cost" then
			return { mode = mode, text = money(s.today.cost), label = t("signal.costToday") }
		end
		if mode == "sessions" then
			return { mode = mode, text = tostring(s.today.count), label = t("signal.sessionsTodayLower") }
		end
		return { mode = mode, text = "", label = "" }
	end

	local function greeting(p: any, hour: number): string
		if p.titleText ~= "" then
			return p.titleText
		end
		if p.userName ~= "" then
			return t("greeting." .. timeOfDay(hour)) .. ", " .. p.userName
		end
		return i18n:Date(now(), "monthDay")
	end

	local function ago(nowMs: number, at: number): string
		local mins = math.max(0, math.floor((nowMs - at) / 60000))
		if mins < 60 then
			return t("signal.ago.m", { n = math.max(1, mins) })
		elseif mins < 1440 then
			return t("signal.ago.h", { n = math.floor(mins / 60) })
		end
		return t("signal.ago.d", { n = math.floor(mins / 1440) })
	end

	local function delta(cur: number, prev: number): string
		if prev <= 0 then
			return "–"
		end
		local pct = math.floor((cur - prev) / prev * 100 + 0.5)
		if pct >= 1000 then
			return ">999%"
		end
		return (if pct > 0 then "+" else "") .. tostring(pct) .. "%"
	end

	local INK = "text-strong"

	local function label(text: string, extra: any?): any
		local props: any = {
			size = 10,
			weight = "medium",
			tracking = 0.16,
			mono = true,
			color = "text-muted",
			noWrap = true,
		}
		if extra then
			for k, v in extra do
				props[k] = v
			end
		end
		return ui.text(text, props)
	end

	local function iconLabel(icon: string, text: string): any
		return ui.row({ gap = 6, align = "center" }, {
			ui.icon(icon, { size = 12, color = "text-muted" }),
			label(text),
		})
	end

	local function rule(): any
		return ui.box({ w = "full", h = 1, fill = "border-weak" })
	end

	local function inkRgb(): (number, number, number)
		return parseHex(tostring(theme:Resolve(INK) or "#202020"))
	end

	-- Plugin-owned GPU surfaces, one per key.
	local function surface(key: string, w: number, h: number): any
		state.surf = state.surf or {}
		local s = state.surf[key]
		if s and s.w == w and s.h == h then
			return s
		end
		if s then
			images:Release(s.id)
		end
		local id = images:CreateSurface(w, h)
		if not id then
			state.surf[key] = nil
			return nil
		end
		s = { id = id, w = w, h = h, buf = buffer.create(w * h * 4), sig = "" }
		state.surf[key] = s
		return s
	end

	-- ── Dials ───────────────────────────────────────────────────────────────────────────────
	-- Instrument dials drawn at 2x in one ink: a hairline track plus either ink arcs (shares) or
	-- tick marks (one per day). Redrawn only when their data or the theme changes.

	local DIAL_PX = 176
	local DIAL_PT = 88

	local function dial(key: string, spec: any): any
		local s = surface("dial:" .. key, DIAL_PX, DIAL_PX)
		if not s then
			return nil
		end
		local ir, ig, ib = inkRgb()
		-- `alpha` fades the whole reading, for a stale source.
		local shade = math.clamp(tonumber(spec.alpha) or 1, 0, 1)
		local parts = { string.format("%d,%d,%d", ir, ig, ib), spec.kind, string.format("%.2f", shade) }
		for _, v in spec.values do
			table.insert(parts, string.format("%.3f", v))
		end
		local sig = table.concat(parts, "|")
		if s.sig == sig then
			return s.id
		end
		local size = DIAL_PX
		local c = (size - 1) / 2
		local radius = size * 0.40
		local buf = s.buf
		-- Arc spans for "arcs": cumulative shares with a hairline gap, each a lighter ink.
		local spans = {}
		if spec.kind == "arcs" then
			local acc = 0
			for i, v in spec.values do
				if v > 0 then
					local gap = if #spec.values > 1 then 0.014 else 0
					table.insert(spans, { from = acc + gap / 2, to = acc + v - gap / 2, a = math.max(70, 255 - (i - 1) * 55) * shade })
				end
				acc += v
			end
		end
		local ticks = spec.ticks or 30
		local filled = spec.filled or 0
		for y = 0, size - 1 do
			for x = 0, size - 1 do
				local dx, dy = x - c, y - c
				local d = math.sqrt(dx * dx + dy * dy)
				local ang = math.atan2(dx, -dy)
				if ang < 0 then
					ang += math.pi * 2
				end
				local at = ang / (math.pi * 2)
				local a = 0
				if spec.kind == "arcs" then
					local track = math.clamp(1.2 - math.abs(d - radius), 0, 1) * 40
					a = track
					local cover = math.clamp(size * 0.022 - math.abs(d - radius) + 0.5, 0, 1)
					if cover > 0 then
						for _, sp in spans do
							if at >= sp.from and at <= sp.to then
								a = math.max(a, cover * sp.a)
								break
							end
						end
					end
				else
					-- Ticks: short radial strokes; filled ones are long and solid.
					local slot = at * ticks
					local idx = math.floor(slot + 0.5) % ticks
					local off = math.abs(slot - math.floor(slot + 0.5)) * (2 * math.pi * radius / ticks)
					local width = math.clamp(1.6 - off, 0, 1)
					local on = idx < filled
					local inner = if on then radius - size * 0.07 else radius - size * 0.03
					local radial = math.clamp(math.min(d - inner, radius + 1 - d) + 0.5, 0, 1)
					a = width * radial * (if on then 255 else 60)
				end
				buffer.writeu32(
					buf,
					(y * size + x) * 4,
					ir + ig * 256 + ib * 65536 + math.clamp(math.floor(a), 0, 255) * 16777216
				)
			end
		end
		images:UpdateRgba(s.id, buf, size, size)
		s.sig = sig
		return s.id
	end

	-- ── Cards ───────────────────────────────────────────────────────────────────────────────
	-- Every widget is the same card: title on top, a body of one fixed height and one caption
	-- line. Equal widths and heights are what make a mixed grid read as one calm surface.

	local CELL_W = 188
	local BODY_H = 96
	local CELL_GAP = 20
	local ROW_GAP = 20
	-- Depth: each card sits on a soft raised plate above the living field.
	local PLATE_PX = 14
	local PLATE_PY = 12
	local PLATE_GAP = 10
	local PLATE_RADIUS = 14

	local function card(c: any): any
		local v = c.valign or "center"
		local foot = {}
		if c.caption and c.caption ~= "" then
			table.insert(foot, ui.text(c.caption, {
				size = 11,
				mono = true,
				color = "text-weak",
				noWrap = true,
				truncate = true,
				maxW = CELL_W,
				textAlign = "center",
			}))
		end
		-- Everything centred in its cell: narrow bodies (a dial, the month) keep the same
		-- margins to their neighbours as wide ones, so no card looks set apart.
		local content = ui.col({ w = CELL_W, gap = 10, align = "center" }, {
			iconLabel(c.icon or "status", c.title or ""),
			ui.col({
				w = "full",
				h = BODY_H,
				align = "center",
				justify = if v == "top" then "start" elseif v == "bottom" then "end" else "center",
			}, { c.body }),
			ui.row({ w = "full", h = 12, justify = "center" }, foot),
		})
		if not state.depth then
			return content
		end
		local glassed = state.glass
		local lift = {
			pin = { left = 0, top = 0, right = 0, bottom = 0 },
			radius = PLATE_RADIUS,
		}
		-- Dark themes lift the plate a step above the page; light ones stay paper white.
		-- Aurora takes the same step as a faint sheen on the glass.
		if glassed then
			if glassed.sheen then
				lift.fill = glassed.sheen
			end
		elseif theme:IsDark() then
			lift.fill = "surface-hover"
		end
		return ui.box({ w = CELL_W + PLATE_PX * 2 }, {
			ui.box({
				pin = { left = 0, top = 0, right = 0, bottom = 0 },
				radius = PLATE_RADIUS,
				fill = if glassed then glassed.fill else "bg-base",
				opacity = if glassed then 1 else 0.86,
				border = if glassed then glassed.edge else "border-weak",
				shadow = "floating",
			}),
			ui.box(lift),
			ui.box({ px = PLATE_PX, py = PLATE_PY }, { content }),
		})
	end

	local function dialBlock(key: string, spec: any, value: string, sub: string, icon: string, title: string, caption: string, dim: number?): any
		local fade = dim or 1
		local id = dial(key, spec)
		local face = {}
		if id then
			table.insert(face, ui.image({ image = id, w = DIAL_PT, h = DIAL_PT, fit = "fill", pin = { left = 0, top = 0 } }))
		end
		table.insert(face, ui.col({ w = DIAL_PT, h = DIAL_PT, align = "center", justify = "center", gap = 0, pin = { left = 0, top = 0 } }, {
			ui.text(value, {
				size = if #value >= 5 then 13 else 16,
				weight = "medium",
				mono = true,
				tabular = true,
				color = INK,
				opacity = 0.8 * fade,
				noWrap = true,
			}),
			ui.text(sub, { size = 9, mono = true, color = "text-muted", opacity = fade, noWrap = true }),
		}))
		return card({ icon = icon, title = title, body = ui.box({ w = DIAL_PT, h = DIAL_PT }, face), caption = caption })
	end

	-- 14 days as hairline bars in ink; today solid.
	local function miniBars(s: any): any
		local maxV = 0
		for i = N - 13, N do
			maxV = math.max(maxV, s.days[i].count)
		end
		local bars = {}
		for i = N - 13, N do
			local day = s.days[i]
			local hgt = if maxV > 0 and day.count > 0 then math.max(3, math.floor(day.count / maxV * 24 + 0.5)) else 1
			table.insert(bars, ui.box({
				w = 3,
				h = hgt,
				fill = INK,
				opacity = if i == N then 0.9 elseif day.count > 0 then 0.35 else 0.15,
				help = i18n:Date(day.at, "monthDay") .. " · " .. t("content.sessions", { count = day.count }),
			}))
		end
		return ui.row({ gap = 5, h = 24, align = "end", justify = "center" }, bars)
	end

	-- ── Colour ──────────────────────────────────────────────────────────────────────────────

	local function pickColor(name: string, custom: string): (number, number, number)
		if name == "ink" then
			return inkRgb()
		elseif name == "custom" then
			return parseHex(custom)
		end
		return parseHex(Prefs.COLORS[name] or "#3FB950")
	end

	-- ── Themes ──────────────────────────────────────────────────────────────────────────────
	-- `ink` is the e-ink look the plugin shipped with, unchanged. `aurora` changes surfaces
	-- only: a colour wash under the living field and glass cards the page shows through. Type,
	-- sizes and placement are identical in both, so switching never moves a widget. To add a
	-- theme, add its id to Prefs.THEMES and its name to both locales, then branch here and in
	-- `wash`.

	local function rgb(hex: string): { number }
		local r, g, b = parseHex(hex)
		return { r, g, b }
	end

	local AURORA = { rgb("#A78BFA"), rgb("#22D3EE"), rgb("#2DD4BF") }

	-- `lava` is aurora's sibling: the same glass cards, with warm wax blobs that rise, sink and
	-- merge under the field instead of the cool washes.
	local LAVA = { rgb("#FF6A1A"), rgb("#FF2E63"), rgb("#FFB020"), rgb("#FF4D2E"), rgb("#E0307A") }

	local function hasGlass(p: any): boolean
		return p.theme == "aurora" or p.theme == "lava"
	end

	-- The glass a card sits on: the theme's surface, mostly opaque, with a hairline edge.
	local function glass(): any
		local sr, sg, sb = parseHex(tostring(theme:Resolve("surface-1") or "#262626"))
		return {
			fill = hexA(sr, sg, sb, if theme:IsDark() then 160 else 200),
			edge = if theme:IsDark() then hexA(255, 255, 255, 40) else hexA(0, 0, 0, 26),
			sheen = if theme:IsDark() then hexA(255, 255, 255, 12) else nil,
		}
	end

	-- The session square: the status colour while busy (breathing), fading to grey once
	-- the last session stops; plain grey when idle.
	local function statusDot(p: any, busy: boolean, size: number, fade: boolean, still: boolean): any
		local cr, cg, cb = pickColor(p.statusColor, p.statusHex)
		local gr, gg, gb = parseHex(tostring(theme:Resolve("text-muted") or "#808080"))
		local mix = 0
		if busy then
			mix = 1
		elseif fade and state.lastBusyAt and p.fadeSeconds > 0 then
			mix = math.clamp(1 - (now() - state.lastBusyAt) / (p.fadeSeconds * 1000), 0, 1)
		end
		local function lerp(a: number, b: number): number
			return a + (b - a) * mix
		end
		local opacity = 1
		if busy and not still then
			opacity = 0.6 + 0.4 * (0.5 + 0.5 * math.sin(os.clock() * 4))
		end
		return ui.box({
			w = size,
			h = size,
			radius = 1,
			fill = hexA(math.floor(lerp(gr, cr)), math.floor(lerp(gg, cg)), math.floor(lerp(gb, cb)), 255),
			opacity = opacity,
		})
	end

	-- ── Living backgrounds ──────────────────────────────────────────────────────────────────
	-- All three share the same drifting "clouds" (a few moving gaussians), so they move alike:
	-- aurora draws the clouds as soft mist, swarm lights fine dots that ride a flow field where
	-- the clouds pass, contours bend hairlines around them.

	local CLOUDS = {
		{ sx = 0.21, sy = 0.37, px = 0.0, py = 1.1, k = 1.0 },
		{ sx = 0.17, sy = 0.29, px = 2.1, py = 0.4, k = 0.7 },
		{ sx = 0.26, sy = 0.33, px = 4.2, py = 2.6, k = 0.85 },
		{ sx = 0.13, sy = 0.41, px = 5.3, py = 3.7, k = 0.55 },
	}

	-- exp(-x) for x in [0, 32) in 1/32 steps: the living field evaluates thousands of gaussians
	-- per tick, and math.exp in that loop is most of a 20 ms rebuild; a lookup is exact to within a
	-- third of a percent on a soft, low-alpha field.
	local EXP_N = 1024
	local EXP = table.create(EXP_N)
	for i = 0, EXP_N - 1 do
		EXP[i] = math.exp(-i / 32)
	end

	local function expNeg(x: number): number
		local i = math.floor(x * 32)
		if i < EXP_N then
			return EXP[i]
		end
		return 0
	end

	local function cloudCenters(time: number): { any }
		local centers = {}
		for i, c in CLOUDS do
			centers[i] = {
				x = 0.5 + 0.38 * math.sin(time * c.sx + c.px),
				y = 0.5 + 0.24 * math.sin(time * c.sy + c.py),
				k = c.k,
			}
		end
		return centers
	end

	local function cloud(centers: { any }, u: number, v: number): number
		local w = 0
		local aspect = state.bgAspect
		for i = 1, #centers do
			local c = centers[i]
			local dx = (u - c.x) * aspect
			local dy = v - c.y
			w += expNeg((dx * dx + dy * dy) * 8) * c.k
		end
		return if w > 1 then 1 else w
	end

	-- Depth: the field melts away toward the block's edges, so it reads as far behind the cards.
	local function depthFade(u: number, v: number): number
		if not state.depth then
			return 1
		end
		local fu = math.clamp(math.min(u, 1 - u) / 0.18, 0, 1)
		local fv = math.clamp(math.min(v, 1 - v) / 0.24, 0, 1)
		return fu * fu * (3 - 2 * fu) * fv * fv * (3 - 2 * fv)
	end

	-- `edge` is separable: a curve of u times a curve of v (depthFade is fu(u) * fv(v) too), so
	-- two 256-entry tables answer it with one multiply per call instead of four trig calls and a
	-- pow pair. They only depend on Depth.
	local EDGE_N = 256

	local function edgeTables(): any
		local cached = state.edge
		if cached and cached.depth == state.depth then
			return cached
		end
		local eu = table.create(EDGE_N)
		local ev = table.create(EDGE_N)
		for i = 0, EDGE_N - 1 do
			local t = (i + 0.5) / EDGE_N
			local s = math.sin(t * math.pi)
			local fu, fv = 1, 1
			if state.depth then
				local a = math.clamp(math.min(t, 1 - t) / 0.18, 0, 1)
				local b = math.clamp(math.min(t, 1 - t) / 0.24, 0, 1)
				fu = a * a * (3 - 2 * a)
				fv = b * b * (3 - 2 * b)
			end
			eu[i] = (s ^ 0.8) * fu
			ev[i] = (s ^ 1.4) * fv
		end
		state.edge = { depth = state.depth, eu = eu, ev = ev }
		return state.edge
	end

	local function edge(u: number, v: number): number
		local t = edgeTables()
		local iu = math.clamp(math.floor(u * EDGE_N), 0, EDGE_N - 1)
		local iv = math.clamp(math.floor(v * EDGE_N), 0, EDGE_N - 1)
		return t.eu[iu] * t.ev[iv]
	end

		local function aurora(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local AUR_W, AUR_H = state.bgW // 4, state.bgH // 4
		local s = surface("aurora:" .. key, AUR_W, AUR_H)
		if not s then
			return nil
		end
		local maxA = (if theme:IsDark() then 70 else 52) * strength
		local centers = cloudCenters(time)
		local buf = s.buf
		for y = 0, AUR_H - 1 do
			local v = (y + 0.5) / AUR_H
			for x = 0, AUR_W - 1 do
				local u = (x + 0.5) / AUR_W
				local a = math.clamp(cloud(centers, u, v) * edge(u, v) * maxA, 0, 255)
				buffer.writeu32(buf, (y * AUR_W + x) * 4, r + g * 256 + b * 65536 + math.floor(a) * 16777216)
			end
		end
		images:UpdateRgba(s.id, buf, AUR_W, AUR_H)
		return s.id
	end

	-- A soft edge for the wash in every case: Depth off must not turn the theme into a hard
	-- rectangle of colour, so this fade does not depend on `depthFade`.
	local function washFade(u: number, v: number): number
		local fu = math.clamp(math.min(u, 1 - u) / 0.16, 0, 1)
		local fv = math.clamp(math.min(v, 1 - v) / 0.22, 0, 1)
		return fu * fu * (3 - 2 * fu) * fv * fv * (3 - 2 * fv)
	end

	-- Aurora's colour: three drifting washes under the field, at low alpha so the ink on top
	-- stays readable. Drawn at 1/4 scale like the mist (it is a gradient, not detail) and faded
	-- at its own edges always (see `washFade`), so Depth off cannot make it a hard rectangle.
	local function wash(key: string, strength: number, still: boolean): any
		local WASH_W = 96
		local WASH_H = 64
		local s = surface("wash:" .. key, WASH_W, WASH_H)
		if not s then
			return nil
		end
		local time = if still then 2.4 else os.clock() * 0.4
		local maxA = (if theme:IsDark() then 88 else 46) * strength
		local buf = s.buf
		-- The three washes drift with time alone: their centres were being recomputed for every
		-- pixel of the surface (18k sin/cos pairs a tick) for a value that never varies per pixel.
		local cx, cy = table.create(#AURORA), table.create(#AURORA)
		for i = 1, #AURORA do
			local phase = (i - 1) * 2.1
			cx[i] = 0.5 + 0.4 * math.sin(time * (0.53 + (i - 1) * 0.11) + phase)
			cy[i] = 0.5 + 0.3 * math.cos(time * (0.37 + (i - 1) * 0.09) + phase * 1.6)
		end
		for y = 0, WASH_H - 1 do
			local v = (y + 0.5) / WASH_H
			for x = 0, WASH_W - 1 do
				local u = (x + 0.5) / WASH_W
				local r, g, b, sum = 0, 0, 0, 0
				for i = 1, #AURORA do
					local dx = (u - cx[i]) * 1.35
					local dy = v - cy[i]
					local k = expNeg((dx * dx + dy * dy) * 4)
					r += AURORA[i][1] * k
					g += AURORA[i][2] * k
					b += AURORA[i][3] * k
					sum += k
				end
				local alpha = if sum < 0.0001 then 0 else math.clamp(sum * maxA * washFade(u, v), 0, 255)
				if alpha < 1 then
					buffer.writeu32(buf, (y * WASH_W + x) * 4, 0)
				else
					buffer.writeu32(
						buf,
						(y * WASH_W + x) * 4,
						math.floor(r / sum) + math.floor(g / sum) * 256 + math.floor(b / sum) * 65536 + math.floor(alpha) * 16777216
					)
				end
			end
		end
		images:UpdateRgba(s.id, buf, WASH_W, WASH_H)
		return s.id
	end

	-- Lava lamp: metaballs. Each blob climbs and sinks on its own slow beat with a little sway;
	-- where their fields add past a threshold the wax is solid, with a soft glow around it, so
	-- two blobs that pass each other melt together and pull apart. Same 96 x 64 gradient surface
	-- and edge fade as the wash.
	local LAVA_BLOBS = {
		{ x = 0.14, r = 0.12, rate = 0.16, phase = 0.0, sway = 0.05 },
		{ x = 0.32, r = 0.09, rate = 0.23, phase = 2.2, sway = 0.04 },
		{ x = 0.5, r = 0.14, rate = 0.12, phase = 4.1, sway = 0.06 },
		{ x = 0.68, r = 0.1, rate = 0.2, phase = 1.3, sway = 0.05 },
		{ x = 0.86, r = 0.12, rate = 0.15, phase = 3.4, sway = 0.04 },
	}

	local function lava(key: string, strength: number, still: boolean, aspect: number): any
		local LAVA_W = 96
		local LAVA_H = 64
		local s = surface("lava:" .. key, LAVA_W, LAVA_H)
		if not s then
			return nil
		end
		local time = if still then 3.1 else os.clock() * 0.45
		local maxA = (if theme:IsDark() then 120 else 64) * strength
		local buf = s.buf
		local n = #LAVA_BLOBS
		local bx, by, r2 = table.create(n), table.create(n), table.create(n)
		for i = 1, n do
			local b = LAVA_BLOBS[i]
			bx[i] = b.x + b.sway * math.sin(time * 0.3 + b.phase * 1.7)
			-- Lingers at the top and bottom like warm wax: a sine pushed toward its ends.
			local t = math.sin(time * b.rate + b.phase)
			by[i] = 0.5 - 0.44 * math.sign(t) * math.abs(t) ^ 0.7
			-- A short strip (New session) would shrink them to dots: half again as big there.
			local r = if aspect > 2 then b.r * 1.5 else b.r
			r2[i] = r * r
		end
		for y = 0, LAVA_H - 1 do
			local v = (y + 0.5) / LAVA_H
			for x = 0, LAVA_W - 1 do
				local u = (x + 0.5) / LAVA_W
				local r, g, b, f = 0, 0, 0, 0
				for i = 1, n do
					-- The surface is stretched over the block: scale x by its aspect to keep blobs round.
					local dx = (u - bx[i]) * aspect
					local dy = v - by[i]
					local k = r2[i] / (dx * dx + dy * dy + 0.0004)
					r += LAVA[i][1] * k
					g += LAVA[i][2] * k
					b += LAVA[i][3] * k
					f += k
				end
				local solid = math.clamp((f - 0.75) / 0.35, 0, 1)
				local body = solid * solid * (3 - 2 * solid)
				local glow = math.min(f, 1) * 0.28
				local alpha = math.clamp((body * 0.85 + glow) * maxA * washFade(u, v), 0, 255)
				if alpha < 1 then
					buffer.writeu32(buf, (y * LAVA_W + x) * 4, 0)
				else
					buffer.writeu32(
						buf,
						(y * LAVA_W + x) * 4,
						math.floor(r / f) + math.floor(g / f) * 256 + math.floor(b / f) * 65536 + math.floor(alpha) * 16777216
					)
				end
			end
		end
		images:UpdateRgba(s.id, buf, LAVA_W, LAVA_H)
		return s.id
	end

		local function swarm(key: string, time: number, strength: number, r: number, g: number, b: number, still: boolean): any
		local SW_W, SW_H = state.bgW, state.bgH
		local SW_N = math.floor(1500 * SW_H / 180)
		local s = surface("swarm:" .. key, SW_W, SW_H)
		if not s then
			return nil
		end
		state.swarm = state.swarm or {}
		local sw = state.swarm[key]
		if sw and #sw.x ~= SW_N then
			sw = nil
		end
		if not sw then
			sw = { x = {}, y = {}, last = os.clock(), seed = 12345 }
			state.swarm[key] = sw
		end
		local function rnd(): number
			sw.seed = (sw.seed * 16807) % 2147483647
			return sw.seed / 2147483647
		end
		if #sw.x == 0 then
			for i = 1, SW_N do
				sw.x[i] = rnd() * SW_W
				sw.y[i] = rnd() * SW_H
			end
		end
		local clock = os.clock()
		local dt = if still then 0 else math.clamp(clock - sw.last, 0, 0.1)
		sw.last = clock
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 230 else 200) * strength
		local base = r + g * 256 + b * 65536
		local speed = 5 * (if state.busyNow then 2.2 else 1)
		-- Each dot lives about 12 s, then reappears somewhere random, so the spread stays even.
		local respawn = dt / 12
		local xs, ys = sw.x, sw.y
		local t1, t2, t3 = time * 0.35, time * 0.27, time * 0.19
		for i = 1, SW_N do
			local x, y = xs[i], ys[i]
			-- Curl noise: the velocity is the rotated gradient of a drifting potential, so the flow
			-- has no sinks and dots swirl in eddies instead of piling up on one side.
			local px, py = x / SW_H, y / SW_H
			local a1, b1 = 3.1 * px + t1, 2.3 * py - t2
			local a2 = 1.7 * (px + py) + t3
			local a3 = 4.3 * py + 1.3 * px - t1
			local dpx = 3.1 * math.cos(a1) * math.cos(b1) + 1.7 * math.cos(a2) * 0.8 - 1.3 * math.sin(a3) * 0.5
			local dpy = -2.3 * math.sin(a1) * math.sin(b1) + 1.7 * math.cos(a2) * 0.8 - 4.3 * math.sin(a3) * 0.5
			x = (x + dpy * speed * dt) % SW_W
			y = (y - dpx * speed * dt) % SW_H
			if rnd() < respawn then
				x, y = rnd() * SW_W, rnd() * SW_H
			end
			xs[i], ys[i] = x, y
			local u, v = x / SW_W, y / SW_H
			local a = (0.12 + 0.88 * cloud(centers, u, v)) * edge(u, v) * maxA
			if a >= 1 then
				buffer.writeu32(buf, (math.floor(y) * SW_W + math.floor(x)) * 4, base + math.floor(math.min(a, 255)) * 16777216)
			end
		end
		images:UpdateRgba(s.id, buf, SW_W, SW_H)
		return s.id
	end

		local function contours(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local CT_W, CT_H = state.bgW, state.bgH
		local CT_LINES = math.floor(13 * CT_H / 180 + 0.5)
		local s = surface("contours:" .. key, CT_W, CT_H)
		if not s then
			return nil
		end
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 120 else 100) * strength
		local base = r + g * 256 + b * 65536
		local function put(x: number, y: number, a: number)
			if y >= 0 and y < CT_H and a >= 1 then
				local at = (y * CT_W + x) * 4
				local old = bit32.rshift(buffer.readu32(buf, at), 24)
				buffer.writeu32(buf, at, base + math.floor(math.min(255, math.max(old, a))) * 16777216)
			end
		end
		for line = 1, CT_LINES do
			local v0 = (line - 0.5) / CT_LINES
			for x = 0, CT_W - 1 do
				local u = (x + 0.5) / CT_W
				local lift = cloud(centers, u, v0)
				local v = v0
					+ math.sin(u * 6.2 + time * 0.5 + line * 0.7) * 0.035
					+ math.sin(u * 13.0 - time * 0.3 + line) * 0.012
					- lift * 0.09
				local y = v * CT_H
				local yi = math.floor(y)
				local f = y - yi
				local a = (0.25 + 0.75 * lift) * edge(u, v0) * maxA
				put(x, yi, a * (1 - f))
				put(x, yi + 1, a * f)
			end
		end
		images:UpdateRgba(s.id, buf, CT_W, CT_H)
		return s.id
	end

	-- Writes ink at (x, y), keeping the stronger of the old and new alpha.
	local function plot(buf: buffer, w: number, h: number, base: number, x: number, y: number, a: number)
		if state.depth then
			a *= depthFade((x + 0.5) / w, (y + 0.5) / h)
		end
		if x >= 0 and x < w and y >= 0 and y < h and a >= 1 then
			local at = (y * w + x) * 4
			local old = bit32.rshift(buffer.readu32(buf, at), 24)
			if a > old then
				buffer.writeu32(buf, at, base + math.floor(math.min(255, a)) * 16777216)
			end
		end
	end

	-- Halftone: a print dot screen whose dots swell where the clouds pass.
	local HT_STEP = 8
	local function halftone(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local HT_W, HT_H = state.bgW, state.bgH
		local s = surface("halftone:" .. key, HT_W, HT_H)
		if not s then
			return nil
		end
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 80 else 70) * strength
		local base = r + g * 256 + b * 65536
		for cy = HT_STEP / 2, HT_H, HT_STEP do
			local v = cy / HT_H
			for cx = HT_STEP / 2, HT_W, HT_STEP do
				local u = cx / HT_W
				local e = edge(u, v)
				local rad = (0.3 + cloud(centers, u, v) * 2.6) * e
				if rad > 0.3 then
					local x0, x1 = math.floor(cx - rad), math.ceil(cx + rad)
					local y0, y1 = math.floor(cy - rad), math.ceil(cy + rad)
					for y = y0, y1 do
						for x = x0, x1 do
							local dx, dy = x + 0.5 - cx, y + 0.5 - cy
							local cover = math.clamp(rad - math.sqrt(dx * dx + dy * dy) + 0.5, 0, 1)
							plot(buf, HT_W, HT_H, base, x, y, cover * maxA)
						end
					end
				end
			end
		end
		images:UpdateRgba(s.id, buf, HT_W, HT_H)
		return s.id
	end

	-- Dither: the clouds through a 4x4 Bayer matrix in chunky 1-bit pixels, risograph style.
	local BAYER = { 0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5 }
	local DT_CELL = 3
	local function dither(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local DT_COLS, DT_ROWS = state.bgW // DT_CELL, state.bgH // DT_CELL
		local w, h = DT_COLS * DT_CELL, DT_ROWS * DT_CELL
		local s = surface("dither:" .. key, w, h)
		if not s then
			return nil
		end
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local px = r + g * 256 + b * 65536 + math.floor(math.clamp((if theme:IsDark() then 60 else 50) * strength, 0, 255)) * 16777216
		for cy = 0, DT_ROWS - 1 do
			local v = (cy + 0.5) / DT_ROWS
			for cx = 0, DT_COLS - 1 do
				local u = (cx + 0.5) / DT_COLS
				local value = cloud(centers, u, v) * edge(u, v) * 0.9
				if value > (BAYER[(cy % 4) * 4 + (cx % 4) + 1] + 0.5) / 16 then
					for y = cy * DT_CELL, cy * DT_CELL + DT_CELL - 1 do
						for x = cx * DT_CELL, cx * DT_CELL + DT_CELL - 1 do
							buffer.writeu32(buf, (y * w + x) * 4, px)
						end
					end
				end
			end
		end
		images:UpdateRgba(s.id, buf, w, h)
		return s.id
	end

	-- Ripple: wavefronts from three drifting sources that cross and interfere, like rain on ink.
		local function ripple(key: string, time: number, strength: number, r: number, g: number, b: number): any
		-- Each source draws its own thin rings that fade with distance; where they overlap the
		-- stronger ring wins, so crossings read as clean moiré instead of blotches.
		local RP_W, RP_H = state.bgW // 2, state.bgH // 2
		local s = surface("ripple:" .. key, RP_W, RP_H)
		if not s then
			return nil
		end
		local buf = s.buf
		local centers = cloudCenters(time * 0.6)
		local maxA = (if theme:IsDark() then 110 else 90) * strength
		local base = r + g * 256 + b * 65536
		local phase = time * 2.4
		local k = math.pi * 2 / 13 -- one ring every 13 canvas pixels
		local reach = RP_H * 0.55
		local src = {}
		for i = 1, 3 do
			src[i] = { x = centers[i].x * RP_W, y = centers[i].y * RP_H, p = phase + i * 2.1 }
		end
		for y = 0, RP_H - 1 do
			local v = (y + 0.5) / RP_H
			for x = 0, RP_W - 1 do
				local u = (x + 0.5) / RP_W
				local best = 0
				for i = 1, 3 do
					local c = src[i]
					local dx, dy = x - c.x, y - c.y
					local d = math.sqrt(dx * dx + dy * dy)
					if d < reach then
						local ring = math.clamp((math.sin(d * k - c.p) - 0.82) / 0.18, 0, 1)
						local fade = 1 - d / reach
						best = math.max(best, ring * fade * fade)
					end
				end
				local a = best * edge(u, v) * maxA
				buffer.writeu32(buf, (y * RP_W + x) * 4, base + math.floor(a) * 16777216)
			end
		end
		images:UpdateRgba(s.id, buf, RP_W, RP_H)
		return s.id
	end

	-- Constellation: slow points joined by hairlines when they drift close; brighter in the clouds.
	local CN_LINK = 78
	local function constellation(key: string, time: number, strength: number, r: number, g: number, b: number, still: boolean): any
		local CN_W, CN_H = state.bgW, state.bgH
		local CN_N = math.floor(56 * CN_H / 180)
		local s = surface("constellation:" .. key, CN_W, CN_H)
		if not s then
			return nil
		end
		state.stars = state.stars or {}
		local st = state.stars[key]
		if st and #st.x ~= CN_N then
			st = nil
		end
		if not st then
			local seed = 4242
			local function rnd(): number
				seed = (seed * 16807) % 2147483647
				return seed / 2147483647
			end
			st = { x = {}, y = {}, vx = {}, vy = {}, last = os.clock() }
			for i = 1, CN_N do
				st.x[i], st.y[i] = rnd() * CN_W, rnd() * CN_H
				local ang = rnd() * math.pi * 2
				st.vx[i], st.vy[i] = math.cos(ang) * 6, math.sin(ang) * 3.5
			end
			state.stars[key] = st
		end
		local clock = os.clock()
		local dt = if still then 0 else math.clamp(clock - st.last, 0, 0.1) * (if state.busyNow then 2 else 1)
		st.last = clock
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 200 else 170) * strength
		local base = r + g * 256 + b * 65536
		local xs, ys = st.x, st.y
		local glow = {}
		for i = 1, CN_N do
			xs[i] = (xs[i] + st.vx[i] * dt) % CN_W
			ys[i] = (ys[i] + st.vy[i] * dt) % CN_H
			local u, v = xs[i] / CN_W, ys[i] / CN_H
			glow[i] = (0.3 + 0.7 * cloud(centers, u, v)) * edge(u, v)
		end
		for i = 1, CN_N - 1 do
			for j = i + 1, CN_N do
				local dx, dy = xs[j] - xs[i], ys[j] - ys[i]
				local d = math.sqrt(dx * dx + dy * dy)
				if d < CN_LINK then
					local a = (1 - d / CN_LINK) * math.min(glow[i], glow[j]) * maxA * 0.45
					if a >= 1 then
						local steps = math.ceil(d)
						for k = 0, steps do
							local f = k / steps
							plot(buf, CN_W, CN_H, base, math.floor(xs[i] + dx * f), math.floor(ys[i] + dy * f), a)
						end
					end
				end
			end
		end
		for i = 1, CN_N do
			local x, y = math.floor(xs[i]), math.floor(ys[i])
			local a = glow[i] * maxA
			plot(buf, CN_W, CN_H, base, x, y, a)
			plot(buf, CN_W, CN_H, base, x + 1, y, a)
			plot(buf, CN_W, CN_H, base, x, y + 1, a)
			plot(buf, CN_W, CN_H, base, x + 1, y + 1, a)
		end
		images:UpdateRgba(s.id, buf, CN_W, CN_H)
		return s.id
	end

	-- Seeded random numbers kept per effect, so a layer looks the same each time it opens.
	local function seeded(seed: number): () -> number
		local s = seed
		return function(): number
			s = (s * 16807) % 2147483647
			return s / 2147483647
		end
	end

	-- Ink rain: thin streaks fall at their own pace, a bright head and a fading tail, heavier
	-- where the clouds pass.
	local function rain(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local W, H = state.bgW, state.bgH
		local s = surface("rain:" .. key, W, H)
		if not s then
			return nil
		end
		state.rain = state.rain or {}
		local count = math.floor(110 * W / 560)
		local drops = state.rain[key]
		if not drops or #drops ~= count then
			local rnd = seeded(777)
			drops = {}
			for i = 1, count do
				drops[i] = { x = math.floor(rnd() * W), speed = 30 + rnd() * 55, len = 10 + rnd() * 26, phase = rnd() * 400 }
			end
			state.rain[key] = drops
		end
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 150 else 125) * strength
		local base = r + g * 256 + b * 65536
		for _, d in drops do
			local span = H + d.len
			local head = (time * d.speed + d.phase) % span - d.len * 0.2
			local u = (d.x + 0.5) / W
			local weight = 0.25 + 0.75 * cloud(centers, u, math.clamp(head / H, 0, 1))
			for k = 0, math.floor(d.len) do
				local y = math.floor(head - k)
				if y >= 0 and y < H then
					local fade = (1 - k / d.len) ^ 1.6
					plot(buf, W, H, base, d.x, y, fade * weight * edge(u, y / H) * maxA)
				end
			end
		end
		images:UpdateRgba(s.id, buf, W, H)
		return s.id
	end

	-- Lattice: a fine even grid of points that the clouds pull and bend, like cloth over weights.
	local function lattice(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local W, H = state.bgW, state.bgH
		local s = surface("lattice:" .. key, W, H)
		if not s then
			return nil
		end
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 170 else 150) * strength
		local base = r + g * 256 + b * 65536
		local step = 10
		for gy = step / 2, H, step do
			for gx = step / 2, W, step do
				local x, y = gx, gy
				local pull = 0
				for _, c in centers do
					local cx, cy = c.x * W, c.y * H
					local dx, dy = cx - gx, cy - gy
					local w = math.exp(-(dx * dx + dy * dy) / (H * H * 0.08)) * c.k
					x += dx * w * 0.35
					y += dy * w * 0.35
					pull += w
				end
				local u, v = gx / W, gy / H
				local a = (0.3 + 0.7 * math.clamp(pull, 0, 1)) * edge(u, v) * maxA
				-- Bilinear splat: the point lands between pixels, so it glides instead of hopping.
				local ix, iy = math.floor(x), math.floor(y)
				local fx, fy = x - ix, y - iy
				plot(buf, W, H, base, ix, iy, a * (1 - fx) * (1 - fy))
				plot(buf, W, H, base, ix + 1, iy, a * fx * (1 - fy))
				plot(buf, W, H, base, ix, iy + 1, a * (1 - fx) * fy)
				plot(buf, W, H, base, ix + 1, iy + 1, a * fx * fy)
			end
		end
		images:UpdateRgba(s.id, buf, W, H)
		return s.id
	end

	-- Scan: faint CRT hairlines with a soft bright band that sweeps down, brighter in the clouds.
	local function scanlines(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local W, H = state.bgW // 2, state.bgH // 2
		local s = surface("scan:" .. key, W, H)
		if not s then
			return nil
		end
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 110 else 95) * strength
		local base = r + g * 256 + b * 65536
		local band = (time * 0.18 % 1.3 - 0.15) * H
		for y = 0, H - 1, 3 do
			local v = (y + 0.5) / H
			local glow = math.exp(-((y - band) / (H * 0.09)) ^ 2)
			for x = 0, W - 1 do
				local u = (x + 0.5) / W
				local a = (0.18 + 0.4 * cloud(centers, u, v) + 0.8 * glow) * edge(u, v) * maxA
				plot(buf, W, H, base, x, y, a)
			end
		end
		images:UpdateRgba(s.id, buf, W, H)
		return s.id
	end

	-- Orbits: nested hairline ellipses around a drifting centre, each with a dot riding it;
	-- inner dots run faster, like a quiet orrery.
	local function orbits(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local W, H = state.bgW, state.bgH
		local s = surface("orbits:" .. key, W, H)
		if not s then
			return nil
		end
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local maxA = (if theme:IsDark() then 120 else 100) * strength
		local base = r + g * 256 + b * 65536
		local cx = W * (0.5 + 0.06 * math.sin(time * 0.13))
		local cy = H * (0.5 + 0.08 * math.cos(time * 0.11))
		local squash = math.min(0.42 * 560 / W * H / 180, 0.9)
		for i = 1, 7 do
			local rx = W * 0.07 * i
			local ry = rx * squash
			local tilt = 0.12 * math.sin(time * 0.05 + i)
			local ct, st = math.cos(tilt), math.sin(tilt)
			local steps = math.floor(2 * math.pi * rx)
			for k = 0, steps do
				local ang = k / steps * math.pi * 2
				local ex, ey = math.cos(ang) * rx, math.sin(ang) * ry
				local x, y = cx + ex * ct - ey * st, cy + ex * st + ey * ct
				plot(buf, W, H, base, math.floor(x), math.floor(y), 0.32 * edge(x / W, y / H) * maxA)
			end
			local ang = time * 1.6 / i + i * 1.7
			local ex, ey = math.cos(ang) * rx, math.sin(ang) * ry
			local x, y = cx + ex * ct - ey * st, cy + ex * st + ey * ct
			local a = 2.2 * edge(x / W, y / H) * maxA
			for dy = -1, 1 do
				for dx = -1, 1 do
					plot(buf, W, H, base, math.floor(x) + dx, math.floor(y) + dy, a * (if dx == 0 and dy == 0 then 1 else 0.45))
				end
			end
		end
		images:UpdateRgba(s.id, buf, W, H)
		return s.id
	end

	-- Trails: a few hundred dots on the swarm's curl flow that leave fading ink trails, like
	-- long-exposure photos of fireflies.
	local function trails(key: string, time: number, strength: number, r: number, g: number, b: number, still: boolean): any
		local W, H = state.bgW, state.bgH
		local s = surface("trails:" .. key, W, H)
		if not s then
			return nil
		end
		state.trails = state.trails or {}
		local count = math.floor(420 * H / 180)
		local tr = state.trails[key]
		if not tr or #tr.x ~= count then
			local rnd = seeded(31337)
			tr = { x = {}, y = {}, last = os.clock(), rnd = rnd }
			for i = 1, count do
				tr.x[i], tr.y[i] = rnd() * W, rnd() * H
			end
			buffer.fill(s.buf, 0, 0)
			state.trails[key] = tr
		end
		local clock = os.clock()
		local dt = if still then 0 else math.clamp(clock - tr.last, 0, 0.1)
		tr.last = clock
		local buf = s.buf
		local base = r + g * 256 + b * 65536
		-- Fade what is there: alpha drops by about two thirds a second.
		local keep = math.exp(-dt * 1.1)
		if dt > 0 then
			for at = 0, W * H * 4 - 4, 4 do
				local px = buffer.readu32(buf, at)
				if px ~= 0 then
					local a = math.floor(bit32.rshift(px, 24) * keep)
					buffer.writeu32(buf, at, if a > 0 then base + a * 16777216 else 0)
				end
			end
		end
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 200 else 170) * strength
		local speed = 9 * (if state.busyNow then 2 else 1)
		local t1, t2, t3 = time * 0.35, time * 0.27, time * 0.19
		local rnd = tr.rnd
		for i = 1, count do
			local x, y = tr.x[i], tr.y[i]
			local px, py = x / H, y / H
			local a1, b1 = 3.1 * px + t1, 2.3 * py - t2
			local a2 = 1.7 * (px + py) + t3
			local a3 = 4.3 * py + 1.3 * px - t1
			local dpx = 3.1 * math.cos(a1) * math.cos(b1) + 1.36 * math.cos(a2) - 0.65 * math.sin(a3)
			local dpy = -2.3 * math.sin(a1) * math.sin(b1) + 1.36 * math.cos(a2) - 2.15 * math.sin(a3)
			local nx, ny = x + dpy * speed * dt, y - dpx * speed * dt
			if nx < 0 or nx >= W or ny < 0 or ny >= H or rnd() < dt / 10 then
				nx, ny = rnd() * W, rnd() * H
			end
			tr.x[i], tr.y[i] = nx, ny
			local u, v = nx / W, ny / H
			plot(buf, W, H, base, math.floor(nx), math.floor(ny), (0.3 + 0.7 * cloud(centers, u, v)) * edge(u, v) * maxA)
		end
		images:UpdateRgba(s.id, buf, W, H)
		return s.id
	end

	-- ── Constellation family ────────────────────────────────────────────────────────────────

	local function line(buf: buffer, W: number, H: number, base: number, x0: number, y0: number, x1: number, y1: number, a: number)
		local dx, dy = x1 - x0, y1 - y0
		local steps = math.max(1, math.ceil(math.max(math.abs(dx), math.abs(dy))))
		for k = 0, steps do
			local f = k / steps
			plot(buf, W, H, base, math.floor(x0 + dx * f), math.floor(y0 + dy * f), a)
		end
	end

	local function dot(buf: buffer, W: number, H: number, base: number, x: number, y: number, a: number)
		local ix, iy = math.floor(x), math.floor(y)
		plot(buf, W, H, base, ix, iy, a)
		plot(buf, W, H, base, ix + 1, iy, a)
		plot(buf, W, H, base, ix, iy + 1, a)
		plot(buf, W, H, base, ix + 1, iy + 1, a)
	end

	-- Synapses: the constellation, with sparks of light running along some of its links.
	local function synapse(key: string, time: number, strength: number, r: number, g: number, b: number, still: boolean): any
		local W, H = state.bgW, state.bgH
		local s = surface("synapse:" .. key, W, H)
		if not s then
			return nil
		end
		state.synapse = state.synapse or {}
		local n = math.floor(48 * H / 180)
		local st = state.synapse[key]
		if not st or #st.x ~= n then
			local rnd = seeded(9001)
			st = { x = {}, y = {}, vx = {}, vy = {}, last = os.clock() }
			for i = 1, n do
				st.x[i], st.y[i] = rnd() * W, rnd() * H
				local ang = rnd() * math.pi * 2
				st.vx[i], st.vy[i] = math.cos(ang) * 5, math.sin(ang) * 3
			end
			state.synapse[key] = st
		end
		local clock = os.clock()
		local dt = if still then 0 else math.clamp(clock - st.last, 0, 0.1)
		st.last = clock
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 200 else 170) * strength
		local base = r + g * 256 + b * 65536
		local glow = {}
		for i = 1, n do
			st.x[i] = (st.x[i] + st.vx[i] * dt) % W
			st.y[i] = (st.y[i] + st.vy[i] * dt) % H
			local u, v = st.x[i] / W, st.y[i] / H
			glow[i] = (0.3 + 0.7 * cloud(centers, u, v)) * edge(u, v)
		end
		local link = 92
		local pulseSpeed = if state.busyNow then 0.9 else 0.35
		for i = 1, n - 1 do
			for j = i + 1, n do
				local dx, dy = st.x[j] - st.x[i], st.y[j] - st.y[i]
				local d = math.sqrt(dx * dx + dy * dy)
				if d < link then
					local near = 1 - d / link
					local a = near * math.min(glow[i], glow[j]) * maxA
					line(buf, W, H, base, st.x[i], st.y[i], st.x[j], st.y[j], a * 0.4)
					-- About a third of the links carry a spark, each on its own clock.
					local h = ((i * 928371 + j * 123457) % 997) / 997
					if h < 0.34 then
						local f = (time * pulseSpeed + h * 7) % 1
						if (math.floor(time * pulseSpeed + h * 7)) % 2 == 1 then
							f = 1 - f
						end
						dot(buf, W, H, base, st.x[i] + dx * f, st.y[i] + dy * f, near * maxA * 1.2)
					end
				end
			end
		end
		for i = 1, n do
			dot(buf, W, H, base, st.x[i], st.y[i], glow[i] * maxA)
		end
		images:UpdateRgba(s.id, buf, W, H)
		return s.id
	end

	-- Plexus: a jittered grid of points joined into triangles that slowly breathe, a wireframe
	-- sheet that brightens where the clouds pass.
	local function plexus(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local W, H = state.bgW, state.bgH
		local s = surface("plexus:" .. key, W, H)
		if not s then
			return nil
		end
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local centers = cloudCenters(time)
		local maxA = (if theme:IsDark() then 150 else 125) * strength
		local base = r + g * 256 + b * 65536
		local cell = 46
		local cols, rows = math.ceil(W / cell) + 1, math.ceil(H / cell) + 1
		local rnd = seeded(2024)
		local px, py, pw = {}, {}, {}
		for row = 0, rows do
			for col = 0, cols do
				local ph1, ph2 = rnd() * 6.28, rnd() * 6.28
				local jx, jy = (rnd() - 0.5) * cell * 0.7, (rnd() - 0.5) * cell * 0.7
				local id = row * (cols + 1) + col
				local x = col * cell + jx + math.sin(time * 0.5 + ph1) * cell * 0.22
				local y = row * cell + jy + math.cos(time * 0.43 + ph2) * cell * 0.22
				px[id], py[id] = x, y
				local u, v = math.clamp(x / W, 0, 1), math.clamp(y / H, 0, 1)
				pw[id] = (0.2 + 0.8 * cloud(centers, u, v)) * edge(u, v)
			end
		end
		local function link(a: number, c: number)
			local w = math.min(pw[a], pw[c])
			if w > 0.02 then
				line(buf, W, H, base, px[a], py[a], px[c], py[c], w * maxA * 0.5)
			end
		end
		for row = 0, rows do
			for col = 0, cols do
				local id = row * (cols + 1) + col
				if col < cols then
					link(id, id + 1)
				end
				if row < rows then
					link(id, id + cols + 1)
					if col < cols then
						link(id, id + cols + 2)
					end
				end
				dot(buf, W, H, base, px[id], py[id], pw[id] * maxA)
			end
		end
		images:UpdateRgba(s.id, buf, W, H)
		return s.id
	end

	-- Wire globe: points spread evenly on a sphere, joined to their neighbours, turning slowly;
	-- the far side fades so it reads as depth.
	local function globe(key: string, time: number, strength: number, r: number, g: number, b: number): any
		local W, H = state.bgW, state.bgH
		local s = surface("globe:" .. key, W, H)
		if not s then
			return nil
		end
		if not state.globePts then
			local n = 150
			local pts = {}
			local golden = math.pi * (3 - math.sqrt(5))
			for i = 0, n - 1 do
				local y = 1 - (i + 0.5) / n * 2
				local rad = math.sqrt(1 - y * y)
				local th = golden * i
				pts[i + 1] = { math.cos(th) * rad, y, math.sin(th) * rad }
			end
			local links = {}
			for i = 1, n - 1 do
				for j = i + 1, n do
					local a, c = pts[i], pts[j]
					local dx, dy, dz = a[1] - c[1], a[2] - c[2], a[3] - c[3]
					if dx * dx + dy * dy + dz * dz < 0.075 then
						table.insert(links, { i, j })
					end
				end
			end
			state.globePts = { pts = pts, pairs = links }
		end
		local buf = s.buf
		buffer.fill(buf, 0, 0)
		local maxA = (if theme:IsDark() then 190 else 160) * strength
		local base = r + g * 256 + b * 65536
		local R = H * 0.4
		local cx, cy = W * 0.5, H * 0.5
		local spin = time * (if state.busyNow then 0.5 else 0.22)
		local cs, sn = math.cos(spin), math.sin(spin)
		local tilt = 0.38
		local ct, stl = math.cos(tilt), math.sin(tilt)
		local sx, sy, depth = {}, {}, {}
		for i, p in state.globePts.pts do
			local x = p[1] * cs + p[3] * sn
			local z = -p[1] * sn + p[3] * cs
			local y = p[2] * ct - z * stl
			z = p[2] * stl + z * ct
			sx[i], sy[i] = cx + x * R, cy + y * R
			depth[i] = 0.18 + 0.82 * (z + 1) / 2
		end
		for _, pr in state.globePts.pairs do
			local i, j = pr[1], pr[2]
			line(buf, W, H, base, sx[i], sy[i], sx[j], sy[j], math.min(depth[i], depth[j]) * maxA * 0.42)
		end
		for i = 1, #sx do
			dot(buf, W, H, base, sx[i], sy[i], depth[i] * maxA)
		end
		images:UpdateRgba(s.id, buf, W, H)
		return s.id
	end

	local function background(key: string, kind: string, p: any, busy: boolean, still: boolean, tall: boolean): any
		-- Canvas shaped like the block it fills, so dots stay round: wide beside the number, taller under it.
		state.bgW, state.bgH = 560, if tall then 400 else 180
		state.bgAspect = (state.bgW / state.bgH) * 0.77
		if kind == "none" then
			return nil
		end
		local clock = os.clock()
		local time = if still then 3 else clock * (if busy then 1.5 else 0.6)
		local strength = (if busy and not still then 0.85 + 0.15 * math.sin(clock * 3) else 0.8) * p.motionIntensity / 100
		local r, g, b = pickColor(p.motionColor, p.motionHex)
		if kind == "swarm" then
			return swarm(key, time, strength, r, g, b, still)
		elseif kind == "contours" then
			return contours(key, time, strength, r, g, b)
		elseif kind == "halftone" then
			return halftone(key, time, strength, r, g, b)
		elseif kind == "dither" then
			return dither(key, time, strength, r, g, b)
		elseif kind == "ripple" then
			return ripple(key, time, strength, r, g, b)
		elseif kind == "constellation" then
			return constellation(key, time, strength, r, g, b, still)
		elseif kind == "rain" then
			return rain(key, time, strength, r, g, b)
		elseif kind == "lattice" then
			return lattice(key, time, strength, r, g, b)
		elseif kind == "scan" then
			return scanlines(key, time, strength, r, g, b)
		elseif kind == "orbits" then
			return orbits(key, time, strength, r, g, b)
		elseif kind == "trails" then
			return trails(key, time, strength, r, g, b, still)
		elseif kind == "synapse" then
			return synapse(key, time, strength, r, g, b, still)
		elseif kind == "plexus" then
			return plexus(key, time, strength, r, g, b)
		elseif kind == "globe" then
			return globe(key, time, strength, r, g, b)
		end
		return aurora(key, time, strength, r, g, b)
	end

	-- ── Widgets ─────────────────────────────────────────────────────────────────────────────

	local function caption(text: string): any
		return ui.text(text, {
			size = 11,
			mono = true,
			color = "text-weak",
			noWrap = true,
			truncate = true,
			maxW = CELL_W,
		})
	end

	-- "One row" on New session keeps the cards that fit beside or under the number in a single
	-- row and drops the rest, so a short window never cuts a second row.
	local function firstRow(p: any, screen: string, list: { any }, flank: boolean, cols: number): { any }
		if screen ~= "draft" or p.draftRows ~= "one" then
			return list
		end
		local out = {}
		for i = 1, math.min(#list, if flank then 2 else cols) do
			table.insert(out, list[i])
		end
		return out
	end

	local function screenWidgets(p: any, screen: string): { any }
		local out = {}
		for i = 1, Prefs.SLOTS[screen] do
			local def = Widgets.byId[p[screen .. "W" .. i]]
			if def then
				if def.id == "limits" or def.id == "hourly" then
					state.limitsWanted = now()
				end
				table.insert(out, def)
			end
		end
		return out
	end

	local function renderWidgets(s: any, screen: string, p: any, nowMs: number, still: boolean): { any }
		local hour, minute = localParts(nowMs, s.offset)
		local kit: any = {
			s = s,
			N = N,
			now = nowMs,
			hour = hour,
			minute = minute,
			clock = os.clock(),
			reduced = still,
			ink = INK,
			t = t,
			i18n = i18n,
			compact = compact,
			money = money,
			delta = delta,
			duration = duration,
			limits = limitsFor(nowMs),
			label = label,
			iconLabel = iconLabel,
			caption = caption,
			key = "",
			cellW = CELL_W,
			card = card,
		}
		kit.ago = function(at: number): string
			return ago(nowMs, at)
		end
		kit.big = function(text: string, size: number?): any
			return ui.text(text, {
				size = size or 40,
				weight = "regular",
				mono = true,
				tabular = true,
				color = INK,
				opacity = 0.7,
				noWrap = true,
				lineHeight = (size or 40) + 6,
			})
		end
		kit.dial = function(spec: any, value: string, sub: string, icon: string, title: string, cap: string, dim: number?): any
			return dialBlock(kit.key, spec, value, sub, icon, title, cap, dim)
		end
		kit.statusDot = function(busy: boolean, size: number?): any
			return statusDot(p, busy, size or 6, false, still)
		end
		local out = {}
		local defs = screenWidgets(p, screen)
		for i = 1, #defs do
			local def = defs[i]
			kit.key = screen .. ":" .. i .. ":" .. def.id
			kit.widget = def
			local ok, node = pcall(def.render, kit)
			if ok and node then
				table.insert(out, node)
			elseif not ok then
				print("[signal] widget " .. def.id .. ": " .. tostring(node))
				table.insert(out, label("! " .. def.id, { color = "text-weak" }))
			end
		end
		return out
	end

	-- ── Hero ────────────────────────────────────────────────────────────────────────────────
	-- A faded OpenMono number with facts, 14-day bars and the session square, over a living
	-- background, with the screen's widgets beside it (flank) or under it (stack).

	-- The hero's centre at two sizes: label, number, facts, 14-day bars and the session
	-- square. `mini` uses the same structure at roughly half the type, so a change here shows
	-- up in both the screen and its map.
	local HERO_CENTER = {
		factSize = 11,
		factGap = 5,
		sepGap = 8,
		spacer = 8,
		statusGap = 7,
		statusTop = 8,
		dot = 7,
		minW = 280,
		colGap = 4,
		label = { tracking = 0.32 },
		number = { size = 44, lineHeight = 50 },
	}

	local MINI_CENTER = {
		factSize = 9,
		factGap = 4,
		sepGap = 6,
		spacer = 4,
		statusGap = 6,
		statusTop = 4,
		dot = 5,
		minW = 220,
		colGap = 2,
		label = { size = 9, tracking = 0.3 },
		number = { size = 25, lineHeight = 28 },
	}

	local function centerBlock(p: any, s: any, screen: string, sizes: any, still: boolean): any
		local busy = s.busy > 0
		local centerNow = centerValue(p, s, screen)
		if centerNow.mode == "none" then
			return nil
		end
		local facts = {}
		local function fact(value: string, name: string)
			if #facts > 0 and p.separators then
				table.insert(facts, ui.text("/", { size = sizes.factSize, mono = true, color = "text-faint", noWrap = true }))
			end
			table.insert(facts, ui.row({ gap = sizes.factGap, align = "center" }, {
				ui.text(value, { size = sizes.factSize, weight = "medium", mono = true, tabular = true, color = INK, opacity = 0.75, noWrap = true }),
				ui.text(name, { size = sizes.factSize, mono = true, color = "text-muted", noWrap = true }),
			}))
		end
		if centerNow.mode ~= "sessions" then
			fact(tostring(s.today.count), t("signal.factSessions"))
		end
		if s.streak > 0 then
			fact(tostring(s.streak) .. "d", t("signal.factStreak"))
		end
		if s.today.cost > 0 and centerNow.mode ~= "cost" then
			fact(money(s.today.cost), t("signal.factCost"))
		end
		local numberProps: any = {
			size = sizes.number.size,
			weight = "regular",
			mono = true,
			tabular = true,
			color = INK,
			opacity = 0.62,
			noWrap = true,
			lineHeight = sizes.number.lineHeight,
		}
		local parts = {
			label(centerNow.label, sizes.label),
			ui.text(centerNow.text, numberProps),
		}
		if #facts > 0 then
			table.insert(parts, ui.row({ gap = if p.separators then sizes.sepGap else sizes.sepGap * 2, align = "center", justify = "center" }, facts))
		end
		table.insert(parts, ui.box({ h = sizes.spacer }))
		table.insert(parts, miniBars(s))
		table.insert(parts, ui.row({ gap = sizes.statusGap, align = "center", pt = sizes.statusTop }, {
			statusDot(p, busy, sizes.dot, true, still),
			ui.text(if busy then t("signal.thinking", { count = s.busy }) else t("signal.quiet"), {
				size = sizes.factSize,
				mono = true,
				color = if busy then "text-base" else "text-muted",
				noWrap = true,
			}),
		}))
		return ui.col({ minW = sizes.minW, align = "center", justify = "center", gap = sizes.colGap }, parts)
	end

	local function hero(s: any, screen: string, p: any, view: any, nowMs: number): any
		local still = p.respectReducedMotion and view ~= nil and view.reducedMotion == true
		local busy = s.busy > 0
		local centerCol = centerBlock(p, s, screen, HERO_CENTER, still)

		state.depth = p.depth == true
		state.glass = if hasGlass(p) then glass() else nil
		state.intensity = math.clamp((tonumber(p.motionIntensity) or 100) / 100, 0, 2)
		local ws = renderWidgets(s, screen, p, nowMs, still)
		-- Flank only on New session: the Home block is ~686 px and two cards beside the number
		-- need ~808, so they wrapped. Home always stacks.
		local narrow = narrowWindow()
		local layout = if screen == "home" or narrow then "stack" else p.draftLayout
		-- Balanced rows of equal cells, in the screen's column count (3 on Home, 4 on New session,
		-- 2 in a narrow window).
		local function grid(list: { any }): any
			local cols = if narrow then 2 elseif screen == "home" then 3 else 4
			local rows = {}
			-- New session rows never wrap: a wrapped row piled its cards one per line. A row wider
			-- than the window scrolls sideways instead (Home keeps wrapping inside its fixed block).
			for _, chunk in balancedChunks(list, cols) do
				table.insert(rows, ui.row({ align = "start", justify = "center", gap = if state.depth then PLATE_GAP else CELL_GAP, wrap = screen == "home" }, chunk))
			end
			return ui.col({ w = "full", align = "center", gap = if state.depth then PLATE_GAP else ROW_GAP }, rows)
		end

		local flank = layout == "flank" and #ws >= 2 and centerCol ~= nil
		ws = firstRow(p, screen, ws, flank, if narrow then 2 else 4)
		local stack = {}
		if flank then
			-- Mirrored: one card each side of the number; any others in a balanced row beneath. The
			-- row does not wrap (a wrapped flank stacked its cards one per line).
			table.insert(stack, ui.row({ align = "center", justify = "center", gap = 32 }, { ws[1], centerCol, ws[2] }))
			local rest = {}
			for i = 3, #ws do
				table.insert(rest, ws[i])
			end
			if #rest > 0 then
				table.insert(stack, grid(rest))
			end
		else
			if centerCol then
				table.insert(stack, centerCol)
			end
			if #ws > 0 then
				table.insert(stack, grid(ws))
			end
		end
		local inner = if screen == "home"
			then ui.col({ w = "full", align = "center", gap = 18, py = 12 }, stack)
			else ui.box({ w = "full", scrollX = true }, { ui.col({ w = "full", align = "center", gap = 18, py = 12 }, stack) })

		local body = {}
		local kind = if screen == "home" then p.homeMotion else p.draftMotion
		local tall = not (flank and #ws == 2)
		if state.glass then
			local id = if p.theme == "lava" then lava(screen, state.intensity, still, (560 / (if tall then 400 else 180)) * 0.77) else wash(screen, state.intensity, still)
			if id then
				table.insert(body, ui.image({
					image = id,
					w = "full",
					h = "full",
					fit = "fill",
					pin = { left = 0, top = 0, right = 0, bottom = 0 },
				}))
			end
		end
		local bg = background(screen, kind, p, busy, still, tall)
		if bg then
			table.insert(body, ui.image({
				image = bg,
				w = "full",
				h = "full",
				fit = "fill",
				pin = { left = 0, top = 0, right = 0, bottom = 0 },
			}))
		end
		table.insert(body, inner)
		local parts = {}
		if p.separators then
			table.insert(parts, rule())
		end
		table.insert(parts, ui.box({ w = "full" }, body))
		if p.separators then
			table.insert(parts, rule())
		end
		return ui.col({ key = "sg-hero-" .. screen, w = "full", gap = 0 }, parts)
	end

	local function scanNow(): (any, number)
		local nowMs = now()
		local offset = tonumber(system:UtcOffset(nowMs)) or 0
		local s = scan(nowMs, offset)
		state.busyNow = s.busy > 0
		state.busyCount = s.busy
		if s.busy > 0 then
			state.lastBusyAt = nowMs
		end
		return s, nowMs
	end

	-- ── Home ────────────────────────────────────────────────────────────────────────────────

	local function homeBody(p: any, view: any, s: any, nowMs: number): any
		local hour, minute = localParts(nowMs, s.offset)
		local still = p.respectReducedMotion and view ~= nil and view.reducedMotion == true

		local status = ui.row({ gap = 6, align = "center" }, {
			statusDot(p, s.busy > 0, 6, true, still),
			if s.busy > 0
				then label(t("signal.running", { count = s.busy }), { color = "text-base" })
				else label(t("signal.idle")),
		})

		local title = if p.titleText ~= "" or p.userName ~= "" then greeting(p, hour) else "SIGNAL"
		local children: { any } = {
			ui.row({ w = "full", gap = 10, align = "center" }, {
				ui.box({ w = 8, h = 8, fill = INK }),
				label(title, { color = INK, size = 11, weight = "bold" }),
				ui.spacer({ grow = 1 }),
				status,
				label(i18n:Date(nowMs, "monthDay") .. "  " .. string.format("%02d:%02d", hour, minute)),
			}),
			hero(s, "home", p, view, nowMs),
		}
		if s.latest and s.latest.title ~= "" then
			if p.separators then
				table.insert(children, rule())
			end
			table.insert(children, ui.row({ w = "full", align = "center", gap = 10 }, {
				ui.icon("speech-bubble", { size = 12, color = "text-muted" }),
				label(t("signal.last")),
				ui.text(s.latest.title, {
					size = 11,
					mono = true,
					color = "text-weak",
					noWrap = true,
					truncate = true,
					shrink = true,
					minW = 0,
				}),
				ui.spacer({ grow = 1 }),
				label(ago(nowMs, s.latest.updated), { weight = "regular" }),
			}))
		end
		return ui.col({ w = "full", gap = 20, px = 18, py = 10 }, children)
	end

	local function homeSignal(p: any, _opts: any, view: any): any
		tick:Version()
		changed:Version()
		local s, nowMs = scanNow()
		state.lastHome = nowMs
		return homeBody(p, view, s, nowMs)
	end

	-- ── New session ─────────────────────────────────────────────────────────────────────────

	local function newSession(p: any, view: any): any
		changed:Version()
		tick:Version()
		local s, nowMs = scanNow()
		state.lastDraft = nowMs
		-- A tall block in the flow pushed the composer down and off a short window. Pinned, the
		-- block leaves the flow: the composer keeps the place it has without Signal and the block
		-- hangs below it. Any height left in the flow also pushes the composer down, so none is.
		return ui.box({ w = "full", h = 0 }, {
			ui.box({ pin = { left = 0, right = 0, top = 18 }, px = 6 }, { hero(s, "draft", p, view, nowMs) }),
		})
	end

	-- ── Settings preview ────────────────────────────────────────────────────────────────────
	-- A miniature map of the screen, not a second copy of it. Rendering the block itself made
	-- the cards wrap inside the narrower settings page into an arrangement the app never shows
	-- (two cards, a lonesome third, two more) and it took over the whole page. This keeps the
	-- screen's real geometry — three columns on Home, four on New session, the flank beside the
	-- number there — in flexible columns that hold at any window width, with the plates, the
	-- rules and the living field following their own settings.

	local MINI_GAP = 8
	-- The real card is CELL_W plus the card padding (14 each side) = 216 on Home; the draft
	-- block is wider and lays four, so its plates are proportionally smaller.
	local MINI_CELL = 216
	local MINI_CELL_DRAFT = 150
	local MINI_TILE_H = 26

	-- One plate per widget. Home grows its plates to share the frame (its real block keeps three
	-- columns at every window size); New session fixes their width so the row wraps exactly where
	-- the real flank row does.
	local function miniTile(def: any, width: number, grow: boolean): any
		local glassed = state.glass
		local props: any = {
			maxW = width,
			h = MINI_TILE_H,
			align = "center",
			justify = "center",
		}
		if grow then
			props.w = 0
			props.grow = 1
			props.shrink = true
		else
			props.w = width
		end
		if state.depth then
			props.radius = 6
			props.fill = if glassed then glassed.fill else "bg-base"
			props.opacity = if glassed then 1 else 0.86
			props.border = if glassed then glassed.edge else "border-weak"
			props.shadow = "floating"
		end
		return ui.box(props, {
			ui.row({ w = "full", gap = 5, align = "center", justify = "center" }, {
				ui.icon(def.icon, { size = 10, color = "text-muted" }),
				ui.text(t(def.title), {
					size = 9,
					mono = true,
					color = "text-weak",
					noWrap = true,
					truncate = true,
					shrink = true,
					minW = 0,
				}),
			}),
		})
	end

	local function miniGrid(defs: { any }, cols: number, width: number, grow: boolean): any
		local rows = {}
		for _, chunk in balancedChunks(defs, cols) do
			local row = {}
			for _, def in chunk do
				table.insert(row, miniTile(def, width, grow))
			end
			local props: any = { w = "full", align = "center", justify = "center", gap = MINI_GAP, wrap = not grow }
			table.insert(rows, ui.row(props, row))
		end
		return ui.col({ w = "full", align = "center", gap = MINI_GAP }, rows)
	end

	local function miniBody(p: any, s: any, nowMs: number, screen: string, still: boolean): any
		local busy = s.busy > 0
		local hour, minute = localParts(nowMs, s.offset)
		local title = if p.titleText ~= "" or p.userName ~= "" then greeting(p, hour) else "SIGNAL"
		local header = ui.row({ w = "full", gap = 8, align = "center" }, {
			ui.box({ w = 6, h = 6, fill = INK }),
			label(title, { color = INK, size = 9, weight = "bold", tracking = 0.14 }),
			ui.spacer({ grow = 1 }),
			ui.row({ gap = 5, align = "center" }, {
				statusDot(p, busy, 5, true, still),
				label(if busy then t("signal.running", { count = s.busy }) else t("signal.idle"), { size = 9 }),
			}),
			label(i18n:Date(nowMs, "monthDay") .. "  " .. string.format("%02d:%02d", hour, minute), { size = 9 }),
		})
		local center = centerBlock(p, s, screen, MINI_CENTER, still)
		local layout = if screen == "home" then "stack" else p.draftLayout
		local cols = if screen == "home" then 3 else 4
		local all = screenWidgets(p, screen)
		local defs = firstRow(p, screen, all, layout == "flank" and #all >= 2 and center ~= nil, cols)
		local tileW = if screen == "home" then MINI_CELL else MINI_CELL_DRAFT
		-- Home scales its grid; the New session block is wider than this frame, so its plates keep
		-- their width and wrap (at 820 the real flank row wraps too).
		local grow = screen == "home"
		local stack = {}
		if layout == "flank" and #defs >= 2 and center ~= nil then
			table.insert(stack, ui.row({ w = "full", align = "center", justify = "center", gap = 14, wrap = not grow }, {
				miniTile(defs[1], tileW, grow),
				center,
				miniTile(defs[2], tileW, grow),
			}))
			if #defs > 2 then
				local rest = {}
				for i = 3, #defs do
					table.insert(rest, defs[i])
				end
				table.insert(stack, miniGrid(rest, cols, tileW, grow))
			end
		else
			if center then
				table.insert(stack, center)
			end
			if #defs > 0 then
				table.insert(stack, miniGrid(defs, cols, tileW, grow))
			end
		end
		local parts = { header }
		if p.separators then
			table.insert(parts, rule())
		end
		table.insert(parts, ui.col({ w = "full", align = "center", gap = 10 }, stack))
		if p.separators then
			table.insert(parts, rule())
		end
		return ui.col({ w = "full", align = "center", gap = 12 }, parts)
	end

	local function preview(p: any, view: any, screen: string): any
		tick:Version()
		changed:Version()
		local s, nowMs = scanNow()
		state.lastPreview = nowMs
		local still = p.respectReducedMotion == true and view ~= nil and view.reducedMotion == true
		state.depth = p.depth == true
		state.glass = if hasGlass(p) then glass() else nil
		state.intensity = math.clamp((tonumber(p.motionIntensity) or 100) / 100, 0, 2)
		local live = if screen == "home" then p.home else p.newSession
		local kids = {}
		if not live then
			table.insert(kids, ui.box({ w = "full", py = 24, align = "center", justify = "center" }, {
				label(t("preview.off")),
			}))
		else
			local kind = if screen == "home" then p.homeMotion else p.draftMotion
			if state.glass then
				local id = if p.theme == "lava" then lava("preview", state.intensity, still, 2.2) else wash("preview", state.intensity, still)
				if id then
					table.insert(kids, ui.image({
						image = id,
						w = "full",
						h = "full",
						fit = "fill",
						pin = { left = 0, top = 0, right = 0, bottom = 0 },
					}))
				end
			end
			local field = background("preview", kind, p, s.busy > 0, still, false)
			if field then
				table.insert(kids, ui.image({
					image = field,
					w = "full",
					h = "full",
					fit = "fill",
					pin = { left = 0, top = 0, right = 0, bottom = 0 },
				}))
			end
			table.insert(kids, miniBody(p, s, nowMs, screen, still))
		end
		return ui.box({ w = "full", radius = 12, border = "border-weak", fill = "bg-base", clip = true, px = 16, py = 14 }, kids)
	end

	local function reset()
		if state.surf then
			for _, s in state.surf do
				images:Release(s.id)
			end
		end
		state.surf = nil
		state.swarm = nil
		state.stars = nil
		state.rain = nil
		state.trails = nil
		state.synapse = nil
		state.cache = nil
		state.disposed = true
	end

	return {
		home = homeSignal,
		newSession = newSession,
		reset = reset,
		preview = preview,
		previewVisible = function(): boolean
			return now() - (state.lastPreview or 0) < 1500
		end,
		homeVisible = function(): boolean
			return now() - state.lastHome < 1500
		end,
		draftVisible = function(): boolean
			return now() - state.lastDraft < 1500
		end,
	}
end

return M
