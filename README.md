<div align="center">

# Signal

**A minimal Home for OpenCode Rune: your activity, rhythm and usage at a glance, and a living dot-matrix field under the New session composer.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/anak1n-twelf/rune-signal?label=release)](https://github.com/anak1n-twelf/rune-signal/releases/latest)
[![OpenCode Rune](https://img.shields.io/badge/OpenCode%20Rune-1.22%2B-6f42c1)](https://github.com/anomalyco/opencode-rune)
[![Platform](https://img.shields.io/badge/platform-Windows%2FLinux-2ea44f)](signal/README.md#compatibility)

[Feature tour](#feature-tour) · [Install](#install) · [Install with an agent](#install-with-an-agent) · [Updating](#updating) · [Repository](#repository-layout) · [Docs](#project-docs) · [Español](signal/README.es.md)

</div>
<img width="1977" height="1373" alt="image" src="https://github.com/user-attachments/assets/4031c083-3fe8-42dd-9db5-fcfd9e33d063" />

![Signal](signal/docs/images/hero.jpg)

Signal is a quiet layer over the two screens you open most. It reads the sessions and models the app already
has and draws them in the app's own type and colour tokens: a block above the session list on Home, and a
living field under the composer of a new session. It is a layer, not a second home — two screen slots, no
extra tab, no dashboard.

- **Two slots.** `home.main` and `new-session.composer.after`; the rest of the shell is untouched.
- **No new stored data.** Counts and costs come from the sessions and models the app already has, and the Go limits from the OpenCode server your tab works with.
- **No servers of ours.** Signal asks only the OpenCode server your tab works with. Preferences live in Rune's plugin store; nothing is sent anywhere else.
- **Official APIs only.** Sessions, Models, Servers, Server (`GET` only), `Images.CreateSurface` the plugin Store, `App.Route` and its data files (contract `1.22`).

## Feature tour

### A Home at a glance

![The Home block](signal/docs/images/home.png)

One block above the session list: an ink square, the greeting (or `SIGNAL`), the live session count on the
right, and the date and time. Under it, the hero shows one faded number — today's tokens, today's sessions or
today's spend — with the others as short facts next to the streak, 14 days of hairline bars with today solid,
and the session square that glows while sessions think. The last session closes the block with how long ago it
ran.

### A living field on New session

![New session](signal/docs/images/new-session.png)

Under the composer, the same hero with its own centre, its own widgets and its own background. The field is a
plugin surface redrawn every animation tick: `aurora` mist, `swarm` dots on a curl flow, `contours`,
`halftone`, `dither`, `ripple`, `constellation`, `rain`, `lattice`, `scan`, `orbits`, `trails`, `synapse`,
`plexus`, `globe`, or `None`. It moves faster and brighter while sessions think, and freezes when the system
asks for reduced motion.

The block hangs below the composer without taking room in the screen's layout, so it never pushes the
composer down: on a short window its bottom is cut, never the composer. Its rows do not wrap, and a narrow
window puts the number on top with the cards in two columns. **Rows › First row only** keeps a single row.

### Twenty-two widgets, six slots

![Widgets](signal/docs/images/widgets.png)

Home has six slots and New session four. The picker offers twenty-two widgets — models, week, active days, spend,
activity grid, hour rhythm, tokens, streak, clock, recent sessions, context window, live pulse, session
states, weekday, projects, today's timeline, month calendar, pace, model bars, spend bars, Go limits and the 5-hour history — and `None` leaves a slot empty. Every card shares one anatomy and one width, so a mixed grid reads as
one calm surface.

### Themes over one layout

![Themes](signal/docs/images/themes.png)

`None` adds no colour: the monochrome e-ink look. `Aurora` puts a drifting colour wash under the living field and glass in
the cards the page shows through. `Lava lamp` keeps the glass and swaps the wash for warm wax blobs that rise,
sink and melt together. `Blood` moves the same way, as a thick dark red liquid with a wet shine. `Hyperjump` is
the jump to light speed, calm: the lines stand still and a slow glint runs out along each. `Starfield`
is a living night sky where a ship arrives, crosses and leaves. Type, sizes and
placement are the same in all of them, and the living field is a setting of its own, so switching themes never moves
a widget.

The ship is a Star Destroyer from Star Wars, © Lucasfilm Ltd. It is fan art here, not covered by this plugin's MIT
license, and Signal is not affiliated with Lucasfilm or Disney.

**Full page** (Settings › Signal) decides how far a theme reaches: on, it fills the whole page behind text and cards;
off, it stays around Signal's widgets, with soft edges, as in the picture above. Signal does this on its own, in dark
themes. If [Minimal Pond](https://github.com/anak1n-twelf/rune-minimal-pond)
(our wallpaper plugin) is on too, the two agree and Pond paints the theme
together with the photo; neither needs the other.

### Settings › Signal, with a live preview

![Settings › Signal](signal/docs/images/settings.png)

The page is native Settings. The preview is a miniature map of the real screen — three columns on Home, four
on New session, the flank beside the number there — and it follows the theme, Depth, Separators and the
background as you change them. **Home** and **New session** are two tabs over the preview:
only the chosen screen's rows show.

## Install

1. Copy `signal/` into your Rune plugins folder:
   - Windows: `%APPDATA%\rune-opencode\plugins\signal`.
   - Linux: `~/.local/share/rune-opencode/plugins/signal`.
   - Or start Rune with `--plugin-dir` pointing at the folder that contains `signal` (any OS). Never both.
2. Restart Rune. Requirements: **Windows or Linux**, **OpenCode Rune 1.22+** (contract `1.22`).
3. Open **Settings › Extensions › Plugins** and enable **Signal**, then open **Settings › Signal** to set it
   up: the name, the centre number, the widgets, the background and the theme.

Read the full guide in [`signal/README.md`](signal/README.md), including the widget list, compatibility and
privacy.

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

Rune updates the app, not its plugins: a plugin is a folder the host reads at startup. A new Signal release
means replacing that folder and reloading — **Settings › Extensions › Plugins › Signal › Reload**, or a restart.
Signal keeps its settings in Rune's plugin store, so the folder ships no state file; keeping a copy of the old
folder is still a good idea.

Or run the updater from a checkout:

```powershell
powershell -ExecutionPolicy Bypass -File dev/update.ps1 -Check
powershell -ExecutionPolicy Bypass -File dev/update.ps1
```

It downloads the latest release, backs up the installed folder, replaces `plugins\signal` and prints the
reload step.

## Repository layout

| Path | What it is |
| --- | --- |
| `signal/` | The plugin: `plugin.toml`, JS modules, locales, screenshots, README (EN/ES), CHANGELOG |
| `signal/init.js` | Window half: preferences, the animation driver, the Home and New session slots, the settings page and the two commands |
| `signal/signal.js` | The Home block and the New session screen: scan, hero, centre number, living backgrounds |
| `signal/settings.js` | Native Settings › Signal page and its live preview |
| `signal/widgets.js` | The twenty-two widget blocks |
| `signal/center.js` | The choices for the big number |
| `signal/light.js` | How the themes are drawn across the whole page (WGSL), handed to Minimal Pond |
| `signal/art.js` | The ship of `Starfield` |
| `signal/page.js` | Signal's own window shader: the theme behind the page, with no other plugin |
| `signal/backdrop.js` | The link with Minimal Pond: what Signal hands over while a wallpaper is on |
| `signal/prefs.js` | Defaults, validation, and the colour and motion lists |
| `signal/utf8.js` | JavaScript only: byte lengths and cuts for the name and headline budgets |
| `signal/locales/` | English and Spanish strings; every key goes in both files |
| `signal/docs/images/` | The screenshots used in this README |
| `signal/tests/prefs.js` | Offline checks for the UTF-8 helpers, preferences and locale parity |
| `signal/CHANGELOG.md` | Every release, from 0.1.0 to 0.10.0 |
| `plugin.schema.json` | Schema for `plugin.toml` (editor hint) |
| `dev/check.ps1` · `dev/check.sh` | Load the plugin in an isolated Rune instance; dependency-free POSIX checks |
| `dev/update.ps1` | Downloads the latest release, backs up and replaces the installed plugin |

## Project docs

- [Privacy](signal/PRIVACY.md) — where the settings live and what Signal reads.
- [Security](SECURITY.md) — how to report a vulnerability.
- [Contributing](CONTRIBUTING.md) — locales, JS-only checks and the test plan.
- [Code of conduct](CODE_OF_CONDUCT.md).
- [Changelog](signal/CHANGELOG.md) — 0.10.0, the Terminator1 theme and the theme hiding behind open pickers; 0.9.0, the same screens with far less work behind them and several fixes; 0.8.0, themes across the whole page with Signal alone; 0.7.0, the Starfield ship without Minimal Pond; 0.6.0, the Blood, Hyperjump and Starfield themes, settings in tabs and six more big numbers; 0.5.1, the animation loop no longer sleeps on its own screens and a cheaper render (0.5.0 moved to contract 1.22)
  and offline tests; 0.4.0, New session never pushes the composer down, the Rows setting and the Lava lamp theme;
  0.3.1, the 5-hour history widget; 0.3.0, the Go limits widgets; 0.2.1, the perf pass on the living field;
  0.2.0, the settings preview and the themes; 0.1.0, the first release.

## Development

The plugin has no build step. Edit the JavaScript, reload the plugin in **Settings › Extensions › Plugins**, and
look at the app. For a change that touches loading, run the isolated checker:

```powershell
powershell -ExecutionPolicy Bypass -File dev/check.ps1
```

On any POSIX shell, `sh dev/check.sh` checks the manifest, every `.js` module and the locale keys without
launching Rune; `node signal/tests/prefs.js` runs the offline unit checks. There are no automated UI tests: load
the plugin and look at the screens. Keep changes small and add every user-facing string to both locales.

## License

MIT. See [`LICENSE`](LICENSE).
