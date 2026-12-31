<div align="center">

# Signal

**A minimal Home for OpenCode Rune: your activity, rhythm and usage at a glance, and a living dot-matrix field under the New session composer.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/anak1n-twelf/rune-signal?label=release)](https://github.com/anak1n-twelf/rune-signal/releases/latest)
[![OpenCode Rune](https://img.shields.io/badge/OpenCode%20Rune-1.22%2B-6f42c1)](https://github.com/anomalyco/opencode-rune)
[![Platform](https://img.shields.io/badge/platform-Windows%2FLinux%2FmacOS-2ea44f)](signal/README.md#compatibility)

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

```sh
opencode plugin add github:anak1n-twelf/rune-signal#main
```

Requires **OpenCode Rune 1.22 or newer** (contract `1.22`) on **Windows, Linux or macOS**. With `#main`, OpenCode Desktop
checks for updates at startup and every 24 hours, installs a newer commit and reloads the plugin. On first start,
confirm Signal when OpenCode Desktop asks for its capabilities. Then open **Settings › Extensions › Plugins**,
enable **Signal** if it is off, and set it up in **Settings › Signal**: the name, the centre number, the widgets,
the background and the theme.

Signal is GUI-only: the package has no server part, no `@opencode/plugin` dependency and no skills to copy by hand.
It includes the plugin modules, every locale (English, Spanish and Simplified Chinese) and every image under `signal/`, and needs only the network to install.

**Coming from a zip or a manual copy?** Remove `%APPDATA%\rune-opencode\plugins\signal` (Linux:
`~/.local/share/rune-opencode/plugins/signal`, macOS: `~/Library/Application Support/rune-opencode/plugins/signal`) before installing the package, and remove any `--plugin-dir` pointing
at Signal. Signal is GUI-only, so a leftover local copy does not error: the app loads that copy instead, and the
package and its updates are not used until the copy is removed. To remove the package, run
`opencode plugin remove github:anak1n-twelf/rune-signal#main`.

**Manual install (zip).** Download `signal-*.zip` from the [latest release](https://github.com/anak1n-twelf/rune-signal/releases/latest)
and extract it into `%APPDATA%\rune-opencode\plugins` (Linux: `~/.local/share/rune-opencode/plugins`, macOS:
`~/Library/Application Support/rune-opencode/plugins`), so the
manifest ends up at `plugins/signal/plugin.toml`. Or start Rune with `--plugin-dir` pointing at a folder that
contains `signal`; never both. Restart Rune and enable Signal in **Settings › Extensions › Plugins**. `dev/update.ps1`
is only for zip installs: it refuses to run while Signal is configured as a package.

Read the full guide in [`signal/README.md`](signal/README.md), including the widget list, compatibility and
privacy.

## Install with an agent

Copy this prompt into OpenCode (or any agent with shell access) on the machine where OpenCode Rune runs. GitHub
adds a copy button to the block.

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
[changelog](signal/CHANGELOG.md) for what changed.

Zip installs are the manual alternative: extract the new `signal-*.zip` over `plugins/signal` and reload, or from a
checkout run `powershell -ExecutionPolicy Bypass -File dev/update.ps1` (with `-Check` to only compare versions).
`dev/update.ps1` is for zip installs only: it refuses to run while Signal is configured as a package, so it cannot
add a second copy.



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
| `signal/locales/` | English, Spanish and Simplified Chinese strings; every key goes in every file |
| `signal/docs/images/` | The screenshots used in this README |
| `signal/tests/prefs.js` | Offline checks for the UTF-8 helpers, preferences and locale parity |
| `signal/CHANGELOG.md` | Every release, from 0.1.0 to 0.11.0 |
| `plugin.schema.json` | Schema for `plugin.toml` (editor hint) |
| `dev/check.ps1` · `dev/check.sh` | Load the plugin in an isolated Rune instance; dependency-free POSIX checks |
| `dev/update.ps1` | Zip installs only: downloads the latest release, backs up and replaces the installed plugin |

## Project docs

- [Privacy](signal/PRIVACY.md) — where the settings live and what Signal reads.
- [Security](SECURITY.md) — how to report a vulnerability.
- [Contributing](CONTRIBUTING.md) — locales, JS-only checks and the test plan.
- [Code of conduct](CODE_OF_CONDUCT.md).
- [Changelog](signal/CHANGELOG.md) — 0.11.0, Simplified Chinese, the raised card shadow and a shorter break for the Starfield ship; 0.10.3, clearer empty messages and a lighter Home; 0.10.2, macOS support; 0.10.1, its settings page recognised again on current OpenCode versions; 0.10.0, the Terminator1 theme and the theme hiding behind open pickers; 0.9.0, the same screens with far less work behind them and several fixes; 0.8.0, themes across the whole page with Signal alone; 0.7.0, the Starfield ship without Minimal Pond; 0.6.0, the Blood, Hyperjump and Starfield themes, settings in tabs and six more big numbers; 0.5.1, the animation loop no longer sleeps on its own screens and a cheaper render (0.5.0 moved to contract 1.22)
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
the plugin and look at the screens. Keep changes small and add every user-facing string to every locale.

## License

MIT. See [`LICENSE`](LICENSE).
