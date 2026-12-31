# Changelog

## 0.11.0 - 2026-12-30

### Added

- **Simplified Chinese.** Every string is translated (`locales/zh.json`), and the greeting and the streak fact are
  written as whole phrases so Chinese puts the name and the count in its own order. Thanks to Rhys Zhang
  ([#4](https://github.com/anak1n-twelf/rune-signal/pull/4)).

### Fixed

- **Cards no longer show a dark dotted hairline on their right edge on Windows.** They use the `raised` elevation
  instead of `floating` and are drawn as one rounded plate, with the dark-theme sheen folded into the fill. Thanks to
  Rhys Zhang ([#3](https://github.com/anak1n-twelf/rune-signal/pull/3)).
- **`Starfield`'s ship takes a shorter break.** It still leaves and comes back, but stays away for about ten seconds
  instead of about twenty-two.

## 0.10.3 - 2026-12-28

### Fixed

- Recent, Context and Projects each say their own message when they are empty.

### Changed

- Home keeps a short list while it looks through recent sessions, so it does less work with a long history.

## 0.10.2 - 2026-12-28

- **Signal runs on macOS.** `plugin.toml` now lists `macos` next to Windows and Linux, so the release zip is no
  longer rejected with "Not for this operating system" and loads on Apple Silicon. Reported in
  [#2](https://github.com/anak1n-twelf/rune-signal/issues/2): Home and New session render in light and dark, and the
  plugin has no platform-specific code. The READMEs and install paths now mention macOS. Live data and the settings
  page were not tested on macOS by the reporter.

## 0.10.1 - 2026-12-26

- **Signal recognises its own settings page again.** Current OpenCode versions name it `signal.signal`, so Signal did
  not count it as one of the screens where its preview has to stay alive.
- **Install with one command:** `opencode plugin add github:anak1n-twelf/rune-signal#main`, which also keeps it up to
  date. `dev/update.ps1` is now only for zip installs and stops when that package is installed.

## 0.10.0 - 2026-12-25

- **Fixed: the theme showed through the model, effort, agent and project pickers.** The full page light goes out
  while one is open, and also while a dialog is.

- **New theme: `Terminator1`.** Liquid metal: chrome drops that melt together and part over a pool, and now and then
  a shape that stands up out of it and melts back.

## 0.9.0 - 2026-12-22

Signal does the same with far less work, and several mistakes are gone.

- **Only what changed is drawn again.** The cards and the big number are built again when their own data changes, not
  30 times a second because a square breathes.
- **Lighter moving fields.** `Ripples`, `Halftone dots`, `Dither (riso)`, `Scanlines`, `Ink aurora` and the lines of `Hyperjump`
  take between about two thirds and a ninth of the time. Every pixel is the same or within one step of alpha of before.
- **Quiet when you do not see it.** One task keeps time for everything that repeats. On other screens it only looks
  four times a second whether Signal is back and asks the server for nothing; with the window hidden it paints nothing.
- **Sessions are read when they change**, once a second at most, and at once when one starts or stops working.
- **Fixed: `Constellation` with the `Starfield` theme** broke the animation until the plugin was reloaded.
- **A background that fails is taken out on its own**, with one warning in the console, and the rest goes on.
- **Fixed: numbers of another server.** Tokens, spend and Go limits are those of the server your tab works with, and
  each server's readings are kept apart. The history saved until now is kept.
- **Fixed: yesterday's tokens stayed short** when midnight passed with the app open.
- **Fixed: typing a colour by hand** put the default colour back until all six digits were there.
- **Fixed: the ship's picture was asked for on every frame** when it could not be loaded. It is tried three times, and
  again when the window comes back. It is also read only if you choose `Starfield`.
- Backgrounds you tried and left give their memory back after a few seconds.

## 0.8.0 - 2026-12-22

- **Themes fill the whole page with Signal alone.** It has a window shader of its own now (`page.js`), so no other
  plugin is needed. With Minimal Pond on, the two agree and only one paints.
- **New Full page switch.** Off, the theme stays around Signal's widgets, with soft edges, and the rest of the page
  is left clean, wallpaper included.
- Signal now asks for the `shaders` capability. Without shaders the theme is drawn in Signal's block, as before.

## 0.7.0 - 2026-12-21

- **The themes are all Signal's.** How they look across the whole page (`light.js`) and the ship of `Starfield`
  (`art.js`) now live here and are handed to Minimal Pond in the contract `signal.scene`; Pond only paints them.
- **`Starfield` has its ship without Minimal Pond too**: it fades in, drifts across Signal's own block and leaves.

## 0.6.0 - 2026-12-21

- **New `Hyperjump` theme**: the jump to light speed, calm. The lines stand still and a slow glint runs out along
  each one; it picks up a little while sessions think.
- **New `Starfield` theme**: a living night sky. On its own it is a quiet sky; with Minimal Pond, a ship
  drops out of hyperspace, crosses it and leaves.
- **Shorter settings**: Home and New session are two tabs over the preview, and only the chosen one shows.
  The widget rows sit in the middle of their lines again.
- **Six more choices for the big number**: tokens, sessions and spend of the last 7 days, the day streak, what is
  left of the OpenCode Go window that runs out first, and the clock.
- **The `Ink` theme is now called `None`**, which is what it does: no colour. The moving field stays a setting of its
  own on each screen.
- **New `Blood` theme**: lava's drops as a thick dark red liquid, with depth and a wet highlight.
- **Works with Minimal Pond instead of over it** (our wallpaper plugin, not published yet). While Pond paints a wallpaper, Signal describes its light
  (aurora, lava, ink clouds) in the contract `signal.light` and Pond paints it with the wallpaper, across the whole
  page; the dots and lines go in the key colour Pond asks for and the cards in one flat colour that Pond turns to
  glass. Without Pond, Signal paints everything itself, as before.
- The field moves at up to 60 frames a second without rebuilding the block, which is redrawn twice a second.

## 0.5.1 - 2026-12-19

- **The animation no longer falls asleep on Home and New session.** In 0.5.0 the loop slept off Signal's screens
  until `App.RouteChanged` fired, and the host does not always fire it on the way back: reloaded on a session and
  then opened on New session, the loop ticked zero times and the field only moved on stray renders, slow and
  jumpy. It now naps in 0.25 s steps that re-read `App.Route()`, ends a nap on `RouteChanged` or on a render of one
  of its slots, and stays awake while a slot was drawn in the last 1.5 s, whatever the route says.
- **Cheaper Contours and Aurora wash.** Both evaluated every gaussian, sine and edge per pixel. The gaussians and
  the edge fade now factor into a column part and a line part, and the two wobble sines use `sin(A + B)` tables, so
  they are computed per column and per line once a frame. Measured live on New session (Aurora + Contours): the
  background went from about 22 ms to 5.7 ms a frame, the wash from 6.5 ms to 2.1 ms, the whole render from about
  30 ms to 8.7 ms. The picture is the same (exact `Math.exp` in place of the 1/32-step table).

## 0.5.0 - 2026-12-18

- **Contract `1.22`; requires OpenCode Rune 1.22 or newer.** Uses `App.Route`/`App.RouteChanged`, the plugin
  data-file API and the native `ui.slider`; 1.15–1.21 hosts no longer load it. No privileged capability is
  added: the new calls need none.
- **The animation loop sleeps off Signal's screens.** With `App.Route()`, Signal ticks 30 fps only while the route
  is `home`, `draft`, or `settings` with `settingsPage === "signal"`; on any other screen (sessions, automations,
  other settings pages) the loop waits on `App.RouteChanged` instead of polling. Hosts without `Route` or
  `RouteChanged` keep the previous render-time heuristic. The call is guarded by `typeof` and `try/catch`, so a
  rejected route API leaves the loop running as before.
- **Native sliders for Background strength and Fade to grey.** Settings uses `ui.slider` with `showValue` and
  `{ numberValue }` from `onChange`; the custom ± buttons, per-row editor synchronisation and `dir: "rtl"` trick
  are gone.
- **Hourly Go history persists.** The five-hour readings behind the Hourly widget are written to `hourly.json`
  through `App.WriteDataFileAsync` and read back on startup with `App.ReadDataFileAsync`, both confined to
  Signal's plugin data folder (`App.PluginDataDir()`) with `{ createDirs: true }`. Only the last five hours are
  restored, malformed or missing files are ignored, and writes are serialised one at a time. The file is local
  and stays in Signal's plugin data folder.
- **Tests.** `tests/prefs.js` now uses a recording `@opencode/ui` stub, checks the slider props against the strict
  `UiSliderProps` keys, exercises the route visibility gate and the hourly history parser, and verifies the
  `1.22` manifest and version.

## 0.4.1 - 2026-12-17

- **Rune 1.1.1 capability manifest.** Audited every host call: Signal needs no privileged capability, so
  `plugin.toml` documents that and declares no `capabilities` array. Its only server access is read-only
  (`Server.RequestAsync("GET")` for daily stats and Go limits); preferences use the `prefs` plugin store,
  drawing uses `Images`, and the rest is read-only Sessions/Models, UI services and slots. Process, network,
  workspace-write, terminal, server-write, servers, secrets, embeds, windows, microphone, clipboard-read and
  power are not used.
- **Docs and manifest review.** Requirements now say Rune 1.15 (the contract the plugin declares and needs for
  `Images.CreateSurface`), not 1.13; the manifest names its author, licence and platforms; the development note no
  longer talks about two source trees. The root `docs-widgets.png` was a duplicate of `docs/images/widgets.png` and is gone.
- **JavaScript-only release zip.** The `.luau` mirror is gone from the repository and from the release archive,
  which now ships the JavaScript modules, `tests/prefs.js` and the updated manifest.
- **Offline tests and CI.** `tests/prefs.js` covers the UTF-8 helpers, preference resolution and locale key parity;
  `.github/workflows/checks.yml` runs it with `node --check` on every module. The plugin README points at that test
  for a check without Rune; the repository scripts check the manifest, every JS module and the locale keys.
- **Docs: Signal runs on Linux too.** The badge, requirements and install steps said Windows only. The plugin has no
  platform-specific code and was already working on Linux; the docs now say so, give the Linux plugins folder
  (`~/.local/share/rune-opencode/plugins/signal`, confirmed on an Omarchy laptop running 0.4.0) and add the `--plugin-dir` route.

## 0.4.0 - 2026-12-05

- **New session no longer pushes the composer down.** The block is pinned under the composer and leaves the
  layout flow, so the composer keeps the place it has without Signal; on a short window the bottom of the block is
  cut instead of the composer.
- **Cards no longer pile up when the window shrinks.** New session rows do not wrap (a row wider than the window
  scrolls sideways), and in a narrow window (`Layout:Narrow`) the number sits on top with the cards in two columns.
- Denser cards and a smaller number so the first row fits more windows.
- **New `Rows` setting on New session:** `All`, or `First row only` so a short window never cuts a second row.
- **New `Lava lamp` theme.** Aurora's glass cards over warm wax blobs (metaballs) that rise, sink and melt
  together; blobs stay round on Home and grow on the short New session strip.
- Only the JavaScript tree was checked in the app; the `.luau` mirror carries the same edits.

## 0.3.2 - 2026-12-05

- **Hourly bars show small readings.** A reading that is not zero gets a 2 pt stub, so a 0.7 % window is visible
  instead of a flat line, and zero or missing readings keep the hairline.
- **The caption counts the readings** Signal has taken: `now 1% · 14 readings`.
- Only the JavaScript tree was checked in the app; the `.luau` mirror carries the same edits.

## 0.3.1 - 2026-12-05

- **New `Hourly` widget: the five-hour window as a history.** Twenty 15-minute bars of the 5-hour
  window's used share, the latest reading in each bar, with the current percentage in the caption. It reads the
  same endpoint as Limits, no new request and no keys. The endpoint only gives the present reading, so Signal
  keeps its own readings of the window while a Go card is on screen: the bars fill in over time, and a bar with
  no reading stays a hairline. Opt-in like the others.
- **`Allowance` is removed.** It was the 0.3.0 dial of the binding window and was not what was needed; Limits
  and Hourly replace it.
- Only the JavaScript tree was checked in the app; the `.luau` mirror carries the same edits.

## 0.3.0 - 2026-12-04

- **Two new opt-in widgets for the OpenCode Go allowance.** `Allowance` shows the remaining percentage of the
  window that binds first (a limited one, else the highest level, else the most used, else the one that resets
  soonest) on a dial with the three windows as arcs, and captions the time until that window resets
  (`5h · resets in 2h 14m`). `Limits` lists the 5-hour, weekly and monthly windows with the used percentage, a
  bar marked at the window's own pace and `limited` in the danger ink when a window is blocked, plus the
  Console budgets row (spent of limit) when the server returns `data.budgets[]`. Both are in the picker and
  default to `none`, so no slot changes.
- **One shared reading for both cards.** A single store in `signal.js` reads
  `GET /api/experimental/usage/limits` from the local OpenCode server the plugin already uses: one request in
  flight, every 30 s while a visible Signal screen holds one of the two cards and not at all otherwise (nothing is
  read for users who never pick them), the last good reading kept
  and drawn dimmer (`stale`) when a read fails, and no await inside a render. The windows, pace, binding
  window, remaining percentage and budgets are normalised once per refresh and memoised, never per widget.
  No `Http`, no keys: the request never leaves the machine. Loading, no data, no Go subscription and limit
  reached each get a short localised state instead of an empty card or a misleading 0%.
- Only the JavaScript tree was checked in the app; the `.luau` mirror carries the same edits.

## 0.2.1 - 2026-12-04

- **The living field costs a fraction of what it did, in every Background style.** The four drifting
  gaussians read a precomputed `exp(-x)` table instead of calling `Math.exp` per pixel, the aspect ratio is
  hoisted out of the cloud loop, `edge` is answered by two 256-entry curves (one of u, one of v) instead of
  four trig calls and two pows per pixel, and the aurora wash computes its three centres once per tick instead
  of once per pixel (18k sin/cos pairs a tick). Measured on the same profile at 240 Hz: the aurora field's
  rebuild p95 went from 32.2 ms to 0.41 ms (New session, 30 s window, fps unchanged). Only the JavaScript tree
  was checked in the app; the Luau mirror carries the same edits.

## 0.2.0 - 2026-12-03

- The settings preview is a miniature map of the real screen: three columns on Home (two rows
  of three when the six slots are filled), four on New session, the flank beside the number
  there, in a fraction of the height. Flexible columns keep that shape at any window width —
  rendering the block itself wrapped the cards inside the narrower settings page into an
  arrangement the app never shows — and the map follows the theme's glass, Depth's plates,
  Separators' rules and the Background field.
- Home no longer offers the flank layout: its block is ~686 px and two cards beside the number
  need ~808, so the row wrapped into the arrangement the user reported. New session keeps it.
- Style (theme, Depth, Separators, background strength and colour) sits directly under the
  preview, so the control is next to what it changes.
- Widget slots are one compact line each, at the shortest row height. Repeating "Pick None to
  leave the slot empty." under all six rows doubled the section's height; the hint now sits once
  in the section intro.
- Themes, in Settings › Signal › Style. `Ink` is what 0.1.0 shipped, unchanged; `Aurora` puts
  a drifting colour wash under the living field and glass in the cards. Type, sizes and
  placement are the same in both.
- Widgets declare their card's icon and title once, so the preview can draw a plate for each
  without rendering it.
- Only the JavaScript tree was checked in the app; the `.luau` modules mirror it for older
  Luau builds.

## 0.1.0 - 2026-12-03

First public release.

- Home block with recent activity, session rhythm and usage, in the app's own tokens.
- A living dot-matrix field under the New session composer.
- Official APIs only (contract 1.15): Sessions, Models, Images.CreateSurface and the plugin Store.
- Ships the JavaScript modules that Rune dev-1391 and later load, next to the Luau tree that 1.13 builds load.
