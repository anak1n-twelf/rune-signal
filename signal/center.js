// The big number in the middle of the hero: what it says for each choice in Prefs.CENTERS, and the
// span ("today" or "week") the short facts under it talk about. Pure, so it is tested without Rune.
//
// To add one: a case here, its id in Prefs.CENTERS and its `center.<id>` name in both locales.

const M = {};

// kit: compact(n), money(n), t(key), time() -> "HH:MM", limits() -> the Go allowance (signal.js)
M.value = function (choice, s, kit) {
	let mode = choice;
	// Tokens come from the server a moment later than sessions: until then, count sessions.
	if (mode === "tokens" && s.today.tokens <= 0) {
		mode = "sessions";
	} else if (mode === "tokensWeek" && s.cur.tokens <= 0) {
		mode = "sessionsWeek";
	}
	const say = (text, label, span, hides) => ({ mode: mode, text: text, label: label, span: span, hides: hides });
	switch (mode) {
		case "tokens":
			return say(kit.compact(s.today.tokens), kit.t("signal.tokensToday"), "today", "");
		case "sessions":
			return say(String(s.today.count), kit.t("signal.sessionsTodayLower"), "today", "sessions");
		case "cost":
			return say(kit.money(s.today.cost), kit.t("signal.costToday"), "today", "cost");
		case "tokensWeek":
			return say(kit.compact(s.cur.tokens), kit.t("signal.tokens7"), "week", "");
		case "sessionsWeek":
			return say(String(s.cur.count), kit.t("signal.sessions7"), "week", "sessions");
		case "costWeek":
			return say(kit.money(s.cur.cost), kit.t("signal.cost7"), "week", "cost");
		case "streak":
			return say(String(s.streak), kit.t("signal.streakDays"), "today", "streak");
		case "clock":
			return say(kit.time(), kit.t("signal.clockNow"), "today", "");
		case "limits": {
			const go = kit.limits();
			if (go.status !== "ready") {
				const why = go.status === "loading" ? "loading" : go.status === "none" ? "none" : "error";
				return say("–", kit.t("widget.limits." + why).toUpperCase(), "today", "");
			}
			return say(go.remaining + "%", kit.t("signal.goLeft") + " · " + kit.t("limits.window." + go.tightest.key).toUpperCase(), "today", "");
		}
		default:
			return { mode: "none", text: "", label: "", span: "today", hides: "" };
	}
};

module.exports = M;
