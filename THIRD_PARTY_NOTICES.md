# Third-party adaptations

## Terminal text input

`src/ui/TextInput.tsx` adapts the controlled input, cursor editing, masked rendering, and keyboard-handling structure from `ink-text-input` version 6.0.0 by Vadym Demedes.

- Upstream: https://github.com/vadimdemedes/ink-text-input
- Reviewed release: https://www.npmjs.com/package/ink-text-input/v/6.0.0
- Source: `build/index.js` from that published release
- License: MIT; the original notice is retained in `licenses/ink-text-input-MIT.txt` and included in the npm package.
- Local changes: terminal-width viewport, grapheme-aware cursor/deletion, explicit control shortcuts, multiline paste preservation, escape-sequence sanitization, and TypeScript props. No upstream code comments are included in the adapted source.

The renderer uses the published Ink package directly; terminal character measurement uses the published `string-width` package. Their licenses remain distributed with their npm packages.
