# Decisions: Health redesign (first page in the new look)

Choices made while running the brief straight through, for review. Each says what was chosen, why, and the other
options. Nothing here holds health data: where a decision touched the owner's notes, only counts are given here and
the details stay in a local file outside the repo.

## Step 1: tokens and fonts

**Where the shared look lives: `shared/ui/`.**
`tokens.css` (colours for both themes, type, spacing, radius, lines), `fonts.css` and `fonts/`. Later steps add the
components there. *Why:* `shared/` already holds what several pages use (areas, nav, body regions). *Other options:*
a new top-level `ui/` folder; inside `health/` and moved later (rejected: the point is that other pillars adopt it).

**Scope: a `ppui` class, not `:root`.**
Tokens apply only inside an element with `class="ppui"`; dark mode is `data-theme="dark"` on that element.
*Why:* the brief says only Health uses the new look for now, and the sidebar and other pages must not change. Health
lives in a shadow root, so it imports the file there. *Other options:* `:root` tokens with new names (they would
reach every page and could clash); a CSS `@layer` (no isolation benefit inside a shadow root).

**Fonts are declared in the document head, families renamed "PP …".**
Font faces inside a shadow root are not applied by browsers, so `fonts.css` is added to the document head once, by
the Health page when it mounts. The names "PP Departure Mono", "PP Plex Mono", "PP Plex Sans" cannot clash with a font
the planner already uses. *Other options:* a `<link>` in index.html (loads on every page even when unused).

**Font files: official packages, Latin subsets.**
IBM Plex Mono 2.5.0 and IBM Plex Sans 2.0.0 from IBM's npm packages (`@ibm/plex-mono`, `@ibm/plex-sans`, the
`split/…-Latin1` files), weights 400, 500 and 600; Departure Mono 1.500 from Helena Zhang's repository. All SIL
OFL 1.1, licence files next to the fonts. Seven files, about 140 KB. *Why:* the Latin subsets are a third of the
full files (17–23 KB instead of 50–70 KB) and cover English and German text; anything else falls back to the
system font. *Other options:* the complete files (≈ 420 KB); Google Fonts (not offline, and a third-party request).

**Colours.**
Light: paper `#F1EEE7`, cards `#F7F5F0`, inputs `#E7E3DA`, ink `#1B1B19`, muted `#58564F`. Dark: ink ground
`#1B1B19`, cards `#242421`, inputs `#131311`, paper text `#EEEAE1`, muted `#ABA79B`. Health green stays the
planner's own Health colour (`#00793D` light, `#5CCB89` dark), so the sidebar and the page agree. Status colours were
re-tuned to pass 4.5:1 on both grounds: pain `#B23A26` / `#EE7A63`, watch `#875C00` / `#E6B54E`, medical
`#3F4FB3` / `#93A0F0`, cleared `#69665D` / `#9C988D` (all ratios are listed in `tokens.css`).
*Other options:* a brighter green (fails 4.5:1 for text on paper); keeping the old Health palette (it is the
generic look the review rejected).

**Lines and depth.** 1 px lines at 18 % ink; dotted 1 px rules between sections; "raised" is a 1 px under-line plus
a 5 px soft shadow, "pressed in" is an inset shadow. *Why:* the brief asks for slightly raised cards and pressed-in
inputs without glass or blur; a small solid shadow reads as paper, not glass.
