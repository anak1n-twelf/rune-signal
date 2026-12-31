// Signal widgets. Each widget is one `define({ ... })` block: an id, an app icon and a render
// function that gets a `kit` and returns a ui node. Home shows up to six and New session up to four,
// picked in Settings. To add one, copy a block below, give it a new id and add
// `widget.<id>` (its name in the picker) to both locale files. Nothing else needs touching.
//
// needs: all the card is drawn with, because it is drawn again only when one of them changes: fields of
// `s` by name, and "@day", "@hour", "@minute" (the clock), "@ago" (how long ago each of `s.recent` was),
// "@limits" (kit.limits) and "@dot" (kit.statusDot, kit.clock: it moves while a session works). Settings,
// theme and language always count. A widget without `needs` is drawn every time. tests/overhaul.js checks
// that no widget reads what it does not name.
//
// kit:
//   s           today's scan: days[1..N] {at,count,tokens,cost} (1-based, index 0 unused), hours[0..23],
//               cur/prev (7d {tokens,cost,count}), today, streak, best, busy, models [{name,count}]
//               (0-based), recent [{title,updated,busy,model}] (0-based), activeDays, maxCount, maxHour, weekday
//   N           number of days in s.days (today is s.days[N])
//   now, hour, minute, clock, reduced
//   ink         the one ink colour token; use `opacity` for lighter shades
//   t, i18n, compact(n), money(n), delta(cur, prev), ago(ms)
//   label(text, extra?), iconLabel(icon, text), caption(text), big(text, size?)
//   card{icon, title, body, caption?, valign?}  the shared anatomy every widget returns: title
//               centred on top, a body of fixed height (valign "top", "center" or "bottom", so bars
//               share a baseline) and one caption line. All cards are `cellW` wide, so the
//               grid lines up whatever the mix.
//   cellW       the card width in points; size wide bodies (lists, rails) to it
//   dial(spec, value, sub, icon, title, caption, dim?)  a ready card with an instrument dial;
//               spec = {kind:"arcs", values:[...], alpha?} or {kind:"ticks", ticks:30, filled:n, values:[n]};
//               dim (0..1) fades the reading when a source is stale
//   statusDot(busy, size?)  the green-to-grey session square
//   limits      the OpenCode Go allowance, already normalised in signal.js: {status, stale, windows[],
//               tightest, remaining, arcs[], budgets[], hourly}. status is "loading", "none" (no Go), "error"
//               (no data) or "ready"; each window is {key, used, left, elapsed, limited, resetsAt,
//               pace, runsOutAt, level}; hourly is {buckets[20] (used % or null), current, samples}
//               sampled by this plugin, so it starts empty
//   duration(ms)  a span as "2h 14m", "3d 4h", "45m" or "<1m"

const ui = require("@opencode/ui");

const W = {};
W.list = [];
W.byId = Object.create(null);

function define(def) {
	W.list.push(def);
	W.byId[def.id] = def;
}

function pad2(n) {
	return String(n).padStart(2, "0");
}

function clamp(x, a, b) {
	return Math.min(Math.max(x, a), b);
}

// Lua's floored modulo (the sign follows the divisor).
function fmod(a, b) {
	return a - Math.floor(a / b) * b;
}

// ── Dials ─────────────────────────────────────────────────────────────────────────────────

define({
	id: "models",
	icon: "brain",
	title: "signal.models",
	needs: ["models"],
	render: (k) => {
		const list = k.s.models;
		let total = 0;
		for (const item of list) {
			total += item.count;
		}
		const values = [];
		if (total > 0) {
			let shown = 0;
			for (let i = 0; i < Math.min(list.length, 4); i++) {
				values.push(list[i].count / total);
				shown += list[i].count;
			}
			if (shown < total) {
				values.push((total - shown) / total);
			}
		}
		const lead = total > 0 ? Math.floor((list[0].count / total) * 100 + 0.5) : 0;
		return k.dial(
			{ kind: "arcs", values: values },
			total > 0 ? String(lead) + "%" : "–",
			k.t("signal.ringTop"),
			k.widget.icon,
			k.t(k.widget.title),
			total > 0 ? list[0].name : k.t("signal.noModels"),
		);
	},
});

define({
	id: "week",
	icon: "terminal",
	title: "signal.weekTitle",
	needs: ["cur", "prev"],
	render: (k) => {
		const s = k.s;
		const total = s.cur.tokens + s.prev.tokens;
		return k.dial(
			{ kind: "arcs", values: [total > 0 ? s.cur.tokens / total : 0] },
			k.delta(s.cur.tokens, s.prev.tokens),
			k.t("signal.ringVs"),
			k.widget.icon,
			k.t(k.widget.title),
			k.compact(s.cur.tokens) + " " + k.t("signal.ringTokens"),
		);
	},
});

define({
	id: "active",
	icon: "status",
	title: "signal.activeTitle",
	needs: ["activeDays", "streak", "best"],
	render: (k) => {
		const s = k.s;
		return k.dial(
			{ kind: "ticks", values: [s.activeDays], ticks: 30, filled: s.activeDays },
			String(s.activeDays) + "/30",
			k.t("signal.ringDays"),
			k.widget.icon,
			k.t(k.widget.title),
			k.t("signal.streakCaption", { count: s.streak, best: s.best }),
		);
	},
});

define({
	id: "spend",
	icon: "window-analytics",
	title: "signal.cost",
	needs: ["cur", "prev"],
	render: (k) => {
		const s = k.s;
		const total = s.cur.cost + s.prev.cost;
		return k.dial(
			{ kind: "arcs", values: [total > 0 ? s.cur.cost / total : 0] },
			k.delta(s.cur.cost, s.prev.cost),
			k.t("signal.ringVs"),
			k.widget.icon,
			k.t(k.widget.title),
			k.money(s.cur.cost) + " " + k.t("signal.ringTokens"),
		);
	},
});

// ── Charts ────────────────────────────────────────────────────────────────────────────────

const LEVEL = [0.08, 0.28, 0.5, 0.72, 0.92];

define({
	id: "heatmap",
	icon: "task",
	title: "signal.activity",
	needs: ["days", "weekday", "maxCount"],
	render: (k) => {
		const s = k.s;
		const N = k.N;
		const columns = [];
		for (let w = 0; w <= 11; w++) {
			const cells = [];
			for (let r = 0; r <= 6; r++) {
				const index = N - ((11 - w) * 7 + (s.weekday - r));
				if (index < 1 || index > N) {
					cells.push(ui.box({ w: 11, h: 11 }));
				} else {
					const day = s.days[index];
					const level = day.count <= 0 || s.maxCount <= 0 ? 0 : Math.ceil((day.count / s.maxCount) * 4);
					const props = {
						w: 11,
						h: 11,
						radius: 1,
						fill: k.ink,
						opacity: LEVEL[level],
						help: k.i18n.Date(day.at, "monthDay") + " · " + k.t("content.sessions", { count: day.count }),
					};
					if (index === N) {
						props.border = "bg-base";
						props.borderWidth = 2;
						props.opacity = 1;
					}
					cells.push(ui.box(props));
				}
			}
			columns.push(ui.col({ gap: 3 }, cells));
		}
		let active = 0;
		for (let i = Math.max(1, N - 83); i <= N; i++) {
			if (s.days[i].count > 0) {
				active += 1;
			}
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			body: ui.row({ w: k.cellW, justify: "between", align: "start" }, columns),
			caption: k.t("widget.month.caption", { count: active }),
		});
	},
});

define({
	id: "rhythm",
	icon: "window-analytics",
	title: "signal.rhythm",
	needs: ["hours", "maxHour", "@hour"],
	render: (k) => {
		const s = k.s;
		const height = 50;
		const bars = [];
		for (let h = 0; h <= 23; h++) {
			const count = s.hours[h];
			bars.push(
				ui.box({
					w: 4,
					h: count <= 0 || s.maxHour <= 0 ? 1 : Math.max(3, Math.floor((count / s.maxHour) * height + 0.5)),
					fill: k.ink,
					opacity: h === k.hour ? 0.95 : count > 0 ? 0.4 : 0.15,
					help: `${pad2(h)}:00 · ${k.t("content.sessions", { count: count })}`,
				}),
			);
		}
		let peak = 0;
		let peakV = -1;
		for (let h = 0; h <= 23; h++) {
			if (s.hours[h] > peakV) {
				peak = h;
				peakV = s.hours[h];
			}
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			valign: "bottom",
			body: ui.col({ gap: 6 }, [
				ui.row({ w: k.cellW, justify: "between", h: height, align: "end" }, bars),
				ui.row({ w: k.cellW, justify: "between" }, [k.label("00"), k.label("06"), k.label("12"), k.label("18"), k.label("24")]),
			]),
			caption: peakV > 0 ? k.t("widget.rhythm.caption", { hour: `${pad2(peak)}:00` }) : undefined,
		});
	},
});

define({
	id: "tokens",
	icon: "terminal",
	title: "widget.tokens.title",
	needs: ["days"],
	render: (k) => {
		const s = k.s;
		const N = k.N;
		let maxV = 0;
		let sum = 0;
		for (let i = N - 13; i <= N; i++) {
			maxV = Math.max(maxV, s.days[i].tokens);
			sum += s.days[i].tokens;
		}
		const bars = [];
		for (let i = N - 13; i <= N; i++) {
			const day = s.days[i];
			bars.push(
				ui.box({
					w: 6,
					h: maxV > 0 && day.tokens > 0 ? Math.max(3, Math.floor((day.tokens / maxV) * 50 + 0.5)) : 1,
					fill: k.ink,
					opacity: i === N ? 0.95 : day.tokens > 0 ? 0.4 : 0.15,
					help: k.i18n.Date(day.at, "monthDay") + " · " + k.compact(day.tokens),
				}),
			);
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			valign: "bottom",
			body: ui.row({ w: k.cellW, justify: "between", h: 50, align: "end" }, bars),
			caption: k.compact(sum) + " " + k.t("widget.tokens.caption"),
		});
	},
});

// ── Numbers ───────────────────────────────────────────────────────────────────────────────

define({
	id: "streak",
	icon: "outline-arrow-up-right",
	title: "signal.streak",
	needs: ["days", "streak", "best"],
	render: (k) => {
		const s = k.s;
		const N = k.N;
		const cells = [];
		for (let i = N - 13; i <= N; i++) {
			const on = s.days[i].count > 0;
			cells.push(
				ui.box({
					w: 7,
					h: 7,
					radius: 1,
					fill: k.ink,
					opacity: on && i === N ? 0.95 : on ? 0.5 : 0.12,
				}),
			);
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			body: ui.col({ gap: 10, align: "center" }, [k.big(k.t("signal.streakValue", { count: s.streak })), ui.row({ gap: 3 }, cells)]),
			caption: k.t("signal.best", { count: s.best }),
		});
	},
});

define({
	id: "clock",
	icon: "outline-rotate-clockwise",
	title: "widget.clock.title",
	needs: ["@minute", "@day"],
	render: (k) => {
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			body: k.big(`${pad2(k.hour)}:${pad2(k.minute)}`),
			caption: k.i18n.Date(k.now, "monthDay"),
		});
	},
});

define({
	id: "recent",
	icon: "speech-bubble",
	title: "widget.recent.title",
	needs: ["recent", "today", "@ago", "@dot"],
	render: (k) => {
		const rows = [];
		for (let i = 0; i < Math.min(k.s.recent.length, 4); i++) {
			const item = k.s.recent[i];
			rows.push(
				ui.row({ w: k.cellW, gap: 8, align: "center" }, [
					k.statusDot(item.busy, 5),
					ui.text(item.title !== "" ? item.title : "—", {
						size: 11,
						mono: true,
						color: "text-weak",
						noWrap: true,
						truncate: true,
						shrink: true,
						minW: 0,
					}),
					ui.spacer({ grow: 1 }),
					k.label(k.ago(item.updated), { weight: "regular" }),
				]),
			);
		}
		if (rows.length === 0) {
			rows.push(k.caption(k.t("widget.recent.empty")));
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			valign: "top",
			body: ui.col({ gap: 8 }, rows),
			caption: k.t("content.sessions", { count: k.s.today.count }),
		});
	},
});

// ── Live ──────────────────────────────────────────────────────────────────────────────────

// How full the newest session's context window is: 24 segments, like a battery.
define({
	id: "context",
	icon: "console",
	title: "widget.context.title",
	needs: ["context"],
	render: (k) => {
		const c = k.s.context;
		const frac = c && c.limit > 0 ? clamp(c.used / c.limit, 0, 1) : 0;
		const lit = frac > 0 ? Math.max(1, Math.ceil(frac * 24)) : 0;
		const segs = [];
		for (let i = 1; i <= 24; i++) {
			segs.push(
				ui.box({
					w: 4,
					h: 18,
					radius: 1,
					fill: k.ink,
					opacity: i <= lit ? (frac > 0.85 ? 0.95 : 0.65) : 0.12,
				}),
			);
		}
		const value = !c ? "–" : c.limit > 0 ? String(Math.floor(frac * 100 + 0.5)) + "%" : k.compact(c.used);
		const cap = !c ? k.t("widget.context.empty") : k.compact(c.used) + " / " + (c.limit > 0 ? k.compact(c.limit) : "?");
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			body: ui.col({ gap: 10, align: "center" }, [k.big(value, 32), ui.row({ gap: 2 }, segs)]),
			caption: cap,
		});
	},
});

// An oscilloscope line: it swings while sessions think and lies flat when they rest.
define({
	id: "pulse",
	icon: "refresh",
	title: "widget.pulse.title",
	needs: ["busy", "@dot"],
	render: (k) => {
		const busy = k.s.busy > 0;
		const bars = [];
		for (let i = 1; i <= 30; i++) {
			let h = 2;
			if (busy) {
				const a = 0.5 + 0.5 * Math.sin(k.clock * 5 + i * 0.55);
				const b = 0.5 + 0.5 * Math.sin(k.clock * 1.3 + i * 0.21);
				h = k.reduced ? 4 + (i % 5) * 4 : 3 + Math.floor(30 * a * b + 0.5);
			}
			bars.push(ui.box({ w: 2, h: h, fill: k.ink, opacity: busy ? 0.75 : 0.2 }));
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			body: ui.row({ w: k.cellW, justify: "between", h: 36, align: "center" }, bars),
			caption: busy ? k.t("signal.thinking", { count: k.s.busy }) : k.t("signal.quiet"),
		});
	},
});

// Every session by state: thinking, waiting on you, failed, resting.
const STATES = ["busy", "waiting-permission", "waiting-question", "error", "idle"];
define({
	id: "status",
	icon: "checklist",
	title: "widget.status.title",
	needs: ["statuses", "busy", "@dot"],
	render: (k) => {
		const rows = [];
		for (const key of STATES) {
			const count = k.s.statuses[key] ?? 0;
			const dot =
				key === "busy"
					? k.statusDot(count > 0, 6)
					: ui.box({ w: 6, h: 6, radius: 1, fill: k.ink, opacity: count > 0 ? 0.8 : 0.15 });
			rows.push(
				ui.row({ w: k.cellW, gap: 8, align: "center" }, [
					dot,
					ui.text(k.t("widget.status." + key), {
						size: 11,
						mono: true,
						color: count > 0 ? "text-weak" : "text-faint",
						noWrap: true,
					}),
					ui.spacer({ grow: 1 }),
					ui.text(String(count), { size: 11, mono: true, tabular: true, color: k.ink, opacity: count > 0 ? 0.8 : 0.3 }),
				]),
			);
		}
		let total = 0;
		for (const key of STATES) {
			total += k.s.statuses[key] ?? 0;
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			valign: "top",
			body: ui.col({ gap: 8 }, rows),
			caption: k.t("widget.status.caption", { count: total }),
		});
	},
});

// ── Habits ────────────────────────────────────────────────────────────────────────────────

// Sessions by weekday over 12 weeks, Monday first.
define({
	id: "weekday",
	icon: "task",
	title: "widget.weekday.title",
	needs: ["weekdays", "weekday"],
	render: (k) => {
		// names[d] is weekday d (0 = Sunday), as names[d + 1] was in Luau.
		const names = String(k.t("widget.weekday.labels"))
			.split(",")
			.filter((part) => part !== "");
		const order = [1, 2, 3, 4, 5, 6, 0];
		let maxV = 0;
		for (const d of order) {
			maxV = Math.max(maxV, k.s.weekdays[d]);
		}
		const cols = [];
		for (const d of order) {
			const v = k.s.weekdays[d];
			cols.push(
				ui.col({ gap: 6, align: "center" }, [
					ui.col({ h: 50, justify: "end" }, [
						ui.box({
							w: 12,
							h: maxV > 0 && v > 0 ? Math.max(3, Math.floor((v / maxV) * 50 + 0.5)) : 1,
							fill: k.ink,
							opacity: d === k.s.weekday ? 0.95 : v > 0 ? 0.4 : 0.15,
							help: String(v),
						}),
					]),
					k.label(names[d] ?? "?"),
				]),
			);
		}
		let top = 1;
		let topV = -1;
		for (const d of order) {
			if (k.s.weekdays[d] > topV) {
				top = d;
				topV = k.s.weekdays[d];
			}
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			valign: "bottom",
			body: ui.row({ w: k.cellW, justify: "between", align: "end" }, cols),
			caption: topV > 0 ? k.t("widget.weekday.caption", { day: names[top] ?? "?" }) : undefined,
		});
	},
});

// Where you worked this week: the top four project folders as hairline bars.
define({
	id: "projects",
	icon: "folder",
	title: "widget.projects.title",
	needs: ["projects"],
	render: (k) => {
		const list = k.s.projects;
		const maxV = list[0] ? list[0].count : 0;
		const rows = [];
		for (let i = 0; i < Math.min(list.length, 4); i++) {
			const item = list[i];
			rows.push(
				ui.col({ w: k.cellW, gap: 4 }, [
					ui.row({ w: "full", gap: 8, align: "center" }, [
						ui.text(item.name, { size: 11, mono: true, color: "text-weak", noWrap: true, truncate: true, shrink: true, minW: 0 }),
						ui.spacer({ grow: 1 }),
						ui.text(String(item.count), { size: 11, mono: true, tabular: true, color: k.ink, opacity: 0.8 }),
					]),
					ui.box({ w: Math.max(2, Math.floor((item.count / maxV) * k.cellW + 0.5)), h: 2, fill: k.ink, opacity: i === 0 ? 0.85 : 0.4 }),
				]),
			);
		}
		if (rows.length === 0) {
			rows.push(k.caption(k.t("widget.projects.empty")));
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			valign: "top",
			body: ui.col({ gap: 8 }, rows),
			caption: k.t("widget.projects.caption", { count: list.length }),
		});
	},
});

// ── More ──────────────────────────────────────────────────────────────────────────────────

// Today on a 24-hour rail: a tick for every session, a tall hairline for now.
define({
	id: "timeline",
	icon: "outline-rotate-clockwise",
	title: "widget.timeline.title",
	needs: ["todayMarks", "busy", "@minute", "@dot"],
	render: (k) => {
		const width = k.cellW;
		const marks = [ui.box({ w: width, h: 1, fill: k.ink, opacity: 0.25, pin: { left: 0, top: 16 } })];
		for (const m of k.s.todayMarks) {
			marks.push(
				ui.box({
					w: 2,
					h: m.busy ? 14 : 10,
					fill: k.ink,
					opacity: m.busy ? 0.95 : 0.55,
					pin: { left: Math.floor(m.at * (width - 2)), top: m.busy ? 9 : 11 },
				}),
			);
		}
		const nowAt = (k.hour * 60 + k.minute) / 1440;
		marks.push(ui.box({ w: 1, h: 26, fill: k.ink, opacity: 0.9, pin: { left: Math.floor(nowAt * (width - 1)), top: 3 } }));
		marks.push(ui.box({ pin: { left: Math.floor(nowAt * (width - 1)) - 2, top: 0 } }, [k.statusDot(k.s.busy > 0, 5)]));
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			body: ui.col({ gap: 8 }, [
				ui.box({ w: width, h: 30 }, marks),
				ui.row({ w: width, justify: "between" }, [k.label("00"), k.label("06"), k.label("12"), k.label("18"), k.label("24")]),
			]),
			caption: k.t("content.sessions", { count: k.s.todayMarks.length }),
		});
	},
});

const MONTH_LEVEL = [0.08, 0.3, 0.52, 0.74, 0.94];

// The month as an e-ink calendar: a square per day, darker when you worked, today outlined.
define({
	id: "month",
	icon: "task",
	title: "widget.month.title",
	needs: ["days", "weekday", "maxCount", "offset", "@day"],
	render: (k) => {
		const s = k.s;
		const N = k.N;
		// Luau read the local date with os.date("*t"); here the scan's own UTC offset gives the
		// same local calendar day.
		const local = new Date(k.now + (s.offset || 0) * 1000);
		const dom = local.getUTCDate();
		const last = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0, 12)).getUTCDate();
		const firstCol = fmod(fmod(s.weekday - (dom - 1), 7) + 6, 7); // Monday-first column of the 1st
		const weeks = [];
		let row = [];
		for (let c = 1; c <= firstCol; c++) {
			row.push(ui.box({ w: 14, h: 14 }));
		}
		let active = 0;
		for (let d = 1; d <= last; d++) {
			const index = N - (dom - d);
			const props = { w: 14, h: 14, radius: 2 };
			if (d > dom) {
				props.border = "border-weak";
				props.borderWidth = 1;
			} else {
				const count = index >= 1 ? s.days[index].count : 0;
				if (count > 0) {
					active += 1;
				}
				const level = count <= 0 || s.maxCount <= 0 ? 0 : Math.ceil((count / s.maxCount) * 4);
				props.fill = k.ink;
				props.opacity = MONTH_LEVEL[level];
				props.help = String(d) + " · " + k.t("content.sessions", { count: count });
				if (d === dom) {
					props.border = "bg-base";
					props.borderWidth = 2;
					props.opacity = 1;
				}
			}
			row.push(ui.box(props));
			if (row.length === 7) {
				weeks.push(ui.row({ gap: 3 }, row));
				row = [];
			}
		}
		if (row.length > 0) {
			weeks.push(ui.row({ gap: 3 }, row));
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			valign: "top",
			body: ui.col({ gap: 3 }, weeks),
			caption: k.t("widget.month.caption", { count: active }),
		});
	},
});

// Today against your 30-day average: a multiplier and two hairlines to compare.
define({
	id: "pace",
	icon: "window-analytics",
	title: "widget.pace.title",
	needs: ["today", "avg"],
	render: (k) => {
		const s = k.s;
		const today = s.today.count;
		const avg = s.avg;
		const ratio = avg > 0 ? today / avg : 0;
		const value = avg <= 0 ? "–" : ratio.toFixed(1) + "×";
		const scale = Math.max(today, avg, 1);
		function bar(v, strong) {
			return ui.box({ w: Math.max(2, Math.floor((v / scale) * 120 + 0.5)), h: 3, fill: k.ink, opacity: strong ? 0.9 : 0.35 });
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			body: ui.col({ gap: 10, align: "center" }, [k.big(value, 32), ui.col({ w: 120, gap: 4 }, [bar(today, true), bar(avg, false)])]),
			caption: k.t("widget.pace.caption", { avg: avg.toFixed(1) }),
		});
	},
});

// Top models this week as hairline bars.
define({
	id: "modelbars",
	icon: "brain",
	title: "signal.models",
	needs: ["models"],
	render: (k) => {
		const list = k.s.models;
		let total = 0;
		for (const item of list) {
			total += item.count;
		}
		const rows = [];
		for (let i = 0; i < Math.min(list.length, 4); i++) {
			const item = list[i];
			rows.push(
				ui.col({ w: k.cellW, gap: 4 }, [
					ui.row({ w: "full", gap: 8, align: "center" }, [
						ui.text(item.name, { size: 11, mono: true, color: "text-weak", noWrap: true, truncate: true, shrink: true, minW: 0 }),
						ui.spacer({ grow: 1 }),
						ui.text(String(Math.floor((item.count / total) * 100 + 0.5)) + "%", { size: 11, mono: true, tabular: true, color: k.ink, opacity: 0.8 }),
					]),
					ui.box({ w: Math.max(2, Math.floor((item.count / list[0].count) * k.cellW + 0.5)), h: 2, fill: k.ink, opacity: i === 0 ? 0.85 : 0.4 }),
				]),
			);
		}
		if (rows.length === 0) {
			rows.push(k.caption(k.t("signal.noModels")));
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			valign: "top",
			body: ui.col({ gap: 8 }, rows),
			caption: k.t("widget.modelbars.caption", { count: total }),
		});
	},
});

// Spend per day for 14 days, today solid.
define({
	id: "spendbars",
	icon: "window-analytics",
	title: "widget.spendbars.title",
	needs: ["days"],
	render: (k) => {
		const s = k.s;
		const N = k.N;
		let maxV = 0;
		let sum = 0;
		for (let i = N - 13; i <= N; i++) {
			maxV = Math.max(maxV, s.days[i].cost);
			sum += s.days[i].cost;
		}
		const bars = [];
		for (let i = N - 13; i <= N; i++) {
			const day = s.days[i];
			bars.push(
				ui.box({
					w: 6,
					h: maxV > 0 && day.cost > 0 ? Math.max(3, Math.floor((day.cost / maxV) * 50 + 0.5)) : 1,
					fill: k.ink,
					opacity: i === N ? 0.95 : day.cost > 0 ? 0.4 : 0.15,
					help: k.i18n.Date(day.at, "monthDay") + " · " + k.money(day.cost),
				}),
			);
		}
		return k.card({
			icon: k.widget.icon,
			title: k.t(k.widget.title),
			valign: "bottom",
			body: ui.row({ w: k.cellW, justify: "between", h: 50, align: "end" }, bars),
			caption: k.money(sum) + " " + k.t("widget.tokens.caption"),
		});
	},
});

// ── Go limits ─────────────────────────────────────────────────────────────────────────────

// A 3 pt track with the used share filled and a hairline where the window's own pace sits.
function paceBar(k, used, elapsed, limited, fade) {
	const p = clamp(used, 0, 100);
	const track = ui.row({ w: "full", h: 3, radius: 1, fill: "surface-3", clip: true }, [
		ui.box({ h: 3, grow: Math.max(p, 0.0001), fill: limited ? "status-danger" : k.ink, opacity: 0.75 * fade }),
		ui.box({ h: 3, grow: Math.max(100 - p, 0.0001) }),
	]);
	const children = [track];
	if (!limited && elapsed > 0 && elapsed < 100) {
		children.push(
			ui.row({ pin: { left: 0, right: 0, top: 0 }, w: "full", h: 3 }, [
				ui.box({ h: 3, grow: elapsed }),
				ui.box({
					w: 1,
					h: 3,
					fill: "text-strong",
					opacity: fade,
					help: k.t("limits.marker", { percent: Math.floor(elapsed + 0.5) }),
				}),
				ui.box({ h: 3, grow: 100 - elapsed }),
			]),
		);
	}
	return ui.box({ w: "full", h: 3 }, children);
}

function limitRow(k, w, fade) {
	const limited = w.limited === true;
	return ui.col({ w: k.cellW, gap: 4 }, [
		ui.row({ w: "full", gap: 6, align: "center" }, [
			k.label(k.t("limits.window." + w.key)),
			ui.text(limited ? k.t("limits.limited") : k.t("limits.pace." + w.pace), {
				size: 9,
				mono: true,
				color: limited ? "status-danger" : "text-faint",
				noWrap: true,
				truncate: true,
				shrink: true,
				minW: 0,
			}),
			ui.spacer({ grow: 1 }),
			ui.text(String(Math.floor(w.used + 0.5)) + "%", {
				size: 11,
				mono: true,
				tabular: true,
				color: limited || w.level >= 2 ? "status-danger" : k.ink,
				opacity: 0.8 * fade,
				noWrap: true,
			}),
		]),
		paceBar(k, w.used, w.elapsed, limited, fade),
	]);
}

// Console budgets (`data.budgets[]`): one extra row, spent of limit (go-usage's report row).
function budgetRow(k, b, fade) {
	return ui.col({ w: k.cellW, gap: 4 }, [
		ui.row({ w: "full", gap: 6, align: "center" }, [
			ui.text(b.name, { size: 10, mono: true, color: "text-weak", noWrap: true, truncate: true, shrink: true, minW: 0 }),
			ui.spacer({ grow: 1 }),
			ui.text(k.money(b.spent) + " / " + k.money(b.limit), {
				size: 9,
				mono: true,
				tabular: true,
				color: k.ink,
				opacity: 0.7 * fade,
				noWrap: true,
			}),
		]),
		paceBar(k, b.used, 0, false, fade),
	]);
}

define({
	id: "limits",
	icon: "checklist",
	title: "widget.limits.title",
	needs: ["@limits"],
	render: (k) => {
		const L = k.limits;
		const title = k.t(k.widget.title);
		if (L.status !== "ready") {
			const key =
				L.status === "loading" ? "widget.limits.loading" : L.status === "none" ? "widget.limits.none" : "widget.limits.error";
			return k.card({ icon: k.widget.icon, title: title, body: k.caption(k.t(key)) });
		}
		const fade = L.stale ? 0.5 : 1;
		const rows = [];
		for (const w of L.windows) {
			rows.push(limitRow(k, w, fade));
		}
		if (L.budgets.length > 0) {
			rows.push(budgetRow(k, L.budgets[0], fade));
		}
		return k.card({
			icon: k.widget.icon,
			title: title,
			valign: "top",
			body: ui.col({ w: k.cellW, gap: 7 }, rows),
			caption: k.t("widget.limits.caption"),
		});
	},
});

// ── Five-hour history ─────────────────────────────────────────────────────────────────────

// One bar: a column of the bar's track with the used share filled from the bottom. A missing
// reading leaves a hairline so the gap still reads as time passing.
function hourBar(k, used, fade) {
	// A 0.7 % reading is under a pixel at 40 pt, so a reading that is not zero gets a 2 pt stub
	// at least; zero and missing readings get the hairline.
	if (used === null || used <= 0) {
		return ui.col({ grow: 1, h: 40 }, [ui.box({ grow: 100 }), ui.box({ h: 2, fill: "surface-3" })]);
	}
	const p = clamp(used, 0, 100);
	const hot = p >= 90;
	const stub = Math.max(p, 4);
	return ui.col({ grow: 1, h: 40 }, [
		ui.box({ grow: Math.max(100 - stub, 0.0001) }),
		ui.box({ grow: stub, fill: hot ? "status-danger" : k.ink, opacity: 0.75 * fade, radius: 1 }),
	]);
}

define({
	id: "hourly",
	icon: "outline-rotate-clockwise",
	title: "widget.hourly.title",
	needs: ["@limits"],
	render: (k) => {
		const L = k.limits;
		const title = k.t(k.widget.title);
		if (L.status !== "ready") {
			const key =
				L.status === "loading" ? "widget.hourly.loading" : L.status === "none" ? "widget.hourly.none" : "widget.hourly.error";
			return k.card({ icon: k.widget.icon, title: title, body: k.caption(k.t(key)) });
		}
		const fade = L.stale ? 0.5 : 1;
		const H = L.hourly;
		if (H.current === null) {
			return k.card({ icon: k.widget.icon, title: title, body: k.caption(k.t("widget.hourly.collecting")) });
		}
		const bars = [];
		for (const used of H.buckets) {
			bars.push(hourBar(k, used, fade));
		}
		return k.card({
			icon: k.widget.icon,
			title: title,
			valign: "top",
			body: ui.row({ w: k.cellW, gap: 2 }, bars),
			caption: k.t("widget.hourly.caption", { percent: String(Math.floor(H.current + 0.5)), count: String(H.samples) }),
		});
	},
});

W.ids = [];
for (const def of W.list) {
	W.ids.push(def.id);
}

module.exports = W;
