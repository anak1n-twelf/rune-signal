# Signal for OpenCode Rune

**A minimal Home.** Signal adds a quiet block above the session list with your activity, rhythm and usage at a glance, and a living dot-matrix field under the composer of a new session.

## What it does

- **Home block.** Recent activity and the rhythm of your sessions, drawn in the app's own type and colour tokens, above the session list.
- **Usage at a glance.** What the model and the session cost, without opening a report.
- **A living field.** A dot-matrix animation under the New session composer that reacts to the pointer and settles when you type.
- **Nothing else.** Two slots, no extra tabs, no dashboard: it is meant to be part of the shell.

## Install

1. Copy this folder into the Rune plugins folder:
   - Windows: `%APPDATA%\rune-opencode\plugins\signal`
2. Open **Settings › Extensions › Plugins** and enable **Signal**.
3. Reload the app if the Home block does not appear.

Requires OpenCode Rune 1.13 or later; it uses official APIs only (contract 1.15). The plugin ships the `.js` modules that Rune dev-1391 and later load, next to the `.luau` tree that older builds load.

## Privacy

Everything stays on this machine. Signal reads the sessions and models the app already has and stores its own preferences in Rune's plugin store; it sends nothing anywhere.

## License

MIT. See [LICENSE](LICENSE).
