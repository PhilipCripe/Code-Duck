# Web page design and front-end building

## Process
1. Find out who the page is for and the one thing it must make them do (sign up, compare, buy, read).
2. Reuse the project's existing look: colours, fonts, spacing, components. Read 2-3 existing pages before writing a new one.
3. Build mobile-first, then widen. Check at 390x844 (phone), 768x1024 (tablet), 1280x800 (laptop) with the screenshot tool, and ask the vision model concrete questions ("Is any text cut off or overlapping?", "Is the main button visible without scrolling?").
4. Fix, re-screenshot, repeat. Save the final checks as screen tests so later changes are caught.

## Layout rules that look professional
- One clear visual hierarchy: a single H1, then H2 sections; body text 16-18 px, line-height 1.5-1.7, max line length about 65-75 characters (`max-w-prose` / `max-width: 65ch`).
- Spacing scale (4/8 px based: 4, 8, 12, 16, 24, 32, 48, 64, 96). Consistent gaps beat clever ones. More space between groups than inside them.
- Grid: CSS Grid for page sections (`grid-template-columns: repeat(auto-fit, minmax(280px, 1fr))`), Flexbox for rows of items.
- Containers: `max-width: 1200px; margin-inline: auto; padding-inline: 16px` (24-32 px on desktop).
- Colour: one brand colour for actions, neutrals for everything else, one colour each for success/warning/error. Text contrast at least 4.5:1 (3:1 for large text). Don't rely on colour alone.
- Buttons: at least 44x44 px touch targets; primary vs secondary styles; visible focus ring (`:focus-visible`).
- Images: set width/height (or aspect-ratio) to avoid layout shift; `loading="lazy"` below the fold; `alt` text that says what matters.
- Forms: labels above fields, helpful errors next to the field, the right input types (`email`, `tel`, `inputmode="numeric"`), autocomplete attributes.
- Dark mode: define colours as CSS variables and switch them in `@media (prefers-color-scheme: dark)`.

## Accessibility checklist
- Semantic elements: `header`, `nav`, `main`, `section`, `footer`, `button` (not clickable divs), `a` for navigation.
- Every interactive element reachable and usable by keyboard (Tab, Enter, Space, Escape closes dialogs).
- `aria-label` only when there is no visible text. `lang` on `<html>`.
- Respect `prefers-reduced-motion` for animations.

## Tailwind CSS 4
- Configured with `@import "tailwindcss";` in the CSS and `@tailwindcss/postcss`; theme tokens via `@theme { --color-brand: #f5b400; }` instead of tailwind.config.js.
- Utilities: `flex gap-4`, `grid grid-cols-1 md:grid-cols-3`, `px-4 md:px-8`, `text-balance`, `max-w-screen-xl mx-auto`.
- Responsive prefixes are min-width (`md:` = 768 px and up): write the phone layout first.

## Plain static sites (no framework)
- `index.html` + `styles.css` + small `app.js`. Serve locally with `python -m http.server 8000 --bind 127.0.0.1` (background tool) and screenshot `http://127.0.0.1:8000/`.
- Good base CSS: `*,*::before,*::after{box-sizing:border-box} body{margin:0;font:16px/1.6 system-ui,sans-serif} img{max-width:100%;height:auto}`.

## Performance and SEO basics
- `<title>` and `<meta name="description">` per page; Open Graph tags for sharing; one canonical URL.
- Keep JavaScript small; prefer server rendering (Next.js Server Components).
- Fonts: at most 2 families, `font-display: swap`, or system fonts.
- Check Core Web Vitals with Lighthouse in Chrome DevTools (owner can run it) or `npx.cmd lighthouse <url> --view` (asks to install).
