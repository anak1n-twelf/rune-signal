<div align="center">

# Signal for OpenCode Rune

**A minimal Home and a living New session for OpenCode Rune: your activity, rhythm and usage at a glance, drawn in the app's own type and colour.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![OpenCode Rune](https://img.shields.io/badge/OpenCode%20Rune-1.22%2B-6f42c1)](https://github.com/anomalyco/opencode-rune)
[![Platform](https://img.shields.io/badge/platform-Windows%2FLinux%2FmacOS-2ea44f)](#compatibility)

[Feature tour](#feature-tour) · [Install](#installation) · [Using Signal](#using-signal) · [What Signal reads](#what-signal-reads) · [Privacy](#privacy) · [Development](#development) · [Español](README.es.md)

</div>

![Signal](docs/images/hero.jpg)

Signal puts two things in the shell and stops there: a block above the session list on Home, and a living
dot-matrix field under the composer of a new session. It reads the sessions and models the app already has and
draws them with the app's own type and colour tokens, so it looks like part of the app rather than a panel
bolted onto it.

- **Two screen slots.** `home.main` and `new-session.composer.after`; no extra tab, no dashboard.
- **Your data stays yours.** Counts and costs come from the sessions and models the app already has, and the Go limits from the same OpenCode server; the five-hour Go readings Signal samples live in `hourly.json` inside Signal's own plugin data folder, so the Hourly bars survive a reload.
- **Official APIs only** (contract `1.22`): Sessions, Models, Servers, Server (`GET` only), `Images.CreateSurface`, `App.Route` and its data files, `ui.slider` and the plugin Store.
- **No servers of ours.** Signal asks only the OpenCode server your tab works with. Preferences live in Rune's plugin store; the hourly history stays in Signal's plugin data folder; nothing is sent anywhere else.

## Feature tour

### A Home at a glance

![The Home block](docs/images/home.png)

One block above the session list: an ink square, the greeting (or `SIGNAL`), the session count on the right,
and the date and time. Under it, the hero shows one faded number — today's tokens, today's sessions or today's
spend — with the others as short facts next to the streak, 14 days of hairline bars with today solid, and the
session square that glows while sessions think. The last session closes the block with how long ago it ran.

### A living field on New session

![New session](docs/images/new-session.png)

Under the composer, the same hero with its own centre, its own widgets and its own background. The field is a
plugin surface redrawn every animation tick: `aurora` mist, `swarm` dots on a curl flow, `contours`,
`halftone`, `dither`, `ripple`, `constellation`, `rain`, `lattice`, `scan`, `orbits`, `trails`, `synapse`,
`plexus`, `globe`, or `None`. It moves faster and brighter while sessions think, and freezes when the system
asks for reduced motion.

The block hangs below the composer without taking room in the screen's layout, so it never pushes the
composer down: on a short window its bottom is cut, never the composer. Its rows do not wrap, and a narrow
window puts the number on top with the cards in two columns. **Rows › First row only** keeps a single row.

### Settings › Signal, with a live preview

![Settings › Signal](docs/images/settings.png)

The page is native Settings. The preview is a miniature map of the real screen — three columns on Home, four
on New session, the flank beside the number there — and it follows the theme, Depth, Separators and the
background as you change them. **Home** and **New session** are two tabs over the preview: only the chosen screen's
rows show.

### Twenty-two widgets, six slots

![Widgets](docs/images/widgets.png)

Home has six slots and New session four. The picker offers twenty-two widgets — models, week, active days, spend,
activity grid, hour rhythm, tokens, streak, clock, recent sessions, context window, live pulse, session
states, weekday, projects, today's timeline, month calendar, pace, model bars, spend bars, Go limits and the 5-hour history — and `None` leaves a slot empty. Every card uses the same anatomy and the same width, so a mixed grid
reads as one calm surface.

### Themes over one layout

![Themes](docs/images/themes.png)

`None` adds no colour: the monochrome e-ink look. `Aurora` puts a drifting colour wash under the living field and glass in
the cards the page shows through. `Lava lamp` keeps the glass and swaps the wash for warm wax blobs that rise,
sink and melt together. `Blood` moves the same way, as a thick dark red liquid with a wet shine. `Hyperjump` is
the jump to light speed, calm: the lines stand still and a slow glint runs out along each. `Starfield`
is a living night sky where a ship crosses, leaves and comes back after about ten seconds. `Terminator1` is liquid metal: chrome drops that melt
together and part over a pool, and now and then a shape stands up out of it and melts back.
Type, sizes and placement are the same in all of them, and the living field is a setting of its own, so switching themes never moves
a widget.

The ship is a Star Destroyer from Star Wars, © Lucasfilm Ltd. It is fan art here, not covered by this plugin's MIT
license, and Signal is not affiliated with Lucasfilm or Disney.

**Full page** (Settings › Signal) decides how far a theme reaches: on, it fills the whole page behind text and cards;
off, it stays around Signal's widgets, with soft edges, as in the picture above. Signal does this on its own, in dark
themes. If [Minimal Pond](https://github.com/anak1n-twelf/rune-minimal-pond)
(our wallpaper plugin) is on too, the two agree and Pond paints the theme
together with the photo; neither needs the other.

## Installation

**Requirements**

- **OpenCode Rune 1.22 or newer.** Signal uses official APIs only (contract `1.22`).
- **Windows, Linux or macOS.** Signal has no platform-specific code: it reads the sessions and models Rune already
  has, the system clock and Rune's own server, so the same folder runs on all three. Home and New session render on
  macOS (Apple Silicon, [#2](https://github.com/anak1n-twelf/rune-signal/issues/2)); the zip helper scripts
  (`dev/update.ps1`, `dev/check.ps1`) need PowerShell.

**Install**

```sh
opencode plugin add github:anak1n-twelf/rune-signal#main
```

With `#main`, OpenCode Desktop checks for updates at startup and every 24 hours, installs a newer commit and reloads
the plugin. On first start, confirm Signal when OpenCode Desktop asks for its capabilities. Then open
**Settings › Extensions › Plugins**, enable **Signal** if it is off, and reload it there or restart Rune if it does
not appear. Open **Settings › Signal** to set the name, the centre number, the widgets, the background and the theme.

Signal is a GUI-only package: it has no server part, no `@opencode/plugin` dependency and no separate skills to copy.
The package includes every plugin module, every locale (English, Spanish and Simplified Chinese), the documentation and every image under `signal/`.

**Remove the package**

```sh
opencode plugin remove github:anak1n-twelf/rune-signal#main
```

**Coming from a zip or a manual copy?** Remove `%APPDATA%\rune-opencode\plugins\signal` on Windows
(`~/.local/share/rune-opencode/plugins/signal` on Linux, `~/Library/Application Support/rune-opencode/plugins/signal`
on macOS) and any `--plugin-dir` pointing at Signal before installing
the package. Signal is GUI-only, so a leftover local copy does not error: the app loads that copy, and the package
and its updates are not used until the copy is removed.

**Manual install (zip)**

1. Download `signal-*.zip` from the [latest release](https://github.com/anak1n-twelf/rune-signal/releases/latest)
   and extract it into `%APPDATA%\rune-opencode\plugins` on Windows (`~/.local/share/rune-opencode/plugins` on
   Linux, `~/Library/Application Support/rune-opencode/plugins` on macOS), so `plugins/signal/plugin.toml` exists.
2. Restart Rune.
3. Open **Settings › Extensions › Plugins** and enable **Signal**.
4. Open **Settings › Signal** to set the name, the centre number, the widgets and the background.

`dev/update.ps1` is only for zip installs; it refuses to run while Signal is configured as a package.

## Install with an agent

Copy this prompt into OpenCode (or any agent with shell access) on the machine where OpenCode Rune runs. GitHub adds
a copy button to the block.

```text
Install the Signal plugin for OpenCode Rune on this machine.

Source: https://github.com/anak1n-twelf/rune-signal (branch main)

1. Check for an old zip or manual copy at %APPDATA%\rune-opencode\plugins\signal (Linux:
   ~/.local/share/rune-opencode/plugins/signal, macOS: ~/Library/Application Support/rune-opencode/plugins/signal). If it is a junction or reparse point, stop and tell me: it is a
   development checkout. If it is a normal folder, stop and ask me before removing it; a leftover local copy of
   this GUI-only plugin does not error, it hides the package and its updates.
2. Run: opencode plugin add github:anak1n-twelf/rune-signal#main
   If opencode is not on PATH, use the opencode CLI shipped with OpenCode Rune.
3. Do not edit other plugins, and do not touch other files in the OpenCode config folder
   (%USERPROFILE%\.config\opencode on Windows, ~/.config/opencode on Linux and macOS). Do not start, restart or reconfigure
   Rune. Tell me to confirm Signal when OpenCode Desktop asks for its capabilities on first start, then to enable
   Signal in Settings > Extensions > Plugins and reload it there (or restart Rune) if it is not on.
4. Report the result and the installed version if opencode plugin list shows it.

If anything fails, stop and show me the error.
```

The agent needs network access; no admin rights. It does not touch your sessions.

## Updating

With `#main`, OpenCode Desktop checks for updates at startup and every 24 hours, installs a newer commit and reloads
the plugin. If the new version fails to load, the previous one keeps running and stays installed. Without `#main`,
run `opencode plugin update`. To remove the package: `opencode plugin remove github:anak1n-twelf/rune-signal#main`.

Signal keeps its settings in Rune's plugin store and its sampled five-hour Go history in `hourly.json` inside its
own plugin data folder, both outside the plugin and package cache folders, so updates keep them. See the
[CHANGELOG.md](CHANGELOG.md) for what changed.

A zip install is the manual alternative: extract the new `signal-*.zip` over `plugins/signal` and reload, or from a
checkout run:

```powershell
powershell -ExecutionPolicy Bypass -File dev/update.ps1 -Check
powershell -ExecutionPolicy Bypass -File dev/update.ps1
```

It downloads the latest release asset, backs up the installed folder, replaces `plugins\signal` and prints the reload
step. `dev/update.ps1` is for zip installs only: it refuses to run while Signal is configured as a package, so it
cannot add a second copy.



## Using Signal

- **Home** shows the block above the session list; **New session** shows the field under the composer. Each is
  one switch in Settings › Signal, and the **Toggle Signal** command flips both.
- **The centre number** on each screen is tokens, sessions or spend (today or the last 7 days), the day streak,
  what is left of OpenCode Go, the clock, or nothing so the widgets carry the hero
  alone. New session can put its widgets beside the number (the flank) or under it, and Home always stacks
  them. **Rows** on New session shows every card or only the first row, for short windows.
- **The session square** glows in the status colour while sessions think, then fades to grey after the number
  of seconds you set.
- **Depth** lifts each card onto a soft plate and fades the living field at its edges; **Separators** draws
  hairlines around the hero and slashes between facts. **Background strength** and **Fade to grey** are native
  sliders with a numeric readout and keyboard support.
- **Reset to defaults** at the bottom of the page restores every setting; **Signal settings** in the command
  palette opens the page directly.

## What Signal reads

| Piece | Where it comes from |
| --- | --- |
| Home block | `Sessions.List`, `Models.Get`, and the system clock and UTC offset |
| Living field | `Images.CreateSurface` and `UpdateRgba`, coloured from the theme's tokens |
| Tokens and spend | the per-day session stats of the server your tab works with, cached for 14 days and kept apart for each server |
| Go limits and 5-hour history | `GET /api/experimental/usage/limits` on the server your tab works with, read every 30 s while a visible Signal screen holds a Limits or Hourly widget (never otherwise) and kept as the last good reading; the Hourly history is only what Signal has sampled itself, saved to `hourly.json` in its plugin data folder (last five hours, restored on startup) |
| Preferences | the plugin store `prefs`, validated by `prefs.js` |
| Settings preview | the same render path as the real block, at a fraction of the size |

- Tokens are everything the provider processed (input, output, reasoning and cache). A session's own usage is
  the context at its last step, so Signal never sums that.
- Sessions are read again when one changes, once a second at most, and every ten seconds otherwise. The field moves
  up to 60 times a second while a Signal screen is visible and stands still under reduced motion. The block is drawn
  twice a second, 30 times while a session works, and only the parts that changed are built again. On any other
  screen Signal only looks four times a second whether one of its own is back, and with the window hidden it paints
  nothing.

## Compatibility

- **Contract `1.22`.** Requires OpenCode Rune 1.22 or newer; 1.15–1.21 hosts no longer load it.
- **JavaScript only.** `plugin.toml` has no `entry` key. The folder ships `init.js` and its `.js` modules for
  the JavaScript runtime that Rune dev-1391 and later load. The `.luau` tree was removed on 2026-12-08.
- **One privileged capability: `shaders`.** The themes are painted behind the page by a window shader (`page.js`).
  It works on the window's picture on your graphics card, and nothing leaves it. With no light to paint it is not
  even attached. Apart from that Signal only reads sessions,
  models and the server's daily stats and usage limits (`GET`), draws with `Images`, stores preferences in Rune's
  plugin store, writes its own `hourly.json` inside Signal's plugin data folder, and uses `App.Route` and
  `ui.slider`; none of those require a capability.
- **Windows, Linux and macOS.** One folder, no platform code. Only `dev/update.ps1` and `dev/check.ps1` need
  PowerShell; the checks in `tests/` run anywhere with Node.
- Signal uses official slots only; there are no custom overlays, no extra tabs and no second dashboard.

## Privacy

Signal keeps everything on this machine. It reads the sessions and models the app already has, stores its
preferences in Rune's plugin store, and asks only the OpenCode server your tab works with. Full detail: [PRIVACY.md](PRIVACY.md).

## Development

| Path | What it is |
| --- | --- |
| `plugin.toml` | Manifest: id `signal`, contract `1.22`, store `prefs`; no `entry` key |
| `init.js` | Window half: preferences, the route-gated animation driver, the two slots, the settings page and the two commands |
| `center.js` | What the big number says for each choice |
| `light.js` | How the themes are drawn across the whole page (WGSL), handed to Minimal Pond |
| `art.js` | The ship of `Starfield` |
| `page.js` | Signal's own window shader: the theme behind the page, with no other plugin |
| `backdrop.js` | The link with Minimal Pond: what Signal hands over while a wallpaper is on |
| `planner.js` | The one task behind everything that moves or refreshes, and when each part gets its turn |
| `signal.js` | The Home block and the New session screen: scan, hero, centre number, living backgrounds, hourly-history persistence |
| `settings.js` | Settings › Signal page (native sliders included) and its live preview |
| `widgets.js` | The twenty-two widget blocks; each one is a `define({ ... })` with an id, an icon and a render |
| `prefs.js` | Defaults, validation, colour names and motion list |
| `utf8.js` | JavaScript only: byte lengths and cuts (Psychoscript has no `Buffer`) |
| `locales/` | English, Spanish and Simplified Chinese strings; add every new key to every file |
| `tests/` | Offline checks: the pure modules (`node tests/prefs.js`) and the whole plugin on a small stand-in for Rune (`node tests/overhaul.js`) |
| `docs/images/` | The screenshots in this README |

The plugin has no build step. Edit the JavaScript, reload the plugin in **Settings › Extensions › Plugins**, and look at the app. For a change
that touches loading, run the isolated checker from the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File dev/check.ps1
```

Without launching Rune, `node tests/prefs.js` checks the byte-length helpers, the preference defaults and clamps,
that every locale carries the same keys, the manifest contract, the route visibility gate, the hourly history parser
and the native slider rows; `node tests/overhaul.js` runs the whole plugin on a clock moved by hand and checks what it
draws, asks and stores. CI also runs `node --check` over every module. There are no automated UI
tests: load the plugin and look at the screens. Keep changes small and add every
user-facing string to every locale.

## Contributing

Issues and pull requests are welcome. See
[CONTRIBUTING.md](https://github.com/anak1n-twelf/rune-signal/blob/main/CONTRIBUTING.md).

## License

MIT. See [`LICENSE`](LICENSE). Security reports:
[SECURITY.md](https://github.com/anak1n-twelf/rune-signal/blob/main/SECURITY.md).
