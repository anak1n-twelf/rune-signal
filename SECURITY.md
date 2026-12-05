# Security

Signal is local code. It runs inside OpenCode Rune with the privileges of the user who launched the app, and it only
uses the services the host hands a plugin.

## What it reads

- **Sessions.** `Sessions.List({ server: "*" })` returns the root sessions of every connected server. Signal reads their
  id, server id, title, directory, update time, busy flag, status, cost, provider and model id, and the `usage` object
  of the last step (input, output, reasoning, cache read, cache write). It draws counts, the heatmap, the weekday
  rhythm, the hourly histogram, the project names taken from each session's directory, the model split, the context in
  use and the recent-activity list from them.
- **Models.** `Models.Get(provider, model)` is called for the display name of a model and for its context limit.
- **The local server.** Signal makes two kinds of request, both through the host's `Server` service and both to the
  local OpenCode server:
  - `GET /api/experimental/session/stats?from=<ms>&to=<ms>&tools=none`, for the last 14 days. It reads the per-day
    `data.models[].tokens` and `.cost` totals for the token ledger. Today's figure is fetched again every 15 s while a
    Signal screen is visible or right after a session stops thinking, and every 120 s otherwise.
  - `GET /api/experimental/usage/limits`, for the Go Allowance and Go limits widgets. One request at a time, every
    30 s while a visible Signal screen holds one of those widgets, and not at all otherwise. Only the Go windows' used percentage, their
    reset time, whether a window is `limited`, and the Console `budgets` entries (spent and limit) are read. The last
    good answer is kept in memory and marked stale when a read fails.
- **Preferences.** A plugin Store named `prefs`, declared in `signal/plugin.toml`, holding the settings object described
  in `signal/PRIVACY.md`.
- **Host state.** Theme colours (`Theme.Resolve`), the clock and UTC offset (`System.Now`, `System.UtcOffset`), the
  reduced-motion setting (`App.ReducedMotion`) and the UI nodes and GPU surfaces from `@opencode/ui` and
  `Images.CreateSurface`.

## What it does not do

Signal opens no files, writes no files and runs no shell or PowerShell. It makes no network request of its own
beyond the two local OpenCode server endpoints above (it never uses the host's `Http` service), and it sends no
sessions, prompts, titles, paths, allowance figures or settings anywhere. It does not call a model provider and it
adds nothing to a session transcript.

Review the source before you install it. Do not install it into the application directory, and do not enable it both
from the profile and from `--plugin-dir`.

## Reporting a vulnerability

Report vulnerabilities privately with a GitHub Security Advisory on this repository. Please do not file a public issue
for a problem that is still unfixed. We will acknowledge a report within 7 days.

In the report, include the plugin version, the Rune version, and a minimal way to reproduce the issue. Do not include
real session transcripts, session ids, or credentials.
