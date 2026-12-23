# Privacy

Signal is a display. It reads what the OpenCode Rune app already has and shows it in two screen slots; it keeps no
copy of your sessions, and the only file it writes is its own five-hour Go history (see below).

## What it reads

- **Sessions.** While one of its screens is visible, when a session changes (once a second at most) and otherwise
  every ten seconds, Signal lists the root sessions of every
  connected server and reads their title, directory, update time, busy flag, status, cost, provider and model id, and
  the `usage` of their last step. From that it draws the recent-activity list, the session counts, the 12-week heatmap,
  the weekday rhythm, the hourly histogram, the projects and models in use, the context of the latest session and the
  streak. Session titles and the folder names taken from session directories are rendered on screen.
- **Models.** `Models.Get(provider, model)` gives the name shown for a model and its context limit.
- **Your OpenCode server.** Through the host's `Server` service, Signal sends two kinds of request to the OpenCode
  server the window works with: the one on your own machine, or the remote one if the tab you have open belongs to a
  server you added. The readings of each server are kept apart.
  The first is `GET /api/experimental/session/stats?from=<ms>&to=<ms>&tools=none`. That is the same per-day usage endpoint the app's
  own usage views use. It is asked for the last 14 days; today is asked again every 15 s while a Signal screen is
  visible (and right after a session stops thinking on one of them). Off its screens Signal asks for nothing, except
  once when it starts; a day that was still going when it was last read is read again whole once it is over. Only the
  token and cost totals in the response are used.
- **The same server, for the Go allowance.** The second, through the same `Server` service, is
  `GET /api/experimental/usage/limits` to the same server, every 30 s while a visible Signal screen holds a Limits
  or Hourly widget, and not at all otherwise. It is one request at a time, and the last good answer is kept (dimmed) if a read fails. Only the Go
  windows' used percentage (`go.<window>.percent`), when they reset (`resetsAt`), whether they are `limited`, and the
  Console `budgets` list (spent, limit and the vendor or model names that label a budget) are used. Nothing outside
  those fields is used; the only part written to disk is the five-hour rolling percentage history behind the Hourly
  widget, in `hourly.json` inside Signal's plugin data folder.
- **The host.** Theme colours, the clock and UTC offset, and whether reduced motion is on.

Nothing else is read: no prompt text, no message bodies, no tool output, no files.

## What it stores

Signal's settings live in the plugin Store named `prefs`, declared in `signal/plugin.toml`. Rune owns that store and
its location; Signal only writes the settings object into it and never names or opens a path. The object holds your
choices, not your data:

- whether Home and New session are shown;
- the greeting name and title text you type, cut to 40 and 80 bytes;
- the background style, background colour or hex, and its intensity;
- the big-number mode, the widget picked for each slot, and the New session layout;
- the theme, Depth and Separators;
- the status colour or hex, and how many seconds it takes to fade;
- whether reduced motion is respected.

`prefs.js` re-validates that object on every read: unknown values fall back to a default, numbers are clamped, and a
hex colour must be six hex digits.

Signal also keeps the readings it samples for the Hourly widget in `hourly.json` inside its own plugin data folder,
through the host's `App.ReadDataFileAsync`/`WriteDataFileAsync` calls (whose scope is the folder `App.PluginDataDir()`
names). The file holds only `{ t, used, server }` readings from the last five hours (a timestamp, the 5-hour window's
used percentage and the app's key of the server it came from: `local`, or the address of a server you added); nothing else is stored there, and older readings are dropped as new ones arrive.

## What it does not do

Signal makes no request to a model provider, and it never uses the host's `Http` service. Both requests go to the
OpenCode server the window works with, which is on this machine unless you opened a tab of a remote one. It sends no sessions, titles, paths,
settings or telemetry anywhere, and it opens no files outside Signal's own plugin data folder: its only file is
`hourly.json` (the five-hour Go readings) and the only other bytes it produces are pixels in GPU surfaces the app
owns. It does not add anything to a session transcript, so there is nothing of Signal's to delete there.

Everything Signal shows is already visible in the app, and is only as private as that app's own screens.
