<div align="center">

# Signal for OpenCode Rune

**A minimal Home and a living New session for OpenCode Rune: your activity, rhythm and usage at a glance, drawn in the app's own type and colour.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![OpenCode Rune](https://img.shields.io/badge/OpenCode%20Rune-1.22%2B-6f42c1)](https://github.com/anomalyco/opencode-rune)
[![Platform](https://img.shields.io/badge/platform-Windows%2FLinux-2ea44f)](#compatibility)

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
is a living night sky where a ship arrives, crosses and leaves. `Terminator1` is liquid metal: chrome drops that melt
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
- **Windows or Linux.** Signal has no platform-specific code: it reads the sessions and models Rune already has,
  the system clock and Rune's own server, so the same folder runs on both. The updater script and the
  agent prompt below are Windows (PowerShell); on Linux, replace the folder by hand.

**Install**

1. Copy the `signal` folder into your Rune plugins folder, **or** start Rune with `--plugin-dir` pointing at the
   folder that contains `signal`. Never both.
   - Windows: `%APPDATA%\rune-opencode\plugins\signal`.
   - Linux: `~/.local/share/rune-opencode/plugins/signal`.
2. Restart Rune.
3. Open **Settings › Extensions › Plugins** and enable **Signal**.
4. Open **Settings › Signal** to set the name, the centre number, the widgets and the background.

## Install with an agent

Copy this prompt into OpenCode (or any agent with shell access) on the Windows machine. GitHub adds a copy
button to the block.

```text
Install the Signal plugin for OpenCode Rune on this Windows machine.

Source: https://github.com/anak1n-twelf/rune-signal (latest release)
Target: %APPDATA%\rune-opencode\plugins\signal

1. Read the latest release with the GitHub API. Pick the asset named signal-*.zip and download it to a temp folder.
2. Check that the zip contains signal/plugin.toml and signal/init.js, and read the version from
   plugin.toml.
3. If the target exists and is a junction or reparse point, stop and tell me: that is a development checkout and I
   should update it with git pull instead. Do not replace it.
4. If the target exists as a normal folder, copy it to %APPDATA%\rune-opencode\plugin-backups\signal-<timestamp>
   first.
5. Replace the target with the signal/ folder from the zip.
6. Do not touch %USERPROFILE%\.config\opencode. Do not start, restart or reconfigure Rune.
7. Report the installed version and tell me to reload: Settings > Extensions > Plugins > Signal > Reload (or restart
   Rune).

If anything fails, stop and show me the error. Do not delete anything outside the target and the backup folder.
```

The agent needs PowerShell and network access; no admin rights. It does not touch your sessions. On Linux,
download the same `signal-*.zip` and put its `signal/` folder in `~/.local/share/rune-opencode/plugins/signal` (or the `--plugin-dir` one).

## Updating

Rune updates **the app**, not its plugins. A plugin is a folder the host reads at startup, so a new Signal
release means replacing that folder:

1. Check the latest [release](https://github.com/anak1n-twelf/rune-signal/releases).
2. Replace the `signal` folder with the `signal` folder from the new `signal-<version>.zip`.
3. Reload: **Settings › Extensions › Plugins › Signal › Reload**, or restart Rune.

Signal keeps its settings in Rune's plugin store and its sampled five-hour Go history in `hourly.json` inside its own
plugin data folder, so the folder ships no state file; keeping a copy of the old folder is still a good idea.

Or run the updater from a checkout:

```powershell
powershell -ExecutionPolicy Bypass -File dev/update.ps1 -Check
powershell -ExecutionPolicy Bypass -File dev/update.ps1
```

It downloads the latest release asset, backs up the installed folder, replaces `plugins\signal` and prints the
reload step.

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
- **Windows and Linux.** One folder, no platform code. Only `dev/update.ps1` and `dev/check.ps1` need PowerShell;
  the checks in `tests/` run anywhere with Node.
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
| `locales/` | English and Spanish strings; add every new key to both files |
| `tests/` | Offline checks: the pure modules (`node tests/prefs.js`) and the whole plugin on a small stand-in for Rune (`node tests/overhaul.js`) |
| `docs/images/` | The screenshots in this README |

The plugin has no build step. Edit the JavaScript, reload the plugin in **Settings › Extensions › Plugins**, and look at the app. For a change
that touches loading, run the isolated checker from the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File dev/check.ps1
```

Without launching Rune, `node tests/prefs.js` checks the byte-length helpers, the preference defaults and clamps,
that both locales carry the same keys, the manifest contract, the route visibility gate, the hourly history parser
and the native slider rows; `node tests/overhaul.js` runs the whole plugin on a clock moved by hand and checks what it
draws, asks and stores. CI also runs `node --check` over every module. There are no automated UI
tests: load the plugin and look at the screens. Keep changes small and add every
user-facing string to both locales.

## Contributing

Issues and pull requests are welcome. See
[CONTRIBUTING.md](https://github.com/anak1n-twelf/rune-signal/blob/main/CONTRIBUTING.md).

## License

MIT. See [`LICENSE`](LICENSE). Security reports:
[SECURITY.md](https://github.com/anak1n-twelf/rune-signal/blob/main/SECURITY.md).
