# Changelog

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
