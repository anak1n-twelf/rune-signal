--!strict
-- Signal widgets. Each widget is one `define { ... }` block: an id, the icon and title its
-- card shows, and a render function that gets a `kit` and returns a ui node. Home shows up to six and New session up to four,
-- picked in Settings. To add one, copy a block below, give it a new id and add
-- `widget.<id>` (its name in the picker) to both locale files. Nothing else needs touching.
--
-- kit:
--   s           today's scan: days[1..N] {at,count,tokens,cost}, hours[0..23], cur/prev (7d
--               {tokens,cost,count}), today, streak, best, busy, models {name,count}, recent
--               {title,updated,busy,model}, activeDays, maxCount, maxHour, weekday
--   N           number of days in s.days (today is s.days[N])
--   now, hour, minute, clock, reduced
--   ink         the one ink colour token; use `opacity` for lighter shades
--   t, i18n, compact(n), money(n), delta(cur, prev), ago(ms)
--   label(text, extra?), iconLabel(icon, text), caption(text), big(text, size?)
--   widget      this widget's own { id, icon, title }; its card reads them, so each is
--               written once
--   card{icon, title, body, caption?, valign?}  the shared anatomy every widget returns: title
--               centred on top, a body of fixed height (valign "top", "center" or "bottom", so bars
--               share a baseline) and one caption line. All cards are `cellW` wide, so the
--               grid lines up whatever the mix.
--   cellW       the card width in points; size wide bodies (lists, rails) to it
--   dial(spec, value, sub, icon, title, caption, dim?)  a ready card with an instrument dial;
--               spec = {kind="arcs", values={...}, alpha=?} or {kind="ticks", ticks=30, filled=n, values={n}};
--               dim (0..1) fades the reading when a source is stale
--   statusDot(busy, size?)  the green-to-grey session square
--   limits      the OpenCode Go allowance, already normalised in signal.luau: {status, stale, windows[], hourly,
--               tightest, remaining, arcs[], budgets[]}. status is "loading", "none" (no Go), "error"
--               (no data) or "ready"; each window is {key, used, left, elapsed, limited, resetsAt,
--               pace, runsOutAt, level}
--   duration(ms)  a span as "2h 14m", "3d 4h", "45m" or "<1m"

local ui = require("@opencode/ui")

local W = {}
W.list = {} :: { any }
W.byId = {} :: { [string]: any }

local function define(def: any)
	table.insert(W.list, def)
	W.byId[def.id] = def
end

-- ── Dials ─────────────────────────────────────────────────────────────────────────────────

define({
	id = "models",
	icon = "brain",
	title = "signal.models",
	render = function(k: any): any
		local list = k.s.models
		local total = 0
		for _, item in list do
			total += item.count
		end
		local values = {}
		if total > 0 then
			local shown = 0
			for i = 1, math.min(#list, 4) do
				table.insert(values, list[i].count / total)
				shown += list[i].count
			end
			if shown < total then
				table.insert(values, (total - shown) / total)
			end
		end
		local lead = if total > 0 then math.floor(list[1].count / total * 100 + 0.5) else 0
		return k.dial(
			{ kind = "arcs", values = values },
			if total > 0 then tostring(lead) .. "%" else "–",
			k.t("signal.ringTop"),
			k.widget.icon,
			k.t(k.widget.title),
			if total > 0 then list[1].name else k.t("signal.noModels")
		)
	end,
})

define({
	id = "week",
	icon = "terminal",
	title = "signal.weekTitle",
	render = function(k: any): any
		local s = k.s
		local total = s.cur.tokens + s.prev.tokens
		return k.dial(
			{ kind = "arcs", values = { if total > 0 then s.cur.tokens / total else 0 } },
			k.delta(s.cur.tokens, s.prev.tokens),
			k.t("signal.ringVs"),
			k.widget.icon,
			k.t(k.widget.title),
			k.compact(s.cur.tokens) .. " " .. k.t("signal.ringTokens")
		)
	end,
})

define({
	id = "active",
	icon = "status",
	title = "signal.activeTitle",
	render = function(k: any): any
		local s = k.s
		return k.dial(
			{ kind = "ticks", values = { s.activeDays }, ticks = 30, filled = s.activeDays },
			tostring(s.activeDays) .. "/30",
			k.t("signal.ringDays"),
			k.widget.icon,
			k.t(k.widget.title),
			k.t("signal.streakCaption", { count = s.streak, best = s.best })
		)
	end,
})

define({
	id = "spend",
	icon = "window-analytics",
	title = "signal.cost",
	render = function(k: any): any
		local s = k.s
		local total = s.cur.cost + s.prev.cost
		return k.dial(
			{ kind = "arcs", values = { if total > 0 then s.cur.cost / total else 0 } },
			k.delta(s.cur.cost, s.prev.cost),
			k.t("signal.ringVs"),
			k.widget.icon,
			k.t(k.widget.title),
			k.money(s.cur.cost) .. " " .. k.t("signal.ringTokens")
		)
	end,
})

-- ── Charts ────────────────────────────────────────────────────────────────────────────────

local LEVEL = { 0.08, 0.28, 0.5, 0.72, 0.92 }

define({
	id = "heatmap",
	icon = "task",
	title = "signal.activity",
	render = function(k: any): any
		local s, N = k.s, k.N
		local columns = {}
		for w = 0, 11 do
			local cells = {}
			for r = 0, 6 do
				local index = N - ((11 - w) * 7 + (s.weekday - r))
				if index < 1 or index > N then
					table.insert(cells, ui.box({ w = 11, h = 11 }))
				else
					local day = s.days[index]
					local level = if day.count <= 0 or s.maxCount <= 0 then 0 else math.ceil(day.count / s.maxCount * 4)
					local props: any = {
						w = 11,
						h = 11,
						radius = 1,
						fill = k.ink,
						opacity = LEVEL[level + 1],
						help = k.i18n:Date(day.at, "monthDay") .. " · " .. k.t("content.sessions", { count = day.count }),
					}
					if index == N then
						props.border = "bg-base"
						props.borderWidth = 2
						props.opacity = 1
					end
					table.insert(cells, ui.box(props))
				end
			end
			table.insert(columns, ui.col({ gap = 3 }, cells))
		end
		local active = 0
		for i = math.max(1, N - 83), N do
			if s.days[i].count > 0 then
				active += 1
			end
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			body = ui.row({ w = k.cellW, justify = "between", align = "start" }, columns),
			caption = k.t("widget.month.caption", { count = active }),
		})
	end,
})

define({
	id = "rhythm",
	icon = "window-analytics",
	title = "signal.rhythm",
	render = function(k: any): any
		local s = k.s
		local height = 78
		local bars = {}
		for h = 0, 23 do
			local count = s.hours[h]
			table.insert(bars, ui.box({
				w = 4,
				h = if count <= 0 or s.maxHour <= 0 then 1 else math.max(3, math.floor(count / s.maxHour * height + 0.5)),
				fill = k.ink,
				opacity = if h == k.hour then 0.95 elseif count > 0 then 0.4 else 0.15,
				help = string.format("%02d:00 · %s", h, k.t("content.sessions", { count = count })),
			}))
		end
		local peak, peakV = 0, -1
		for h = 0, 23 do
			if s.hours[h] > peakV then
				peak, peakV = h, s.hours[h]
			end
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			valign = "bottom",
			body = ui.col({ gap = 6 }, {
				ui.row({ w = k.cellW, justify = "between", h = height, align = "end" }, bars),
				ui.row({ w = k.cellW, justify = "between" }, {
					k.label("00"),
					k.label("06"),
					k.label("12"),
					k.label("18"),
					k.label("24"),
				}),
			}),
			caption = if peakV > 0 then k.t("widget.rhythm.caption", { hour = string.format("%02d:00", peak) }) else nil,
		})
	end,
})

define({
	id = "tokens",
	icon = "terminal",
	title = "widget.tokens.title",
	render = function(k: any): any
		local s, N = k.s, k.N
		local maxV, sum = 0, 0
		for i = N - 13, N do
			maxV = math.max(maxV, s.days[i].tokens)
			sum += s.days[i].tokens
		end
		local bars = {}
		for i = N - 13, N do
			local day = s.days[i]
			table.insert(bars, ui.box({
				w = 6,
				h = if maxV > 0 and day.tokens > 0 then math.max(3, math.floor(day.tokens / maxV * 78 + 0.5)) else 1,
				fill = k.ink,
				opacity = if i == N then 0.95 elseif day.tokens > 0 then 0.4 else 0.15,
				help = k.i18n:Date(day.at, "monthDay") .. " · " .. k.compact(day.tokens),
			}))
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			valign = "bottom",
			body = ui.row({ w = k.cellW, justify = "between", h = 78, align = "end" }, bars),
			caption = k.compact(sum) .. " " .. k.t("widget.tokens.caption"),
		})
	end,
})

-- ── Numbers ───────────────────────────────────────────────────────────────────────────────

define({
	id = "streak",
	icon = "outline-arrow-up-right",
	title = "signal.streak",
	render = function(k: any): any
		local s, N = k.s, k.N
		local cells = {}
		for i = N - 13, N do
			local on = s.days[i].count > 0
			table.insert(cells, ui.box({
				w = 7,
				h = 7,
				radius = 1,
				fill = k.ink,
				opacity = if on and i == N then 0.95 elseif on then 0.5 else 0.12,
			}))
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			body = ui.col({ gap = 10, align = "center" }, { k.big(tostring(s.streak) .. "d"), ui.row({ gap = 3 }, cells) }),
			caption = k.t("signal.best", { count = s.best }),
		})
	end,
})

define({
	id = "clock",
	icon = "outline-rotate-clockwise",
	title = "widget.clock.title",
	render = function(k: any): any
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			body = k.big(string.format("%02d:%02d", k.hour, k.minute)),
			caption = k.i18n:Date(k.now, "monthDay"),
		})
	end,
})

define({
	id = "recent",
	icon = "speech-bubble",
	title = "widget.recent.title",
	render = function(k: any): any
		local rows = {}
		for i = 1, math.min(#k.s.recent, 4) do
			local item = k.s.recent[i]
			table.insert(rows, ui.row({ w = k.cellW, gap = 8, align = "center" }, {
				k.statusDot(item.busy, 5),
				ui.text(if item.title ~= "" then item.title else "—", {
					size = 11,
					mono = true,
					color = "text-weak",
					noWrap = true,
					truncate = true,
					shrink = true,
					minW = 0,
				}),
				ui.spacer({ grow = 1 }),
				k.label(k.ago(item.updated), { weight = "regular" }),
			}))
		end
		if #rows == 0 then
			table.insert(rows, k.caption(k.t("signal.noModels")))
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			valign = "top",
			body = ui.col({ gap = 8 }, rows),
			caption = k.t("content.sessions", { count = k.s.today.count }),
		})
	end,
})

-- ── Live ──────────────────────────────────────────────────────────────────────────────────

-- How full the newest session's context window is: 24 segments, like a battery.
define({
	id = "context",
	icon = "console",
	title = "widget.context.title",
	render = function(k: any): any
		local c = k.s.context
		local frac = if c and c.limit > 0 then math.clamp(c.used / c.limit, 0, 1) else 0
		local lit = if frac > 0 then math.max(1, math.ceil(frac * 24)) else 0
		local segs = {}
		for i = 1, 24 do
			table.insert(segs, ui.box({
				w = 4,
				h = 18,
				radius = 1,
				fill = k.ink,
				opacity = if i <= lit then (if frac > 0.85 then 0.95 else 0.65) else 0.12,
			}))
		end
		local value = if not c then "–" elseif c.limit > 0 then tostring(math.floor(frac * 100 + 0.5)) .. "%" else k.compact(c.used)
		local cap = if not c
			then k.t("signal.noModels")
			else k.compact(c.used) .. " / " .. (if c.limit > 0 then k.compact(c.limit) else "?")
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			body = ui.col({ gap = 10, align = "center" }, { k.big(value, 32), ui.row({ gap = 2 }, segs) }),
			caption = cap,
		})
	end,
})

-- An oscilloscope line: it swings while sessions think and lies flat when they rest.
define({
	id = "pulse",
	icon = "refresh",
	title = "widget.pulse.title",
	render = function(k: any): any
		local busy = k.s.busy > 0
		local bars = {}
		for i = 1, 30 do
			local h = 2
			if busy then
				local a = 0.5 + 0.5 * math.sin(k.clock * 5 + i * 0.55)
				local b = 0.5 + 0.5 * math.sin(k.clock * 1.3 + i * 0.21)
				h = if k.reduced then 4 + (i % 5) * 4 else 3 + math.floor(30 * a * b + 0.5)
			end
			table.insert(bars, ui.box({ w = 2, h = h, fill = k.ink, opacity = if busy then 0.75 else 0.2 }))
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			body = ui.row({ w = k.cellW, justify = "between", h = 36, align = "center" }, bars),
			caption = if busy then k.t("signal.thinking", { count = k.s.busy }) else k.t("signal.quiet"),
		})
	end,
})

-- Every session by state: thinking, waiting on you, failed, resting.
local STATES = { "busy", "waiting-permission", "waiting-question", "error", "idle" }
define({
	id = "status",
	icon = "checklist",
	title = "widget.status.title",
	render = function(k: any): any
		local rows = {}
		for _, key in STATES do
			local count = k.s.statuses[key] or 0
			local dot = if key == "busy"
				then k.statusDot(count > 0, 6)
				else ui.box({ w = 6, h = 6, radius = 1, fill = k.ink, opacity = if count > 0 then 0.8 else 0.15 })
			table.insert(rows, ui.row({ w = k.cellW, gap = 8, align = "center" }, {
				dot,
				ui.text(k.t("widget.status." .. key), {
					size = 11,
					mono = true,
					color = if count > 0 then "text-weak" else "text-faint",
					noWrap = true,
				}),
				ui.spacer({ grow = 1 }),
				ui.text(tostring(count), { size = 11, mono = true, tabular = true, color = k.ink, opacity = if count > 0 then 0.8 else 0.3 }),
			}))
		end
		local total = 0
		for _, key in STATES do
			total += k.s.statuses[key] or 0
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			valign = "top",
			body = ui.col({ gap = 8 }, rows),
			caption = k.t("widget.status.caption", { count = total }),
		})
	end,
})

-- ── Habits ────────────────────────────────────────────────────────────────────────────────

-- Sessions by weekday over 12 weeks, Monday first.
define({
	id = "weekday",
	icon = "task",
	title = "widget.weekday.title",
	render = function(k: any): any
		local names = {}
		for part in string.gmatch(k.t("widget.weekday.labels"), "[^,]+") do
			table.insert(names, part)
		end
		local order = { 1, 2, 3, 4, 5, 6, 0 }
		local maxV = 0
		for _, d in order do
			maxV = math.max(maxV, k.s.weekdays[d])
		end
		local cols = {}
		for _, d in order do
			local v = k.s.weekdays[d]
			table.insert(cols, ui.col({ gap = 6, align = "center" }, {
				ui.col({ h = 78, justify = "end" }, {
					ui.box({
						w = 12,
						h = if maxV > 0 and v > 0 then math.max(3, math.floor(v / maxV * 78 + 0.5)) else 1,
						fill = k.ink,
						opacity = if d == k.s.weekday then 0.95 elseif v > 0 then 0.4 else 0.15,
						help = tostring(v),
					}),
				}),
				k.label(names[d + 1] or "?"),
			}))
		end
		local top, topV = 1, -1
		for _, d in order do
			if k.s.weekdays[d] > topV then
				top, topV = d, k.s.weekdays[d]
			end
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			valign = "bottom",
			body = ui.row({ w = k.cellW, justify = "between", align = "end" }, cols),
			caption = if topV > 0 then k.t("widget.weekday.caption", { day = names[top + 1] or "?" }) else nil,
		})
	end,
})

-- Where you worked this week: the top four project folders as hairline bars.
define({
	id = "projects",
	icon = "folder",
	title = "widget.projects.title",
	render = function(k: any): any
		local list = k.s.projects
		local maxV = if list[1] then list[1].count else 0
		local rows = {}
		for i = 1, math.min(#list, 4) do
			local item = list[i]
			table.insert(rows, ui.col({ w = k.cellW, gap = 4 }, {
				ui.row({ w = "full", gap = 8, align = "center" }, {
					ui.text(item.name, { size = 11, mono = true, color = "text-weak", noWrap = true, truncate = true, shrink = true, minW = 0 }),
					ui.spacer({ grow = 1 }),
					ui.text(tostring(item.count), { size = 11, mono = true, tabular = true, color = k.ink, opacity = 0.8 }),
				}),
				ui.box({ w = math.max(2, math.floor(item.count / maxV * k.cellW + 0.5)), h = 2, fill = k.ink, opacity = if i == 1 then 0.85 else 0.4 }),
			}))
		end
		if #rows == 0 then
			table.insert(rows, k.caption(k.t("signal.noModels")))
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			valign = "top",
			body = ui.col({ gap = 8 }, rows),
			caption = k.t("widget.projects.caption", { count = #list }),
		})
	end,
})

-- ── More ──────────────────────────────────────────────────────────────────────────────────

-- Today on a 24-hour rail: a tick for every session, a tall hairline for now.
define({
	id = "timeline",
	icon = "outline-rotate-clockwise",
	title = "widget.timeline.title",
	render = function(k: any): any
		local width = k.cellW
		local marks = {
			ui.box({ w = width, h = 1, fill = k.ink, opacity = 0.25, pin = { left = 0, top = 16 } }),
		}
		for _, m in k.s.todayMarks do
			table.insert(marks, ui.box({
				w = 2,
				h = if m.busy then 14 else 10,
				fill = k.ink,
				opacity = if m.busy then 0.95 else 0.55,
				pin = { left = math.floor(m.at * (width - 2)), top = if m.busy then 9 else 11 },
			}))
		end
		local nowAt = (k.hour * 60 + k.minute) / 1440
		table.insert(marks, ui.box({ w = 1, h = 26, fill = k.ink, opacity = 0.9, pin = { left = math.floor(nowAt * (width - 1)), top = 3 } }))
		table.insert(marks, ui.box({ pin = { left = math.floor(nowAt * (width - 1)) - 2, top = 0 } }, { k.statusDot(k.s.busy > 0, 5) }))
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			body = ui.col({ gap = 8 }, {
				ui.box({ w = width, h = 30 }, marks),
				ui.row({ w = width, justify = "between" }, { k.label("00"), k.label("06"), k.label("12"), k.label("18"), k.label("24") }),
			}),
			caption = k.t("content.sessions", { count = #k.s.todayMarks }),
		})
	end,
})

-- The month as an e-ink calendar: a square per day, darker when you worked, today outlined.
define({
	id = "month",
	icon = "task",
	title = "widget.month.title",
	render = function(k: any): any
		local s, N = k.s, k.N
		local t = os.date("*t", k.now // 1000) :: any
		local dom = t.day
		local last = (os.date("*t", os.time({ year = t.year, month = t.month + 1, day = 0, hour = 12 })) :: any).day
		local firstCol = ((s.weekday - (dom - 1)) % 7 + 6) % 7 -- Monday-first column of the 1st
		local weeks = {}
		local row = {}
		for _ = 1, firstCol do
			table.insert(row, ui.box({ w = 14, h = 14 }))
		end
		local active = 0
		for d = 1, last do
			local index = N - (dom - d)
			local props: any = { w = 14, h = 14, radius = 2 }
			if d > dom then
				props.border = "border-weak"
				props.borderWidth = 1
			else
				local count = if index >= 1 then s.days[index].count else 0
				if count > 0 then
					active += 1
				end
				local level = if count <= 0 or s.maxCount <= 0 then 0 else math.ceil(count / s.maxCount * 4)
				props.fill = k.ink
				props.opacity = ({ 0.08, 0.3, 0.52, 0.74, 0.94 })[level + 1]
				props.help = tostring(d) .. " · " .. k.t("content.sessions", { count = count })
				if d == dom then
					props.border = "bg-base"
					props.borderWidth = 2
					props.opacity = 1
				end
			end
			table.insert(row, ui.box(props))
			if #row == 7 then
				table.insert(weeks, ui.row({ gap = 3 }, row))
				row = {}
			end
		end
		if #row > 0 then
			table.insert(weeks, ui.row({ gap = 3 }, row))
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			valign = "top",
			body = ui.col({ gap = 3 }, weeks),
			caption = k.t("widget.month.caption", { count = active }),
		})
	end,
})

-- Today against your 30-day average: a multiplier and two hairlines to compare.
define({
	id = "pace",
	icon = "window-analytics",
	title = "widget.pace.title",
	render = function(k: any): any
		local s = k.s
		local today = s.today.count
		local avg = s.avg
		local ratio = if avg > 0 then today / avg else 0
		local value = if avg <= 0 then "–" else string.format("%.1f×", ratio)
		local scale = math.max(today, avg, 1)
		local function bar(v: number, strong: boolean): any
			return ui.box({ w = math.max(2, math.floor(v / scale * 120 + 0.5)), h = 3, fill = k.ink, opacity = if strong then 0.9 else 0.35 })
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			body = ui.col({ gap = 10, align = "center" }, { k.big(value, 32), ui.col({ w = 120, gap = 4 }, { bar(today, true), bar(avg, false) }) }),
			caption = k.t("widget.pace.caption", { avg = string.format("%.1f", avg) }),
		})
	end,
})

-- Top models this week as hairline bars.
define({
	id = "modelbars",
	icon = "brain",
	title = "signal.models",
	render = function(k: any): any
		local list = k.s.models
		local total = 0
		for _, item in list do
			total += item.count
		end
		local rows = {}
		for i = 1, math.min(#list, 4) do
			local item = list[i]
			table.insert(rows, ui.col({ w = k.cellW, gap = 4 }, {
				ui.row({ w = "full", gap = 8, align = "center" }, {
					ui.text(item.name, { size = 11, mono = true, color = "text-weak", noWrap = true, truncate = true, shrink = true, minW = 0 }),
					ui.spacer({ grow = 1 }),
					ui.text(tostring(math.floor(item.count / total * 100 + 0.5)) .. "%", { size = 11, mono = true, tabular = true, color = k.ink, opacity = 0.8 }),
				}),
				ui.box({ w = math.max(2, math.floor(item.count / list[1].count * k.cellW + 0.5)), h = 2, fill = k.ink, opacity = if i == 1 then 0.85 else 0.4 }),
			}))
		end
		if #rows == 0 then
			table.insert(rows, k.caption(k.t("signal.noModels")))
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			valign = "top",
			body = ui.col({ gap = 8 }, rows),
			caption = k.t("widget.modelbars.caption", { count = total }),
		})
	end,
})

-- Spend per day for 14 days, today solid.
define({
	id = "spendbars",
	icon = "window-analytics",
	title = "widget.spendbars.title",
	render = function(k: any): any
		local s, N = k.s, k.N
		local maxV, sum = 0, 0
		for i = N - 13, N do
			maxV = math.max(maxV, s.days[i].cost)
			sum += s.days[i].cost
		end
		local bars = {}
		for i = N - 13, N do
			local day = s.days[i]
			table.insert(bars, ui.box({
				w = 6,
				h = if maxV > 0 and day.cost > 0 then math.max(3, math.floor(day.cost / maxV * 78 + 0.5)) else 1,
				fill = k.ink,
				opacity = if i == N then 0.95 elseif day.cost > 0 then 0.4 else 0.15,
				help = k.i18n:Date(day.at, "monthDay") .. " · " .. k.money(day.cost),
			}))
		end
		return k.card({
			icon = k.widget.icon,
			title = k.t(k.widget.title),
			valign = "bottom",
			body = ui.row({ w = k.cellW, justify = "between", h = 78, align = "end" }, bars),
			caption = k.money(sum) .. " " .. k.t("widget.tokens.caption"),
		})
	end,
})

-- ── Go limits ─────────────────────────────────────────────────────────────────────────────

-- A 3 pt track with the used share filled and a hairline where the window's own pace sits.
local function paceBar(k: any, used: number, elapsed: number, limited: boolean, fade: number): any
	local p = math.clamp(used, 0, 100)
	local track = ui.row({ w = "full", h = 3, radius = 1, fill = "surface-3", clip = true }, {
		ui.box({ h = 3, grow = math.max(p, 0.0001), fill = if limited then "status-danger" else k.ink, opacity = 0.75 * fade }),
		ui.box({ h = 3, grow = math.max(100 - p, 0.0001) }),
	})
	local children = { track }
	if not limited and elapsed > 0 and elapsed < 100 then
		table.insert(children, ui.row({ pin = { left = 0, right = 0, top = 0 }, w = "full", h = 3 }, {
			ui.box({ h = 3, grow = elapsed }),
			ui.box({
				w = 1,
				h = 3,
				fill = "text-strong",
				opacity = fade,
				help = k.t("limits.marker", { percent = math.floor(elapsed + 0.5) }),
			}),
			ui.box({ h = 3, grow = 100 - elapsed }),
		}))
	end
	return ui.box({ w = "full", h = 3 }, children)
end

local function limitRow(k: any, w: any, fade: number): any
	local limited = w.limited == true
	return ui.col({ w = k.cellW, gap = 4 }, {
		ui.row({ w = "full", gap = 6, align = "center" }, {
			k.label(k.t("limits.window." .. w.key)),
			ui.text(if limited then k.t("limits.limited") else k.t("limits.pace." .. w.pace), {
				size = 9,
				mono = true,
				color = if limited then "status-danger" else "text-faint",
				noWrap = true,
				truncate = true,
				shrink = true,
				minW = 0,
			}),
			ui.spacer({ grow = 1 }),
			ui.text(tostring(math.floor(w.used + 0.5)) .. "%", {
				size = 11,
				mono = true,
				tabular = true,
				color = if limited or w.level >= 2 then "status-danger" else k.ink,
				opacity = 0.8 * fade,
				noWrap = true,
			}),
		}),
		paceBar(k, w.used, w.elapsed, limited, fade),
	})
end

-- Console budgets (`data.budgets[]`): one extra row, spent of limit (go-usage's report row).
local function budgetRow(k: any, b: any, fade: number): any
	return ui.col({ w = k.cellW, gap = 4 }, {
		ui.row({ w = "full", gap = 6, align = "center" }, {
			ui.text(b.name, { size = 10, mono = true, color = "text-weak", noWrap = true, truncate = true, shrink = true, minW = 0 }),
			ui.spacer({ grow = 1 }),
			ui.text(k.money(b.spent) .. " / " .. k.money(b.limit), {
				size = 9,
				mono = true,
				tabular = true,
				color = k.ink,
				opacity = 0.7 * fade,
				noWrap = true,
			}),
		}),
		paceBar(k, b.used, 0, false, fade),
	})
end

define({
	id = "limits",
	icon = "checklist",
	title = "widget.limits.title",
	render = function(k: any): any
		local L = k.limits
		local title = k.t(k.widget.title)
		if L.status ~= "ready" then
			local key = if L.status == "loading"
				then "widget.limits.loading"
				elseif L.status == "none" then "widget.limits.none"
				else "widget.limits.error"
			return k.card({ icon = k.widget.icon, title = title, body = k.caption(k.t(key)) })
		end
		local fade = if L.stale then 0.5 else 1
		local rows = {}
		for _, w in L.windows do
			table.insert(rows, limitRow(k, w, fade))
		end
		if #L.budgets > 0 then
			table.insert(rows, budgetRow(k, L.budgets[1], fade))
		end
		return k.card({
			icon = k.widget.icon,
			title = title,
			valign = "top",
			body = ui.col({ w = k.cellW, gap = 7 }, rows),
			caption = k.t("widget.limits.caption"),
		})
	end,
})

-- ── Five-hour history ─────────────────────────────────────────────────────────────────────

-- One bar: a column of the bar's track with the used share filled from the bottom. A missing
-- reading leaves a hairline so the gap still reads as time passing.
local function hourBar(k: any, used: number?, fade: number): any
	-- A 0.7 % reading is under a pixel at 56 pt, so a reading that is not zero gets a 2 pt stub
	-- at least; zero and missing readings get the hairline.
	if used == nil or used <= 0 then
		return ui.col({ grow = 1, h = 56 }, {
			ui.box({ grow = 100 }),
			ui.box({ h = 2, fill = "surface-3" }),
		})
	end
	local p = math.clamp(used, 0, 100)
	local hot = p >= 90
	local stub = math.max(p, 4)
	return ui.col({ grow = 1, h = 56 }, {
		ui.box({ grow = math.max(100 - stub, 0.0001) }),
		ui.box({ grow = stub, fill = if hot then "status-danger" else k.ink, opacity = 0.75 * fade, radius = 1 }),
	})
end

define({
	id = "hourly",
	icon = "outline-rotate-clockwise",
	title = "widget.hourly.title",
	render = function(k: any): any
		local L = k.limits
		local title = k.t(k.widget.title)
		if L.status ~= "ready" then
			local key = if L.status == "loading"
				then "widget.hourly.loading"
				elseif L.status == "none" then "widget.hourly.none"
				else "widget.hourly.error"
			return k.card({ icon = k.widget.icon, title = title, body = k.caption(k.t(key)) })
		end
		local fade = if L.stale then 0.5 else 1
		local H = L.hourly
		if H.current == nil then
			return k.card({ icon = k.widget.icon, title = title, body = k.caption(k.t("widget.hourly.collecting")) })
		end
		local bars = {}
		for i = 1, 20 do
			table.insert(bars, hourBar(k, H.buckets[i], fade))
		end
		return k.card({
			icon = k.widget.icon,
			title = title,
			valign = "top",
			body = ui.row({ w = k.cellW, gap = 2 }, bars),
			caption = k.t("widget.hourly.caption", { percent = tostring(math.floor(H.current + 0.5)), count = tostring(H.samples) }),
		})
	end,
})

W.ids = {} :: { string }
for _, def in W.list do
	table.insert(W.ids, def.id)
end

return W
