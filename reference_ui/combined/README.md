# Combined (Honter components + Superlist header, button and fonts)

**Original website:** https://honter.io/pro and https://www.superlist.com/
**Captured:** 2026-11-29 with Playwright (Chrome, 1440px and 390px)
**Stack:** plain HTML, CSS and vanilla JavaScript. Not React, no build step, no external requests.

Generated from the two clones above: Honter markup and styles, with Superlist header, pill button and typography layered on top.

## Run it

```
cd /home/pratik/d/projects/AUI_claude/minimal_rich_ui
python3 -m http.server 8000
# open http://localhost:8000/combined/
```

Use a server rather than opening the file directly, so fonts and videos load reliably.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page markup. |
| `honter.css` | Copy of the Honter styles. Load first. |
| `theme.css` | Fonts, token overrides, Superlist header and `.sl-btn`. Load second. |
| `honter.js` | Honter behaviour. |
| `header.js` | Superlist header behaviour. |
| `assets/` | Fonts, images, icons. |

## Components

| Component | Selector | Script | Notes |
|---|---|---|---|
| Header | `.header` | header.js | Superlist header with Honter logo |
| Pill button | `.sl-btn`, `.sl-btn-sm` | none | Use for primary actions |
| Secondary button | `.btn.btn-secondary / .btn-inverse` | honter.js | Pill shape to match |
| Everything else | see `../honter-clone/README.md` | honter.js | Same class names |

Page sections in order: HEADER (Superlist), HERO, HOW IT WORKS, FEATURES, FAQ, CTA, FOOTER.

- **Fonts:** Haffer XH (commercial), Inter (open source)
- **Tokens:** Same names as Honter; overridden at the top of `theme.css`
- **Breakpoints:** 1199.98px, 809.98px

## Instructions for an AI agent using this folder

When someone points you at this folder as a reference:

1. **Read this README first**, then read only the part you need. Find the component in the table, search for its selector in `index.html`, `styles.css` and `script.js`. The snapshot pages are large, so do not load whole files.
2. **Copy one component at a time:** its HTML block, the CSS rules for its classes, the CSS variables and `@font-face` rules they use, its script block, and the files it references under `assets/`.
3. **Keep the values exact.** Sizes, spacing, line-height, letter-spacing, radii, shadows and easings were measured from the live site. Do not round or restyle them unless asked.
4. **Keep the behaviour:** hover states, scroll effects, breakpoints, keyboard support and `prefers-reduced-motion` handling.
5. **Replace the content.** Swap logos, brand names, copy, photos and videos for the target project's own.
6. **Check the font licence** (see Fonts above) before shipping. If it is not licensed, use a similar open font and re-check line wrapping.
7. **Verify** by comparing your result with this page at 1440px, 1000px and 390px.

### Porting to React

- Make each row of the Components table one component. Rename `class` to `className`, `for` to `htmlFor`, and turn inline `style` strings into objects.
- Move the matching script block into `useEffect`, use refs instead of `document.querySelector`, and return a cleanup that clears timers, observers and listeners.
- Move repeated content (cards, FAQs, links, `window.*` data) into arrays and `.map()` over them.
- Keep `styles.css` as a global stylesheet, or convert each component to a CSS module.

## Known differences from the original

- This page is a mix; no single original exists to match.

## Ownership

The design, logos, copy, images and videos belong to the original site's owner. Use this as a private reference and replace those assets, and any unlicensed font, before publishing.
