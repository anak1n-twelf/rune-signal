# Contributing

Signal is licensed under the MIT License in `LICENSE`. By submitting a contribution you agree that it may be
distributed under that license, and that you have the rights needed to submit it.

## Changes

- Keep the diff small.
- Plugins are JS only (`init.js`, Psychoscript runtime); there is no `.luau` tree.
- Add every user-facing string to `signal/locales/en.json`, `signal/locales/es.json` and `signal/locales/zh.json`,
  with the same keys in every file.
- There is no automated UI test. Load the plugin and look at the screen you changed.
- Before a pull request, run `sh dev/check.sh` from the repository root. It needs nothing but `node`: it validates
  `signal/plugin.toml` (id, semantic version, contract), runs `node --check` on every `.js` module, verifies that each
  module parses, and checks that `en.json`, `es.json` and `zh.json` carry the same keys. Pass a plugin folder as
  the first argument to check a different checkout, e.g. `sh dev/check.sh path/to/signal`. On Windows, `dev/check.ps1`
  still loads the plugin in an isolated Rune instance, and `dev/update.ps1` installs or updates a zip copy from the releases.
- Do not commit credentials, session ids, real session data, or personal absolute paths.
- Do not edit `signal/LICENSE`.

## Reports

Use the issue templates for bugs and features. Report vulnerabilities through GitHub Security Advisories, as described
in `SECURITY.md`.
