---
description: Use theme tokens for colors, fonts and text sizes; how to add a preset, a token or a settings screen
alwaysApply: true
---

# Theming

Seven presets and any number of custom themes, each with a light and a dark palette, recolor the whole app at run time. A component that names its own color or size is broken in most of them.

## In components

- Colors come from token classes: `bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary text-primary-foreground`. No hex, `rgba()`, or `white`/`black` surfaces. Exceptions: engine logos, the system's window controls, and white text on a filled status button.
- Status uses the `amber`, `emerald`, `rose`, `sky` and `purple` classes. Write the shade that reads on a dark background (`text-amber-400`, `bg-amber-500/10`); `index.css` swaps those shades in light mode, so no `dark:` twin is needed.
- Text sizes are Tailwind steps or rem (`text-xs`, `text-[0.625rem]`), never pixels. `textSizes.test.ts` fails on `text-[11px]`.
- Fonts have three roles. `font-label` is for interface labels and metadata, `font-mono` is for code, SQL and names or values that come from a database, and plain text inherits `font-sans`. Never name a family.
- `text-data` is for grid cells and other data that follows the code size. `text-data-sm` and `text-data-xs` are 11 and 10 at the default 12; never write a size in em, which rounds. Lengths in a grid row are relative to that size or in pixels, not rem, because the row height comes from it.
- Text on `bg-primary` is `text-primary-foreground`. Syntax colors are only readable on the editor background.
- Large interface sizes need room: toolbars wrap (`flex-wrap`), and a menu under a trigger uses `components/ui/AnchoredMenu` so its pane does not clip it. Check at interface size 16 and code size 20 in a 960×640 window.
- Never branch on a theme id. If one theme looks wrong, fix the token or the class for all of them.

## Adding a preset

Add it to `PRESETS` in `lib/appearance/presets.ts`: six key colors for each mode, then fonts. Add an override only where the derived value is wrong. `presets.test.ts` holds the list of themes and the contrast limits. Bizzi is also written in `index.css`, for the first paint; change both.

## Adding a token

1. Add it to `TOKENS` and derive it from the key colors in `lib/appearance/theme.ts`.
2. Give it a value in `:root` and `.dark` in `index.css`, and map it under `@theme inline` if it needs a class.
3. `presets.test.ts` checks that `index.css` and the Bizzi preset match.

A value that changes with the mode but not with the theme, such as `--shadow-sheet`, lives only in `index.css`. `--search-match` does too, except that `searchMatchVars` replaces it in dark themes where syntax colors would not be readable on it.

## Adding a settings screen

1. Add the id and group to `SETTINGS_SECTIONS` in `lib/settings/sections.ts`.
2. Add the section component in `components/Settings/` and build its rows with `SettingsRow`. Render it in `renderSettingsSection` in `App.tsx`, and give it an icon in `ICONS` in `SettingsPage.tsx`; both are type errors until you do.
3. Add its copy to `settings.sections` in all three locales.
4. A command that opens it goes through `openSettingsAt` in `App.tsx` and follows [menu-and-shortcuts](menu-and-shortcuts.md).

Preferences go through the store in `lib/appearance/appearance.ts`, which saves them and applies them before the first paint. Do not read or write its `localStorage` keys anywhere else, except `public/theme-boot.js`.
