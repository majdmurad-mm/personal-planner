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

## Step 2: shared components and icons

**Files.** `shared/ui/components.css` (every class starts with `pp-` and only works inside `.ppui`) and
`shared/ui/ppui.js` (`window.PPUI`: the icon set and small HTML builders). A preview of every piece in both themes is
in `_Memory/ppui_preview.html` (local, not committed). *Why:* plain CSS classes and string builders fit how every page
in the planner is written (shadow roots, template strings), so another pillar can adopt them without a framework.

**Components built:** button (outline, slight raise, green glow on hover, pushed in when pressed; `br` adds the
bracket label "[ Front ]"), bracket tab, chip, pressed-in input, card with corner crop marks, stat tile, door card
(numbered title strip, framed icon, one live line, solid green on hover and focus), section rule with a dotted line,
label with a dotted leader, legend line, status shapes, icons.

**Brackets are drawn by CSS** (`::before` / `::after`), not typed into labels. *Why:* screen readers and the
connector's tests read "Front", not "[ Front ]". *Other option:* literal brackets in the text.

**Crop marks are four small elements** (`PPUI.crop()`), not a background image. *Why:* they take the text colour, so
they turn paper-coloured on a green hovered card; a gradient trick would break the "no gradients" rule.

**The load ramp in legends is five solid steps,** not a gradient, for the same rule.

**Status shapes:** pain = filled dot, watch or recovering = ring, medical = square, cleared = short dash (the brief
named the first three; the dash for cleared was added so cleared notes also have a shape).

**Icons, drawn here** (1.5 px lines that stay 1.5 px at any size): Training = a lever diagram (beam on a fulcrum,
a load, an effort arrow); Rest = moon phases as nested arcs; Food = a divided plate in three uneven parts (an even
three-way split looked like a car badge); Medical = a cross made of two pairs of crossing lines; Measurements = a
dial; Body = a figure of a circle and lines; plus small UI icons (refresh, search, plus, minus, caret, back, close,
layers, pin). *Other options:* the stacked-rings drawing for Training (kept the lever: it reads as "force").

**Text sizes:** body text 14 px (door-card summary 13.5 px mono, which is visually larger than 14 px sans);
labels 12 px; nothing smaller anywhere in the components.

## Step 3: the Body page layout

**One screen, sized from the window.** The Health page measures the height left under the planner's own top bar and
lays out header, stat strip and the main area inside it; the main area takes the rest. Below 700 px of height the
type, tiles and cards tighten; below 600 px the status line (sick or normal, Garmin, last workout) is hidden, since
the same facts are on the stat tiles and door cards. *Other options:* fixed pixel sizes per breakpoint (breaks at
in-between heights); letting the right column scroll as a whole (the brief asks for no page scrolling).

**Columns 3 : 2** (`minmax(0,3fr) minmax(340px,2fr)`), which is 60 / 40 on wide windows; the side column never gets
narrower than 340 px so the cards stay readable at 1,280 px.

**Door cards on short windows.** Below 700 px of height each card puts its icon beside the summary, under the title
strip; on taller windows the icon sits large in the middle, as in the brief's sketch. *Why:* at 585 px the stacked
layout left the icon about 10 px tall. *Other option:* hiding the icons on short windows (rejected: they are the cards'
identity).

**Door-card summaries.** Training: sessions this week against the weekly target, or "Paused while you're sick" during
a sick, injured or break period (the training page shows the same). Rest: the latest sleep score with "last night" or
its date. Food: calories and protein today, or "Nothing logged yet". Medical: an open sick or injured period, else the
next planned appointment, else "Nothing open". Food and Medical load the same extra data the sub-pages use, once.

**Stat strip.** Each tile shows today's value, or the latest earlier value with its date ("51 · 2 Dec"); older than
7 days it says "old" in the watch colour. The 30-day average sits under each value; with fewer than 3 readings it
says "No 30-day average yet". The up/down arrows of the old tiles were dropped (the average next to the value says
the same, and the brief's tile has no arrow). Weight opens Measurements. Refresh is the small icon at the end.

**Notes panel.** "Body notes" under the cards: active notes with their status shape and part, "Cleared (n)" folded.
"Add a note" now explains where to click (a note in 3D needs a spot on the body); clicking a part works as before.
When a part is selected, its panel (load, notes, medical items, add note, mark) replaces the list in the same box,
which scrolls inside itself if a muscle has many recent sets.

**Canvas controls.** Search across the top left, the five view buttons top right, zoom bottom right, layer chips
bottom left, the legend line inside the bottom edge. A layer's opacity slider opens from the small arrow next to its
chip, or a long press (0.55 s) on the chip. The legend has the load ramp, a "Load colours on/off" switch (it was a
checkbox under the figure), the three status shapes, "Show the 2D figure" and the credit.

**Pins behind the body.** Each pin is drawn twice: a solid dot that the body hides when it is in front of it, and a
22 % faint dot on top. From the front, a pin on the spine shows only as a faint dot; turn the body and it becomes
solid. A faint pin cannot be clicked (a click goes to the part in front). A pin without its own point sits on its
part's surface, facing front, or back for parts behind the body's midline. *Other option:* hiding back pins
completely (rejected: a faint dot tells you a note is there).

**The 2D figure** (no WebGL, or chosen) keeps its own layer buttons above it and its legend below it, inside the same
left column, and its notes list stays on the right.

## Step 4: the 3D body

**The outer body is out of the viewer, and archived.** `PPBody3D.LAYERS` is now muscles, skeleton and organs; the
viewer opens on muscles and skeleton together. The MakeHuman scripts moved to `tools/anatomy/archive/` (with a note
on how to bring the layer back); the converted `outer.glb` stays in storage at `anatomy/v1/`, unused (files in `v1/`
are never overwritten, because of the one-year cache). `LICENSES.md` marks MakeHuman as archived.

**Notes on the outer body: none to move.** The owner's live notes and medical marks were checked (counts only): 0 were
pinned to the outer body, so no note moved and there is nothing to list. What did point at the outer body was the
region → part table from step 5: its 32 outer regions (for example "Forearm, left") sent notes to the outer body.
Migration `20261207006000_outer_to_inner` (backup first, dry run, rollback tested, applied) points each at the inner
part `shared/region_parts.js` already named for it (left forearm → Radius, left; knee → Patella; belly → Transverse
colon …). The same migration moves any note or mark still on the outer body (for example one added by an older client)
to that inner part, by its region or else the nearest one to its point. *Other option:* leaving the table and
re-mapping in the page and the connector at read time (rejected: two places to keep in step).

**Study-model finish.** Matte (roughness 0.85–0.92, no metalness). Light: muscles plaster `#E4DFD4`, skeleton
bone-white `#F3EDDF`, organs muted clay `#BFA69B`. Dark: muscles soft grey `#9C9A95`, skeleton `#D8D1C0`, organs
`#8E7D77`. The canvas ground is the card colour, so the model reads like plaster on paper.

**Muscle load ramp** from the plain muscle colour to Health green (`#00793D` light, `#5CCB89` dark): a trained
muscle starts at 15 % green and reaches full green at 16 sets in 7 days; helpers count half. Untrained muscles keep
the plain colour (before, every muscle was repainted grey-brown).

**Selection** fills the part with solid Health green and a faint glow. *Why:* the brief makes green the selection
colour; full green with a glow is stronger than any step of the load ramp, and the side panel names the part.
*Other option:* a pale "ghost" selection (the step 3 look), which disappeared against plaster.

## Step 5: sub-pages, routes and Measurements

**Routes.** `#/health` (Body), `#/health/training`, `#/health/rest`, `#/health/food`, `#/health/medical`,
`#/health/measurements`, and `#/health/<view>` for the older detail views that still exist (for example the daily
log). Opening a page from a door card, the weight tile or the breadcrumb adds a browser history entry, so Back returns
to the Body page; every redraw keeps the address in step without adding entries. A page link opened from elsewhere in
the planner (Numbers, the Command Center, Day) lands on the route. *Other option:* `#health/training` without the
slash (the brief's example used `#/health/…`, and the Day and Time pages already use `#day/…`, `#time/…`; both forms
are read).

**Old names redirect:** `workouts` → Training, `sleep` and `readiness` → Rest, `records` → Medical, `weight` and
`measure` → Measurements, `body` → the Body page. The planner's own links (`health/sleep`, `health/workouts`,
`health/dailylog`) go through the same table.

**Each sub-page** has the breadcrumb "[ Health ] / <page>" with the page's icon, the Health header, the compact stat
strip, then everything it showed before. Nothing was removed: the content is the same code, restyled through the
tokens (`health/hx.css` part 1–2). Sub-pages scroll; only the Body page must fit one screen.

**Measurements** is the chart that sat under the body, now a page of its own (weight, waist, blood pressure, resting
heart rate; 3 months to all; log a reading; table view).

**Colours kept on sub-pages:** the sleep-stage bar keeps its four stage colours (deep, REM, light, awake) and the
readiness inputs keep the watch colour for an input below its usual range. *Why:* these are categories and states in
the data, not decoration; one green could not tell the four sleep stages apart. Everything else on the sub-pages
(buttons, selected tabs, charts, muscle figures, progress bars) uses Health green only.

**Fix found while checking:** the weight tile now sorts the readings itself before taking the latest (it relied on
the database's order).

## Step 6: clean-up

**Auto / Light / Dark moved to Settings,** as a row under Appearance: "Health pages: Auto, Light or Dark", showing
the current choice; each click moves to the next (Auto → Light → Dark). It keeps the same stored preference
(`pp_health_theme` in this browser), so nothing resets. *Why a cycling row:* the Settings page is built from list rows;
a three-button switch would need a new kind of row in the shared page component for one setting. *Other option:*
dropping the Health-only choice and following the planner's own light/dark switch (Auto already does that).

**Refresh** is the small icon at the end of the stat strip (on the Body page and every sub-page).

**Footer.** The Body page footer keeps the wellness disclaimer and credits the body to Z-Anatomy only ("Body:
Z-Anatomy, after BodyParts3D, CC BY-SA 4.0"); the line "Body figure: original artwork for this planner" is gone. The
older detail views (for example the daily log) keep their credit for the small 2D muscle drawings they still use
(body-muscles by Ivan Vulović, Apache-2.0), because those drawings are still on those pages.

**Shared with other pages:** only `index.html`'s Settings model (the new row) and the router lines that recognise and
clear `#/health/…`. The sidebar and every other page look exactly as before; the new fonts are loaded into the
document head only when Health opens, and the tokens and components only work inside `.ppui`.

## Step 7: checks

All run on the test pages with invented data (so screenshots hold no real health data), plus one look at the real
page in the owner's browser.

- **No scrolling** on the Body page at 1,280 × 720, 1,440 × 900, 1,920 × 1,080 and 1,570 × 585, light and dark: the
  page height equals the window and every block sits inside it. Also checked in the real planner at 1,280 × 905
  with the sidebar open.
- **Phone** (390 × 844, light and dark): stat strip, the body at 55 % of the screen height, the cards 2 × 2, then the
  notes; nothing wider than the screen.
- **Keyboard only:** Tab reaches the door cards (focus ring shown), Enter opens the page, focus lands on the
  breadcrumb, Back returns; the 3D controls, opacity slider (Escape closes it) and canvas keys work.
- **Errors:** no console errors on any Health page, in either theme, at any size; none in the real planner either.
- **Nothing lost:** every heading, label, button and form field on Training (64), Rest (26), Food (17) and Medical
  (21) before the redesign is still on the same page after it; the five stat tiles and the four measurement types are
  all there.
- **No gradients, glass or blur** on the Body page, the five sub-pages and the daily log (every element's computed
  background, backdrop filter and filter checked).
- **Type:** titles in Departure Mono, labels in IBM Plex Mono, notes in IBM Plex Sans, all from the repo.
- **3D:** opens on muscles and skeleton; chips, opacity pop-overs (arrow and long press), search, picking, views,
  keyboard, load colours on/off, notes at a clicked point, the 2D switch; a pin behind the body is faint and cannot be
  clicked from the front, and opens from the back.
- **Stat tiles:** with no reading today a tile shows the last value with its date; a weight older than 7 days says
  "old"; in the real data no tile shows a bare "—".
- **Connector:** its tests still pass; a skin place ("a cut on my left forearm") now lands on the left radius.
- **Speed** on the owner's computer: about 8 ms per frame while turning the body.

**Not done, or done differently:**
- The older local test scripts for the 3D body (written for the previous controls) were replaced by one new check of
  the redesign (`_Memory/tests/hx7test.js`), which covers the same features on the new controls.
- Phones were checked in an emulated phone browser, not on the owner's phone.
- The Settings row was checked for being there and showing the current choice, but not clicked in the owner's
  browser (clicking it changes the stored preference).
- The database change from step 4 (outer regions → inner parts) is already live, because the database is shared;
  the live site's older Body page keeps working with it (a note on a skin place now pins to the part under the skin).

# Decisions: Health improvements (after the redesign)

## 1. Door card icons in green

**Icons** are drawn in Health green (`#00793D` light, `#5CCB89` dark) with a 3 px soft glow in the same green. On a
hovered or focused card, which fills green, the icon and the text turn paper-white and keep a faint paper glow.

**A deeper green for filled surfaces in dark mode** (new shared tokens `--ui-fill` / `--ui-fill-ink`). *Why:* the
dark-mode accent `#5CCB89` is light, so paper-white on it reads at about 2:1; the brief asks for a paper-white icon
on the filled card and the rules ask for 4.5:1. `#1C7043` carries paper-white at 5.1:1. Light mode keeps `#00793D`
(paper on it 5.0:1). The same tokens now fill pressed chips, current tabs and primary buttons, so every filled
green element follows one rule. *Other options:* dark icons on the bright green (what dark mode did before; the
brief asks for paper-white), or a lighter paper (still under 4.5:1).

## 2. The body turns by itself, from a three-quarter view

**Camera:** perspective (30° lens), 30° above eye level and turned 45°, aimed at the middle of the body, framed a
little wider than before so the whole figure fits while it turns. This is the start view and the [ Reset ] view.

**Turn:** around the vertical axis through the body, one full turn in 45 s, measured in time rather than frames, so
the speed is the same on a fast and a slow screen.

**What pauses it:** pointing at the body (the mouse over a part or a pin), pressing, dragging, the scroll wheel, the
canvas keys, and the + and − buttons. It resumes 5 s after the last of these, from where the view is. Moving the
mouse over empty space next to the body does not pause it.

**Held views:** [ Front ] [ Back ] [ Left ] [ Right ] fly there and hold until [ Reset ]. Flying to a part (search, a
pin, a note in the list) also holds, so the part you asked for stays in front of you. *Other option:* resume after
5 s there too (rejected: the part would turn away while you read its panel).

**Stillness:** with reduced motion the body does not turn (a still three-quarter view). Nothing turns or draws while
the tab is hidden or the body is scrolled out of view.

**Bug found and fixed while checking:** during a turn the drawing loop could queue two frames for every frame, which
doubled until the browser tab crashed. The loop now never queues more than one frame.

## 3. Muscle load as a green → yellow → red gradient

**Scale.** Working sets per muscle in the last 7 days (primary muscle counts each set, a helper half, as before) on
one continuous gradient: green at light load, yellow at moderate, red at or above the weekly target. Light
`#3E9E58` → `#E2B12A` → `#C9402E`; dark `#5CCB89` → `#EBC34B` → `#EE6B56` (brighter, for the dark ground).
Untrained muscles keep the plain study-model material.

**Weekly target = 16 sets** per muscle. *Why:* it is the top of the scale the page already used ("none → 16 or more")
and inside the 10–20 sets a week band the training page names. Steps in the legend: none 0 · light 1–5 · moderate
6–15 · high 16+ (yellow sits at 8). *Other options:* 20 sets (the top of the band; red would almost never show), or
a target per muscle (the planner has no per-muscle targets yet).

**Legend:** one line under the body: the gradient bar, then "none 0 · light 1–5 · moderate 6–15 · high 16+", the
load on/off switch and the pin shapes. This bar is the only gradient on Health; it shows the colour scale itself.

**Pins stay distinct from load.** In 3D the pins now keep their shapes: pain a filled dot, watch or recovering a ring
that always faces you, medical a small square block, cleared a small grey dot; each has a paper-coloured rim so a red
pain dot still stands out on a red muscle. Notes and medical items no longer tint the muscle they sit on (red on a
muscle now always means load); "Highlight the whole part" still tints a bone or organ. Medical items without their
own point now get a pin too (on the part's surface), so they stay visible without the tint.

**The 2D fallback figure** uses the same gradient on its muscle regions.

## 4. The body stands on its own

**No box.** The 3D area has no background, border, corner radius or shadow; the WebGL canvas is transparent (alpha
on, clear colour fully transparent, no scene background), so the body stands on the page's own colour in both themes.
The legend strip lost its background and line too; it is plain text under the body. **Checked by pixel:** 228 points
sampled around the body (left and right of it, above the head, the canvas corners; 12 px clear of the floating
controls and their own soft shadows) are exactly the page background in light (rgb 241, 238, 231) and dark
(rgb 27, 27, 25), and the computed CSS of the stage and canvas is transparent with no border, radius or shadow.

**Floor shadow:** a very soft, flat ellipse (62 × 42 cm in model space) just under the feet, made of a radial fade so
it has no edge; 16 % black in light mode, 42 % in dark mode, where a lighter shadow would vanish. It turns with the
model, like a base.

**Keyboard focus** on the 3D area is a dashed green outline drawn only while the canvas has keyboard focus. *Why:*
keyboard users need to see where they are; it is not a frame and disappears with the mouse.

**Controls** (search, view buttons, zoom, layer chips) float at the edges of the body area with no frame around the
area; each control keeps its own small raised look.

## 5. Style touches from the dark UI styleguide reference

**Section frames.** On the Body page the stat strip ("STATS"), the door cards ("AREAS") and the notes ("BODY NOTES")
each sit in a thin 1 px outlined frame with no fill and a small uppercase label sitting on the top-left of the line.
While a part is open, the notes frame's label says what it is ("MUSCLE", "BONE OR JOINT", "ORGAN"). On the sub-pages
and the older detail views every section becomes such a frame, with its own title as the corner label. Shared as
`.pp-frame` / `PPUI.frame()`.

**Raised pieces, three elevation levels** (shared tokens `--ui-elev-1/2/3`, light from the top-left, so shadows fall
short and soft to the bottom-right, plus a faint top-left edge light and the 1 px outline): level 1 for buttons,
chips, small tiles and list items; level 2 for stat tiles, door cards and cards; level 3 for pop-overs, search
results and tips. Pressed buttons and chips sink in (`--ui-press`); inputs are sunk. *Other option:* one shadow for
everything (the brief asks for two or three levels so other pillars can reuse them).

**Surface.** Light: warm off-white paper `#F1EEE7`, tiles `#F4F1EB`, nearly the same tone so tiles and their shadows
read as one continuous surface. Dark: deep slate-ink ground `#16191D`, slate tiles `#1F242A` with a slight inner
shadow, text and lines in paper tones. Solid colours, no haze; the reference's peach-to-teal haze is left out. All
text still passes 4.5:1 on both ground and tiles (numbers in `tokens.css`).

**Glow.** Hovered and active controls (buttons, chips that are on, the current tab, primary buttons) glow softly
green; error messages ("Couldn't save …") and a pain badge glow softly red. The glow is never the only cue: the text
and the badge shape stay.

**Status badges:** a small outlined circle in the status colour with the shape inside: pain a filled dot, watch a
ring, recovering a half-filled dot (new, so recovering notes are told apart from watch), medical a square, cleared a
check. Used in the notes list, the legend, the header's sick status, and the Medical conditions list.

**The 3D body is the exception:** no tile, frame or raised panel; only its floor shadow anchors it (change 4).

## Checks (Health improvements)

Invented data on the test pages (screenshots hold no real health data), plus the real page in the owner's browser.

- **Sizes and themes:** the Body page fits without scrolling at 1,570 × 585, 1,440 × 900, 1,280 × 720 and
  1,920 × 1,080, light and dark; the phone layout stacks (strip, body, cards 2 × 2, notes).
- **Keyboard only:** the door cards, routes, Back, the 3D controls and the opacity slider all work.
- **Turning:** starts 30° above at 45°; one turn in about 44 s on the owner's computer (4.1° every half second,
  frames 8.5 ms); a drag or click pauses it and it resumes after 5 s; [ Front ] holds and [ Reset ] resumes; still
  with reduced motion; stops while the tab is hidden (a hidden browser window correctly showed no turning).
- **No box:** 214 pixels around the body equal the page background exactly in light (rgb 241, 238, 231) and dark
  (rgb 22, 25, 29); the stage and canvas have a transparent background and no border, radius or shadow.
- **Load gradient:** muscles carry the green → yellow → red scale; the legend shows the bar and the steps.
- **No gradients, glass or blur** on any Health page except the load legend bar (it shows the scale itself); the
  glows are soft shadows, not blur.
- **Errors:** none on any Health page, at any size, in either theme; none in the real planner.
- **Nothing lost** and **connector**: the earlier checks (every old item still on its page) and the Health connector
  tests still pass.

**Found and fixed while checking:** the drawing loop could queue two frames per frame during a turn and crash the tab
(change 2); a filled card in dark mode would have shown a dark icon (change 1, new fill green).

## Follow-up: starting layers (owner's request)

All three layers are on when the Body page opens: muscles at 50 % opacity, organs at 50 %, skeleton at 100 %, so the
skeleton and organs show through the muscles. The opacity sliders open at those values. Muscles at 50 % no longer
hide pins behind them (only layers above 60 % count as "in front"), so a pin on a bone under a muscle shows solid.
The muscle-load colours show at half strength through the see-through muscles; raise the muscle slider to see them
fully.

# Decisions: Money redesign (new look, plus trust fixes)

No amounts anywhere in this file, the commits or the tests: counts only, and made-up values in tests.

## Step 1: the action buttons

**The bug was real.** After a status click the page re-sorted the list by status, so the card you had clicked moved
and your next click landed on a different card; and while one save was running, every other click was ignored (in
the test, 15 quick clicks saved only 1).

**Fix:** the order of the cards is fixed when the page loads and kept while you click (it re-sorts on the next load
only; a newly added action goes to the end until then). A click changes its own card at once and is saved by the
card's id. One card's saves run one after another, in click order, so the database always ends on your last click;
the page keeps showing your last click until that card's saves are done and the fresh data agrees. Clicks on other
cards are never blocked. *Other option:* lock all buttons while a save runs (simple, but it is the "my click did
nothing" problem).

**Test** (`_Memory/tests/moneyactions.js`): five clicks on each of the three cards in a row; after every click only
that card changed and the order did not move; after the saves came back every card shows its last click; all 15
clicks were saved by id. The same test on the earlier code fails.

## Step 2: the Finanzguru import, archived

**What "Finanzguru" was in the code by now:** the name itself was already gone; what remained was the monthly snapshot
import that brought in the exported finance file, as a connector tool (`import_finance_snapshot`) and as a
drop-a-file box on the old "Monthly history" page.

**Archived, not deleted:** the tool and its validation moved to `archive/finance-snapshot-import/` (outside the
deployed function, so the connector no longer offers it: 118 owner tools instead of 119). The old "Monthly history"
page (`finance/finance.js` and its sample and river files) is no longer reachable from Money and is marked archived
in its header; its files stay. Snapshots already stored stay in the database and are still read: the hero chart's
older months and Spending "From the monthly snapshot". `get_finance_snapshot` stays for reading them back.

**Sources now:** `push_finance` (Claude reading the banks in the browser) and `update_balance`, as written in
`docs/CONNECTOR.md`. `get_finance` view `freshness` lists what to read next (unchanged, checked by the tests).
*Other option:* keep the snapshot page as a read-only history (rejected: its months are now in the hero chart and
Spending, and the page was built around the file import).

## Step 3: data you can trust

**Net worth history from complete dates only** (`PPFin.nwHistory`, shared by the page and the connector). Each month
shows its last complete date, meaning every account had a reading on or before it. A date with accounts missing is
left out, never drawn as a drop. A month known only from the older snapshot shows what you owned that month, without
net worth, because the snapshot did not hold every debt. On the hero those bars are lighter, hatched, and labelled
"what you owned (older snapshot, no debts)". A complete month draws what you own (light) behind its net worth
(solid), so it can be compared with the snapshot months. *Other option:* scale snapshot months to the latest net
worth (rejected: it invents numbers).
The connector's `get_finance` view `net_worth` now returns `monthly` (this rule), `allDates` (the old per-date list,
renamed from `history`), `complete`, `accountsNotRead` and `notReadYet`.

**Completeness and freshness:** an account never read, or not read in 14 days, makes net worth "incomplete". The
hero names the missing accounts, and a click opens Accounts with "Needs a read" at the top. Today the owner's data
has 2 accounts not read yet, so the real hero shows only older-snapshot months (no complete month yet). That is the
honest picture until both are read.

**The rent + deposit line:** the older snapshot has one monthly category named "Rent+deposit: <place>" (in 2 months).
The rule (`PPFin.splitDeposit`) has no names or amounts in the code. The rent part is that place's monthly figure from
the snapshot's own property list, and stays a fixed cost. The rest is a one-off deposit ("Deposit: <place>
(one-off)"), counted as flexible, not fixed. Without a monthly figure for the place, the line stays whole and is
marked "rent and deposit together". No database change was needed: the snapshot is only read, and the split happens
when it is shown. *Other option:* a migration rewriting the stored snapshot (rejected: archive-never-delete, and the
stored file stays as it came).

**Loans without an original amount:** when a loan has a start date, the bar shows how much of the term has passed,
hatched and worded as time, not money. Without a start date it says what is missing. Today no owner loan has a
start date, so all three show the "appears once…" line. **Bank name:** "Consors Finanz" is known as a bank id now. An
account filed under "other" shows no "Other" prefix.

## Step 4: the main page

- **Look:** shared/ui tokens and components inside the Money shadow root, the fonts in the document head (the same as
  Health). Money sets its own accent. Light: the yellow is #F2C230 with ink text (10.3:1), and text on paper uses a
  darker gold #8A6200 (4.7:1). Dark: yellow #E9B824 with slate ink (9.5:1), and yellow text on slate (9.3:1 or
  more). Data: red = spent, yellow = received. Tested: text on the yellow card is at least 6:1 in both themes, and
  nothing is under 12 px.
- **One screen:** the main page measures the space left under the header and fills exactly that. Tested with no
  page scroll at 1280×720 and 1570×585, light and dark. If there are many actions, the action list scrolls inside
  its frame.
- **Door cards** (vault grid, split circle, steps to zero, nested arcs) in a 2×2 grid. Hover or keyboard focus
  fills the card yellow, and the text and icon turn ink. The "next payoff" in Loans is the soonest payoff date.
- **Hide amounts:** [ hide € ] blurs every amount. The blur scales with the text size, so the big net worth figure
  is unreadable too. Tooltips and screen-reader labels say "amount hidden", and amounts inside action titles and
  notes blur too. Property notes (which hold amounts) are left out while hidden. **Shared with Home:** one
  setting per device (`pp_hide_amounts`). Not set yet means Home keeps its old default (blurred, click to show for
  that visit) and Money shows amounts. Once set on Money, Home follows it. *Other option:* hidden by default on
  Money too (rejected: you would have to unhide on every visit to the page whose job is the numbers).
- **Routes:** `#/money`, `#/money/accounts|spending|loans|savings` with Back and Forward, a breadcrumb
  "[ Money ] / Accounts", and the address cleared when leaving Money. The old "Net worth" tab bar is gone, and the
  big net-worth chart now lives in the hero.
- **Phone:** hero, then the cards 2×2, then actions. The page scrolls there.

## Step 5: sub-pages

- **Accounts:** a calm yellow "Needs a read" frame first, then banks as raised panels. "Never read" shows "—" and
  the words, never 0. A shared account shows "Shared with <name>" from the account's own data, and counts my share.
  Today the shared account has no name stored, so it says "Shared account"; Settings has the field.
- **Spending:** a plain data-source line. Capsule bars per month (income yellow, spending red, stacked fixed then
  flexible), with the picked month highlighted and the current month's label in bold. Overlapping category circles
  (area = amount) in two groups, fixed and flexible. Picking one lists its transactions; on snapshot data it says
  only the month's total exists. Subscriptions, Property, To check and Categories and groups are kept.
- **Loans:** cards sorted by rate, with a yellow payoff bar (or the time fallback). The pay-off-early calculator is
  labelled "estimate". A loan never read shows "—, needs a read" and is left out of the total, which says so.
- **Savings:** cards with value over time ("One reading so far" until a second one), put in, earned, and the
  Sparplan line.

## Step 6: checks

`_Memory/tests/mx6test.js` (made-up data), 38 checks passing:
- one screen at both sizes in both themes;
- no console errors or missing files;
- hero contents and the completeness link;
- "never read" handling and the shared label;
- Back works;
- hover fill in both themes;
- every amount blurred on all five pages (text, tooltips and labels), and still hidden after a reload;
- keyboard only: doors, month picking, circles, breadcrumb;
- the deposit split, loan order and the estimate label;
- the phone order;
- contrast and the 12 px minimum.

`moneyactions.js` (step 1) and the connector tests (money4, money5, money7, fintool) pass too. The real page was also
checked in Chrome with amounts hidden: main light and dark, a hovered card, and each sub-page. 0 amounts showed as
plain text.

# Decisions: Time redesign (Life metro map, Year Time Matrix, Week cards)

No health values, amounts, names or places in this file: counts only.

## Step 1: data fixes

- **"Not set" means not counted.** Until now the work hours were stored as an assumption (`work_source = default`,
  Mon–Fri 9–18). Now only hours you gave (`set`) count. Until then, free hours leave work out and every view says
  "assumed", with a "Set your work hours" button. The work block isn't drawn and no work hours are invented.
  *Other option:* keep subtracting 9–18 and call it assumed. Rejected, because that invents your hours.
- **The work block counts in the past only from a start day.** I added a new optional setting, "Work counts from"
  (`work_since`), through a migration with a backup and a rollback, applied live (1 settings row backed up).
  - Left empty, it starts at the beginning of your ongoing work chapter on the timeline.
  - Without such a chapter, it starts on the day the hours were set.
  - *Other option:* count it back to 1991. Rejected, because that invents work.
- **Work hours = the block, plus logged work beyond it.** A done work task inside the block hours, or with no time on a
  block day, is already covered by the block and isn't counted twice. Work tasks outside the block (evenings,
  weekends) are added on top. "Where the hours went", free hours and the Year matrix all use this.
- **Pillars, not areas.** Every item is read by its own `pillar` first, then by the old area text:
  - Career → Work
  - Maintenance → Time (admin)
  - Relationships → People
  - Growth → Skills (items moved to Spirit already carry their own pillar)
  - Health → Health
  - Finance → Money
  - Sol → Spirit
  - Anything else shows "No pillar".
- **Done-at:** a done task without a finish time counts on its planned date, and its hover says "date assumed".
- **"My week" by voice:** the connector's `settings` (`set`, `planner`) now takes the sleep window and `work_since`,
  and marks the hours as set. The Settings page has a "My week" section that opens the form on the Time page.
- **Chapters and milestones by voice:** `chapter` and `milestone` now do add, edit, archive and **confirm** (one, or
  `all: true` for every proposed one). **Note:** the connector only deploys from master, so the new voice options work
  once v2 is merged.

## Step 2: Life, the metro map

- **Lanes, top to bottom:** Places, Study and work, People, Health, Projects.
  - Places is in Time orange (where your time was lived).
  - Study is Skills purple and work is Work orange.
  - People is blue, Health is green, and Projects take their project's pillar colour.
- **Lines:** each lane is a thin rail from birth to today, dashed into the future.
  - A chapter runs on it as a thick line.
  - A chapter that runs alongside another branches off at 45° and merges back.
  - Chapters that only touch stay on one line.
- **Stations:** three sizes by kind of milestone. Big = education, work, move, with a concentric burst. Medium =
  travel, health, personal, deadlines. Small = the rest.
- **Labels:** only big stations get a label, on a leader line in up to 3 rows above (upper lanes) or 2 rows below. A
  label that can't find a free row isn't drawn at that zoom; it shows on hover or focus. Lane names sit in a gutter
  at the left. Chapter names show on their line only when the whole name fits and no station is under it. A test
  checks 10 zoom levels for clipped or overlapping labels.
- **Chapter bands:** the place chapters on the main Places lane are the faint bands. Their name shows at the top only
  when it fits whole.
- **Density:** small ticks along each lane:
  - workouts on Health;
  - work and learning tasks on Study;
  - other tasks on Projects;
  - contacts and people events on People;
  - notes and day summaries on Places.
  Zoomed out, they bundle to one mark per month, sized by count.
- **The compressed scale** gives each year a width of 0.3 + 3.2 × log10(1 + how much data the year has). An empty year
  is 0.3 wide; a busy one is 6–9 times that. The future gets half the width of the busiest recent year. [ Even scale ]
  switches back, and the choice is remembered on this device. The scale line always says which one is on.
- **Moving around:**
  - drag, wheel, pinch or [ − ] [ + ];
  - ← → + − Home End on the map;
  - every station and chapter is also a real button after the map, so Tab reaches them and focus shows its tooltip.
- **Clicking:** a station zooms to a month around its day and opens a small panel ("Open 1 Feb"). A chapter opens its
  panel. Once days are wide enough, a strip of day cells appears and a click opens the Day page.
- **Editing is by voice:** the panels are read-only and end with "tell Claude …". The "24 proposed" counter opens a
  read-only list. The page reads its data again every 30 s while open, and when you come back to the tab, so a
  voice edit shows without a reload.

## Step 3: Year, the Time Matrix

- **Layout:** 12 rows of up to 31 day rectangles, with a [ ‹ 2026 › ] switch.
- **All:** each day's strips are its pillar hours. A strip's width is its share of the day, and the strip height is
  how full the day was (12 hours fills the rectangle).
- **Pillar layers:** the day takes that pillar's colour, its strength is the score, red is bad, and hatched means no
  data.
- **Mood and Energy** are two more views on the same grid. Mood uses the Spirit colour and Energy the Health colour.
- **Day scores** live in one place: `PPTime.SCORE` in `supabase/functions/_shared/time.js`. Each returns 0–1, bad,
  or no data. 0.6 and up shows as full colour.
  - **Health:** a sick or injured period, or a sleep score under 40, is red. Otherwise it's the average of sleep
    score / 100 and training (0.6 plus training minutes / 150, up to 1; 0.2 without training). No data when there is
    neither a sleep reading nor a workout.
  - **Money:** received against spent. The colour runs from yellow to red by the spent share; the strength is
    0.15 + 0.85 × money moved / a big day (the 90th percentile of daily totals). Before the first transaction: no
    data. Today there are no transactions in 2026, so the layer is all hatched, which is honest.
  - **People:** (contacts + people events) / 3 + people hours / 4 h. A day with none is quiet, never bad.
  - **Work:** work hours / 8 h × 0.85 + 0.05 per work task done.
  - **Time (admin):** admin hours / 1.5 h.
  - **Skills:** learning hours / 2 h.
  - **Spirit:** mood from notes' feelings and check-ins (never typed in). Under 35/100 is red.
  - **Mood view:** Spirit's inputs plus sleep score and stress turned around (the Day page's mix).
  - **Energy view:** the average of sleep score and Body Battery high. Under 35 is red.
- **"No data" vs quiet:** for People, Work, Time and Skills, days before the first record are hatched and later days
  without anything are quiet. Health, Spirit, Mood and Energy are hatched whenever that day has no reading.

## Step 4: Week

- **Header:** the range in big light numerals ("30 → 06"), with ‹ › and This week.
- **Counters with rings:**
  - work hours against the block (no target until set);
  - training sessions against your weekly minimum;
  - contacts against 3;
  - spent against your average week (hidden until clicked, as on Present);
  - learning against 3 h.
  The rings for contacts and learning (3 and 3 h) are my choice. A counter filters the week.
- **Cards:** filled when done, outlined when planned, coloured by pillar, showing time, title, project or goal, and
  length. The work block is one card per work day, only once set.
- **Below the week:** "Training weeks in a row" and "Most time this month" stay here.

## Step 5: Present and Future

- **Present:** a slim strip (energy, sleep, free left today, spent today), then the Command Center's Today, unchanged.
  It keeps its own look; restyling it belongs to the Command Center. *Other option:* restyle it in place. Not done,
  because it is shared with the Command Center page.
- **Future:** the metro map from 8 months ago to the end, with events, deadlines and project due dates as stations.
  Events with "trip" or "travel" in the title go on Places.
- **Goals:** dated goals are bars from now to their due date with progress. Undated goals are chips with "N of M goals
  have no due date".
- **Load per week:** says "assumed" until the work hours are set.
- **Where the hours went** (12 weeks, now by pillar) moved under the Year matrix.

## Step 6: checks

`_Memory/tests/tm6test.js` (made-up data), 35 checks passing:
- every tab at 1280×720, 1570×585 and 390×844, light and dark, without sideways scroll or console errors;
- Life edge to edge; labels clean at 10 zoom levels and both scales; the compressed scale widens busy years;
- no editing box; the read-only proposed list; a voice edit appears without a reload;
- keyboard only on Life, Year and Week tabs;
- Year layers, red days, hatching, the Money gradient, every layer under 40 ms, keyboard and Enter opening a day;
- Week cards, counters and filter, with and without the work block;
- Future goals and load; the Present strip; saving My week;
- reduced motion (no animated zoom); redraw speed.

Also passing: `timelib.test.js` (63, now with work block and pillar checks), and the connector tests `time7.mjs` (now
with confirm and My week), `pillars7`, `money7`, `fintool` and `body6`. The real page was checked in Chrome on your
data: the Life map has 24 proposed items, and labels showed no overlap.

# Decisions: Work redesign (mind map)

## Step 1: data
- **New fields, not the old `icon` column.** Goals and projects already had an `icon` column, which older views use
  for their own pictures (one Work goal holds an image there). So that it keeps working, the map uses new fields:
  - `map_icon`: an icon key, or `upload:<path>` for an uploaded image;
  - `map_pos`: dragged positions;
  - `goals.colour`: the goal's identity colour.
  The connector's `icon` argument writes to `map_icon`. *Other option:* reuse `icon`. Rejected, because it would
  break the older views.
- **Waiting is `actions.status` ('open' or 'waiting'); done stays the done flag.** 0 tasks had a "Waiting…" title, so
  0 moved. The rule stays in the migration. `edit_item` takes `status: waiting`.
- **Uploads go to a private bucket, `work-icons`** (SVG or PNG, 512 KB at most, a per-user folder). Images are shown
  through signed links.
- **Colours and icons for your goals and projects** were set by a git-ignored data script, so project names stay out
  of the public repo.
- **Palette:** Work orange (Google goal), deep brick (ArdForm), terracotta (Syria), then amber, copper and rust for new
  goals.

## Step 2: icons
- The 20 project icons follow your suggestions, plus generic ones, all in the thin-line style.
- **Goal badges:**
  - Google gets an automatic "G" monogram (the first letter after the colon in the goal title).
  - ArdForm gets a **placeholder** mark: a parcel grid with one parcel lifted, over contour lines. No logo file was
    found in this repo, OneDrive or Drive. Upload the real one in the picker.

## Step 3: the canvas

- **Layout: a tidy tree, not radial.** Goals sit side by side, oldest first, and each goal's branch is as wide as its
  project columns, so a new goal simply gets room at the end. Nodes never overlap, and lines never cross because each
  branch stays in its own room. A radial layout was rejected: card columns hanging under projects read badly on a
  circle.
- **Built from page elements on a moving surface, not a canvas drawing**, so every node and card is a real button
  (keyboard, screen readers, sharp text).
- **Opening zoom:** the map opens at 80 %, so text stays at least about 12 px. [ Fit ] shows everything, smaller. Until
  you move the map, it keeps fitting itself as the page settles.
- **Dragging:** dragged goals and projects keep their place (saved per goal or project, undoable). [ Tidy ] clears all
  of them, and Undo brings them back.
- **Hover** (or keyboard focus) on a project lights its goal, line and cards, and fades the rest to 22 %.
- **Waiting and paused projects** are quieter (dashed ring, lighter tile) and show the status instead of a deadline.
  Done projects fold into "done (n)" per goal.
- A goal's own tasks (no project) hang in an "Under the goal" column.

## Step 4: cards and the tray

- **Card codes** are the project's initials plus a number in the order the tasks were made (e.g. "HRT-2"). Tasks under
  a goal use the goal's initials; loose ones are W-1, W-2…
- **Each card shows** a top strip in the goal colour, the code, a title of two lines at most, the due date and time,
  the minutes ("default" when unset) and a status mark. One click moves the status on: open → waiting → done → open.
  Overdue cards get a red corner, the only use of red.
- **Columns:** at most 5 cards per project plus "+ n more" (expands in place). "done (n)" shows the done ones, faded.
- **Clicking a card** opens a side panel over the map (title, due, time, minutes, status, "Move to project…", Open in
  Things).
- **Tray:** Work-pillar tasks with no project and no goal.
- **Dragging a card:**
  - onto a project links it;
  - onto a goal files it under the goal;
  - back to the tray unlinks it, with a small toast that has an Undo button. The planner's own toast has no button,
    so the Work page has its own.
- **Keyboard:**
  - the map is one Tab stop; arrow keys move to the nearest node or card in that direction;
  - Enter opens; S changes a task's status; I opens a goal's badge picker; + − zoom; 0 fits;
  - "Move to project…" in the panel is the keyboard alternative to dragging.

## Step 5: the strip

- **Hours on work this week** come from Time (by pillar, work block included). They show "—" with "Set work hours"
  (to Time › My week) while the hours aren't set. Today they aren't set, so it shows "—".
- **Deadlines in the next 14 days** are chips; a click flies the map to the project (instantly with reduced motion).
- **ArdForm Geo income** comes from Money: blurred until clicked, plus open invoices.

## Step 6: the project page

- The template (info bar, five tabs) is kept and restyled with the shared tokens.
- **New header:** a goal-colour band at the top, the project icon (click to change or upload), and the goal badge
  next to the goal name.

## Step 7: checks

`_Memory/tests/wk7test.js` (made-up data), 34 checks passing:
- 1280×720, 1570×585 and phone, light and dark, without sideways scroll or console errors (the map page doesn't
  scroll);
- layout with 2 and 3 goals (no overlaps, separate rooms);
- badges, icons, rings, quiet projects, done folding, codes, "+ n more", overdue corner, waiting status, goal
  colours;
- hover branch; drag to a project, to a goal, and back to the tray with Undo; node drag saved; Tidy;
- one-click status; panel and "Move to project…"; the badge picker; "done (n)";
- a real mouse click opening a project;
- keyboard (one Tab stop, arrows, Enter);
- the strip without work hours; a chip fly with reduced motion;
- the phone outline with the tray at the end; the project header and icon change.

The connector test `work7` passes too (icon, colour, waiting).

**On your real data:** I added a test goal ("Test goal (temporary…)"). The map made room for it as a fourth branch
in the next palette colour, with 0 overlapping nodes. I archived it right after. It is in the trash, not deleted.

# Decisions: visual depth pass (shadows, 3D effect, luminosity)

Looks only: no layout, content or behaviour was changed on purpose. The small side effects are listed at the end.

## Step 1: what the reference does, and the tokens

**Effects reproduced from the reference:**
- raised slabs with a light top edge, a darker bottom edge and two shadows (a short key-light one and a wide ambient
  one);
- sunken wells for inputs, toggle and tab tracks and pressed buttons;
- lit accent fills with a halo for the primary button, the active tab, the "On" toggle and selected chips;
- softly glowing outline icons;
- thin engraved frames with a small label on a notch;
- a barely visible top-to-bottom falloff on surfaces.

**Tokens** (in `shared/ui/tokens.css`, both themes):
- **Elevation:** `--elev-0…3`, `--elev-list` (a lighter raise for long lists and big grids) and `--inset`.
- **Surfaces:** `--surface-0` (the solid page ground), `--surface-1`, `--surface-2` and `--surface-well`.
- **Light on surfaces:** `--sheen` (the 2–3 % falloff), `--lit` and `--lit-edge` (lit fills).
- **Glow:** `--glow`, `--glow-soft`, `--glow-alert`, `--icon-glow`, `--icon-glow-strong`, `--text-glow`.
- **Frames and motion:** `--frame`, `--frame-line`, `--depth-ms` (140 ms).

The older names (`--ui-elev-*`, `--ui-press`, `--ui-hover`, `--ui-focus`) now point at these, so every page that
already used them picked up the depth without edits.

- **Glow colour:** glows follow `--glow-c`, which is the page accent by default. An element with its own colour (a
  Work goal, a Home pillar tile, a sidebar link) gets the class `pp-glowc`, and the recipes are worked out again from
  its `--g` / `--c` / `--ci`. *Other option:* one fixed glow per page. Rejected, because Work's goals and Home's
  pillars each need their own.
- **Lit fills darken toward the edges instead of brightening the middle,** so text on a fill never loses contrast.
- **Light mode:** raised surfaces went from near-ground beige to near-white (#FAF8F3 / #FEFDFB), and glows use lower
  alpha.
- **Dark mode:** raised slabs are lighter slate (#222830 / #2A313A) with deeper shadows.
- **Reduced transparency** turns glows into solid outlines and removes the sheen. **Reduced motion** sets the
  transition to 0 and removes the 1 px hover lift.

## Step 2: components

Everything in `shared/ui/components.css`:
- **Buttons:** raised; hover lifts one level and 1 px; pressed is inset; disabled is flat and dashed. Primary and
  pressed buttons are lit with a halo.
- **Tabs and segments:** a well as the track, with a lit pill for the current one.
- **Chips, stat tiles, cards, door cards:** raised. Door cards are level 2, with an engraved icon frame, a glowing
  icon, and a lit fill with a halo on hover or focus.
- **Inputs:** wells with a glow ring on focus.
- **Checkboxes and radios:** small wells, lit when on.
- **New `pp-toggle`, `pp-seg`, `pp-row`, `pp-pop`:** added for later pages.
- **Frames:** engraved. **Status badges:** small raised circles glowing in their colour.

## Steps 3–7: pages

- **Sidebar:** it now carries the tokens.
  - An engraved panel on the solid ground.
  - The active page is a raised pill with its pillar's glow.
  - Icon squares are small raised tiles with glowing outline icons.
  - The date is in the mono display face. The planner's head now loads the shared fonts and tokens.
- **Home, and the plain pages that share its code (Spirit, Skills, Numbers, Settings):**
  - Raised pillar tiles with glowing icons; "coming" tiles stay flat and dashed.
  - Mono headings.
  - "Today, from Things" is an engraved frame with raised rows.
- **Health:**
  - Segment tracks and the layer chips sit in wells; note rows are raised; frames are engraved.
  - **3D body:** a stronger rim light from behind and above (plus a second, weaker one), a darker contact shadow,
    and load colours that give off a little of their own light, more toward "high".
- **Money:**
  - The hero is a lit yellow slab with a halo. Its bars are capsules with a top highlight; snapshot bars keep their
    hatching in the same shape. "INCOMPLETE" is an engraved badge.
  - Status buttons sit in a well with a lit current one.
  - Loan bars are wells with a lit fill; category circles and capsule bars have a soft shadow.
- **Time:**
  - **Life map (canvas):** lanes are faint engraved channels; lines have a short shadow and a 1 px highlight;
    stations are raised discs; turning points have a luminous halo; label tags are raised; Today is a lit line.
  - The assumed-hours notice is an engraved amber frame.
  - **Year:** layer buttons sit in a well, and day cells have a light raise (the lighter level, because there are
    365 of them).
  - **Week:** cards and counters are raised, and ring gauges are lit.
- **Work:**
  - The canvas is an engraved surface with the dot grid.
  - Goal nodes are level 2 with glowing badges; project nodes are level 1 with lit status rings.
  - Cards are raised slabs whose coloured top edge glows; a dragged card is level 3.
  - Lines are soft and glow on a hovered branch. The tray is a well.
  - On the project page, the tabs sit in a well.

## Step 8: People and Spirit

- **Spirit** uses Home's page code, so it took the same treatment.
- **People** hasn't been redesigned yet and doesn't use the shared tokens, so I left it as it is. It will inherit all
  of this when its redesign loads the tokens. *Other option:* restyle the old People page now. Rejected, because it
  would be redone anyway.

## Step 9: checks

- **Page test suites** (Health, Money, the action buttons, Time, Work) all pass after the pass. That covers 1280×720,
  1570×585 and phone width, light and dark, keyboard, and no console errors.
- **`_Memory/tests/depth9test.js`**, 13 checks passing:
  - every token defined in both themes, and the page ground solid;
  - raised, sunk, lit and engraved states present;
  - the keyboard focus glow ring;
  - reduced motion and reduced transparency;
  - the Life map at about 8 ms a frame while panning and zooming.
- **Before/after images:** `_Memory/tests/shots/depth/compare/` (git-ignored).

## Side effects, and things I didn't do

- **The Health "no gradients" check was relaxed.** The Health redesign brief said no gradients; this brief asks for a
  few-percent light falloff. The check now allows gradients made only of white or ink overlays (the sheen and the lit
  fill) and still forbids colour gradients, glass and blur.
- **Small size changes:**
  - a well's track adds 3 px around segmented controls;
  - Home's title is smaller, because the mono display face replaced the large serif;
  - the sidebar date is smaller for the same reason.
- **Present** still embeds the Command Center's Today in its own look. It is shared with the Command Center page, so
  restyling it belongs to that page's redesign.
- **Older pages** not yet in the new look (People, Things, My words, Others' words, Knowledge, Day) are unchanged.
- **Token names:** the older `shared/areas.css` also defines `--elev-1` for the old pages. Inside the new look ours
  win, and the old pages keep theirs.

# Decisions: People redesign (live constellation, tree, table)

Branch v2, December 2026. Notes about people stay private: nothing below names anyone or quotes a note or a score.

## Step 1: data

- **Migrations** `20261210009000`–`9200`, each with a rollback in `supabase/migrations/rollback/`. Dry run first, with
  the rollbacks, inside a rolled-back transaction (0 new columns left afterwards). Then applied.
  - `009000` copies people, situations and links into `backup_20261210`.
  - `009100` adds the new person fields: photo path, connection score, its parts (numbers only), the day it was
    worked out, band, the day they entered it, a pin and when it was set. It also adds the `person_band_history` table.
  - `009200` adds a private `people-photos` bucket. Each user can only reach their own folder, the same rule as
    `work-icons`.
- **Starting bands come from each person's old circle** (Outer joins Wider). 108 people start in a band; 33 had no
  circle and get placed by their score. *Why:* nobody jumps on day one. *Other option:* place everyone by score
  straight away. Rejected, because the first day would reshuffle the whole map before any history exists.
- **The formula lives in one file, `supabase/functions/_shared/people.js` (`PPPeopleScore`).** The page and the
  connector both load it.
  - **score = 0.50 × tie + 0.25 × tone + 0.25 × contact**, each part 0–100.
  - **Tie** = 60 % the circle the owner placed them in (1 → 100, 2 → 75, 3 → 50, 4 → 28, 5 → 15) + 40 % their tie
    type (strong 95, steady 70, faint 42, strained 22, conflict 8; steady when not set). Never placed in a circle:
    counted as Wider. (Revised on day one, see step 6.)
  - **Tone** comes from every mention, each counted as positive, neutral or strained:
    - notes and day summaries that link the person, name them in full, or use a first name only they have;
    - situation notes, which count 1.5×.
    - It is judged from the words in the sentences that name the person, or from the note's mood tags when those
      words say nothing. Negation flips a word.
    - Recent mentions weigh more: weight = e^(−age/45 days).
    - A confidence factor keeps one old remark from moving it much. No mentions means 50.
  - **Contact** = 70 % recency + 30 % frequency.
    - Recency decays over twice their rhythm, or 60 days if no rhythm is set.
    - Frequency counts the days with a mention or contact in the last 90 days, full at 8.
    - No contact or mention ever recorded means 30: unknown leans quiet.
  - **Bands:** inner 66 or more, close 53 or more, good 45 or more, wider below 45. With no signals at all, everyone
    lands in the band of their circle, at least 3 points clear of a line; notes and contact move them from there.
  - *Why tie weighs half:* how deep a bond is should outweigh one quiet month. Tone and contact then move people
    within that.
  - *Other options:* equal thirds, which drifted family outward within weeks of silence; or tone-heavy, which made
    one bad note swing a band.
- **Movement:**
  - A pin always wins, and it is marked.
  - Otherwise a person moves at most one band at a time, and only when the score is 3 points past the line, so
    nobody flickers between two bands.
  - Inward moves happen at once. Outward moves wait 21 days in a band, so unmentioned people drift out slowly.
  - A move shows an arrow for 30 days. Every move is written to `person_band_history`.
- **Who writes scores:** the page works them out when People opens, and saves only people whose score is not from
  today. Saving happens in the background; a failure leaves the map unchanged. The connector reads the same formula
  live: `explain_connection` and `get_people_stat`. *Other option:* a nightly database job. Rejected, because the tone
  reading would then have to be written twice (SQL and JS), and the brief asks for one place.
- **The tone word lists are generic** (English plus a few German words) and are in the public file. They contain no
  personal data.

## Steps 2–5: views

- **Only Constellation, Tree and Table.** Clusters, List, Cards and the parked 3D graph all send you to the
  constellation, whether from an old link or a remembered view. Their code is kept: the previous page is in
  `people/archive/v9/`, and the Clusters code is still in `index.html`, unused. *Other option:* delete the code.
  Rejected, because the rule is archive, never delete.
- **Constellation:**
  - Four fixed bands, with thin ink rings between them. Each band is named at the top, in a gap the sectors leave
    open.
  - Inside a band, the highest scores sit on the inner row.
  - One sector per group with two or more people, up to seven, biggest first; everyone else is in "Other".
    *Why:* 7 + Other is the most colours that stay apart.
  - **Dots:** all the same size, 9.5 px radius. Brightness falls by band (100 / 86 / 64 / 46 %).
  - **Markers:** a photo replaces the initials. A small diamond means pinned. A chevron means a band move in the last
    30 days; it points in or out. A dot means an open thread.
  - **Labels:**
    - Inner and Close names are always shown. Each tries spots around its dot, nearest first, then further out with a
      leader line, until it overlaps no other label, dot or You.
    - Good and Wider names show on hover, keyboard focus, or when zoomed in past 1.6×.
  - **Ties:** hidden until `[ Show connections ]`. The hovered, focused or open person's own ties always show.
  - **Keyboard:** one tab stop for the map. The arrow keys move to the nearest person in that direction (within
    60°), Enter opens them, Home goes back near You, Escape closes. *Other option:* every dot a tab stop, which
    meant 130 tab presses.
  - **Phone:** Inner and Close only, with `[ Show all ]`. On a phone the map lets the page scroll until you zoom.
- **Group colours:** seven calm hues plus a neutral for Other, as tokens in `people.css`, light and dark.
  - Checked with the dataviz palette validator. The first six pass in light mode; in dark the closest pair is in the
    6–8 "needs a second cue" band.
  - The seventh (rose) is close to teal for some colour-blind readers.
  - That is acceptable because every group also has a labelled arc and its own sector, so colour is never the only
    cue.
  - The old neon colours chosen per group (the social_group_colors table) are no longer used on this page.
- **Tree:** same layout, but each "around you" branch is as wide as it needs to be, so the tree fills the width.
  - `[ Fit ]` shows everything.
  - The first view shows the family block across the full width when fitting everything would make the text too
    small.
  - Names grow at most 1.35× when zoomed out, so they never run into each other.
- **Table:**
  - Default sort is band, then score.
  - Every column header is a sort button and says how it is sorted.
  - Rows have a 4 px group-coloured left edge and a group chip; clicking a row opens the person.
  - The Archived filter is only on the table.
  - On a phone the rows become cards.

## Step 6: right panel, stat, and a formula fix

- **The right panel shows on all three views.**
  - **Needs attention**, in order:
    1. open threads;
    2. strained ties mentioned in the last 30 days;
    3. people who drifted out a band in the last month;
    4. Inner people with no mention or contact for 30 days (or none on record), and Close people with none for 60;
    5. overdue rhythms.
  - It shows ten, then "and N more".
  - **Coming up:** birthdays and events in the next 30 days. "Tell Claude a birthday" is the main way; the form is
    folded under "Or type it here".
  - **Recently updated:** situation notes from the last 60 days and band moves from the last 30.
  - An empty section says one short line.
- **`get_people_stat`** reports the close circle (Inner and Close bands) as positive, neutral or strained, with a trend
  against 30 days ago. Its value is the circle's average tone. It reads "strained" if more than a quarter of the
  circle sounds strained, even when the average is fine. The Character tile shows the word.
- **The formula was revised on day one.** The first version pushed most people into Close on the second load: an
  unset tie counts as steady, and "no contact on record" counted as neutral. Two changes fixed it:
  - the owner's circle is now part of the tie, and an unknown contact leans quiet;
  - the bands written by the first version were reset to everyone's starting band (migration `009300`, with a backup
    and a rollback), and the moves logged that day were archived.
  - After the reset, 33 people were placed by their score for the first time. On the next load, one person moved in
    a band.
- **Two save bugs found and fixed:**
  - Band moves were saved but not logged.
  - Two refreshes overlapping while saving could log a move twice. The 26 duplicate log rows were archived.

## Step 7: connector

- **New tools:** `explain_connection`, `pin_band`, `get_people_stat` and `person_photo`. The owner connector now has
  122 tools. `get_character` now carries the People stat.
- **Voice:** a new tool, `circle`, answers "how's my circle doing?" in one or two sentences, with no names and no
  notes.
- **Same formula as the page.** Note text is only counted, never returned, and "Your view" is never read.
- **`person_photo set` takes an https link** (JPEG, PNG or WebP, at most 300 KB) and stores it as it is. The server
  cannot crop. The picture is shown in a circle everywhere, and uploads from the page are cropped and resized to
  256 px. *Other option:* resize on the server. Rejected, because it would need an image library in the edge
  function.
- **Pins:** a pin moves the person at once and logs the move with reason `pin`. Unpinning leaves them where they are,
  and the score moves them one band at a time from there.
- **Connector version 2.1.0.** It deploys only from master, so the new tools go live when v2 is merged.
- **Tests:** `_Memory/tests/mcptest/people7.mjs`, 17 checks on made-up rows. The Work connector test still passes.

## Step 8: checks

- **`_Memory/tests/pp8test.js`, 98 checks, all passing** on the invented sample people. It covers 1280×720, 1570×585
  and 390×844 (phone), each in light and dark, with reduced motion in the dark runs. It checks:
  - no overlapping Inner or Close names, none sitting on a dot, none left unplaced, and no band name under a dot;
  - names and band names at least 12 px on screen, body text at least 14 px, labels at least 12 px;
  - text contrast at least 4.5:1;
  - keyboard only: one tab stop, arrow keys between people, Enter opens a person, Escape closes and returns focus;
    table headers sort with Enter, and Enter on a name opens it;
  - Tree `[ Fit ]` shows every node;
  - the phone shows Inner and Close only, with `[ Show all ]`, and the table becomes cards;
  - the right panel's three sections;
  - no console errors.
- **On the real data,** in the signed-in app:
  - 16 Inner and Close names with 0 overlaps;
  - no console errors;
  - band history stable across reloads.
  These checks read counts only, never names.
- **At 1570×585 the stage now fits without scrolling.** Its minimum height went from 560 to 380 px. Dots next to the
  top gap keep clear of the band names.
- **Screenshots** use the invented people with every name blurred anyway: `_Memory/tests/shots/people/check-*`
  (git-ignored).

## Not done, or not checked

- **Uploading a photo to real storage was not tried.** It would have put a file on a real person. The bucket and its
  policy match `work-icons`, which works. The crop and resize run in the browser and were checked on sample data
  only.
- **The connector tools run against made-up rows only** until v2 is merged and deployed.
- **The old People test (`pptest.js`) checks the old neon palette and views.** `pp8test.js` replaces it.

# Decisions: the Spirit pillar (mood, life force, day summaries, experiences)

Branch v2, December 2026. This is the most private data in the planner. Nothing below quotes a journal entry, a summary,
an emotion or a score. Tests use made-up rows, and screenshots are blurred.

## Step 1: data

- **Migrations** `20261211010000`–`010300`, each with a rollback.
  - First, a dry run in a rolled-back transaction, with the rollbacks. Afterwards: 0 new columns, the new tables gone,
    the Spirit events back. Then applied.
  - `010000` backs up day_summaries, health_checkins and events into `backup_20261211`.
  - `010100` adds:
    - `day_summaries.cards`, with one live summary per day;
    - `health_checkins.emotion` and `emotion2`;
    - the tables `day_moods`, `journal_suggestions`, `experiences` and `spirit_settings`, all with RLS, each row its
      owner's.
  - `010200` adds the private `spirit-photos` bucket.
  - `010300` moves the 2 events filed under Spirit into `experiences` and archives the events (kept).
  - The type of the moved concert was corrected afterwards by a one-off data update, not committed.
- **Day summary cards** live in `day_summaries.cards`, a jsonb list on the day's single summary.
  - Each card: title, summary, kind (`practical` or `personal`), pillar, project, source, and for personal cards a
    `tone` (−2…+2) and an emotion.
  - The old bullet points (`summary`) stay for current callers and the Day page.
  - *Why one row per day:* the brief asks to merge into the day's summary, never overwrite. A unique index on (owner,
    date) for live rows makes that structural.
  - *Other option:* a separate cards table. Rejected, because it adds a join everywhere for small, day-scoped data.
- **Mood** is resolved in `supabase/functions/_shared/spirit.js` (`PPSpirit`), the same file for the page, Home and
  the connector. Amplitude and emotion are resolved separately, each from the first source that has it:
  1. a day the owner set or corrected (`day_moods`), confirmed;
  2. the owner's check-in: mood 1–5 becomes −2…+2, and its emotion counts too; confirmed;
  3. a guess, marked "guessed": the personal cards' tone and emotion count twice, the journal's mood tags once.
     Only reflections count, as on the Mood map.
  - A day with no source has no mood.
  - Sleep and stress never enter mood.
  - **Mood tags → emotions:**
    - joyful, grateful, proud, hopeful, motivated → happy
    - calm, reflective → calm
    - tired → tired
    - anxious → anxious
    - stressed → overwhelmed
    - frustrated, angry → angry
    - sad → sad
  - *Why stored corrections plus live guesses:* a correction must stick, while a guess should follow when a note is
    edited. *Other option:* store every day's mood. Rejected, because stored guesses go stale.
- **Life force** = min(100, Σ boost × 0.5^(days since the experience ended ÷ half-life)).
  - **Half-life:** 21 days.
  - **Boosts:**
    - travel: 25 + 5 per day away, at most 60
    - concert: 18
    - event: 14
    - nice thing: 9
    - inspiration: 6
  - **Size:** small × 0.6, medium × 1, big × 1.5. Travel scales by its length instead.
  - All of these are settings in `spirit_settings`, with the defaults in the code.
  - Planned experiences count only once they happen. With no experiences at all the value is blank, not 0.
  - *Why these numbers:* a two-week trip fills a little over half the battery and fades to a quarter in three weeks.
    A good month of evenings and a concert keeps it around 40–60. Nine quiet weeks bring it down to about an eighth.
  - *Other options:* a linear drain, which drops abruptly to zero; or a baseline floor, which would hide the "only
    work" stretch the brief wants to see.
- **The Spirit stat** (`PPPillars.spiritStat`): its value is life force when there is one, else the week's mood
  average. The display shows both: "good · calm · life force 62". The trend follows life force.
- **Tests:** `_Memory/tests/s1test.js`, 18 checks on made-up rows. They cover guessed vs confirmed, an empty week, a
  trip boosting the battery, a long empty stretch draining it, settings, and "fewer than five examples hidden".

## Step 2: connector

- **One summary per day, merged.** A save with the same card title replaces that card, so Claude can refine
  "how the day felt" later the same day.
  - Bullets-only callers still work, and their bullets are appended.
  - The Day page now shows one conversation entry per day. Before, it could show one per conversation.
  - *Other option:* keep one row per conversation and merge only when reading. Rejected, because the brief asks to
    merge into the day's summary.
- **The journal rule is enforced in code, not just in the instructions.**
  - `add_note` (`save_knowledge` kind journal) without `owner_asked: true` stores a suggestion instead of an entry,
    and still answers ok, so current callers keep working.
  - `edit_note` refuses without it.
  - Accepting a suggestion needs `owner_said_yes: true`, sent by voice or chat only after the owner says yes.
  - The page's own writes are the owner's clicks.
  - *Other option:* refuse `add_note` outright. Rejected, because it would break current callers.
- **Voice gets 4 new tools:** `spirit` ("how am I doing?"), `mood`, `experience` and `journal`. The voice `checkin`
  now really stores the mood (before, it only went into the note) and takes an emotion.
- **Connector version 2.2.0.** It deploys from master only, so these tools go live at the merge.
- **Tests:** `mcptest/spirit7.mjs`, 25 checks on made-up rows. The Work, People and Day connector tests pass, the Day
  test updated for one summary per day.

## Step 3: the Spirit page

- **Files:** `spirit/spirit.js` and `spirit/spirit.css`, on the shared look in a shadow root. The host
  (`renderSpirit` in index.html) loads the shared `spirit.js`, the matrix and the page. The old placeholder model is
  kept, unused. Version: SPIRIT_VER 1.
- **Spirit's own colour is a neutral:** dark grey `#3F3A33` in light mode, white `#F4F1EA` in dark mode. It is used
  for frames, focus, glow, the filled battery cells and the travel pins.
- **Emotion tokens:**

  | Emotion | Light | Dark |
  |---|---|---|
  | happy | #B07D0C | #B4881F |
  | calm | #1F8C6A | #33A47F |
  | sad | #3E66B8 | #6A8CDE |
  | angry | #A8452F | #C9684F |
  | anxious | #7B5BA8 | #9C80CF |
  | tired | #857561 | #9E8C70 |
  | overwhelmed | #8A3574 | #C254A8 |

  - Checked with the palette validator: lightness, CVD separation, normal-vision separation and contrast all pass.
    The one failure is low colourfulness for tired, which is a deliberate grey-brown as the brief asks.
  - Each emotion has a thin-line symbol: sun, two waves, drop, zigzag, spiral, crescent, three lines. Colour is never
    the only cue.
  - Angry uses a brick colour, but low days are drawn calmly: a low amplitude only fades the colour toward grey,
    never toward red.
- **Mood hero:**
  - Seven day buttons, each a disc in its emotion colour. Strength follows amplitude (−2 → 42 %, … +2 → 100 %); a
    guess has a dashed outline; a day with no data is hatched.
  - The week in words ("mostly calm, one tired day"), a trend arrow, and a context line with the watch's average
    sleep and stress, labelled "not part of mood".
- **Life force hero:**
  - A 10-cell battery, the value, a trend arrow and the one-sentence explanation.
  - A six-month line with experience pins: travel big and filled, concerts and events medium, small moments small.
    Each pin is focusable and opens the experience.
  - `[ Tune ]` edits the half-life and every boost, or puts the defaults back.
- **Mood year reuses the Time matrix.** `time/matrix.js` gained two optional hooks that Time does not use:
  `cell(day)` returns the cell's look and label, and `afterMonth()` draws an extra row. So the grid, keyboard, phone
  month view and tooltips are the same component. TIME_VER is now 9 so Time also gets the new file.
  - Under each month there can be a thin band for life force or sleep; the default is nothing.
  - Clicking a day opens it in Days.
- **Days:** a feed, newest first, 30 at a time.
  - Each day: the mood button (click to correct with five feeling chips and seven emotion chips; "Forget my setting"
    archives the correction), then personal cards first, then "Practical (n)" folded, with links to their pillar.
  - Journal entries are folded with a title line only. A pending suggestion has `[ Add to journal ]` and
    `[ Dismiss ]`.
  - `[ Hide text ]` blurs every summary, journal line, place and name on the page, remembered per device
    (`pp_spirit_hide`).
- **Experiences:** "Upcoming" (planned or future) first, then a grid filtered by type and year.
  - Cards show a type icon (plane, sound wave, calendar, star, spark), title, dates, place, people as initials, a
    1–3 dot size marker, and the first photo if any.
  - `[ Log an experience ]` and Edit share one form. A photo is resized to 1600 px and stored in the private bucket.
  - Archiving can be undone.
- **What lifts you:** for each experience type, and for each person in the Inner or Close band who shares
  experiences, the average mood in the three days after, against the usual mood.
  - Shown as bars around a centre line, with the number of examples.
  - Labelled "a pattern, not a cause". Anything with fewer than five examples is hidden and counted.
  - *Other option:* correlation scores. Rejected, because they read as causes.
- **Gentle by design:** no red, no streaks, no warnings. Empty sections say one short line.
- **Phone:** the hero cards stack, the views are full-width lists, and Mood year shows one month at a time (the
  matrix's own phone mode).

## Step 4: Character tile

- **`window.PPStats.get_spirit_stat`** reads the same tables as the connector and returns `PPPillars.spiritStat`. The
  tile shows "good · calm · life force 62" instead of "coming". HOME_VER is now 11, for the new pillars.js.

## Step 5: checks

- **`_Memory/tests/sp5test.js`, 94 checks, all passing,** on made-up rows (`_Memory/spirit_test.html`). It runs at
  1280×720, 1570×585 and 390×844, each in light and dark, with reduced motion in the dark runs. It checks:
  - **Display:** both hero cards; guessed days dashed, confirmed solid, empty hatched; the phone stacks the hero
    cards and shows Mood year one month at a time.
  - **Readability:** body text at least 14 px, labels at least 12 px (the life force months moved out of the SVG
    for this), and contrast at least 4.5:1.
  - **Keyboard only:** a day dot opens Days with focus on that day; a mood correction turns the day solid; Escape
    returns focus; arrow keys move between the tabs.
  - **The journal rule on the page:** a suggestion joins the journal only on `[ Add to journal ]`.
  - **The views:** personal cards come before the folded Practical ones; `[ Hide text ]` blurs and is remembered;
    Upcoming plans are listed; What lifts you hides anything with fewer than five examples.
  - **Errors:** no console errors.
  - **Scenarios, through the page itself:**
    - an empty week stays blank;
    - a two-week trip raises life force by 40 or more;
    - two months after it, life force is below half;
    - with no experiences at all, the battery shows "—", not 0.
- **Other suites:** the formula tests (`s1test.js`, 18) pass. So do the connector tests: `spirit7.mjs` (25) and the
  Work, People and Day connector tests. The Time redesign suite (`tm6test`), the depth suite and the People suite
  also pass. The first Time build's old suite (`timetest.js`) fails on a layout the Time redesign replaced; it is
  not affected by this work.
- **On real data,** in the signed-in app: the page loads with no console errors, and the Character tile shows the
  Spirit stat instead of "coming". These checks counted things only; no text was read.
- **Screenshots:** `_Memory/tests/shots/spirit/check-*` (git-ignored), with every text line blurred.

## Not done, or not checked

- **Nothing has been written to the real day summaries yet,** so the real Days feed and Mood year are mostly empty.
  They fill once Claude saves cards and check-ins with emotions arrive.
- **The connector tools go live only when v2 is merged** (the deploy runs from master).
- **Uploading an experience photo to real storage was not tried.**
- **What lifts you uses experiences only, plus the people linked to them.** Time with someone that is mentioned only
  in day cards is not counted, because cards don't link to people yet.

# Decisions: the Planner pillar (weekly planner and admin projects)

Branch v2, December 2026.

## Step 1: pillar change

- **Migrations** `20261212011000` (backup into `backup_20261212`) and `20261212011100` (the pillar change), with
  rollbacks. Dry run first in a rolled-back transaction: afterwards, 0 Planner rows and Skills visible again. Then
  applied.
- **The pillars table** gained `archived_at`.
  - Planner was added at position 7, with colour token `planner` and icon `calendar-check`.
  - Skills is archived and moved to position 99. Its rows and data are kept.
  - The sidebar, Home and the connector read only live pillars.
  - `PPPillars.ARCHIVED` keeps Skills so old rows can still be named.
- **Colour:** Planner takes the purple Skills had: `#6331A0` light, `#9E6CC6` dark (`--area-planner`, `--p-planner`).
  The same values as before, so the purple stays unique among pillars.
- **The area reading changed** (`pillar_from_area` in SQL, `PPPillars.fromArea` and `PPTime` in JS):
  - Maintenance, Home and Admin → Planner (they gave Time).
  - Growth, Learning, Self and Skills → Work, because learning happens through Work projects.
  - Time now owns no tasks. `PPPillars.timePart` always answers null and is kept for old callers.
- **Rows moved:**
  - What phase 1 put in Time (admin) → Planner.
  - Skills goals, projects and tasks → Planner. They were the driving licence goal, its 3 projects and 1 task, all
    errands.
  - The 2 Skills notes → Work. Both are about building this planner. *Other option:* Spirit (inspiration). Rejected,
    because they are working notes for a project.
  - Second pillars "skills" became "work".
  - The home-sale goal and its 2 projects (with 6 tasks) moved from Money to Planner, keeping Money as a second
    pillar. The brief names that sale as Planner's, and the money side still shows under Money. This was a one-off
    data update, not committed, because it is owner data.

  | | before | after |
  |---|---|---|
  | goals | 1 Time (admin), 1 Skills, 2 Money | 3 Planner, 1 Money, 0 Time, 0 Skills |
  | projects | 3 Skills, 2 Money | 5 Planner, 0 Money, 0 Skills |
  | tasks | 6 Time (admin), 1 Skills, 5 Money | 12 Planner, 0 Money, 0 Time, 0 Skills |
  | notes | 5 Time (admin), 2 Skills | 5 Planner, 14 Work (+2), 0 Time, 0 Skills |

- **Not sure, left where they are:**
  - a guarantee paperwork project filed under People. It is admin, but it is about a person; it can move with
    `project edit` or the Work template;
  - a long trip project for 2027 under People. It is better as a planned Spirit experience.
- **Routes:**
  - `#/skills` and the old `#/planner` (which went to the Command Center) both open the new Planner page, `#/plan`.
  - The section is called `plan` because the old Planner page still uses `plannerSection`.
- **Time:**
  - The Week tab is removed. `#/time/past/week`, a week bar in "Where the hours went", and `update({ zoom: "week" })`
    all open the Planner instead. Its code (`time/week.js`) stays, unused.
  - The day-score layer "Time (admin)" became "Planner", and the Skills layer is gone. Admin hours logged before
    still count, because old "time" hours feed the Planner layer.
  - TIME_VER is now 10 and HOME_VER 12.
- **Tests:** the Time suite (`tm6test`) now checks that Time has no Week tab and that a week link opens the Planner.
  It passes.

## Step 2: the weekly planner

- **Files:** the page is `planner/planner.js` and `planner/planner.css`. The week is built by
  `supabase/functions/_shared/planner.js` (`PPPlan`), on top of `PPTime`, the same code the connector uses. The host
  wires it up in `renderPlan`, `planFetch`, `planStatus`, `planMove` and `planAdd` in index.html. PLAN_VER is 1.
- **The week shows everything**, so the load is real:
  - tasks of every pillar;
  - events, habits and workouts;
  - one work block per work day, but only once "My week" is set. Before that, a line says so.
  - Each card names its pillar in text, plus its project or goal, the duration (or "default"), and its kind for
    non-tasks. The pillar colour is never the only cue.
- **States:** done cards are filled and struck through; open cards are outlined; waiting cards are dashed. An
  overdue card has a red corner mark.
- **Status: one click on the mark toggles done and open.** The ⋯ menu also offers waiting.
  - A repeating task's mark ticks only that day (`recurrence_done`).
  - Events, habits, workouts and work blocks show "planned", "past", "repeats" or "work block" instead of a status.
    *Why:* only tasks have a status in the data.
  - *Other option:* cycle open → waiting → done in one button. Rejected, because one click should not land on
    "waiting" by surprise.
- **Moving:**
  - Drag a task or a one-off event to another day. Planner tasks can also go to the "No date" tray.
  - Keyboard alternative: ⋯ → "Move to" (each day of the week, next Monday, or No date). Arrow keys move inside the
    menu, and Escape closes it.
  - Every move is one row, by id, with an undo.
  - Repeating items, habits, workouts and work blocks don't move.
- **Adding:** `[ + ]` under each day takes plain language. "call the landlord 10:00", "dentist at 3pm" and
  "pay rent 9.30" all become a Planner task with that time. A number without a time sign ("buy 2 lamps") stays in the
  title.
- **Overflow:** after 6 cards a day shows "+ n more", which opens in place.
- **Overdue from earlier weeks** collects behind a "n overdue from earlier" button above the week.
- **Counters:**
  - work hours against the "My week" target (work blocks up to today plus work events), or "set" when there is no
    target;
  - training sessions against the Health goal (`sessions_goal`);
  - social contacts (logged contacts plus People events up to today);
  - money moved in both directions, with the ring against a typical week of the last 8;
  - admin (Planner) tasks done of planned.
  - A counter filters the week to its pillar; choosing it again clears the filter.
- **Today's column** is raised and lit in purple.
- **Fit:** seven columns plus a 150 px tray fit the width without scrolling sideways.
- **Phone:** one day at a time (‹ › or swipe), with the counters on top in two columns.

## Step 3: admin projects

- **What counts as an admin project:** a project linked to Planner, or one with no own pillar under a Planner goal.
  - Open ones are raised cards. Each shows: an icon (click it to change it or upload one, the same picker as Work),
    the name, its goal, a status ring (solid active, dashed waiting, thin paused), the next deadline (the earliest
    open task date or the project's due date, from today on), the open task count, and a progress bar (done of all
    its tasks).
  - Waiting and paused projects are flatter and greyed, and a waiting one shows "Waiting on:" with its first waiting
    task, or "not noted yet".
  - Done projects fold into "Done (n)".
- **A card opens the standard project template** (the Work template, which takes any project): info bar, plus
  Overview, Tasks, Communication, Documents and Notes. Checked on real data.
  - The sidebar then marks Work while the template is open. *Other option:* a copy of the template under Planner.
    Rejected, because two templates would drift apart.
- **`[ + Project ]`** creates a Planner project with status active and an info bar of status and progress.
- **Icons:** four thin-line icons were added to the shared set: steering wheel, house with a key, floor plan,
  stacked sheets.
- **Seeded from what is in the planner, not invented.** The 5 Planner projects are:
  - the 3 driving-licence projects, each given the steering wheel;
  - the home-sale project, given the house with a key;
  - the ownership-transfer project, given the stacked sheets.

  The icons were set by a one-off data update, not committed.
- **No project exists for the flat, the sublet or unpacking.** Those are tasks under the "clean and organised home"
  goal (now Planner) and loose tasks; they show in the week and the tray. A flat project can be added with
  `[ + Project ]`, and its tasks moved into it in the template.
- **Not sure** (also listed in step 1): the guarantee paperwork project (People) and the 2027 trip (People) were left
  where they are.

## Step 4: Planner stat and the Character tile

- **`PPPlan.stat` gives:** this week's Planner tasks done and planned, every overdue Planner task (this week's and
  older ones), and last week's done count for the trend.
- **`PPPillars.plannerStat`** turns that into the stat contract. Display: "2 of 5 · 1 overdue". Label: "admin tasks
  done this week". The note names the overdue count, never a task title.
- **`window.PPStats.get_planner_stat`** (index.html) reads it on the page with the same fetch as the Planner page.
  The Character tile shows it in purple in Skills' old place, 7th. Checked on real data: 7 tiles, Planner is not
  "coming", and there is no Skills tile.
- **`shared/areas.css` went to `?v=4`,** so the new Planner colour reaches every page. HOME_VER is 13.

## Step 5: connector

- **Existing tools keep working and take `pillar: planner`.**
  - "maintenance" (an old area) reads as Planner, and "skills" reads as Work.
  - The day-card pillar list accepts planner, and still accepts skills for current callers.
  - The instructions now describe Time as a lens with no tasks, Work as the job, Planner as personal life and
    admin, and Skills as parked.
- **New: `get_week(week?)`** returns the week exactly as the Planner page builds it.
- **Voice `week` now speaks the Planner summary,** with Time's free-hours sentence after it. *Why:* the brief asks for
  the Planner summary, and the free hours were what "week" said before. *Other option:* a second voice tool. Rejected,
  because "how's my week" should be one answer.
- **Connector version 2.3.0,** with 129 owner tools and 26 voice tools. It goes live when v2 is merged (the deploy
  runs from master).
- **Tests:**
  - `mcptest/planner7.mjs`, 9 checks, all passing.
  - The Work, People, Spirit and Day connector tests still pass, with their tool counts updated.
  - The Work test now sets Spirit as a second pillar instead of Skills, because Skills reads as Work now.

## Step 6: checks

- **`_Memory/tests/pl6test.js`, 84 checks, all passing,** on a made-up week (`_Memory/planner_test.html`). It runs at
  1280×720, 1570×585 and 390×844, each in light and dark, with reduced motion in the dark runs. It checks:
  - **Display:** the date numerals, five ring counters, seven columns with today lit (one day on a phone), no
    sideways scrolling, every card naming its pillar, and the No date tray.
  - **Readability:** body text at least 14 px, labels at least 12 px, contrast at least 4.5:1.
  - **The counter filter:** it shows only its pillar, and choosing it again clears it.
  - **Status:** each of the 14 status buttons, clicked one by one, changes only its own card and then changes it
    back. Every click is one save, by key.
  - **Overflow:** "+ n more" opens in place.
  - **Dragging:** dragging a card moves only that card, with one save.
  - **Keyboard only:** the ⋯ menu opens with focus inside, arrow keys move through it, and Escape returns focus.
    "Move to…" moves a card. `[ + ]` adds "call the landlord 10:00" as a Planner task at 10:00.
  - **Reduced motion:** today's column does not lift.
  - **Phone:** ‹ › step through the days.
  - **Admin projects:** they show icons, waiting projects say what they wait on, done ones are folded, it is a list
    on a phone, and a card opens the template.
  - **Errors:** no console errors.
- **Found and fixed while checking:**
  - The ⋯ menu kept focus on its button instead of moving it inside.
  - The project template looked like Work for admin projects. It now follows the project's pillar: Planner purple
    and a `[ Planner ]` back button. The sidebar still marks Work while the template is open (see step 3).
  - Work's icon file was cached without the new icons (WORK_VER is now 10).
- **On real data,** in the signed-in app:
  - The Planner page loads (7 columns, 5 counters, 5 projects, 4 tasks in the tray) with no console errors and no
    sideways scrolling.
  - `#/skills` lands on the Planner, Time shows only Life and Year, and the Character page shows Planner in purple
    and no Skills.
  - The Work suite (`wk7test`) and the Time suite (`tm6test`) still pass.
- **Screenshots:** `_Memory/tests/shots/planner/` (git-ignored), with the made-up week and one real project page,
  blurred.

## Not done, or not checked

- **The connector tools go live only when v2 is merged** (the deploy runs from master).
- **Drag and drop was tested with drag events in the page,** not with a real mouse drag. The keyboard "Move to"
  covers the same move.
- **Habits can't be ticked from the week yet.** Their tick lives in the tracker, so habit cards show "repeats".
- **No status, move or add was tried on real data.** The checks used the made-up week, so real tasks stayed as they
  were.

# Decisions: Health, Money and Time improvements

Branch v2, December 2026. Before and after screenshots use the test pages with made-up data
(`_Memory/tests/shots/hmt/`, git-ignored).

## Step 0: the depth look

- **The depth tokens already exist and are applied on Health, Money and Time on v2.** They came from the visual depth
  pass: elevation levels, inset wells, the pillar-colour glow on hover and active, and engraved frames, all in
  `shared/ui/tokens.css`, `components.css` and the page stylesheets. The "before" screenshots show them.
- **The live site is master, and the depth pass is on v2, not merged yet.** That is why the live pages still look flat.
  Nothing was duplicated. The new parts of this brief (sparklines, number-first cards, the planner grid) use the same
  tokens: sparklines sit in inset wells, small icons in engraved wells, and hover glows in the value's colour.
  *Other option:* add a second set of tokens. Rejected, because two depth systems would fight.

## Step 2: Health

- **Coloured top numbers.** The thresholds live in one place, `PPHStrip.BANDS` in `health/strip.js`:

  | Number | Good | Okay | Poor |
  |---|---|---|---|
  | Readiness | 70 and over | 50–69 | under 50 |
  | Body Battery | 60 and over | 30–59 | under 30 |
  | Sleep | 80 and over | 60–79 | under 60 (Garmin's own bands) |
  | Stress | 25 and under (Garmin "rest") | 26–50 (Garmin "low") | over 50 |

  - Weight is never judged. It shows its trend (↗ up, ↘ down, → steady, against the 30-day average) in neutral ink.
  - The value is drawn in its colour: dark green, mustard or brick in light mode, lighter tones in dark mode, all at
    4.5:1 or better. The word "good", "okay" or "poor" is written beside it, and the tile has a matching left edge.
    Colour is never the only cue.
- **Sparklines.** Each tile has a 30-day line in an inset well, with the 30-day average as a faint dashed line and
  today's point (or the latest one) marked.
  - Hovering a stretch of the line shows that day's date and value.
  - Focusing or hovering a tile shows the 30-day range, and its accessible name reads the value, the band, the date,
    the average and the range.
- **Weight:** an old weigh-in (over 7 days) fades and keeps its date. It now offers "Weigh in", which opens
  Measurements, where weight is logged. A fresh weigh-in offers "History".
- **The 3D body:**
  - It now opens at a three-quarter front view (30° around, 12° above, instead of 45° around and 30° above), framed
    larger (camera distance 0.6 × the body's height instead of 0.66).
  - It sways slowly between front and side, ±30° over 40 s, instead of turning all the way round. *Why:* a full turn
    showed the back half the time, and the brief asks for no view from behind.
  - The first drag, zoom, click, key or view button stops it for good. Reset brings the sway back. Hovering only
    pauses it.
  - Reduced motion: a still three-quarter view.
  - On short screens (585 px tall) the body is limited by the space left under the stat strip.
- **Area cards lead with a number.** The shared card got a number-first variant (`PPUI.door` with `figure`): the
  figure in large mono, the icon at 40 px in an engraved well beside it, and the context line under it. On short
  screens the context line moves beside the figure.
  - Training: "2 of 3" with "sessions this week", or "Paused" with the reason.
  - Rest: "Sleep 74" with "last night".
  - Medical: "Sick" with "since …", or the next appointment.
- **Food:** this week's logged meals, for example "3 meals" with "this week · last: lunch, 13:00 · 1,100 kcal today".
  With nothing logged it says "No meals yet" with "Tell Claude what you ate".
- HEALTH_VER is now 30. The Health suite passes, after one check was updated for the band word.

## Step 3: Money

- **Bank marks are monograms, not logos.**
  - Fetching the official logo files from the banks' brand pages means downloading files from the web, which needs
    your explicit yes. Bank logos are also trademarks. So, as the brief allows, each bank gets a neat monogram in its
    own colour:
    - Berliner Volksbank: "VB" on blue `#0066B3`
    - Scalable Capital: "SC" on near-black `#14161C`
    - DKB: "DKB" on blue `#148DEA`
    - Consors Finanz: "CF" on blue `#00589B`
  - Any other bank gets a neutral monogram from its name.
  - They sit in front of each bank's name in Accounts.
  - Say the word and I'll fetch the official SVGs (file names and sources listed before downloading) and swap them
    in. The marks are in one place (`BANK_MARK` in `finance/money.js`).
- **A colour per spending category.**
  - Eight calm colours (`--mc-0` … `--mc-7`, light and dark), with no red, because red means bad.
  - The first six are the colour-blind-checked palette from People; olive and slate are added.
  - Each category keeps one colour everywhere: the circles, its chip in transaction lists, and the To check list. The
    colour comes from the category's place in the alphabetical list of every known category, so it never moves when
    a month has fewer categories. A 9th category reuses a colour, and its name is always written.
  - Flexible circles are dashed and lighter, so the fixed/flexible split doesn't depend on colour.
  - With their own fills the circles used to overlap visibly, so the packing now leaves a small gap (it used to
    overlap them by 14%).
  - The monthly income/spending bars keep their fixed/flexible colours, because those are groups, not categories.
- **Archiving done actions.**
  - A done action shows `[ Archive ]`. Archiving sets `archived_at` (the column already existed, so no migration was
    needed) and moves the action into a folded "Archived (n)" list under My actions, where each item has
    `[ Restore ]`.
  - Both can be undone, and nothing is deleted.
  - The page now also reads archived done actions (`archived_at is null or status = done`), so the list survives a
    reload.
- **Number-first cards:**
  - Accounts: "10 accounts", with "all read" or "n need a read".
  - Spending: the amount with the month.
  - Loans: the amount owed, with the payoff date.
  - Savings: the total, "together".
  - The icon is small beside the figure. Amounts still blur with Hide €, and the card's accessible name says "amount
    hidden".
- **Unread accounts:** when net worth says "incomplete", the yellow card lists each unread account with its last read
  ("Consors Finanz Sample Instalment Credit · never read").
  - Each has a link to that bank's sign-in page. The tooltip says to sign in, then ask Claude to read it.
  - A line explains the same in words, and "See them in Accounts →" opens the Needs a read list.
  - The page stays read-only.
- FINANCE_VER is now 15. The Money suites pass (`mx6test`, `moneyactions`), after two checks were updated for the new
  wording.

## Step 4: Time › Life

- **Lanes follow the pillars:** Places, Study and work, People, Health, Money, Spirit, Projects, each in its pillar
  colour. Places keeps its orange (Time) and Projects keeps each project's own pillar colour.
  - Education and work chapters are both in the Work colour now, because Skills is parked. The tooltip still says
    which one it is.
  - What goes where:
    - Money: money chapters and milestones, plus one tick per transaction (counted, never amounts) and per money task.
    - Spirit: Spirit chapters and milestones, plus journal notes and mood check-ins as ticks. Notes used to tick on
      Places.
    - Health, People and Spirit tasks now tick on their own lanes instead of Projects.
  - Ticks are sized per lane, so the many transactions don't shrink everything else. Transactions also weigh less
    when the compressed scale decides how wide a year is.
- **Spirit highs and lows.**
  - The Spirit lane has a baseline. A milestone or chapter with direction `high` lifts the line above it, and `low`
    dips it below. The distance follows its strength: 1 small, 2 medium, 3 big.
  - A milestone is a smooth bump with its station at the top. A chapter is a raised or lowered stretch with a station
    at each end.
  - Hard moments are drawn in a darker, quieter slate: `#3B4A5E` in light mode, `#9AA3B2` in dark. Never red. They
    get no burst rings, and their label hangs below.
  - Position is the first cue and colour the second. The list for screen readers says "a high moment" or "a hard
    moment".
  - **Nothing is invented.** Only milestones and chapters you gave a direction are drawn this way. Your real data has
    none yet, so the Spirit lane shows its baseline and ticks until you add some by voice ("add a Spirit milestone:
    …, high, strength 3").
  - Other options I considered:
    - A mood line drawn from daily check-ins. This would turn data into "moments" you never named.
    - Red for lows. The brief rules it out.
- **The tools can record it.** This needed a migration, with a backup first:
  - `20261213012000_life_backup` copies `milestones` and `life_chapters` to `backup_20261213`.
  - `20261213012100_life_spirit`:
    - adds kinds `money` and `spirit` to both tables;
    - adds `direction` (high/low) and `strength` (1–3) to both, all empty.
  - Rollbacks are in `supabase/migrations/rollback/`. The rollback sets new-kind rows back to `other` and drops the
    columns.
  - The dry run (with a test row and the rollback, inside a rolled-back transaction) passed before the real run. No
    existing row changed.
- **Connector 2.4.0:**
  - `milestone` and `chapter` take `direction` and `strength`. A direction alone makes a new milestone a Spirit one.
    `null` clears it.
  - The voice `milestone` tool takes them too.
  - Tool names and counts are unchanged (129 owner, 26 voice).
  - The test `mcptest/life4.mjs` passes with made-up rows.
  - It goes live when v2 is merged and deployed (deploys run from master only).
- **Clear segments.**
  - Every chapter, project and period has a small station at its start, and at its end once it has ended. An ongoing
    one has no end station.
  - Where one segment ends and the next begins on the same line, a short tick crosses the line with a small gap, and
    the stations step aside from each other.
  - Names now sit just above their line, never on it. They are only drawn where there is room above the line and
    nothing (a station, another name) is in the way. Otherwise the hover tooltip shows them.
- **Crowded labels:**
  - Big stations get labels first, in rows above (upper lanes) or below (lower lanes).
  - Medium stations (trips, savings, Spirit strength 2) then get one only where a row is still free.
  - The rest show on hover or focus.
  - Labels never overlap and are never cut off: checked at 1440×900, 1570×585 and 1280×720 (`lf4test.js`), and at
    ten zoom levels (`tm6test.js`).
- **Fill the screen.**
  - The zoom tabs and the map controls now share one row, and the legend is one short line.
  - The map takes all the height left under them. Its lanes spread over that height, in proportion to how many lines
    each one has, and the Spirit lane gets room for its highs and lows.
  - There is no page scroll at 1440×900, 1570×585 and 1280×720.
  - On a phone, where the controls stack, the map keeps a minimum height and the page scrolls.
  - The map fits itself again when the window or the legend changes size.
  - Opening a station's panel doesn't shrink the map: the panel opens below and the page scrolls to it.
- **Empty lanes:** before a lane's first data, it is only a faint dotted guide line. The engraved channel and the
  solid rail start at the first data. A lane with no data at all has a fainter name in the gutter.
- TIME_VER is now 11. Both Time suites pass (`tm6test`, `lf4test`).

## Step 5: Time › Year

- **Larger cells that fill the screen.**
  - The 12 month rows share the height left on screen under the year switch and layers. Each cell is 18 to 52 px
    tall: about 41 px at 1440×900, and 18 px at 1570×585, where there's little height to share.
  - The cells fill the width as before. The "Where the hours went" card stays below the grid, so it scrolls into
    view.
- **More space between months than between days:** 9 px between month rows, 2 px between days.
- **Consistent shapes:**
  - Every day is the same rectangle.
  - The pillar strips used to vary in height ("how full the day was"). Now they always fill the cell. A day with fewer
    hours is lighter instead (from 45% at no hours to full colour at 12 hours or more).
  - The legend says "strip width = share of the day's hours · lighter = fewer hours".
- **No extra labels.**
  - The day-number row (1, 5, 10 …) is gone. Only the month names stay.
  - Hover or focus shows the date and each pillar's hours, as before.
- **Skills is out of the legend and the layers.** Its place in the layers goes to Planner, which has a day score.
  Hours still stored as Skills count as Work, because Skills is parked.
- **The Day page gets a [← Back] button.**
  - It appears only when a day was opened from the Year grid, and returns to the same year and the same layer. Its
    accessible name is "Back to the Year grid, 2025".
  - Opening a day from the grid now adds a history entry (`#day/<date>`), so the browser's back button returns to the
    grid too, also with the same year and layer.
  - Opened from anywhere else, the Day page has no Back button.
  - The Day page itself is unchanged otherwise.
- TIME_VER is 12 and DAY_VER is 5. A broken build was briefly cached as v11 in my own browser during testing, so the
  version went up again.
- Checks pass: `tm6test`, `daytest`, and `lf4test` (now with the Year grid). The Back button was tested in the real
  app: grid → day → Back, and grid → day → browser back. Both returned to 2025 with the Health layer.

## Step 6: Present and Future

- **Present is the old Today view in the new look, by pillar.**
  - The Command Center's Today view (the ring, the main thing, today's list) keeps all its behaviour. Present mounts it
    in a new pillar mode.
  - Every row, chip and filter now says its pillar (Health, Money, Time, Work, People, Spirit, Planner, or "No
    pillar") instead of its old area. The pillar is read from the area text with the one shared mapping
    (`PPPillars.fromArea`, the same as `pillar_from_area()` in SQL):
    - Maintenance → Planner
    - Growth → Work
    - Finance → Money
    - Relationships → People
    - Career → Work
    - Sol → Spirit
  - The pulse tile that said "Growth" now says "Knowledge" (the data part it opens), in a neutral colour, because
    Growth isn't a pillar.
  - The new look comes from the shared tokens (`shared/ui/tokens.css`):
    - the paper surfaces and frame lines;
    - mono uppercase labels and square-cornered buttons;
    - the display face for the headline;
    - the depth shadows.
  - Pillar mode is switched on per mount (`pillars: true`). The Command Center keeps its old area view wherever it is
    still used, so nothing else changes.
  - COMMAND_VER is now 20.
  - The test page now mounts the real Today view with invented rows (`?oldtoday=1` shows the old one), so Present has
    real before/after screenshots.
- **Future: undated goals are clickable.**
  - The "12 of 13 goals have no due date" note stays (the test page says 4 of 7).
  - Each undated chip now says "+ date". It opens the goal with its edit form at the date field. If the goal is marked
    ongoing, the date field is locked, so the "ongoing" box gets focus instead: untick it, then set the date.
  - Escape closes the form without saving. Checked in the real app without changing any goal.
- **edit_goal sets a date by voice.**
  - It worked before, but only with the exact id, and a date on an ongoing goal left it ongoing, so it never became a
    bar.
  - Now:
    - `id` also takes the goal's title. An exact match wins, then a unique partial match. If more than one goal
      matches, it's refused and the matches are listed, never guessed.
    - `due` must be `YYYY-MM-DD`.
    - A date ends "ongoing".
  - Tested with made-up rows in `mcptest/goal6.mjs`. Tool names and counts are unchanged. This is part of connector
    2.4.0.
- **Work hours stay unset.** "Assumed" and the "Set your work hours" link are untouched (checked in the real app).
- **Life and Future: the TODAY tag has its own room** above the axis. Before, the lowest label row could cover it.
- TIME_VER is now 14.

## Step 7: checks

- **Suites, all passing:**
  - `hx7test` (Health)
  - `mx6test` and `moneyactions` (Money)
  - `tm6test` (Time: every tab at 1280×720, 1570×585 and 390×844 in light and dark, no sideways scroll, no console
    errors; keyboard; reduced motion)
  - `lf4test` (Life and Year: one screen, lanes, the wave, labels not overlapping or cut, at 1440×900, 1570×585 and
    1280×720)
  - `daytest`
  - `cctest` (Command Center, unchanged in its own view)
  - Connector tests `mcptest/life4.mjs` and `goal6.mjs`. The old `time7.mjs` count checks (118/21) were already out
    of date before this round.
- **Real app, at this screen size:**
  - Life does not scroll. In the real app it did at first: the Time page had a full-screen minimum height, and the
    app's main area adds 70 px of padding. The minimum height is dropped for Life, and the map now counts the
    padding around it. TIME_VER is now 15.
  - Real labels stagger with no overlap.
  - The Year → Day → Back route works.
  - The undated goal chip opens the goal's form without changing anything.
- **Reduced motion:** the 3D body doesn't sway, the Life map doesn't animate its zoom, and the Health views jump
  instead of gliding.
- **Contrast:**
  - The Spirit low tone is about 8:1 on the light paper (`#3B4A5E`) and about 7:1 on the dark ground (`#9AA3B2`).
  - Segment names sit on a paper backing in a darkened pillar colour.
  - Text sizes stay at least 14 px for body and 12 px for labels.
- **Screenshots:** before/after for every changed page, light and dark, at 1440×900 and 1570×585, all made-up data.
  Present's "before" is the old Today view mounted from the same test rows (`?oldtoday=1`), because the old test page
  only had a placeholder there.

# Decisions: Data pass, then Work, People and Spirit (4 Dec 2026)

## Step 0: audit

- The audit is in `DATA-AUDIT.md` (counts only).
- Most of 1.1 already existed. `pillars` is a real table (key = id, colour token, order, Skills parked), and goals,
  projects, tasks, events and notes already link to it with `pillar` and `second_pillars`.
- So nothing was duplicated. Only the gaps were filled.

## Step 1: data

- **1.1 Pillars.**
  - `habits` and `day_summaries` get the same `pillar` / `second_pillars` link.
  - Habits take their goal's pillar: all 16 are now linked.
  - A day summary takes its first card's pillar, and the other cards' pillars become second pillars. There are no
    rows yet.
  - Empty stays empty, which shows as "No pillar". The old text columns are kept.
  - The brief's own area mapping differs on one point: it reads Growth as Spirit or Skills. Earlier, the Planner
    brief had set Growth → Work.
    - Only empty rows are backfilled, and no empty row has a Growth area.
    - So nothing depends on that difference today, and I kept the Planner mapping (it is the one in
      `pillar_from_area()` and `PPPillars.fromArea`).
- **1.2 Day summaries that link.**
  - New private table `person_moments`. Each row holds:
    - person, date, source and its id, a one-line summary;
    - tone (positive, neutral, strained, conflict);
    - `is_contact`, status (matched, unmatched, dismissed);
    - for unmatched names: `name_said` and `candidates`.
  - It has the same owner-only RLS as notes.
  - `people.aliases` was added for matching.
  - A moment marked as a real contact also moves `last_contact_at`, so the existing contact history (read from the
    activity log) keeps working.
  - **Connector 2.5.0:**
    - `save_day_summary` cards take `pillar`, `second_pillars`, `goal_ids`, `project_ids` and `people` (name or id,
      tone, a line, contact). Each person becomes a moment.
    - New tool `log_person_moment`. `log_contact` is unchanged.
    - `get_person_context` returns the recent moments, the closeness, where it came from, and the suggestion.
  - **Names are never guessed.** Matching tries, in order:
    1. full name or alias, any case;
    2. a unique single word of a name.
    
    Anything else is stored as unmatched with its candidates, and listed under "Who's this?" on People until you pick
    one or set it aside.
- **1.3 Closeness.**
  - `people.closeness` (0–100) decides the band: inner 85+, close 65–84, good 40–64, wider 15–39, outer below 15. It
    also decides the place inside the band (higher sits further in) and the brightness.
  - `circle` stays, kept in step by a trigger.
  - Backfill from circle (90 / 75 / 55 / 30 / 10), marked "from circle": 108 of 141 people.
  - The 33 people without a circle were left empty, because nothing is invented. They sit in Wider, fainter, until you
    give a number.
  - `set_relationship` takes `closeness`. A circle alone sets the middle of that band (92 / 75 / 52 / 27 / 7).
  - Quality now only styles lines.
  - **The suggestion** is one documented function, `PPPeopleScore.suggestCloseness` in `_shared/people.js`. Its
    rules, first match wins:
    1. Lower by 10 after a conflict, or two strained moments, in 30 days.
    2. Lower by 10 when closeness is 65+ and there has been no contact for 3 × your rhythm (or 180 days without one).
    3. Raise by 10 when closeness is under 65 and there were 4+ good moments or contacts in 30 days.
  - It never applies itself. [Apply] or [Dismiss] is yours. A dismissal is remembered for 30 days for the same
    direction and number.
  - The computed connection score stays as history and as an input to the suggestions. It no longer moves anyone.
  - Pins and band-move arrows are gone from the map, because the band follows your number now. The pin tool still
    works and is simply not drawn.
- **Migrations:**
  - `20261214013000_datapass_backup` (backup to `backup_20261214`)
  - `…013100_pillar_links_more`
  - `…013200_person_moments`
  - `…013300_closeness`
  
  Each has a rollback in `supabase/migrations/rollback/`. The rollbacks copy new data into the backup schema before
  dropping anything. A dry run with all rollbacks, in a rolled-back transaction, passed before the real run.

## Step 2: Work

- **A fixed tree.**
  - No zoom, no panning, no dot grid, no dragging of nodes. Saved drag positions are no longer used.
  - It always fits the width at full size. Goals sit side by side and wrap into a new row when they don't fit.
  - A tree taller than the screen scrolls down, never sideways.
  - I first scaled the whole tree down to fit the height as well. At 0.62 the text fell to about 8 px, which breaks
    the 12 px rule, so readability won.
  - "+ n more" opens a column in place. The loose tasks tray stays. Dragging a card onto a project still works,
    because it is a move, not a pan.
- **Priority shades:**
  - high deep orange with white text;
  - medium mid orange with ink;
  - low light orange with ink;
  - done pale;
  - waiting adds a fine stripe.
  
  Contrast checked: light 7.6, 9.3, 14.3 and done 6.2 to 1; dark 6.2, 7.3, 11.6 and done 5.8 to 1. P0/P1 count as
  high, P2 or no priority as medium, P3 as low. Each card's accessible name says the priority.
- **Timeline tab** ([Tree] [Timeline], `work/gantt.js`):
  - project bars grouped under their goal, from the start (or creation) to the due date;
  - deadline flags and milestone diamonds;
  - a today line;
  - an "Undated" row with the count, as chips;
  - Month or Quarter windows with ‹ › and Today;
  - it fits the width, and every bar, mark and chip is a button that opens the item.
- **Waiting projects.**
  - "Next" was the earliest upcoming date (the due date, an open deadline task or a milestone), whatever the status.
    A waiting project with a 31 Dec due date therefore said "next 31 Dec".
  - Now only active projects get a next date. Waiting and paused projects say their status, in the tree and on the
    overview cards.
- WORK_VER is now 11.

## Step 3: People

- Five bands (Outer added), decided by closeness. Band names stay faint on the rings.
- Names show on hover or focus only, as dots plus "You", with the number ("Lena Hartwig · 90"). A search still
  highlights, and also shows the names it matches. Linked people stay quiet until pointed at.
- The number is shown:
  - on hover;
  - in the profile, as an editable 0–100 field that saves with Enter or Save;
  - in the table, as a sortable Closeness column beside the computed score.
- The profile has Moments, with tones as words plus shapes (never colour alone). The computed reading is folded under
  "How the planner reads it".
- **Strain marks:** a recent (30-day) strained moment draws a dotted line from You to that person, and a conflict a
  heavier dashed one, each with a title. Tie lines between two people keep their own quality styling.
- Needs attention has the suggestions first, with [Apply] / [Dismiss]. "Who's this?" sits above it.
- PEOPLE_VER is now 15.

## Step 4: Spirit

- The mood card is now a two-week line graph:
  - one point per day with a mood, coloured by emotion and sized by intensity;
  - guessed days are hollow and dashed;
  - days without a mood are gaps, never zero.
- Each point is a real button. Hover or focus shows the day, the mood, the emotion and the note's first line. Enter
  opens the day.
- The context line stays.
- SPIRIT_VER is now 2.
- Your real data has no mood in the last two weeks, so the live graph shows 14 gaps until there are check-ins.

## Step 8: checks

- **`dp9test.js`**, all passing:
  - the three pages at 1280×720, 1440×900, 1570×585 and phone, light and dark: no console errors, no sideways scroll;
  - People: bands, hover, search, strain lines, Who's this, keyboard-only open and set, table sort;
  - Work: no controls, shades, Waiting, + n more, Timeline windows;
  - Spirit: points, gaps, focus tip.
- **Connector:** `mcptest/dp8.mjs` (made-up rows):
  - "Lara is 95";
  - a circle alone;
  - a moment by alias that also counts as a contact;
  - an ambiguous name kept unmatched with two candidates;
  - a day summary with a conflict and an unknown name;
  - context with moments and the suggestion.
  
  The older connector suites pass, with their tool counts updated to 130.
- **Real data:**
  - "Sam is 95" was **not** applied. Six people have Sam in their name, and none has it as their full name or an
    alias, so the rule "never guessed" applies, and the tool itself would refuse and list them.
    - Exactly one of them is marked as your partner, but I didn't choose for you.
    - Say "Sam means the one who is my partner" and add it as her alias, or tell Claude her full name, and it's one
      call.
  - I did **not** save a made-up conflict into your real day summaries. Inventing a conflict about a real person
    would break "don't invent data". It was tested end to end with made-up rows instead.
  - The live connector only gets 2.5.0 when v2 is merged and deployed.
- **Superseded old checks:** a few old checks in `pp8test` and `wk7test` test the old design (4 bands, always-on
  names, pins, dragging, Tidy), so they now fail by design.

# Decisions: Follow-up (Admin rename, pillars, logos, Work fit, habit purge), 4 Dec 2026

## Step 0: cache

- **The cause:**
  - The service worker (`sw.js`) served `index.html` network-first already.
  - Every other same-origin file (all app scripts and stylesheets) was cache-first and kept forever. Any file whose
    URL had no fresh `?v=` stayed old until a hard refresh, and so did files loaded with a version that wasn't
    bumped.
- **The fix:**
  - Code files (`.js .mjs .css .json .html .svg .md`, and anything with a query string) are now network-first.
  - The fetch uses `cache: "no-cache"`, so the browser revalidates with the server. An unchanged file is a cheap 304,
    and GitHub Pages' 10-minute HTTP cache can't serve a stale copy.
  - The cached copy is used only offline. Icons, images and fonts stay cache-first.
  - The cache name now carries a `BUILD` stamp (`planner-shell-v7-2026-12-04-v2-followup`), and old caches are dropped
    on activate. Bump `BUILD` on a release to clear old copies, but a new deploy shows on a normal reload even if you
    forget.
- **Tested** (`_Memory/tests/swtest.js`): with the service worker in control, a file changed on the server shows up on
  the next plain fetch, and only the new cache remains.
- **Other options:**
  - Bump every `?v=` on every build. This is fragile: one forgotten file means stale code.
  - Remove the service worker. That loses offline start and push notifications.

## Step 1: Planner is now Admin

- **The key changed too, not only the label.**
  - `planner` became `admin` in the `pillars` table (name "Admin", colour token `admin`). Every linked goal, project,
    task, event, note, habit and day summary followed through the foreign keys' ON UPDATE CASCADE: 50 tasks and 6
    projects, among others.
  - `second_pillars` lists were updated, and `pillar_from_area()` now returns `admin`.
  - Migration `20261215014100_pillar_admin`, with a rollback that renames everything back. The backup is in
    `backup_20261215`.
  - The other option was to keep the key `planner` and change only the name. The brief asked for the token names and
    the connector value to change, so the key moved too.
- **Kept:**
  - the purple;
  - the page content (the weekly planner with ring counters, admin projects below);
  - the position;
  - the stat tool's name, `get_planner_stat`, so no tool was renamed.
- **Aliases, so nothing old breaks:**
  - `planner` is accepted wherever a pillar comes in (the connector, `PPPillars.parse`/`of`, Time's readers, the
    Command view), and is stored as `admin`.
  - The CSS keeps `--p-planner` and `--area-planner` as aliases of `--p-admin` and `--area-admin`, and `.p-planner`
    still styles.
- **Routes:** Admin lives at `#admin`. `#planner` and `#plan` land there and the address becomes `#admin`. The
  section's internal id stays `plan`, following the "ids kept" rule from the sidebar work.
- **Where it now says Admin:**
  - the sidebar, the Home tile, the page title, the task and tray labels;
  - Time's Year layers and legend, Present's filters and tags, the Life map's colours;
  - the connector's descriptions and instructions.
- **Also fixed: "Maintenance · no pillar" on Present.**
  - The data already had pillars. The Today view guessed each row's pillar from its old area text, and the helper it
    needed wasn't loaded on that page.
  - Now each item carries its stored pillar, the view uses it first, the helper is loaded with the view, and the old
    area name is never shown (only a pillar name, or "No pillar").
- **Habits can be added by voice.** The `habit` tool had no way to create one (the app's own habit form had already
  been removed), so `habit` gained `add`: title, schedule, time, duration, pillar. It creates the habit with its own
  tick list. Without it, "add habits back by voice later" wouldn't have been possible after the purge.
- Versions: TIME_VER 16, COMMAND_VER 21, WORK_VER 12, PLAN_VER 3, HOME_VER 14, areas.css v5.
- Tests: `mcptest/fu1.mjs` (admin, the planner alias, an old area, a day summary card, habit add), plus the updated
  `planner7.mjs`, `pl6test` and `tm6test`.

## Step 2: pillars for old-area items

- **What the data needed.** Before the backfill, every live goal, project, event and habit already had a pillar. So
  did every task with an area. The gaps:
  - 4 notes with area Growth: the life "Milestone:" notes;
  - 5 tasks with no area at all.
  
  The "Maintenance · no pillar" on Present was the page problem fixed in step 1.
- **Backfill** (`20261215014200_pillar_backfill`):
  - Rows with no pillar but an old area get one: Maintenance → Admin, Career → Work, Finance → Money, Health →
    Health, Relationships → People, Sol → Spirit.
  - Growth goes to Skills when the title is about learning, otherwise Spirit. This is the new `pillar_for_item()`,
    a word list in English and German.
  - Habits without a pillar take their goal's.
  - The old area columns stay as the fallback.
  - The rollback empties exactly the links that were empty in `backup_20261215`.
- **Counts:**

  | Pillar | Moved |
  |---|---|
  | Spirit | 4 (the milestone notes) |
  | Admin, Work, Money, Health, People, Skills | 0 |

  Still "No pillar": 5 tasks, which have no area. Goals, projects, events, notes and habits: 0.
- **The Growth decisions** are listed by title in `_Memory/growth_decisions.md`. That file is outside version control
  because task titles are personal and this repo is public. All four were life milestones, so Spirit.
- **Going forward:** `pillar_from_area()` and `PPPillars.fromArea` read Growth as Spirit, and Learning and Skills as
  Skills. This replaces the Planner brief's Growth → Work, as this brief asks.
- **Where it shows:** Present, the Admin week, Time and Work show pillar names and colours. The Day page never showed
  areas. The remaining area-labelled lists belong to legacy pages that are no longer in the navigation.

## Step 3: real bank logos

- **Downloaded** (from each bank's own website, as asked) into `finance/logos/`, shown at badge size (22 px):
  - **Berliner Volksbank:** the site's favicon, from the image server the bank's site uses (`atruvia.scene7.com`,
    the cooperative banks' platform), fetched at 180 px. It had wide white padding around the mark, so I cropped it
    tight to 96 px. 4 KB.
  - **DKB:** `dkb.de/apple-touch-icon-180x180.png`, the bank's own touch icon. 1 KB.
  - **Scalable Capital:** `de.scalable.capital/apple-icon.png`, the bank's own app icon. 1 KB.
    - Its SVG icon was fetched too, and it was clean (no scripts). But the local dev server doesn't send SVG's
      content type, so the PNG is used, which works the same everywhere.
- **Why icons, not the header wordmarks:** the header logos are wide wordmarks ("Berliner Volksbank" in full) that
  don't fit a small square badge. The square icons are the banks' official marks at the right shape.
- **Light and dark:** none of the three publishes a separate dark version on its site. The marks sit on a small white
  tile with a hairline border, so they read on both themes.
- **Unchanged:** Consors Finanz and other banks keep their monograms.
- The bank name is still written beside each logo, so the image is decorative (`alt=""`).
- FINANCE_VER is now 16. The Money suite passes.

## Step 4: the Work tree fits one screen

- **The problem:** the tree (3 goals, 8 projects in your data) was laid out 1,864 px wide. At full size it wrapped
  into rows, so the third goal fell below the screen and the page scrolled.
- **A column tree** (`PPWorkMap.layoutCols`):
  - Each goal is a column, side by side across the width. Columns wrap only if one would be narrower than 240 px.
  - Each column has the goal at the top, its projects listed down as compact cards on a spine, and each project's
    first tasks indented under it.
  - How many tasks show per project is the largest number (at most 3) that lets the tallest column fit the height,
    followed by "+ n more", which opens that list in place. In the test data that's 3 at 1440×900 and 2 at 1570×585.
- **Compact sizes:**
  - goal 44 px, project 46 px, task card 42 px, on one line each, plus the meta line;
  - text at least 12 px (titles 13.5–14 px);
  - the loose-tasks panel is 210 px (was 272);
  - the [Tree] [Timeline] switch moved into the header row.
- **No page scroll.**
  - The Work page dropped its full-screen minimum height on the tree view.
  - The map's height now subtracts the app's own bottom padding. That padding was why your page scrolled even when
    the tree fit.
  - Checked in the real app: all three goals are visible, nothing is cut off, and the page doesn't scroll.
- **Kept:** no zoom, no pan; the shades by priority; dragging a task onto a project; the keyboard moves.
- **Fallback:** if a tree can't fit even with no tasks shown, the view scrolls down inside itself, never sideways and
  never the page. I chose this over shrinking text below 12 px.
- WORK_VER is now 14.

## Step 5: habit purge (permanent delete, approved for habits only)

- **Checked first:** the 16 habits in the database are exactly the 16 you listed (matched by title, case-insensitive).
- **Backups, before anything was deleted:**
  - In the database: schema `backup_20261215` (habits, tracker_variables and tracker_entries, among others). Taken by
    `20261215014000`.
  - On disk, outside version control (`backups/` is in `.gitignore`):
    - `backups/habits-backup-2026-12-04.json`: 16 habits, 16 tick lists, 771 ticks.
    - `backups/habits-backup-2026-12-04.sql`: the same rows, as a restore script that skips anything already there.
  - Both files were written from your signed-in browser, through a one-off receiver that listened only on 127.0.0.1
    and stopped after the two files.
- **Migration `20261215014300_habits_purge`** deletes only:
  1. the ticks of the habits' own tick lists (771);
  2. the 16 habits;
  3. the habits' 16 tick lists (`tracker_variables`).
  
  I included the tick lists because each one belongs to exactly one habit and would otherwise remain as empty rows
  with the habit's name. No other tracker variable existed.
- **Not touched:** tasks (110), events, goals, projects, notes, people, workouts (19), Garmin and health days (50), the
  work-hour settings.
- **Rollback:**
  - It restores all three from `backup_20261215`, ids kept.
  - The backup predates the Admin rename, so the rollback maps a habit's old `planner` pillar to `admin`. The first dry
    run caught this: it failed on the pillar foreign key.
  - The second dry run (purge, then rollback, in a rolled-back transaction) restored 16 habits and 771 ticks.
- **Afterwards, in the real app:**
  - The Admin week shows no habit cards.
  - Time › Present and Year render, and free hours still say "assumed" with the "Set your work hours" link.
  - Health › Training still counts from Hevy workouts ("2 of 3").
  - No console errors.
- **The habit feature stays:** the `habit` tool lists, edits, pauses, ticks and now adds habits, so you can add them
  back by voice.

## Step 7: final check

- **`_Memory/tests/fu9test.js`:** all pass.
  - Ten test pages (Admin, Time Present/Year/Life, Money overview and accounts, Work, People, Spirit, Health), each at
    1280×720, 1440×900, 1570×585 and phone width, light and dark: no console errors, no sideways scroll.
  - Admin naming everywhere, with an old `planner` value reading as Admin.
  - No old area names on Present, and Admin in the Year layers.
  - Three logos load at badge size.
  - The Work tree on one screen at both sizes with text 12 px or more.
  - Keyboard: Tab reaches [Timeline] in the Work header and Enter opens it.
- **Connector:** `mcptest/fu1.mjs` covers `admin`, the `planner` alias, an old area, a day summary card and
  `habit add`. The older connector suites pass, with planner7's expectations updated to Admin.
- **Page suites:** the earlier ones pass (`pl6test`, `tm6test`, `lf4test`, `cctest`, `dp9test`, `mx6test`).
- **Screenshots:** before/after sheets in `_Memory/report_fu/`, made-up data. The Home tile isn't in them, because Home
  has no test page and its screenshots would show real data. It was checked in the real app ("Admin: … admin tasks
  done this week").

# Decisions: last edits, then go live (4 Dec 2026)

## Step 1: Places shows only places

- **Why Places was crowded:** every life milestone was linked to a place chapter, and the map drew a milestone on its
  chapter's lane.
- **Map rule (time/metro.js):**
  - No station sits on Places. A move shows as the switch from one place chapter to the next.
  - A chapter link now only picks the sub-lane, and only when that chapter runs on the milestone's own lane.
  - Moves, trips and "other" go to the Spirit baseline.
- **Data** (`20261216015100_milestone_lanes`, rows picked by id; rollback from `backup_20261216`): 8 milestones
  moved to Spirit:
  - 2 hard moments below the baseline;
  - 1 high moment above it;
  - 5 on the baseline.
  
  Study and work milestones stay on Study and work, and health ones on Health.
- **The list by title** is in `_Memory/milestone_lanes.md`, outside version control. Titles are personal, and this
  repository is public.
- **Nothing invented:** no event added (if a big event you mentioned isn't in the data, it wasn't created), none
  deleted, and no date, title or chapter link changed.
- **Which way each moment goes** was set only where the title leaves no doubt. Everything else stays on the neutral
  baseline, and any of it can be changed by voice.
- **Labels:** `lf4test` and `tm6test` pass (no overlaps, nothing cut off, at ten zoom levels). TIME_VER is now 17.

## Step 2: importance and lane colours, by voice

- **Importance** (`20261216015200_timeline_importance_colours`):
  - Milestones and chapters get `importance` (small, medium or big).
  - Backfill from the map's own size logic: a Spirit milestone takes its strength (1 small, 2 medium, 3 big);
    otherwise education, work and moves are big, travel, health, personal, money and Spirit medium, the rest small.
    That gives 6 big and 9 medium milestones. Chapters start at medium.
  - On the map, a milestone's importance sets its dot size and label: big ones always get a label, medium ones when
    there's room, small ones only on hover or focus.
  - A chapter's importance sets its end stations' size. A big place also gets its name in bold on its band.
- **Lane colours:**
  - Stored in `planner_settings.life_lane_colours` as, per lane, `{ input, light, dark }`. Empty means every lane in
    its pillar colour.
  - The check is `PPTime.laneColour` in `_shared/time.js`, shared by the page and the connector. Each theme's version
    must reach 4.5:1 against that theme's page ground. If it doesn't, the lightness moves (same hue) to the nearest
    shade that passes, and the tool says which theme was adjusted.
    - Example: "teal" becomes #007676 in light mode and #009494 in dark.
  - I chose 4.5:1 (your text rule) over the 3:1 that's usual for lines, because lane colours also tint the segment
    names.
- **Connector 2.6.0:**
  - `milestone` and `chapter` take `importance` ("make Weimar big").
  - `settings` (action set, scope planner) takes `lane_colours` ({ places: "teal" }, a colour name or #hex) and
    `reset_lane_colours` (true, or a list of lanes).
  - Unknown lanes and colours are refused, with the accepted values listed.
  - Tested with made-up rows in `mcptest/gl2.mjs`.
- **No reload needed:** the Time page already re-reads every 30 seconds and when you come back to the tab, and the
  lane colours come along with the settings.
- **No new editing UI,** as decided. TIME_VER is now 18.

## Step 3: a task ticked late keeps the day it was done

- **The cause:** every writer stored `done_at` as the moment of the tick, and the week view, the Year grid and "where
  the hours went" all place a done task by `done_at`. So a task ticked two days late moved to the day of the tick.
- **In the app:**
  - When a one-off task is ticked after its planned date, a small choice appears: [ Done on Wed 2 Dec ] [ Today ]
    [ Pick a date ]. The planned day has focus, Enter accepts it, and Esc cancels the tick.
  - It's one shared function (`askDoneDate` in index.html), used by all three tick paths: the Today view (Present),
    the Admin week and Work (status → done), and the older lists.
  - No question is asked for a task planned today or later, a repeating task, or a task without a date.
  - The chosen day is stored at noon, so it stays the same calendar day in any time zone shift.
- **Correcting later:** the task's detail form shows a "done on" date for a done one-off task. Changing it updates
  `done_at`.
- **Connector:**
  - `set_done` (kind item) honours `date` for one-off tasks, and called with a date on a done task, it corrects the
    done date.
  - Kind action takes `doneDate` the same way.
  - A future date is refused.
  - Tested in `mcptest/gl2.mjs`. The chooser is tested in `_Memory/tests/ddtest.js`.
- **Backfill:** `20261216015300_done_date_backfill` sets that one task's `done_at` to 2 Dec (rollback from
  `backup_20261216`). In the real Admin week it now sits on Wednesday 2 Dec.

## Step 4: small checks before going live

- **Day page:** in the real app, Year (Money layer) → a day → [ ← Back ] returned to the Year grid with the Money
  layer. The browser's back button did the same.
- **People:** the closeness number is set from the profile (`dp9test`: type 70, Enter → Close band) and through the
  connector (`mcptest/dp8.mjs`: "Lara is 95" with made-up people).
  - With your real data, "Sam is 95" is still refused on purpose: six people have "Sam" in their name, and names
    are never guessed.
  - Tell Claude her full name once, or say "add Sam as an alias of …", and "Sam is 95" works from then on.
- **Admin:** `#planner` and `#plan` open `#admin`, and the connector stores `planner` as `admin` (`mcptest/fu1.mjs`).
- **Habits:** none remain in the database, and `habit add` creates a new habit with its own tick list (`fu1.mjs`).
- **Cache:** with the service worker in control, a file changed on the server shows on the next normal load
  (`swtest.js`).

## Step 5: go live

- **Backup first:**
  - In the database: schema `backup_20261216` (milestones, chapters, planner settings, actions), taken before this
    round's changes. Next to it are the earlier V2 backup schemas (`backup_20261202` … `backup_20261215`, 15 in all).
  - A full row export, `backups/production-backup-2026-12-04.json` (local, gitignored): 95 tables, about 25,800 rows.
  - Left out of the export on purpose:
    - secret and connection tables (OAuth states, push keys, mail account credentials);
    - derived search chunks (they timed out, and can be rebuilt from the sources);
    - two server-only logs, which the signed-in user may not read.
  - A `pg_dump` needs the database password, which only you can type, so the export goes through the signed-in app
    instead.
- **Tag `live-before-v2`** is master as it was before V2 (`5df8272`), pushed.
- **Migrations against production:** there is one database, so every V2 migration was already applied there, step by
  step, with a dry run first. `supabase/migrations/APPLIED.md` lists all of them, each with its rollback. The checks
  ran on production data: no habits, every milestone has an importance, the admin pillar present and planner gone,
  15 backup schemas.
- **Full check on v2:**
  - Every page opened in the real app, in light and dark, with no console errors: Home, Health, Money, Time
    (Life, Year, Present, Future), Day, Work (Tree, Timeline), People, Spirit, Admin, Self, Knowledge, Command.
  - Connector spot-check (`mcptest/gl5.mjs`, all pass): today overview, agenda, `get_character`, money stat,
    `set_done` with a date, `milestone` importance, `settings` lane colours and reset, `set_relationship`.
  - Page suites: all 10 pass (fu9, tm6, lf4, dp9, pl6, mx6, hx7, cc, day, sp5).
- **Service worker:** BUILD `2026-12-04-v2-live`.
  - A new version takes over on the next normal load.
  - If a new worker takes control of a page that is already open, a small toast says "Updated, reload to get the new
    version." with [Reload] and ×. It doesn't force the reload, so nothing typed is lost.
  - The app checks for a new build when it comes back to the front, because phones keep the app open for days.
  - Tested in `_Memory/tests/swtoast.js`: no toast on the first install, one toast on a new build.
- **Merge:** master was an ancestor of v2, so the merge was a fast-forward. The live commit is exactly the tested v2
  commit. `v2` is kept, and the result is tagged `v2-live`.
- **Rollback:** written in `ROLLBACK.md`, not run. Option A (one commit that restores every file to `live-before-v2`)
  was tried in a throwaway worktree, and its result equals `live-before-v2` exactly.
- **Fix found while checking the live site:** the "When was it done?" box showed its date field right away, because
  the row's own `display:flex` overrode `hidden`. Now the date field only appears after [ Pick a date ].
  `ddtest.js` checks this. Service worker BUILD `2026-12-04-v2-live-2`. The fix went live as its own commit after
  `v2-live`, tagged `v2-live-fix1`. `v2-live` wasn't moved, because pushed tags stay put.

# Decisions: Planner V2.1, small fixes on the live version (4 Dec 2026)

## Step 1: setup

- **Branch and tag:** branch `v2.1` from the live `master` (`ba3820c`), with the live state tagged `live-before-v2.1`.
- **Backup first:** `20261217016000_v21_backup` copies `fin_accounts` and `people` into `backup_20261217`. The full
  row export from earlier today is still in `backups/production-backup-2026-12-04.json`, and the earlier backup
  schemas are kept.

## Step 2: my share of the shared account

- **Model** (`_shared/fin.js`, shared by the page and the connector). A shared account's share has one of three
  states:
  - **Never confirmed:** the planner uses `my_share` (0.5) and says "assumed 50 %".
  - **Percentage:** set by the owner, shown as "yours: 60 %".
  - **Fixed amount:** "yours: … € (fixed)". It is capped at the balance (never more than the whole account, never
    below 0) and stays a fixed amount when the balance changes, until it's changed.
- **Stored** (`20261217016100_fin_account_share`) as `share_mode` (null, percent or amount), `my_share_amount` and
  `share_set_at`.
  - `my_share` also keeps the fraction in effect, so the spending maths on the shared account and the older readers
    agree.
  - The net worth view counts a fixed amount as `least(amount, balance)`.
- **Cash now includes my part of the shared account** (it used to leave the shared account out). The cash-floor
  check therefore uses the confirmed share. Considered: keeping the shared account out of cash. The brief asks for
  cash to follow the share, so it counts.
- **On the page:** Money › Accounts › the shared account opens a small "Your share of this account" form:
  - [Percentage | Fixed amount], a value, [Save share], and [Back to assumed 50 %];
  - it is undoable, like every other Money save;
  - the row says "assumed 50 %", "yours: 60 %" or "yours: fixed amount". The amount itself only shows as the row's
    number, so "Hide €" still hides it.
  - The old "share %" field in Money › Settings was removed, so the share is set in one place. "Shared with" stays
    in Settings.
- **Connector:** `update_balance` takes `share` ({ percent } or { amount }, or null for back to assumed). Either
  `amount` or `share` can be given, or both.
  - It answers with the share text, my part, net worth, cash and the cash-floor check.
  - A share on an account that isn't shared is refused.
  - `get_finance` (summary and accounts) says how the share was set.
  - I chose an option on `update_balance` over a new `set_account_share` tool, so there's one tool fewer for Claude
    to choose between.
- **Set:** the shared account now counts the fixed amount you named. Its balance is above that amount, so it isn't
  capped.

## Step 3: the People score, set by you

- **What already existed:** since the data pass, the owner's own number (`closeness`, 0–100) decides the band, and
  "X is 80" set it. The brief's example was refused only because six people share that first name.
- **So the override is that same number,** not a second one:
  - `set_relationship` takes `score` (0–100, or null to clear) as the brief's name for it, and `closeness` keeps
    working.
  - Considered: a separate `score_override` column. That would give two numbers meaning the same thing, so I didn't
    add it.
- **Rule** (`PPPeopleScore.effective`, shared):
  - Your number (set by you, by voice or via Claude) wins over the calculated score.
  - A band pin wins over both: the People page now honours a pin when it places someone.
  - A number carried over from the old circle is a starting value and is shown as "from your old circle".
- **Clear:** stores no number with source `calculated` (`20261217016200_people_score_calculated` allows that value).
  The calculated score then places the person.
  - The 33 people who never had a number keep source null and stay "not placed yet", as before. Considered: placing
    everyone without a number by the calculated score. That would move 33 people on the map at once, which the brief
    didn't ask for.
- **Profile:** "Score" shows the number in use, big ("95 · set by you"), with [Save] and [Clear]. Underneath,
  "Calculated n / 100" now shows with its tie, tone and contact bars. They used to be folded away.
- **`explain_connection`:**
  - `score` is the score in use;
  - `score_set_by_you` is your number or null;
  - `calculated_score` and the three parts as before;
  - the sentence says "your score 95 (calculated n)".
- **Set:** that person's score is 95, set by you, still pinned to Inner. Matched by full name: exactly one row.
- **Tested** in `mcptest/v21.mjs` with made-up people: score, clear, both reported, `pin_band`, the old `closeness`,
  and an ambiguous first name still refused.

## Step 4: a clearer Work tree

- **Branch lines:** a line runs from each goal to each of its projects, as before. New: from each open project, one
  thin line (a twig) goes to each of its tasks and to its "done (n)" line, so the whole thing reads as a tree.
- **Collapsed projects:**
  - Every project is one card by default (icon, name, status · open count, next due).
  - Clicking the card, or Enter, opens its open tasks in place, and clicking again closes them. ▸ and ▾ show which
    is which, and `aria-expanded` says it to screen readers.
  - The project page is one click away through a small [Open] on the card, or O on the keyboard. Before, a click
    went straight to the project page.
  - Considered: double-click to open the page. It's hidden and doesn't work with the keyboard, so I didn't use it.
- **Done tasks:** under an open project, done tasks are folded into "▸ done (n)" and stay hidden until opened. Then
  they show faded and struck through. The phone outline folds them the same way.
- **Tasks under a goal with no project** behave like a project: one dashed row, "Under the goal, no project · n
  open", that opens in place.
- **One screen:** collapsed, the whole tree fits. There's no zoom and no panning, and text is 12 px or more.
  - When several projects are opened at once and the tree gets taller than the view, the view scrolls down inside
    itself, never sideways.
  - The old "at most 3 tasks, then + n more" cut-off is gone. An open project shows all its open tasks.
- WORK_VER is now 15.

## Step 5: the goal page

- **Where it lives:** a goal opens inside Work, in the project template's look (paper and orange, depth tokens),
  instead of the old goal page. Clicking a goal on the tree, or a goal link on a project page, opens it.
  [ ← Back ] returns to the tree.
- **What's on it:**
  - A header with the goal's badge, name, pillar chip, and a progress bar (tasks done out of all tasks under the
    goal and its projects). The score shows next to it when the goal has one.
  - An info bar: due (or "Ongoing"), status (with the next deadline), projects (and how many are done), and open
    tasks (and how many are overdue).
  - Its projects as cards (status, next due, open count), each with its open tasks underneath on a branch line in the
    goal's colour. Done projects are folded into "done (n)".
  - Tasks under the goal with no project, with an add field. A task added there goes to Things under the goal.
  - Linked notes and documents: the goal's own, and its projects' ("via project"). They're read-only, and nothing
    writes to the journal.
  - The goal's own notes (`notes_md`), read-only here.
- **Every existing field and action is kept:**
  - [ Edit goal ] opens the planner's goal form, with every field: title, priority, area, due or ongoing, score and
    its mode, health, icon, linked people, secondary goals, delete.
  - [ Plan ] opens the goal's plan (the Gantt with dependencies) and the notes editor, which keep their full page.
  - Considered: moving the Gantt and the notes editor into this page too. That would mean rebuilding two working
    editors, which the brief didn't ask for, so I linked to them instead.
- **Data:** Work now reads every goal column and the links made from goals, as well as those made from projects.
- WORK_VER is now 16.

## Step 6: Home tiles

- **Work** (no longer "coming"): the value is the open work tasks ("6 open"), counted from the Work page's own model
  (`PPWork.map`): tasks under projects, tasks under goals, and loose work tasks. The line under it gives the next
  deadline ("next: <title> 15 Dec"), and the hours on work this week only once work hours are set.
  - `PPPillars.workStat` in `_shared/pillars.js`, so the connector can use the same function later.
  - Considered: hours as the value. They're unknown until work hours are set, so the value would stay empty.
- **Admin:** it was already the same count as the Admin page's counter. The page writes it "0 / 0" and the tile wrote
  "0 of 0 · 5 overdue", which got cut off.
  - The tile now shows the counter's exact form ("done / planned") as its value, with "n overdue from earlier" (the
    Admin page's own wording) on its own line.
- **No cut-off text:** a value longer than about 11 characters now wraps onto a second line at a smaller size,
  instead of ending in "…". This matters for the Spirit tile's two scores.
- **Checked on real data:** all seven tiles show a value, and none is cut off. Work and Admin match their pages,
  Time matches the Time page's "free hours left", and the rest use the same functions as their pages.
- HOME_VER is now 15.

## Step 7: Data › Numbers › Money, the raw ledger

- **A page of its own** (`finance/ledger.js`, `#numbers/money`, under Numbers in the sidebar). Numbers › Money now
  opens it: "Every transaction, day by day" and "Every balance reading per account", with "The Money page" kept as a
  third link.
- **Transactions:**
  - Every saved transaction from every bank and account, archived accounts too. They load in pages of 1,000, up to
    30,000.
  - Grouped by day, newest first. Each day's header gives the money in, the money out and the count.
  - Columns: date, bank and account, counterparty, purpose, signed amount, category ("Between my accounts" for
    internal moves), source. Source is "bank read" for what Claude pushed, "manual" for what you said, "import" for
    a file or the old snapshot. For a shared account, the amount counted as mine is shown too: amount × the share in
    effect, or in full for a category marked "fully mine", the same rule as Spending.
  - The first 40 days show, then [Show 40 more days].
- **Balances tab:** every dated reading per account (each push or manual entry), newest first, with its source. A
  shared account also says how its share is set.
- **Filters:** bank or account (whole bank or one account), category (or "Not categorised"), in or out, from and to
  dates, and search across counterparty, purpose, category and account. The date range applies to the Balances tab
  too.
  - "Hide €" is the same switch as on Money and Home: it blurs every amount and tells screen readers "amount hidden".
- **Read-only:** nothing on the page writes. Account numbers show only as their last 4 characters, and counterparty
  and purpose go through `PPFin.scrub` once more on display (`scrub` is the part of the shared finance code that
  cuts anything that looks like a full IBAN or card number to its last 4). On the real data: 0 IBAN-like and 0
  card-like strings on the page.
- **Phones** (under 700 px): one day at a time as cards, with [‹ Older] and [Newer ›].
- **Considered:** putting the ledger inside the Money page as a new tab. The brief puts it under Data › Numbers, and
  Money stays the summary.
- FINANCE_VER is now 18.

## Step 8: deploy

- **Checks before the merge:**
  - Every page opened in the real app, light and dark, with no console errors: Home, Health, Money, the ledger,
    Time, Day, Work, People, Spirit, Admin, Numbers, Self, Knowledge, Command.
  - All 10 page suites pass, plus `ddtest` and `swtoast`.
  - Connector: `mcptest/v21.mjs` covers `update_balance` share, `set_relationship` score, `explain_connection`,
    `get_finance` and `pin_band`. `gl5`, `gl2`, `fu1` and `dp8` also pass.
  - Three suites were written for the old behaviour and were updated to the new one, not relaxed:
    - the Work tree has no task cards until a project is opened, and opening and closing are tested;
    - the shared account says "assumed 50 %".
- **Versions:** connector 2.7.0, service worker BUILD `2026-12-04-v2.1`. Code is network-first, so a normal reload
  takes the new version, and an open page gets the "Updated, reload" toast.
- **Merge:** `v2.1` fast-forwarded into `master` and tagged `v2.1-live`. `v2.1` is kept.
- **Rollback:** see the V2.1 section of `ROLLBACK.md`, written and not run.

# Decisions: Planner V2.2, the Day page built from pillar cards (5 Dec 2026)

## Step 1: setup and backup

- **Branch and tag:** branch `v2.2` from the live `master` (`62d7ea0`), with the live state tagged `live-before-v2.2`.
- **Backup first:** a full row export through the signed-in app, `backups/production-backup-2026-12-05.json` (local,
  gitignored): 94 tables, about 10,000 rows.
  - It holds the same tables as the 4 Dec export, minus the derived search chunks, which can be rebuilt.
  - Two server-only logs can't be read by the signed-in user, so they aren't in it.
- **No schema change, so no migration.** The cards were already saved in `day_summaries.cards`; the Day page simply
  never asked for that column. No saved content was changed.
  - **Considered:** a backup schema in the database as in earlier rounds. Without a database change there is nothing
    for it to protect, and the full export covers the data.
- **What was in the data:** 16 summaries, from 15 Nov to 4 Dec.
  - Every card's pillar is already a current name (spirit, admin, work, money, people), so there are no old names in
    the data.
  - The code still maps old names (planner and Maintenance → admin, Growth → spirit) for anything saved later.

## Step 2: one day mood, the same everywhere

- **One function:** `PPMood.day` in `supabase/functions/_shared/mood.js`. The Day page, Spirit (its two-week graph,
  its week stat and Home's Spirit tile), the Year grid's Mood view and the connector all call it.
- **Inputs, in order:**
  1. **Your own word.** A mood you set or corrected on Spirit (`day_moods`), else your check-in (mood 1–5, else
     energy 1–5). When it exists it always wins, and the score is that value alone.
  2. **Read from conversation:** personal cards' tone (−2…+2 → 50 + 25 × tone) and Claude's own check-ins.
  3. **Note sentiment:** the feeling tags on your notes (joyful 95 … angry 10, the existing table).
  4. **Sleep and stress:** the sleep score and 100 − stress.
- **How they combine:** without your word, the score is a weighted mean of what exists: conversation × 3, notes × 2,
  sleep and stress × 1.
  - So a conversation reading leads, notes follow, and sleep and stress steady it, or carry it alone.
- **The label:** 80+ Great, 65+ Good, 50+ Okay, 35+ Mixed, under 35 Low (unchanged).
- **How it was worked out** is always shown: "from your check-in", "set by you", "from conversation + sleep and
  stress", "from conversation + your notes + sleep and stress", or "sleep and stress only".
- **Emotions:** your own first ("your check-in", solid outline), then those read from conversation (dashed, marked
  "read from conversation"), then those from your notes.
- **Spirit's −2…+2 scale:** your own value when you set one, else round((score − 50) ÷ 25).
- **Changes to how it worked before:**
  - Spirit used to leave sleep and stress out. The brief asks for one mood everywhere, so a day with only sleep and
    stress now has a guessed mood on Spirit too (dashed, "sleep and stress only").
  - The Day page used to average your check-in with everything else. Now your check-in decides on its own.
  - Claude's check-ins (`log_checkin` from conversation) count as a conversation reading, not as yours.
- **The Year grid's Spirit layer** shows the same score, but only on days when it rests on feelings (your word,
  conversation or notes). Days with sleep and stress alone stay blank there, as Spirit is about how you felt.
- **Considered:**
  - Putting the function inside `spirit.js` or `day.js`. A small file of its own is easier to find and has no other
    job; every page that needs it loads it first (`ppMoodReady()` in `index.html`).
  - Fixed precedence (take the highest tier and ignore the rest). It throws away sleep and stress even when they say
    something, and the brief's own example, "from conversation + sleep and stress", combines them.

## Step 3: the day by pillar (shared builder and connector)

- **Builder:** `PPDay.build` (`_shared/day.js`) now also returns:
  - `overview`: every bullet of every summary that day (oldest first, so the newest is last), the topics, and any
    card that can't be filed under a pillar;
  - `pillars`: Health, Money, Work, People, Spirit, Admin, each only when it has something;
  - `empty`: the pillars with nothing that day;
  - `mood`: the full PPMood result.
  - The older flat sections are kept for Trends and older callers.
- **Which pillar a card goes to:**
  - its own pillar, with old names mapped;
  - without one, a personal card goes to Spirit, and a practical card to the pillar of the day's topics;
  - a practical card with neither, or one saved under Time, stays in the overview under "Not filed under a pillar".
    Time has no card, because the day itself is the time view.
  - A card sits in its main pillar only. Its second pillars don't repeat it, so nothing shows twice.
  - A personal card filed under People shows in People. Its tone and emotion still count in the day mood.
- **Tasks and events:** each goes to its own pillar (its link, else its old area). Anything without one goes to Admin,
  because running life is Admin's job.
- **People on cards:** a name is matched the way the connector matches it (full name or alias, else a unique first
  name). An unclear name stays a plain chip, never guessed.
- **Privacy:**
  - A person's moments show as one line, cut at 90 characters.
  - Health shows only a short line when a sick or injured period, or a new body note, falls on the day, with
    "details stay on Health".
  - The journal is never shown: Spirit only says how many notes were written that day, with a link to My words.
    - The old Day page showed each note's first lines. This brief says the journal is never shown here, so that
      text was removed. The link keeps the notes one click away.
  - The connector never returns note text either: `get_day` says `notes_written`.
- **The key number on each header:**
  - Health: the sleep score (else steps, else the number of workouts);
  - Money: what was spent;
  - Work: work tasks done (else the number of project updates);
  - People: how many people;
  - Spirit: the mood;
  - Admin: done / planned.
- **Project updates** come from the change log (started, finished, a new status, or updated), one line per project.
  The Day page now also reads project changes in the log.
- **Connector:**
  - `get_day` returns the summary, the mood with its inputs and emotions, `from_our_conversations` (bullets and
    topics), then per pillar the full card text (title, text, kind, tone, emotions, people) and that pillar's data.
    Pillars with nothing are listed in `nothing_logged`.
  - The old flat sections are no longer in `get_day`. The same facts now sit under their pillar, so nothing is
    repeated.
  - `get_days` (full) uses the same form. The voice `day` line says how the mood was worked out, and which pillars
    were talked about.
  - `save_day_summary` is unchanged, apart from its description: each card belongs to a pillar.
  - No new write tools. Version 2.8.0.
  - **Considered:** keeping the old flat keys next to the new ones. It would double the answer and give two places for
    the same fact.

## Step 4: the Day page

- **Top:**
  - The header has the date and weekday, ‹ › to move a day (Shift + ← / → work too), [Today], and the date picker.
    The Day | Trends switch is kept.
  - [← Back] names where the day was opened from: "Back to the Year grid, 2026", "Back to the Week" or "Back to
    Present". Week and Present now pass a way back, as the Year grid already did.
- **Stats strip:**
  - Sleep score, mood, stress, workout, tasks done, spent.
  - Under the mood it says how the mood was worked out.
  - Each tile keeps a thin line in its pillar's colour, as the tiles had no other colour coding to keep. Sleep, stress
    and workout use Health, mood Spirit, tasks Admin, spent Money.
- **"From our conversations":**
  - every bullet of every summary that day, newest last, then the topic chips, then any card not filed under a pillar;
  - a small note says it was saved by Claude and isn't in your notes;
  - each saved summary keeps its [Archive] button (with undo, as before);
  - a day with cards but no bullets (15 and 16 Nov) says so and points to the cards below.
- **Pillar cards:**
  - Same shape every time: the pillar's colour on top, its icon and name, the key number on the right, then "From our
    conversations" (each saved card, title and text, newest last), then "Data", then the linked people as chips.
  - On a computer the header opens the pillar page: Health, Money, Work, People, Spirit, or Admin (the Admin page).
  - A person chip opens that person on People. A name that isn't matched to anyone is a plain chip, marked as not
    matched.
  - Admin got its own calendar-with-tick icon. Home had none for it, and fell back to the Spirit spark.
- **Colour is never the only cue:**
  - a personal card says "personal" and "Tone: good";
  - an emotion says "your check-in" (solid outline) or "read from conversation" (dashed);
  - a person's tone is written out (positive, neutral, strained, conflict) next to its dot.
- **Hide €** is the same switch as Money, Home and the ledger. It covers the strip, the Money card and Trends'
  spending, and a [Hide € / Show amounts] link sits in the Money card.
- **The old blocks**, folded in so nothing is lost:
  - Health and Sport → Health;
  - Check-in → Spirit (mood, energy, your note, daily log);
  - Tasks and Calendar → the pillar of each task or event;
  - Money → Money;
  - People → People;
  - Conversations with Claude → the overview and the pillar cards.
  - Notes became a count with a link, because the journal is never shown here.
- **Empty pillars:** one line at the bottom, "Nothing logged for Work, Admin." A day with nothing at all keeps its old
  "Nothing was recorded for this day."
- **Phones** (under 640 px):
  - the stats strip scrolls sideways;
  - the overview comes first;
  - the pillar cards are collapsed to their header and key number. A tap, Enter or Space opens one, and an
    [Open Health ›] button inside goes to the pillar page.
- **Readability:**
  - body text 14 px or more, labels 12 px or more;
  - muted text at 6.4:1 on cards and 5.3:1 on card insets in light mode, and 6.4:1 and 5.8:1 in dark mode;
  - focus stays on a card's header after it opens or closes.
- **Layout:** two columns of pillar cards in pillar order (Health and Money, Work and People, Spirit and Admin).
  - **Considered:** a masonry layout (CSS columns) to close the gaps under short cards. It reads top-to-bottom per
    column and would break the pillar order across rows.
- **Versions:** DAY_VER 6, TIME_VER 19, SPIRIT_VER 3, and `mood.js` with its own MOOD_VER 1.
- **A day you corrected on Spirit is yours.** If you set only the emotion, the level still comes from the other
  inputs, but the day is drawn solid, not dashed. Its label still says how the level was worked out.
- **Tests:** the new Day page suite (`_Memory/tests/v22test.js`) replaces the old `daytest`, which was written for the
  old blocks. It keeps its checks for the date picker, Trends, read-only and nothing clipped.
  - Updated to the new behaviour:
    - Spirit's two-week graph has more dots, because days with only sleep and stress now have a mood;
    - the old day library test expects your check-in to win;
    - the old `get_day` test reads the pillar form.

## Step 5: deploy

- **Checks before the merge:**
  - **Real app on localhost, with the real data:**
    - every day from 15 Nov to 4 Dec shows exactly the cards saved for it: 37 in all, 12 on 4 Dec, 3 on 16 Nov;
    - every "How the day felt" card is visible;
    - 4 Dec shows all 12 summary points;
    - the Year grid's Mood view gives the same score as the Day page on the six days checked;
    - Spirit renders on the new mood;
    - a person chip opens that person on People, and a header opens its pillar page;
    - no console errors.
  - **Made-up data:** the Day page suite passes, light and dark, at 1440 × 900, 1570 × 585 and 390 px.
  - **Page suites:** `fu9test`, `tm6test`, `lf4test`, `dp9test`, `pl6test`, `mx6test`, `hx7test`, `cctest`,
    `sp5test`, `ddtest`, `swtoast`, the day library test and the new mood and day library test all pass.
  - **Connector:** `mcptest/v22.mjs` passes: `get_day` gives the full card text per pillar, the mood's inputs, the
    empty day, `get_days`, `save_day_summary` and `get_spirit_stat`.
    - `daytool` (updated), `spirit7`, `v21`, `gl5`, `gl2`, `fu1`, `dp8`, `life4`, `planner7` and `people7` also pass.
    - `pillars7` and one count in `daytool` fail in the same way on the live code: they expect older tool counts and
      parked pillars. They're not from this round.
- **Versions:** connector 2.8.0, service worker BUILD `2026-12-05-v2.2`. A normal reload takes the new version, and an
  open page gets the "Updated, reload" toast.
- **[← Back] everywhere a day opens from:** the Year grid (as before), the Life map, Present (through its embedded
  Today view), and the Command Center.
  - The Week inside Time now hands over to the Admin planner, so it doesn't open days itself. The Week's back link is
    still in place for when it does.
  - A way back to a page outside Time goes straight there, without a history step.
- TIME_VER is now 20.


# Decisions: Planner V2.3, the Day timeline, pillar cards and location (5 Dec 2026)

The brief was written as "V2.2", but V2.2 (pillar cards, one day mood, `get_day` per pillar) was already live. This round
is therefore V2.3: branch `v2.3`, tags `live-before-v2.3` and `v2.3-live`.
- **Alternative:** re-use the V2.2 names. Rejected: the tags already exist and would collide.
- The parts of the brief that V2.2 already delivered (pillar cards, the mood order, `get_day` with the full card text,
  old pillar names mapped) are kept as they are and only re-checked.

No location values, place names or coordinates appear in this file, the code, the tests or the commits. The tests use a
made-up town grid.

## Step 1: setup, backup, privacy

- `data/private/` and the zip's name were added to `.gitignore` **before** unzipping. `git status` and `git check-ignore`
  confirmed that nothing from them is tracked.
- **Backups:**
  - a full export through the signed-in app: `backups/production-backup-2026-12-05-v23.json` (94 tables, about 10,000
    rows; two tables the app can't read were skipped, as before);
  - migration `20261218017000_v23_backup` copies `gps_pings`, `points_of_interest`, `milestones` and `health_daily`
    into the private schema `backup_20261218`.

## Step 2: the location tables (migration 20261218017100_location, rollback in migrations/rollback)

- **New tables:** `location_visits`, `location_trips`, `location_settings` (pause, retention, the phone's username, the
  *hash* of its password) and `location_names` (the reverse-geocoding cache).
  - Each has the same row-level security as `gps_pings`: only the owner (`auth.uid() = user_id`), for every operation.
  - `anon` has no access.
- **Also added:** `health_daily.stress_series` (`[[hour, stress], ...]`, the same shape as `body_battery_curve`) and an
  index on `gps_pings (user_id, recorded_at)`.
- **Visits and trips are unique on (user_id, start_time),** which makes the import repeatable.
- **The rollback saves the four tables and the stress series into `backup_20261218` first, then drops them.** The points
  in `gps_pings` stay unless the commented line in the rollback is run.
- Applied in the Supabase SQL editor after a dry run inside a transaction that was rolled back.

## Step 3: the Google Timeline import

- **Run in the signed-in app** (RLS applies), from the unzipped CSVs served only to localhost. Script:
  `_Memory/tests/location_import.js`.
- **Points:** 47,830 rows into `gps_pings` (source `import`). A point counts as already there when it has the same
  `recorded_at` and lies within 1 m; the second run inserted 0.
- **Visits:** the file lists 85 visits twice, with the same start and a different place guess. The import keeps the
  more probable guess, which gives 1,593 stays.
  - **Alternative:** keep both. Rejected: two stays at the same moment would draw on top of each other.
- **Trips:** 2,036 rows.
- **Home and Work** were created on Places and map from the two labelled frequent places, since no saved place was
  within 150 m. The 8 unlabelled frequent places weren't added as places.
- **Range:** 8 Mar 2025 to 5 Dec 2026.
- After the check, the zip and the CSVs move to a local folder outside the repo (named in the report).

## Step 4: one place model, PPPlaces (`supabase/functions/_shared/places.js`)

The Day timeline, the Life map, the Year matrix and the connector all use this one pure module.
- **Where a day's stays come from:**
  - a day with imported visits uses them, together with the trips;
  - any other day groups its points into stays (10+ minutes within 100 m), and the gaps between stays are trips.
- **Names, in order:**
  1. a saved place within 150 m;
  2. the cached reverse-geocoded street or neighbourhood, with the city added when it isn't Berlin;
  3. "Unknown place".
- **The reverse lookups** use OpenStreetMap Nominatim, the geocoder the app's address box already uses.
  - Only the spot rounded to about 10 m is sent, never anything about the owner. The connector sends a generic
    User-Agent.
  - Each spot of about 100 m is looked up once and cached in `location_names`.
  - **The Day page** looks up at most four new spots per day, after the page is shown, then redraws. **The connector**
    looks up at most six per `get_day_places`; `get_day` uses cached names only.
  - **Alternative:** a paid geocoder. Rejected: it needs a key and an account.
- **Days away:**
  - a day is "travelling" (away) when it has a stay more than 50 km from Home;
  - a **trip** is a run of away days with at least one day of 6+ hours that far. So the day you leave and the day you
    come back join the trip, while a three-hour day trip is travelling but not a trip.
  - "Around Berlin" means a stay 2+ km from Home; "home" means neither.
  - **Alternative:** the strict rule (only 6-hour days count). Rejected: it cuts off the travel days, and the trip the
    brief asks to check needs its leaving day included.
- **Home moves:** the saved Home is the current one. For earlier months, the home of that time is the last stay Google
  marked HOME or INFERRED_HOME, and distances take the nearer of the two.
  - Without this, months spent at an earlier flat showed as "around Berlin" every day.
- **A trip's name** is the city where most hours were spent. A trip abroad also names the country.
  - The station is medium for 3+ days or another country, else small.

## Step 5: the Day timeline (`day/timeline.js`, under the stats strip)

- **Axis:** 00:00 to 24:00. It starts at the hour of the previous evening's bedtime when the night began before
  midnight, with a line at midnight and a "now" line on today. The zoom is [−] [+] over the whole day, 12 h, 6 h and 3 h,
  and the timeline scrolls sideways.
- **Lanes,** top to bottom: Sleep, Stress, Body battery, Places, Training, Notes and words, Things, Money. A lane with no
  data that day is left out.
- **Sleep stages:** Garmin stores the minutes of each stage, not when each stage happened. The sleep block shows the
  proportions as a shaded bar, and the hover says the times aren't stored.
  - **Alternative:** invent an order of stages. Rejected: that would make up data.
- **Stress:** with `stress_series` it is a line coloured rest, low, medium or high (Garmin's bands), plus the average.
  Without it, it is a flat band marked "average only".
  - `upsert_health` (kind day) takes `stressSeries` or `stress_series`; negative values (Garmin's markers) are dropped.
  - No intraday stress is stored yet, so every real day shows "average only" until a sync sends the series.
- **Body battery:** drawn only from `body_battery_curve`, which no day has yet, so the lane stays hidden for now.
- **Places:** stays as blocks (dashed when unknown) and trips as thin connectors with a mode icon. The duration shows
  when there is room and is always in the hover.
  - Clicking a stay opens Places and map at that spot.
- **Training:** a Hevy workout is a block from start to start + duration. A workout or activity without a start time
  sits on the day line, marked "start time not recorded". Most stored workouts have no start time.
- **Notes and words:** a note sits at its creation time.
  - **Journal entries** (reflection notes) appear only as "journal entry", never with their title or text.
  - Ideas, references and decisions show their title.
  - A Claude summary is a diamond at the time it was saved, and clicking it scrolls to the overview.
- **Things:** a task sits at its `done_at` time, in its pillar's colour, and opens in the task editor. Events are
  blocks from start to end. A task done without a time sits on the day line.
- **Money:** the bank gives a date and no time, so each transaction is a chip on the day line. Hide € applies.
- **Interaction:** hover or keyboard focus shows the details; click or Enter opens the item.
- **Phones:** the overview first, then the timeline (scrolling sideways, lanes stacked, labels sticky), then the cards.

## Step 6: Places and map

- **The page used to read every point at start-up,** which a single read caps at 1,000 rows, so it only ever showed the
  oldest days. It now reads the last 60 days, page by page.
  - The GPX export reads every point.
- **The trail** draws the latest 400 points as dots. Each dot's hover gives its source (OwnTracks, live GPS, the import)
  and its time; OwnTracks dots are larger and green.
- **⚙ tracking** opens a panel with:
  - **Pause location tracking:** the receiver accepts and ignores pings while it is on;
  - **Keep raw points:** keep everything (the default), or 3, 6, 12, 24 or 60 months;
  - the phone's username and **Make the password**: the password is made in the browser and shown once, and only its
    SHA-256 hash is stored;
  - the URL to type into OwnTracks, and the Samsung battery reminder.

## Step 7: the OwnTracks receiver (`supabase/functions/owntracks`)

- **Login:** HTTP Basic, checked against `location_settings`; the password is compared by hash in constant time.
  - **Not a function secret, unlike the brief.** A secret can only be set in the dashboard (the deploy token can't
    write secrets), and someone would have to type or paste the token. Making it in the app keeps it off chat, logs and
    the repo, and lets you replace it any time.
  - **Alternative:** the brief's function secret. Possible later, if wanted.
- **Rejected requests:** anything without a valid login gets 401, and 8 failures from one address lock it out for 15
  minutes. Other errors: 405, 413, 400 and 429.
- **Rate limit:** more than 30 posts a minute is refused.
- **What is saved:** location messages go to `gps_pings` with source `owntracks`. A point out of range, in the future or
  older than a year is dropped; other message types are acknowledged.
- **The reply** is `[]`, which is what OwnTracks expects.
- **Logs** hold only counts and status words: no coordinates, usernames or passwords.
- **Retention:** applied only when set, at most once a day. The stays of the live points about to go are first kept in
  `location_visits` (source `owntracks-kept`). Imported days already have their visits.

## Step 8: the Life map and the Year matrix

- **Trips away** become **proposed** travel milestones on the Places lane, titled "City, d–d Mon yyyy".
  - Each has `legacy_table` 'location' and `legacy_id` = a stable uuid made from the trip's first day.
  - The same trip, an archived one, or one whose first day shifted by up to two days is never added again.
  - Only finished trips with a known city are added.
  - They can be confirmed, renamed or archived by voice through `milestone`, whose description now says so.
  - **Alternative:** compute the stations on the fly without storing them. Rejected: then voice couldn't confirm,
    rename or dismiss them.
- **Density on Places:** one tick per distinct spot (about 100 m) with a stay that day; the map bundles them per month.
- **Year matrix › Places:** each day is home all day (faint), around Berlin, or travelling (blue).
  - A day without location data is hatched, which covers everything before March 2025.
  - The hover says where you were, in words.

## Step 9: connector 2.9.0

- **`get_location_history`:** gains `kind` (points by default, visits, trips). Points are now read page by page, since
  one read stops at 1,000 rows.
- **`get_day_places(date)`:** the day's stays (from–to, place, how it was named, km from Home, source) and trips (mode,
  minutes, km).
- **`get_day`:** gains a short `places` line built from cached names.
- **No new write tools.** `upsert_health` gains the stress series option.


# Decisions: Planner V2.4: Places lane, map card, stress, layout, editing day entries, Time and Place (5 Dec 2026)

The brief was written as "V2.3", but V2.3 (the Day timeline and location) went live earlier the same day. This round is
therefore V2.4: branch `v2.4`, tags `live-before-v2.4` and `v2.4-live`. The rule from the last round still holds: no
coordinates, place names of private spots, people's names or notes appear in this file, the code or the commits.

## Setup

- **Backups:**
  - a full export through the signed-in app: `backups/production-backup-2026-12-05-v24.json` (98 tables, 61,514 rows,
    location included);
  - migration `20261219018000_v24_backup` copies `person_moments`, `day_summaries`, `points_of_interest`, `health_daily`
    and `people` into the private schema `backup_20261219`.
- **Migrations** (each with a rollback in `supabase/migrations/rollback/`, applied in the SQL editor, the main one after a
  dry run in a rolled-back transaction):
  - **`018100_v24_day`:**
    - `person_moments.kind` (moment or change);
    - `day_summaries.archived_bullets` / `archived_cards`;
    - `points_of_interest.liked` / `status` / `category` / `rating` / `source`;
    - `get_day_bundle(from, to)`, which is security invoker, so RLS applies.
  - **`018200_v24_moment_cleanup`:** by id only (see section 8).
  - **`018300_v24_time_and_place`:** the pillar's name in the `pillars` table.
  - **`018400_v24_bundle_contacts`:** `get_day_bundle_contacts(from, to)`.

## 1. The Places lane

- **Stays** are bars over their hours, in a calm tint, with Home and Work in their own colours (teal and amber, a lighter
  tint of each in dark).
- **Trips** are thin lines between them, coloured and dashed by mode (walk dotted; bus, tram and flight dashed; bike
  thin-dashed; subway, train and car solid), with a small line icon where there is room. There are no emoji any more.
- **A legend** under the timeline shows the place colours and the modes of that day.
- **Labels:** a name sits inside its bar only when it fits whole. Otherwise nothing is drawn, and the full name with
  times and length is on hover, focus or tap. Zooming in gives short stays room for their labels.
  - **Alternative:** ellipsis. Rejected: the brief says nothing cut off.
- **A stay that began on an earlier day** shows the part within this day's window (for example from the previous
  evening), not its full length.
- **Clicking a stay or trip** marks it in the timeline, the map and the list. Before this round, a click on a stay opened
  Places and map.

## 2. The map card

- **Placement:** under the timeline, full width, 320 px tall on desktop and 380 px on phones, with the list beside the
  map (below it on narrower screens). It is hidden on a day without location data.
- **Tiles: the keyless Esri canvas** (World Light Gray in light mode, World Dark Gray in dark), not CARTO. Places and map
  already uses Esri, and the code there notes that CARTO's tiles now need an API key. The brief says to use the existing
  provider in that case.
  - **Credit:** "Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors".
  - **Warm tint:** a light sepia filter on the light tiles only.
- **What it draws:**
  - the path, from the points between each trip's start and end, coloured by mode (a straight dashed line when a trip
    has no points);
  - stays as circles sized by the square root of their minutes, numbered in time order;
  - Home and Work as their own pins;
  - fitted to the day with 12 % margin (a day away frames that city).
- **Controls:** zoom, and [ Fit day ].
- **Linking:**
  - hovering or clicking in any one of timeline, list and map marks the same stay or trip in all three;
  - moving over the timeline shows a dot on the map at that time: the nearest point within 20 minutes, else the stay
    covering it.
- **Phones:** one finger scrolls the page, two fingers pan and zoom, and a short hint says so.
- **Privacy:** coordinates come from the database at run time only, and are never logged or put in a URL.
- **The map is kept across redraws of the same day,** so opening a card doesn't reload the tiles.

## 3. Stress through the day

- **Where Garmin data comes from:** there is no sync job in the repo and no local scheduled task. Claude reads Garmin
  Connect and sends days with `upsert_health` (kind day); the routine that does this lives with Claude, not in the
  planner.
- **The connector side:** `upsert_health` now also takes `body_battery_series` (stored as `body_battery_curve`) next to
  `stress_series`. Its description asks for both series and for re-sending yesterday after midnight.
- **Not backfilled:** reading Garmin's data service from the browser through the signed-in session was refused by the
  permission check, and I didn't try to get around that. So no backfill was done, and every day still shows "average
  only" until the Garmin read sends the series.
- **Drawing:** the line is coloured in Garmin's bands (rest blue, low light orange, medium orange, high dark orange) over
  faint band backgrounds, with the average in the label. Body battery has its own lane when there is data.

## 4. Partial days

- **How a day's row is written:** the same Garmin read, idempotent per date. A day's numbers can be sent again at any
  time; nothing freezes a day.
- **Partial:** a past day whose `synced_at` is before the end of that day (Berlin). A day with no sync time on record is
  not marked, because it can't be known.
  - **The Day page** shows a "partial" tag next to steps and stress, with the last sync time on hover.
  - **Health › Today** adds "partial (synced HH:MM)" to steps and burned calories.
- **The connector:** `upsert_health`'s reply lists recent `partial_days`, and `get_sync_status` reports the last sync per
  source (Garmin with its partial days, Hevy, OwnTracks, bank imports, OneDrive).
- **4 Dec:** its steps were refreshed from Garmin Connect's own steps page (read like a person reads it) and its sync
  time set to now. Only steps were refreshed; its other numbers still come from the early sync. Values are not
  recorded here.

## 5. Packed cards

- **How:** each card spans as many 4 px grid rows as it is tall, so the grid puts it straight under the card above it in
  its column. The page order stays the pillar order, which keeps reading and keyboard order right.
  - **Alternative 1:** two column containers. Rejected: the page order becomes column by column.
  - **Alternative 2:** CSS columns. Rejected: the order runs down one column first.
- **Narrow screens:** one column under 700 px. "Nothing logged for …" stays at the bottom.

## 6. Speed

- **Measured, on localhost with the real data:**
  - the 25 separate reads take about 1.4 s in parallel; the activity log read is the slowest (0.8 s alone), and it was
    silently capped at 1,000 rows;
  - changing days inside the app took 0.3–0.4 s;
  - a cold open on the live site was usable at 2.9 s, but the day was read **three times** (121 requests), because each
    sidebar redraw forced a reload;
  - start-up also read 60 days of points in 13 pages.
- **Fixed:**
  - **one call:** `get_day_bundle`, plus a small `get_day_bundle_contacts` in parallel. The activity log is now limited
    to the days around the date and contact changes into it, so nothing is cut off at 1,000;
  - **no repeat loads:** a refresh within 30 s of the last load is skipped;
  - **a skeleton:** the header, a stats skeleton and a timeline skeleton show at once;
  - **prefetch:** the days before and after are fetched in the background, so ‹ › is instant from cache (2 minutes);
  - **lighter start-up:** Places and map keeps 14 days of points in memory, not 60;
  - **the Time page** reads its location part at most every 5 minutes, not on every 30-second refresh.
- **Result:** on localhost, a cold open is usable in about 1.9 s, and a day change takes 0.3–0.4 s, or is instant from
  the prefetch. The live result is in the report.

## 7. People moments: real contact only

- **Planner changes** (renamed, pinned to a band, a score override, merged, an alias) become `kind = 'change'`. They are
  left out of the Day page and the moments list, and show as a collapsed "Change history" on the person's profile.
  - **New ones** are recognised when they are saved: a matching line, unless it is marked as contact.
- **Backfill:** two moments became change history. Ids: `a25ef583-…`, `c49358e5-…`.
- **A contact that came only from moments archived as wrong** is no longer "in touch" that day.

## 8. Editing day entries, and the cleanup

- **Ids:**
  - a bullet's id is its summary id plus a hash of its text (bullets are plain text in the database), so it survives
    other bullets moving;
  - cards keep their id, and an old card without one gets one from its title;
  - moments use their row id.
  - `get_day` returns all three.
- **The connector:**
  - **`edit_day_entry`:** archive, restore, edit or move one bullet, card or moment. Archived and moved bullets and cards
    go to `archived_bullets` / `archived_cards` with a reason, so nothing is deleted.
  - **`save_day_summary` mode replace:** archives the old bullets and cards, then saves the new ones.
  - **Merge mode** skips a bullet when the same or nearly the same words are already there: word overlap of at least
    70 %, or at least 90 % of the shorter line.
  - **`log_person_moment`** takes `id` (edit) and `archive: true`. The same person, day and nearly the same line is
    merged.
  - The nightly 23:59 summary uses `save_day_summary`, so the same rules apply to it.
- **The Day page:** a ⋯ menu on each bullet, card and moment, with [ Archive ] and [ Move to … ]. "Show archived entries"
  lists the day's archived ones with [ Restore ]. Every action can be undone.
- **The cleanup** (migration `018200`, ids only; the names are in the report, not here):
  - **4 Dec, wrong day:** three moments archived (`306809b8-…`, `cfe42d2b-…`, `52400707-…`). That person's last contact
    is already 5 Dec.
  - **4 Dec, near-duplicates of one conversation:** three archived (`3acc479d-…`, `fb55056c-…`, `79826ee3-…`). One was
    kept (`96cd85d1-…`), marked contact and positive, with its line set from the app to the brief's wording.
  - **The brief expected five near-identical moments.** Four existed: one person record, plus two unmatched moments
    naming the same person. That second "person" in the day's list was those unmatched moments, so there was nothing
    to merge.
  - **15 Nov – 5 Dec:** checked for repeated bullets and cards (overlap ≥ 50 %, reviewed by hand) and repeated moments.
    Nothing else was found; 4 Dec's summary had already been tidied before this round.

## 9. The Life map

- **Trips** within 16 px of each other are drawn as one dashed marker with their count ("7"). Hovering says "7 trips"
  with the dates, a click zooms in, and they split as you zoom.
- **Labels:** a label never sits on another label's leader line, and its own line never passes through a box nearer the
  lanes. A label without a free place shows on hover, as before.
- Year › Places works with the imported data.

## 10. Time and Place

- **The name:** "Time and Place" in the sidebar, the page title, legends, the Home tile (`pillars` table and code) and
  the connector descriptions.
  - The key stays `time`. `place` and `places` read as `time`, and old `#time/…` links keep working.
- **The Places view,** a fourth tab next to Past (Life, Year), Present and Future, at `#time/places`:
  - a map with a heat layer weighted by hours, the most visited places, places I like (★) and want to go to (☆), and
    Home and Work;
  - layer switches, a date range (this week, month, year, all) and a category filter;
  - the places list, by visits or rating, with ☆ to like a place I've been;
  - time per saved place per week or month;
  - the trips away, each opening its first day.
  - Clicking a place opens its last visit's Day page.
- **Places I've been** are worked out from the visits rather than stored: stays clustered within 150 m, a spot stopped at
  more than once, named from the middle of its visits.
  - **Renaming one** ("call this place …") saves a saved place there (`place` create with `here: true` or the
    address), which then names it everywhere.
  - **Alternative:** a new table. Rejected: one more thing to keep in step.
- **Places I like:** liked or want to go, with a category, note and rating, on `points_of_interest`.
  - **By voice:** `place` create with `here: true` (the latest phone point within two hours) or a name; names are tried
    with ", Berlin" first.
  - **From the app:** ☆ on a stay in the map list, and in the Places view.
  - A stay at a liked place shows ★.
  - **`list` kind places** filters by liked, status, category, near (a geocoded area, within 2.5 km) and been.
- **No Google Takeout "Saved" export** was in `data/private/location/`, so nothing was imported.
- **The Home tile** adds one place line: "away: <city>, 2 nights" or "this week: mostly Berlin".

## 11. OwnTracks status

- **Settings › Location** shows:
  - the phone's last point (time only);
  - today's point count;
  - the pause switch;
  - a link to the tracking settings.
- **Before any point has arrived,** it says so and gives the mode, URL and username to type. The password is never
  printed.

# V2.5: Life timeline rows with sub-lines, and the map page (5 Dec 2026)

## 1. Rows that open

- **Six rows** on the Life map: Places, Study and work, People, Health, Spirit, Money. Each has a main line and up to
  two sub-lines. The old Projects row is now Study and work › Projects; the separate row is gone.
- **Opening:** a click on the row name, or Tab then Enter or Space. The control is a real button with `aria-expanded`.
  Several rows can be open. The rows below slide down over 240 ms (no animation with reduced motion). The axis, zoom and
  scroll stay where they were.
- **Height:** the main rows keep the height they had closed and an open row adds its sub-lines' height. (First try:
  the chart switched to its natural height, which squeezed every row. Changed.)
- **A sub-line shows only with data.** Today that hides Courses and Close friends (nothing on them yet).
- **Names:** sub-lines indented, 12 px, the muted ink at full contrast (not the faint one: that failed 4.5 : 1).
- **Remembered:** open rows in `localStorage` `pp.life.open`, wrapped in try/catch.
- **New data:** a row that is open shows its sub-lines straight away when the data refreshes (fixed: they stayed hidden
  until the next click).
- **Labels** go through the same collision check as before; a label with no free row is not drawn (hover shows it).

## 2. The `line` field

- `life_chapters.line` and `milestones.line` (migration 019100). Keys: places.residence, places.trips, places.daily,
  work.main, work.courses, work.projects, people.main, people.friends, people.family, health.main, health.training,
  health.sleep, spirit.main, spirit.experiences, spirit.mood, money.main, money.loans, money.networth. Items without a
  line go by their kind, in the page and the connector alike.
- **Backfill (ids only, no titles):**
  - Chapters, places.residence (6): ab822730, 74ab4167, fc5059a5, 53255740, d4828385, 5f241af3 (all kind place; the
    second is the new neighbourhood chapter).
  - Chapters, work.main (4): 2acc3f55 (education), 52ca4bcb, 5b3513d3, 09ac7c57 (work).
  - Milestones, places.trips (14, all from the location history): dd302b71, 91449815, 024a0f2c, f54da020, 88a80b73,
    05e3f431, 9c2dd077, 93e26345, 48353377, 24bef0f9, 071f0fb7, 8e6dd597, 924b8120, 6be5a028.
  - Milestones, places.residence (2): 4ea7387a (the move abroad, kind spirit), 0eeae8c8 (the move between the two
    neighbourhoods).
  - Milestones, health.main (2): 65221e5c, 3791e531.
  - Milestones, spirit.main (5): 52c30bcc, 5f675755, 797e4e30, 2345f70c, 9bdbdc5a.
- **The move abroad** keeps kind spirit. It sits on Places as the station between the first city and the next, and
  the Life map draws a twin station on the Spirit line (no second label, not listed twice for screen readers).

## 3. Places

- **Residence:** the first city's chapter keeps its id and becomes "City · first neighbourhood" (to about 2000, year
  precision). One new chapter for the second neighbourhood (about 2000 to the day of the move). The Life map draws them
  as one city band with a dotted divider and both neighbourhood names. The exact titles and dates are in
  `data/private/v25/` and not in the public repo (the committed migration says what was done, without names).
- **Trips:** all 14 were already confirmed. New ones from the location history are saved with source `location`, line
  places.trips: confirmed, never proposed. The milestone tool says how to rename or archive one by voice.
- **Daily trips:** zoomed out, a tick per distinct place per day (bundled per month); from about 16 px per day, each
  trip is a short segment coloured by mode.
- **Saved places decide the label.** New categories home, work, sport, friends, shopping (with the liked-place ones).
  Home got home; the gym got sport. Each visit got the category of the saved place within 150 m.
  - Re-labelled: 34 visits as sport, 76 as home.
  - Google called 101 visits WORK or INFERRED_WORK. None of them is at the gym (0). They are at the real office, which
    is not a saved place, so they now have no category; the semantic type is only a fallback in `PPPlaces.category`.
  - Nothing is labelled "Work" from Google's guess at the gym.
- **A gym stay that overlaps a Hevy workout** is titled "Gym · Workout" on the Day timeline, coloured sport, with a
  "sport · workout" tag in the map card's list.
- **By voice:** `place` action edit takes `place` (a name) or `here: true` (the saved place within 150 m of the phone),
  and a new category re-labels the stays there.

## 4. Study and work

- Main line: school, degrees and jobs as they are. Courses: empty (nothing invented). Projects: the old row's
  projects. Gaps between jobs stay empty.

## 5. The other rows

- **People:** main line = relationship chapters (none yet, so it shows only contacts and moments as ticks). Close
  friends = Friend with band 1–2; Family = relationship Family; both from contacts and moments.
- **Health:** phases on the main line; Training = workouts and activities (density); Sleep & stress = a weekly band
  of sleep score and 100 − stress.
- **Spirit:** main as before; Experiences = experiences as small stations; Mood & life force = a weekly band from the
  day moods and check-ins.
- **Money:** main = jobs and income (transactions as density); Loans & payments = loans as periods plus payments of
  1,500 or more as ticks; Net worth = the curve, scaled to its own range (shape only, no numbers anywhere).
- **Bands** are drawn quietly: a thin line with a light fill, no values.

## 6. Hover previews and the map page

- **No map panel on the Life map.** Hovering, focusing or tapping a residence segment, a trip or a daily trip shows a
  small map (Esri canvas tiles) and [ Open on map ]. On touch the first tap shows it, the second acts.
- **Residence preview:** the city is looked up by name (OpenStreetMap's geocoder, only the bare place name is sent,
  cached in this browser) and my own stays within 40 km in that period are drawn. Without location history (before
  March 2025) it shows the city.
- **[ Open on map ]** opens Time and Place › Places with the matching range (a day, week, month or year; All for a
  place I lived, centred on that city).
- **The map page** grew out of the Places view: layers Been, Heat, Trips, Lived, Liked, Want to go; a time slider with
  All, year, month, week and day steps; clicking a place lists the days I was there with links to those Day pages and
  to that day on the Life timeline.

### Add-on (5 Dec): range, navigation, size, markers

- **Why the range didn't stick before:** the old view rebuilt the map on every change and kept the range only in the
  view. Now the map is made once and kept; one range (step + slider position) drives the map, the list, the time table
  and Trips away; zooming, panning and layer switches never touch it. It is kept in the hash
  (`#time/places?range=all`, dates only), so a reload keeps it.
- **Found while testing:** the V2.5 change to the location loader had moved a data unwrap onto the wrong query, so the
  location history failed to load at all on localhost. Fixed before anything went live; a failure now logs one warning
  line without data.
- **Buttons:** All, This year, This month, This week, Today (the word changes to Year, Month… when the slider is moved
  away from now). A new step starts at today; the slider moves within it.
- **Navigation:** wheel and trackpad zoom while the pointer is over the map (fractional steps of a quarter), drag to
  pan, double-click, Shift-drag box zoom, + − and arrows with focus, pinch. [ Fit ] fits the range. A new range fits
  once with a short ease, then my own zoom and pan stay.
- **Size:** the map is max(65 vh, min(75 vh, 100 vh − 150 px)) tall, which is about 74 % of a 585 px high window and
  75 % of a 900 px one; the place list is a 300 px column beside it at the same height.
- **Tables below the map** (Trips away, then Time at saved places), not in tabs: the time table needs width for up to
  12 periods, which a 300 px tab can't give, and the map and list keep the whole first screen.
- **Full screen:** [ ⤢ Full screen ] on the map (browser full screen, with a fixed-overlay fallback); Esc leaves.
- **Phones:** map first, full width, 60 vh; the list below.
- **Markers:** Been = a dot per saved or frequent place, sized by visits, coloured by category (home, work, sport,
  café… ; places without a category in slate grey), name and visits on hover. Heat has its own switch and a stronger
  gradient that reads on light and dark tiles. ★ and ☆ always on top. Trips = a ◆ per trip city; nearby ones cluster
  with a count at the current zoom and a click on a cluster zooms in; a single trip lists its days. Clicking a list
  row flies to the place; clicking a marker highlights its row.
- **Checked on localhost:** with All, 150 places (the gym among them) and 14 trips; [ This year ] stays pressed
  through wheel zoom; the page doesn't scroll while the wheel zooms the map.

## 7. Connector 2.11.0

- `chapter` and `milestone` take `line` (validated against the keys above; an unknown one is refused). Without one, a
  new item goes by its kind.
- `get_timeline` returns `row` and `line` on every chapter and milestone and takes `rows` (e.g. `["places"]`).
- `place` action edit: by id, by name (`place`) or `here: true`; a new `category` re-labels the stays within 150 m.
- Every existing tool keeps working; the options are additions. Tool counts unchanged (132 owner, 26 voice).

## 8. Repository check

- Report only, see the V2.5 report. One change made because it is part of this round's own files: the committed
  migration 019100 and its rollback no longer name places or dates (the full owner copy is in `data/private/v25/`,
  gitignored), and two example texts that used a real place name were made neutral.

# V2.7: durations on the Life timeline, mood as the Spirit curve, people on trips, place names, phone (5 Dec 2026)

The first V2.7 brief and its add-on ran together (the add-on arrived before the first was finished). Where they
disagree, the add-on won. V2.6 (security and Netlify) stayed on the shelf: no `v2.6` branch, no Netlify config and no
rotated keys were found in the repo. Names, places and dates of the owner's own data are not written here.

## Durations

**`until` + `until_precision` + `ongoing` on milestones.** `until` is a date like `date`; a month or a year means its
last day, and the precision is kept. `ongoing` runs to today and clears `until`. A check keeps `until` on or after the
start and never together with `ongoing`. *Why:* the same precision rules as the start, one place for "still going".
*Other options:* an `end_date` copied from chapters (two names for one idea); a duration in days (cannot say "March").

**Edit the existing milestone, never add a second.** Both connectors' `milestone` tools take `until` and `ongoing`
on add and edit; `until: null` with `ongoing: false` makes a point again. The voice tool can now edit (by title or id).
The tool texts and the server instructions say in plain words that "lasted" or "still going" sets these on that
milestone. History: the existing `log_activity` trigger already logs every milestone change, so each edit can be
undone from the activity log; the edit result also returns what it `was`.

**Trips are stretches; short ones at least 6 px; overlapping stretches merge.** The 14 trip milestones got `until`
from their own titles (owner data step in `data/private/v27/`); new trips from the location history are saved with
their last day. On the Life map a trip is a bar from its first to the end of its last day; stretches that overlap or
sit within 16 px become one marker with the count, drawn over their whole span. *Other options:* a dot with a tail
(harder to read), no merging (overlapping bars hide each other).

**Other stretches draw as a bar on their own line, with an arrow while ongoing.** Spirit stretches are the curve
itself (no bar), with a small cap at the end, or "ongoing" written at today.

**Changing kind without a line moves the milestone.** When an edit gives a new kind and no line, the line follows the
kind (personal → people.main). *Why:* the brief's "changing kind didn't move it". An explicit line still wins.

## The Spirit curve (replaces the mood sub-line)

**One shared function, `PPSpirit.curve` (`_shared/spirit.js`).** The Life map, the Spirit page (a six-month line under
the mood graph) and `get_spirit_stat` (`curve.today`, `curve.week_avg`, a word, `from_mood`) call it, so they agree.
Values run from -1 to +1, 0 is the baseline; no numbers are shown on the pages.

**Without daily mood, the moments shape it.** A point is a raised-cosine bump 12 days wide per strength. A stretch eases
in over 5 days, holds its full depth for its whole length and eases back over 30 days per strength. Ongoing holds up
to today and lifts only slowly: depth × 1 / (1 + years / 4). Lows and highs combine as the highest high plus the lowest
low, so two lows of one hard time stay one continuous line instead of deepening each other. *Other options:* summing
every moment (a run of lows would fall off the scale); exponential decay (no plateau, so a stretch would not hold).

**With daily mood, the mood sets the line; a stretch bounds it.** The mood is PPMood.day (the owner's word, then
conversation, then sleep and stress), amplitude / 2, averaged over the 7 days around each day, gaps skipped. On mood
days a low stretch keeps the line at least as low as the stretch, a high stretch at least as high (the add-on's rule;
the first brief's version, where a good day could lift the line a third of the way, was replaced). Points do not bound
the mood. *Consequence, said plainly:* while an ongoing low is deep, better days do not lift the line above it; lower
days still show.

**No jump.** The mix weight is the share of the 7 days around a day that have a mood, so the line moves gradually from
the moment-shaped past into the mood-driven present. The test checks the largest day-to-day step there is under 0.2.

**Hover shows the raw day.** Hovering the Spirit line shows that day's mood in words and where it came from.

**Legend:** "Spirit: daily mood where logged, otherwise your high and low moments." (`PPSpirit.CURVE_LEGEND`).

**Care around the hard time.** No score, no "recovery" or "improving" wording on the map, the Spirit page or in the
tool texts; the stat gives a word ("below your baseline") and the server instructions ask Claude never to speak of
scores or recovery around a loss.

## Experiences

**One purple, `--p-experience`: #7A4CC2 light, #B79AF2 dark.** Used on the Life map, the Spirit page (pins, cards,
size dots) and the Day page (a dot by each experience), sized by how big it was. *Why:* distinct from every pillar
colour and from the slate of hard moments. Experiences no longer get a twin dot on the Spirit main line.

## People

**Trips attached to people: a link table `milestone_people`** (milestone, person, optional role with / visiting /
stayed with), owner-only RLS, archived never deleted, logged in the activity log. Both connectors: `people` (set),
`add_person`, `remove_person` on `milestone`; `get_person_context` returns `tripsTogether`, `lastTripTogether` and
`experiencesShared`; `get_timeline` lists people per milestone. Experiences keep their existing `people` array (it is
already a link both ways), so no second table. *Other options:* a people array on milestones (no role, no history).

**The 8 trip links from the brief were made; the notes were kept.** The two summer-festival trips and one late-autumn
trip also match experiences that list the same person, but the brief did not list them, so they were left unlinked
and are named in the report as a suggestion.

**Where the shared trips show.** Hover and the trip's detail panel list the people; the person's page has "Trips
together" and "Experiences shared", newest first; on the People row each shared trip is a small marker on that
person's line (Close friends or Family where they are in one, else the main line).

**People's homes.** `edit_person` takes `location`, `homeAddress` (geocoded server-side), `homeLat`/`homeLng` and
`homePlaceId` (a saved place by id or name); `people.home_place_id` makes the pin follow the place. A new voice tool
`person` sets where someone lives and their home. The Places map page has no people layer; the map with people pins is
the Location page, and its pins now follow a home place.

## Places

**Names.** Visits within 75 m of a saved place now count under that place (nearest wins); split rows of one saved place
are merged; a cluster Google marked mostly as home and not a saved place is labelled "Former home · street (until
month)"; a spot without its own cached name takes the nearest cached name within 250 m; the rest are named by the new
`place-names` edge function (OpenStreetMap reverse geocoding, cached in `location_names`, 25 per call, most visited
first, one request a second, no coordinates in its logs; the spots go in the request body, never a URL).

**The two Homes.** In the data there is one saved Home and all its stays are within a few metres; the second row came
from the list's greedy clustering splitting the stays around one saved place. Fixed by the merge above (a duplicate,
nothing to archive). The previous flat was a separate cluster under its street name; it is now a saved place of its
own (added by the owner on 5 Dec).

**Geocoding 403.** Nominatim refuses some cloud servers' addresses with HTTP 403 (no key or quota is involved; it
works from the owner's computer). The connector and the naming function now fall back to Photon (photon.komoot.io, the
same OpenStreetMap data, no key); the error names each service that failed. *Other options:* a keyed geocoder (a
secret to manage and a third party with the owner's addresses).

## Phone and speed

**Present no longer waits for the location history.** It was read (with up to three city lookups, a second apart)
before the first draw. It now loads after the first draw and is handed to the page when it arrives; only the Places
page waits for it. The Command Center's scripts and reads start alongside the Time data when Present opens. Locally
Present drew in about 1.1 s (about 3 s before).

**Phone layout (under 640 px).** Date under the title (the stray separator is gone), the work-hours note on one line,
the four tabs compact enough to fit, on Places the map first at 60 % of the screen with the range and layers below in
rows that scroll sideways, the sidebar button scrolls away with the page header instead of floating over content, the
Life map opens on the last two years (drag sideways, pinch to zoom; the row labels stay on the left).

**Mini map on trip hover** uses the Places page's basemap (Esri canvas base and labels) for single trips and bundles,
on hover and on tap.

# V2.8: nightly Garmin sync, a Timeline upload button, Location on Numbers, Music from Spotify (6 Dec 2026)

Made while running the brief straight through. Nothing here holds health values, tokens, keys, coordinates or real
names. Backups first: full exports (local, gitignored) and the schema `backup_20261222` before any change.

## Garmin

**Library: `garminconnect` 0.3.21, every dependency pinned** (`tools/garmin/requirements.txt`). 0.3 dropped `garth`
(deprecated) and logs in with Garmin's own mobile flow through `curl_cffi`; it needs Python 3.12 or newer. *Other
options:* `garth` directly (deprecated, no fixes for Garmin's 2025–26 login changes); scraping the web app (fragile).

**How to update it when Garmin changes its login** (the sync then fails with "Garmin changed something" or "the
Garmin login expired" every morning, although the login script was run again):
1. See the library's releases (github.com/cyberjunky/python-garminconnect) for a version that fixes it.
2. On this computer: `python -m pip install --upgrade garminconnect` in a fresh venv, then
   `python -m pip freeze` and copy the new versions of `garminconnect`, `curl_cffi` and anything they pull in into
   `tools/garmin/requirements.txt` (exact `==` pins).
3. `python tools/garmin/test_garmin_sync.py` (made-up answers; checks the mapping still fits).
4. If the release notes mention a new token format: run `python tools/garmin_login.py` again and set the
   `GARMIN_TOKENS` secret it prints (the planner then keeps the refreshed session itself).
5. Commit, push, and start the workflow by hand once (Actions › Garmin sync › Run workflow).

**Where it runs: GitHub Actions**, every day at 06:30 UTC (07:30 Berlin in winter, 08:30 in summer; GitHub's cron is
UTC only), plus "Run workflow" by hand. Supabase cannot run Python, the owner's computer is not always on, and Actions
keeps the secrets encrypted. The repository is public, so the log is public: the script prints exactly one line
("sync ok, N days" or "sync failed: <reason>"), its error hook prints a generic line, and the Actions log and artifact
retention is set to 1 day (the minimum).

**The key: a dedicated sync key, not the service key.** Made in Settings › Health ("Make the Garmin sync key"),
shown once in a dialog (never in a toast, URL or log), kept as the GitHub secret `PLANNER_SYNC_KEY`. Only its SHA-256
is stored (`sync_keys`, one per owner: a new key replaces the old one at once). With it the `health-ingest` function
writes health_daily, the Garmin sync status and the Garmin session for that owner, nothing else. Eight wrong keys from
one address lock that address out for 15 minutes.

**The Garmin session lives in the planner after the first run.** The login script saves Garmin's tokens (never the
password) and prints how to add them as `GARMIN_TOKENS`. The job then hands back the refreshed session on every run and
the planner keeps it in `integration_secrets` (row-level security on, no policy, no grant to the page: only the
functions read it). *Why:* the tokens refresh themselves, and the Actions token cannot rewrite GitHub secrets. The job
tries the planner's copy first, then the secret.

**What it writes, and "hand-set values win".** The same mapping as `upsert_health` (`_shared/healthday.ts`, now used by
both the connector and `health-ingest`): the daily numbers, sleep, the stress and Body Battery curves, and new
`heart_rate_series` (5-minute averages, 25–250 bpm kept), `hrv_readings` (overnight, hours before midnight are
negative) and `hrv_weekly_avg`. A re-run replaces the day's values and never doubles a row; a value the sync does not
have is left as it is (never cleared). Hand corrections live in their own columns (`*_corrected`), which the sync
never writes, so a correction always wins.

**Backfill: once, by rule, not by date list.** On the first run the job fetches every day since 16 Oct 2026 that is
missing a row, steps, or either curve, with a 3-second pause between days; 4 Dec is included because it has no
curves. When a run with the backfill ends well, `sync_status.meta.backfill_done_at` is set and later runs fetch only
yesterday and today.

**Failures.** The workflow retries once after 15 minutes; only the second failure is reported (`/finish` with a plain
reason: login expired, Garmin changed something, Garmin unreachable, the planner refused the data). The sentence is
stored once and shown as is on every Health page, in the morning overview (`get_today_overview.syncProblems`) and in
Settings › Health; after three failures in a row the Home tile for Health says it too. A good run clears it. The
"Run workflow" form has a "force fail" switch that writes a test failure ("(This was a test.)") without contacting
Garmin. Tested on 6 Dec by writing the same row directly (the key and secrets are not set yet): the Health notice and
the Home tile showed; the row was then removed.

## Timeline upload

**One upload for every place:** Places and map (the old "⇩ import" button now opens it, renamed "Upload Timeline
export"), the Places view (a button in its toolbar), Settings › Location and Numbers. File picker on phones, drop zone
on desktops. *Why the old button was replaced:* its JSON path (`locInsertImportedPoints`) did not skip points already
saved. The old CSV import did skip them (checked in `_Memory/tests/location_import.js`).

**Reading:** in the browser only (`_shared/timeline.js`, `shared/zip.js`: zips are opened with the browser's own
`DecompressionStream`). The file is never uploaded, stored or logged.

**What counts as new.** Days before the last imported day are skipped whole. The last imported day and later, and any
day with live points, are merged row by row: a point is the same at the same second within 1 m; a stay or trip is the
same when it starts within 10 minutes (a stay also within 100 m). Uploading the same file twice adds nothing (tested).

**After the import** the same steps as the first import: trips away are found and put on the Life timeline
(`timeLocation`), saved and frequent places are recomputed on the next read, and the summary is kept in
`sync_status` (service timeline) so Settings and Numbers can say "Timeline last imported: …, covers up to …".

**Doubles from the old import:** on 6 Dec there was one doubled GPS point and no doubled stays or trips. `gps_pings` has
no archive column, so the extra copy was moved to `backup_20261222.gps_pings_duplicates` (migration
`20261222021300_v28_dupes`, rollback puts it back). OwnTracks is unchanged.

## Numbers

Two new groups. **Location**: "Location history" (from the first month with data, the number of days with data, the
last import, OwnTracks on, paused or not connected; opens the map), "Saved and frequent places" (counts; opens Places),
"Trips" (the trips found in the history; opens the Life timeline) and the upload. **Music**: plays, range, last sync.
No coordinates on any card; counts are read on the page from the owner's own rows.

## Music

**Sign-in: Authorization Code with PKCE in the browser, the code exchanged by the `music-sync` function.** Scopes
`user-read-recently-played` and `user-top-read` only. The page never sees a token: the one-time code goes to the
function in the request body (never a URL), the function keeps the refresh token in `integration_secrets` and keeps
a new one when Spotify sends it. The Client ID is not a secret; it is typed once in Settings › Music and stored on the
device and in `sync_status.meta`. The redirect URI is the planner's own address. Spotify does not accept `localhost`,
so on this computer the sign-in works from `http://127.0.0.1:8977/` only (the page says so).

**Schedule: Supabase `pg_cron` every two hours** (minute 41), with the cron key the other scheduled functions use.
Recently played keeps only the last 50 plays, so two hours is enough to miss nothing in normal listening. *Other
options:* GitHub Actions (public logs, no need here); once a day (would lose plays on long listening days). After an
expired sign-in the schedule waits for a new sign-in instead of failing every two hours.

**Data:** `music_plays` (unique on owner, end time to the second, track: fetching or uploading again never doubles a
play), `music_artists` (one row per artist with genres; Spotify's 2026 rules removed the batch lookups, so artists are
looked up one at a time, 25 per run, and artists known only from an upload are found through one of their tracks, 10
per run), `music_top` (Spotify's own top lists, short, medium and long term, once a week). A play counts from 30
seconds. `music_stats(from, to)` computes a period in one call (security invoker; the connector passes the owner with
the service role) so the page and the connector show the same numbers.

**History upload:** the extended streaming history zip (or its JSON files), read in the browser like the Timeline
upload; podcasts are left out; a play already saved within the track's length is skipped.

**Concerts:** an experience links to an artist when its new `artists` list names them, or when it is a concert whose
title names the artist as a word. The artist page shows each such concert with the plays in the 30 days before and
after.

**Best and hardest days** are shown only when asked ("Show"), gently worded, from the Spirit curve.

**Day page:** a thin Music lane (listening sessions: plays under 10 minutes apart joined) and a "Top artists" card under
the map. Heart rate is a thin line under the stress curve, scaled between the day's lowest and highest.

## Connector 2.13.0

`get_music` (top lists for a period, a day's plays, an artist's history with concerts), `experience` takes `artists`,
`get_sync_status` returns `garmin_nightly`, `spotify` and `timeline`, `get_today_overview` returns `syncProblems`,
`upsert_health` day takes `heartRateSeries`, `hrvReadings` and `hrvWeeklyAvg`. Voice: a `music` tool (13 voice tools).
The instructions now say Garmin arrives by itself and Claude reads it in the browser only when the sync failed or the
owner asks.

## Tests

Made-up data only. `_Memory/tests/mcptest/v28.mjs` (connector, 13 checks), `v28fn.mjs` (health-ingest, music-sync with
a fake Spotify, PPTimeline, PPMusic, PPZip: 31 checks), `tools/garmin/test_garmin_sync.py` (9 checks); the older
connector suites still pass (V2.7's only change: the version number). In the signed-in planner on this computer:
Settings (Health, Music, Location), Numbers, Spirit › Music opened from `#spirit/music`, the upload dialog, the Day page
and the forced failure on Health and Home.

## V2.9.1 — Spirit curve

**Problem.** The V2.7 rule made a stretch a bound on mood days: an ongoing low stretch kept the line at least as low as
the stretch, so two weeks of good logged days still read "below your baseline".

**Mood leads, stretches only pull** (`_shared/spirit.js`, `PPSpirit.curve`). On days with daily mood:
`value = (1 − w) × moments + w × (mood + pull)` with
`pull = stretch value(d) × 0.25 × 0.5 ^ (days since the stretch began ÷ 182)` (strongest high pull + strongest low
pull). So a stretch adds at most a quarter of its depth and that share halves every six months; it never clamps. A run
of good days lifts the line above the baseline and a hard day still shows as hard.

**Mood weight.** The 7-day mood average is weighted 1 2 3 4 3 2 1 (the day itself counts most) so a single hard day
inside a good run dips clearly instead of being smoothed away. `w = min(1, 2 × logged days ÷ days counted)`: from half
the days logged the mood sets the line, so the first days of a logged run are not dragged down by an old stretch; with
no mood near (most of the past) w is 0 and the highs, lows and stretches shape the line exactly as in V2.7.

**Keeping a hard time visible.** A low stretch (dated or ongoing) is drawn as a soft shaded band behind the Spirit
curve on the Spirit page (`PPSpirit.lowBands`, `.cvl .lowband`), next to the existing milestone markers. No score and
no wording about getting better.

**Words.** `PPSpirit.curveWord(value, recent)` with `recent = PPSpirit.recentMood` (mean amplitude, −2..+2, of the
last 7 logged days within three weeks). recent ≥ +0.3 → never "below your baseline"; recent ≤ −0.3 → never "above";
in those cases it says "near your baseline". `get_spirit_stat` and the Spirit page both use it.

**Tests.** `_Memory/tests/mcptest/v291_spirit.mjs` (made-up data, 22 checks).

## V2.9.1 — Home

**Three answers, top to bottom.** Home answers How am I today, What needs me and How is the week going, in that order,
on desktop and on a phone. The answers are built by one shared file, `supabase/functions/_shared/home.js`
(`PPHomeBrief`): the page calls it with its own rows and `get_today_overview` / the voice tool `today` call it with the
same rows, so what is heard matches what is seen. `PPHomeBrief.say()` is the spoken paragraph, in the same order.
The old Character grid is kept as its own small view behind the link at the bottom of Home (`PPHome.mountCharacter`).

**Layout.** Phone (about 390 px): a one-line head ("Today" and the date), then block 1 (the body at about a third of
the width on the left, four short lines on the right), then block 2 starts on the first screen. Desktop (900 px and
wider): block 1 and block 3 on the left, the timeline on the right. Same paper, type, depth tokens and pillar colours
as before. Each block draws as soon as its own data is in; the 3D body (`health/body3d.js`, muscles only, no
controls, its slow sway) loads last, when the browser is idle after the three blocks, and a quiet figure stands in
until it is ready or when the device cannot show it. A tap opens Health › Body.

**Block 1.** Sleep: last night's score and hours (today's `health_daily` row; corrected minutes win). Mood: the
owner's word when logged (a day set or a check-in), else the reading, marked "a reading, not logged" (`PPSpirit.moods`,
the same day mood as everywhere). Body Battery: now, else the day's high. Spirit: the Spirit curve word. A missing
number reads "not in yet", never 0. No mood score and no trend words on Home. The Health score is computed for the
connector (`how_am_i.health_score`) but not shown on Home.

**Block 2.** Events, time blocks and the work block (only when work hours are set and today is a work day) are bars
with their length; tasks with a time are points; a now line; what is past is greyed. Untimed tasks due today sit in a
short list (six at most). Overdue is one count with the top three (priority, then oldest; repeats are not counted, as
in the connector). Waiting on me, one line: suggestions to approve, a mail account that did not sync, a failed sync
other than Garmin, Spotify or the bank (those have the line at the top). Emails marked to act on: there is no such
mark in the data yet, so they are not counted. Ticking off goes through `commandPatch` (undo and the change log; a
repeat is done for today only).

**Block 3: one measure per pillar.** This week so far against the usual week, the mean of the last eight full weeks,
counted only from the first week with any data for that measure. The sentence compares with the usual by the same
weekday ("about usual" within 15 % or a small fixed margin); the faint mark on the bar is the usual whole week.
- Health: workouts this week (rows in `workouts`), the Health page's training count.
- Money: spending this week (outgoing, not between my own accounts, not invested), the Money page's spending. Said in
  words only ("spent less than usual"), never an amount.
- Time and Place: free hours this week (`PPTime.week`), the Time page's key number; a whole-week value against the
  usual week's.
- Work: hours on work this week (`PPTime.hoursByPillar`), the Work page's hours, and like there only once work hours
  are set.
- People: people I was in touch with this week (`person_moments` marked as a contact, each person once).
- Spirit: experiences this week (what feeds life force). Not the mood, so there is no mood score on Home.
- Admin: admin tasks done this week (`done_at`, each repeat on its day), the Admin page's week counter.
A pillar without a measure (a new or parked pillar in the pillars table) shows as coming, never with a value. A measure
with no rows at all says so ("no transactions read yet").

**Below the week.** At most one "since yesterday" line (a new experience, a trip milestone, a new artist), then the
21:00 nudge: after 21:00 (Berlin) with no summary card for today, "No summary yet today: say 'save my day' in your next
chat."

**Sync line.** One thin line at the top only when it matters: Garmin after failures on three separate days
(`meta.fail_days`, distinct Berlin dates since the last good run; the old `fail_streak ≥ 3` when it is absent),
Spotify and the bank as soon as they fail, each with what to do. The Health tile in the Character view uses the same
Garmin rule.

**Connector.** `get_today_overview` (today only) adds `how_am_i`, `needs_me`, `week`, `since_yesterday`,
`sync_problem`, `summary_nudge` and `home_say`, placed first; every older field stays. The voice tool `today` speaks
`home_say`. Tests: `_Memory/tests/mcptest/v291_home.mjs` (made-up data).

## V2.9.1 — Health dashboard, scores and 3D recovery

**One score, one place.** `supabase/functions/_shared/healthscore.js` (`PPHealthScore`) is the only score code. The
Health page loads it, and the connector imports it (`get_health_stat`, which also gives `get_character` and Home its
health number, plus `get_body` and voice `health`). `compute({today, days, sessions, meals, status, openNotes,
overdueActions})` returns `{score, word, trend, weights, parts:{rest,training,medical,food}, missing}`.
Words: 75 and up is good, 50 to 74 steady, under 50 low. The trend compares with the same calculation run for 7 days ago.

**Parts.**
- Rest = readiness 40 · sleep score 25 · Body Battery (high, else now) 20 · calm (100 − average stress) 15. It is
  weighted only over the readings that exist. It uses today's row, or yesterday's when the nightly sync has not landed.
  Readiness is the page's own formula: sleep 30, resting HR 25, HRV 20, Body Battery 15, yesterday's stress 10,
  measured against the 30-day medians and returned only when at least 45 % of that weight is present.
- Training = sessions 40 · volume 30 · recency 30.
  - usual = sessions in the 4 weeks before this Monday ÷ 4.
  - sessions = clamp((done this week + 0.5) / (usual × days elapsed ÷ 7 + 0.5)).
  - volume = clamp(last 7 days tonnes ÷ (days 7–34 tonnes ÷ 4)). It has no bonus above 1 and is left out if there is no volume.
  - recency = 1 up to 2 days since the last session, then − 0.15 a day.
  - It is paused (left out) while a sick period is open.
- Medical = 100 − 40 if sick − 10 if pain − 2 per open note (at most − 6) − 8 per overdue health action, appointment or
  check-up (at most − 24).
- Food = 100 − 4 per % over the calorie target, averaged over the last 7 logged days (100 in a deficit). It is off
  until meals are logged on at least 4 days of a Monday week, two weeks in a row (within the last 6). It also needs a target.

**Weights.** With Food off: Rest 35 · Training 35 · Medical 30. With Food on: 15, and the others scaled by 0.85 to
29.75 / 29.75 / 25.5. A part with no data is left out, the rest are re-weighted, and the gap is named
("Training: no data"); it is never counted as 0. With neither Rest nor Training there is no score.

**Status word.** It is sick if an open period is sick, and pain if a period is injured or a pain or injury note is on
watch. Otherwise it is healthy; a recovering note or a long-term condition does not change it. Voice `health` takes
`status: sick | injured | healthy`, which opens or closes the period through `set_health_status`. Home and voice only
give counts, never note details.

**Health actions.** Actions where pillar = health, category = Health or source = health, and that are not done.
"My actions" on the body page ticks them in place (done and done_at). Planned appointments tick to done. It shows
items done in the last 3 days, struck through.

**Recovery model (3D and 2D).** Each session needs `clamp(30 + 8 × sets, 24, 84)` hours per muscle: 46 h for 2 sets,
62 h for 4 and 70 h for 5. A primary muscle counts 1 per working set and a secondary one counts 0.5. Sets from one
session add up first. Fatigue falls in a straight line from 1 to 0 over that time, and a muscle takes its highest.
The states are worked today, recovering and fresh. The 7-day load stays as its own "Load" toggle. `get_body` returns
`muscleRecovery` and `muscleLoad7d`.

**Dashboard.** The stat cards show the 30-day average large and today's value small, and a tap opens the chart.
There is no VO₂ max. The score column sits on the right, and on a phone it moves above the rows, which scroll
sideways. The notes list is half its old height. "How this score works" heads every sub-page. On small stages
(width < 600 or height < 480) the 3D camera sits farther back (1.3 against 0.6) and aims 26 % of the body height
lower, so the whole body clears the layer menu at 390 × 844.

**Sample notes.** They come only from the empty demo state (no database, or no health tables or rows). They are
never mixed with real notes, start with "Sample:" and sit under an "Examples" label.

**No migration.** Everything reads existing tables. The connector version is not bumped here. HEALTH_VER is 33.
Tests: `_Memory/tests/mcptest/v291_health.mjs` (36 unit and 9 connector checks, made-up data).

## V2.9.1 — Garmin sync

- **Reasons.** The planner now tells four key and token problems apart: `no_key` (the PLANNER_SYNC_KEY secret is empty), `key_malformed` (it doesn't look like a planner key, which usually means it was pasted with a space, quote or line break), `key_rejected` (the planner doesn't know this key: it was replaced or mistyped) and `no_tokens` (the GARMIN_TOKENS secret is missing). Each comes with one line on what to do.
- **How a failure reaches the planner: the unauthenticated ping.** I chose a ping over the `last_used_at` heuristic. A heuristic can only guess "no run for a while"; a ping says *why* (which secret is wrong) on the very run that failed. To keep it safe on a public repo: `POST /health-ingest/ping` takes only a reason code from those three key codes (no text, no data), writes one line to `sync_status`, and records at most one ping every 20 minutes. Anyone could send it, but the worst they can do is show a "key not accepted" warning.
- **Key clean-up on both sides.** Zero-width characters, spaces and quotes are stripped from the key before it is checked, in the sync script and in the function. Run #5's 401 was most likely a garbled paste.
- **Schedule.** 09:00 and 17:00 Berlin time. GitHub cron is UTC only, so there are four lines (winter 08:00 and 16:00 UTC, summer 07:00 and 15:00 UTC), and the script skips any run whose cron line isn't 09:00 or 17:00 Berlin today. A manual run is never skipped.
- **Home warning after three days.** `meta.fail_days` keeps the distinct Berlin dates with a failure (at most 31). Home warns only when there are three or more; one good run clears the list. Settings › Health always shows the latest result.
- **Key problems are not retried.** The second attempt in the workflow only runs when the failure could be temporary; a wrong key would fail again.
- **Actions.** `actions/checkout@v7` and `actions/setup-python@v7`, the current majors.
- **Login script.** On Windows it prints `Get-Content … -Raw | gh secret set GARMIN_TOKENS …`, because PowerShell has no `<` redirect.

## V2.9.1 — Place names, round two

- **Naming without the paid service.** Nominatim and Photon refuse Supabase's servers (HTTP 403) and GEOAPIFY_KEY is not set, so I added the Overpass API (OpenStreetMap, no key) as the next step. It returns the venue at the spot when there is one, else the road. Footpaths count for less than named venues, and noise (benches, bins, lamp posts) is filtered out. Geoapify is still tried last when its key is set.
- **Server-side batch.** `place-names {unnamed: true, min_visits: 3}` finds the clusters with 3 or more visits that have no name and names up to 25 per call. No coordinates are logged, only "named by X" and status codes.
- **Same name within 150 m = one row.** When same-name rows are far apart, the row gets a qualifier: the district when the districts differ, else north/south or east/west, else a number. Qualifiers are worked out after the one-visit rows are filtered out, so no "(2)" points to a hidden row.
- **Transit.** A cluster whose name or OSM class is a motorway, trunk road, rail line or tunnel is travel. It is left out of "most visited" and the Places list unless asked for (`withTravel`). The geocoder's class is stored in `location_names.osm_class` and `transit` (migration `20261223022100_v291_places`).
- **Homes reach 120 m**, other saved places 75 m. This moved 8 visits onto the saved home. A cluster about 220 m from the old flat's pin was **not** moved: it is outside 120 m and Google never marked it home. Moving it by voice is a data correction, which is yours to make.
- **OwnTracks joins the import.** On a day with imported visits, live points outside them now add stays and trips (source "import+live"). A point inside an imported stay or trip (±5 minutes) is skipped, so a stay is never counted twice. Before, any imported visit in the window hid all of that day's live points. Days away (`P.days`) use the same rule.
- **Phone's last point.** Settings › Location already showed the time (only the time, never the place). It now also warns when the phone has been quiet for 18 hours or more while tracking is on. I picked 18 hours because OwnTracks sends nothing while you sit still, so overnight silence is normal.

## V2.9.1 — Small fixes and additions

- **"Maintenance" shows as "Admin"** wherever it appears (chips, filters, memory cards, the Command Center, the timeline, connector text). The stored value stays "Maintenance" and is still accepted, because old rows and old voice phrases use it.
- **Places canvas IndexSizeError.** The heat layer redrew while its canvas had no size (a hidden tab or a closed panel). Its redraw now skips a canvas of size 0.
- **Music genres.** Checked in the data: Spotify sends no genres for any of the 25 artists or the 150 on the top lists (the images come through). So the Genres card is hidden and says why, instead of staying empty. `music-sync` records `artists_with_genres`, so it can come back if Spotify starts sending them again.
- **Trip companion role by voice.** `add_person` with `role` for someone already on the milestone changes their role (`role_changed` in the reply). Nobody is added twice.
- **Family Saturdays.** The dots show on the page of a person whose home is a saved place. That place is the person's `home_place_id`, else a saved place named after their first name or a family word for their role (dad, baba, papa…), but never one marked old or former. A Saturday counts when there was a stay there; days on a trip are excused, not missed. The row only appears once there are two Saturdays, so it stays hidden until the data says something.
- **Evening check-in by voice.** `checkin` with nothing returns three questions. With the answers, your own word sets the mood: "good" is +1, "great" +2, "rough" −2, and an emotion word is used when you say one. The answers become an "Evening check-in" card on Spirit. Running it again the same evening updates the card; it doesn't make a second day.
- **Save my day.** Both connectors' instructions now tell Claude to save the day's summary near the end of any conversation where something happened. "Save my day" does it on request. Saving twice is safe: the same bullet is skipped and a card with the same title is replaced.

## V2.9.1 — Speed

- **First open.** The service worker's shell check compared the path with "/", but the live site lives under `/personal-planner/`, so the cached shell was never used on the live site. It now uses its own scope.
- **Network or cache, whichever answers.** It still goes to the network first, but if the network hasn't answered after 1.2 s (the shell) or 0.9 s (a code file), the cached copy is shown and the network answer only refreshes the cache. On a good connection nothing changes.
- **Tradeoff.** On a slow connection, the open right after a release can show the previous version once.

## V2.9.1 — Found at go-live: the table refused the new reasons

The first live `force_fail` run reported `no_key` correctly, but the planner still said "has not reported yet". The cause: `sync_status.reason_code` has a check that only allowed the V2.8 codes, so every write with a V2.9.1 key or token code was refused, and `health-ingest` ignored the error. The test harness has no constraints, so the tests could not catch it. Fixed by migration `20261223022200_v291_sync_reasons`, which widens the check. `health-ingest` now logs a refused write (the error code and message only, no values).

## V2.9.1 — Found at go-live: place naming on the server

- **What went wrong.** The first live batch (`place-names {unnamed: true}`) hit Supabase's 150-second limit (HTTP 546). Nominatim and Photon refuse Supabase with 403, overpass-api.de refuses it with 406, and the two Overpass mirrors were answering with HTML error pages. One lookup hung with no timeout and held the whole call.
- **Fixes.**
  - Every outside lookup gives up after 15 s.
  - A service that refused once (403) is skipped for the rest of the call.
  - The call stops after 90 s and reports what is left as `pending`.
  - Overpass is tried on three servers, and an answer counts only when it is JSON.
  - The connector's `geocode_address` says which servers were busy or refused.
- **What it means.** Without a `GEOAPIFY_KEY` there is no dependable free geocoder for the server today. The Places page still names places from the browser (V2.7), where Nominatim accepts the owner's own requests. The merge, transit and home rules work without any geocoder.

# V2.9.2: page edits from the review (6 Dec 2026)

## V2.9.2 — Places: every busy place has a name

- **Named from the owner's browser.** The server's free geocoders were still refused or busy, so I named the 30 unknown clusters with 3 or more visits (the largest had 8–9) through the app's own browser route: OpenStreetMap from the owner's signed-in browser, one request a second, into the same name cache. All 30 got a name and none are left, so no scheduled job is needed.
- **The Places page does the same from now on.** It used to fall back to browser naming only when the server said "blocked". Now it also does when the server named only some of the spots (its Overpass fallbacks often answer busy, which is not "blocked").

## V2.9.2 add-on — No coordinates in lookup URLs

- **Why.** The rule is "no coordinates in logs or URLs". Browser-side naming broke it: it sent a spot's coordinates to OpenStreetMap's Nominatim in the request URL (the Places page fallback, trip naming on the Life map, and the Day page's stays). The same was true on the server for Nominatim and Photon reverse lookups.
- **Change.**
  - The automatic browser fallback is off. The Places, Life map and Day pages now pass unnamed spots to the planner's own `place-names` function, in the POST body.
  - `place-names` and the connector's place naming use only Overpass by POST (three servers, coordinates in the body).
  - Geoapify is still allowed when `GEOAPIFY_KEY` is set. It is the owner's explicit choice, and its lookup does carry coordinates in its URL.
  - Unknown places otherwise wait for the next server run or a voice correction.
- **Kept.** The 30 names already found from the browser on 6 Dec stay in the name cache.
- **Superseded.** The "Places page does the same from now on" line in the V2.9.2 Places section above no longer applies.
- **Still sent as a URL.** Forward address search (`geocode_address`, the address boxes) sends an address someone typed, not the owner's coordinates. It is unchanged.

## V2.9.2 — People and Spirit

**Distance from You follows closeness on one scale (people/core.js `radiusFor`).** Inside a band the radius is a straight
line from the closeness number: the band's highest closeness sits on its inner edge, its lowest on its outer edge
(Inner 85–100, Close 65–84, Good 40–64, Wider 15–39, Outer 0–14). It no longer depends on how many people share the
group's slice or which row they fall in, so equal closeness = equal distance in every group, and a partner at 95 alone in
her group sits inside two people at 90. The slot along the arc still spreads a sector's people; a dot moves in or out
(a nudge of about one dot, at most four steps, never outside its band) only when it would overlap one already placed.
A closeness outside its band (a pin) goes to the nearest edge; no closeness = the band's middle. Checked with made-up
people in `_Memory/tests/v292_radius.js`. *Other options:* keep rows but sort all groups together (rows still move people).

**The person card keeps opening on the right; "Open as full page" gives the person their own address, `#people/<id>`.**
The full page is the same panel, wide, without the map, filters and signals. "← Back to the map" (and the browser's
back button) returns to the map with the card still open. A link to someone else on a full page opens their page.
index.html sends `#people/...` to the People page at boot and clears it when another page opens.

**Mentions are computed when read, not backfilled into the database.** One function, `PPPeopleScore.mentions` in
`_shared/people.js`, builds the list for the person card, the full page and `get_person_context` (`mentions`,
`mentionsTotal`): their moments (kind moment, matched; day-summary ones link to that Day page), every day-summary card
that names them on a day without a stored moment, and notes that link or name them. Names in a card: its people list
(full name, alias, bracket nickname, or a first name only one active person has) and its title and text (full name or
alias in any case, or a capitalised first name/nickname only one person has; word boundaries, so "Rinaldo" is not
"Rina"); an ambiguous name is never guessed. Such a card shows its title (or the line given for the person), never its
full text. A stored moment for that person on that day always wins, so nothing shows twice. Journal entries (note type
reflection, or no type) are never in Mentions. *Why not a migration:* SQL cannot repeat the name rules exactly (aliases,
unique first names, nicknames, capitals), new rows would silently change tone, strain marks and closeness suggestions,
and every unclear name would add to "Who's this?". Read-time needs nothing run on the live database, is idempotent by
construction, follows edits and archived cards, and covers every past and future summary. The lead runs nothing.
*Cost:* the People page reads `day_summaries` (id, date, cards) once and builds the list only for the open person.
`recentMoments` and `recentMentions` in `get_person_context` stay as they were; `save_day_summary` and
`log_person_moment` are unchanged.

**Spirit is one screen.** Left: the Mood card and the Life force card, kept but about a fifth smaller (smaller graph,
battery and type). Right: five area cards instead of the tab strip, each opening its own page with "← Spirit"
(Escape also goes back): Mood year (this month's average as a word, and a small line of the last twelve months, gaps
where nothing was logged), Days (days this month with a summary, and the latest), Experiences (how many this year, the
latest and how long ago), What lifts you (the top one or two by name, no numbers, "a pattern, not a cause"), Music (this
week's top artist since Monday and hours listened, from `music_plays`). Spirit now opens on this screen; the stored view
is used once (the planner's `#spirit/music` address still opens Music). On desktop the page is the viewport's height
(index.html lets the Spirit section fill the content area above 820 px); on a phone it stacks Mood, Life force, then the
cards, and scrolls. No scores near grief and no "recovery" or "improving" wording on the cards.

**Experiences with an end date are stretches on Spirit.** On the Life force line and on a new year strip at the top of
the Experiences page, an experience with `end_date` (experiences.end_date, migration 20261211010100) is a bar in the
experience colour from start to end (at least 6 units wide, so a short one stays visible) with its dot at the start;
one without stays a dot. The dot's size follows how big it was (small, medium, big) instead of its type. Hover or focus
shows the title, kind, dates and who was there (the linked people). No shared helper existed in `_shared/time.js` or
`_shared/spirit.js`, so the drawing stays in spirit/spirit.js (`expMark`).

**Versions:** PEOPLE_VER 20, SPIRIT_VER 7. Connector version not bumped.

## V2.9.2 — Home

**One source for pillar scores.** Each pillar's number comes from its stat function and nowhere else: on the page
`window.PPStats.get_<pillar>_stat` (index.html), in the connector `PILLAR_STATS` (planner-mcp), both built from the same
shared code in `supabase/functions/_shared/pillars.js` (plus PPHealthScore, PPFin, PPTime, PPPeopleScore, PPSpirit,
PPPlan, PPWork). Home's week rows, the Character view, the pillar pages and `get_character` all read these, so they agree.
Gaps closed on the way: the page's Health stat was still readiness while `get_character` gave the Health score; it now
gives the Health score too, with readiness alongside (`PPPillars.HEALTH_READS` + `healthScoreFrom` + `healthStatFull`: the
same reads and inputs on both sides). The connector had no Work stat (`get_character` said "coming"); it now has one,
counted with the page's rule (`PPPillars.workOpen` on `PPWork.map`). The page's Spirit stat now reads the Spirit highs and
lows as the connector does.

**Week rows: the pillar's own number first.** "How is the week going" shows each pillar's stat as the main number with
its label (for example "77 · good · health score"), and the week against the usual week as a small second line with its
bar ("2 workouts this week, usual 3"). The week sentences now say "this week" (Time: "the whole week … free", so it does
not read against the "free hours left this week" stat). Admin's second line starts with its overdue count. Money's main
number is blurred while amounts are hidden (one tap shows it) and is never spoken. `PPHomeBrief.week({ stats })` adds
`stat`, `main`, `main_label`, `main_line`, `second` and `say_line` to each row; `line` stays the week sentence for older
callers. A stat that fails or takes more than 12 s is left out and the row keeps its week line.

**Overdue: one rule.** It was 6 on Home and in the Admin week but 5 in the Admin stat because the stat kept only tasks
with pillar Admin, and one overdue task had no pillar. Admin is where the week is planned for every pillar, so the rule is
now one: an open task, not repeating, not someday, dated before today, whatever its pillar (`PPPillars.isOverdue`).
`PPPlan.stat` counts every overdue task, and `PPPlan.week().overdue` no longer counts missed repeats (Home never did).
Home, the Admin week, the Admin stat and `get_week` give the same number.

**Since yesterday** goes by the date a thing happened (an experience's date, a milestone's date, the first play), not the
date its record was saved, and only what happened yesterday or today counts (`sinceYesterday(cands, today)`). A bulk import
no longer shows as "a new experience … (and 19 more)". Planned experiences are left out.

**Waiting on you** names each failing mail account (its label, else its address) with a "Fix in Communication" link.
Waiting items may be `{ text, go, label }`; `waiting.line` stays.

**Colours.** Rows and timeline items take the pillar key's colour first (`--area-admin`, `--area-spirit`,
`--area-money` from shared/areas.js), the stored colour token only as a fallback. No colour is written in Home.

**Look.** On desktop the three cards fill the width (up to 1680 px) and the height of the screen, in the raised card look
(`--surface-1`, `--sheen`, `--elev-2`). The body window is wider and taller in a soft well. An empty day keeps the day axis
(morning to evening) and the now line, with the calm line on the axis. The 3D body keeps its slow sway; the recovery
colours still come from `PPBody3D.recoveryPaint` when Health provides it (not in the tree at the time of writing).

**Versions:** HOME_VER 17. Connector version not bumped. Tests: `_Memory/tests/mcptest/v292_home.mjs`
(`mk_v292_home.cjs`, made-up data); `_Memory/home_test.html` has made-up stats and a named mail account.

## V2.9.2 — Colours and the Life timeline

**The bug.** The `chapter` tool already took `colour` (a hex only) and wrote `life_chapters.colour`, but nothing read it:
`chapterOut` did not return it, the Time page did not pass it to the Life map, and the map drew every chapter in its
pillar colour. So the call said "changed" and nothing showed. Now the colour is read from names or hex, saved as
`#RRGGBB`, drawn (own colour first, then the line's override, then the pillar), echoed (`colour`, `colour_name`,
`colour_shown`, `subtype`) and returned by `get_timeline`. An unknown word is refused with a hint; `null` or "default"
clears it.

**One colour helper, `_shared/colour.js` (`PPColour`).** `parse`, `shades`, `readableText`, `tint`, `adjust`, plus
`subtype`, `SUBTYPE`, `describe`. The Work and Admin round wrote the first version at the same moment; this round
extended it instead of replacing it (the planner's own names: "light orange" is the school orange #F2B05E, "soft
purple" the university purple #8B6FD6, "golden yellow" and "admin yellow"; more base names). `PPTime.laneColour` now
reads names through it, so lines and chapters understand the same words. Loaded once for every page in index.html.

**What can be coloured, and where it is stored.** Chapters (`life_chapters.colour`, older column) and milestones
(`milestones.colour`, new); lines and sub-lines (`planner_settings.life_lane_colours`, now also keyed by sub-line:
places.trips, people.friends, work.personal …); row tints (`planner_settings.life_row_tints`, new, `{ input, hex }`).
Goals and projects belong to the Work and Admin round. *Other options:* one table of colour overrides for everything
(a second place to look for a chapter's colour); colours only by line (the brief names single chapters).

**Groups.** `chapter` edit takes `chapters` (titles), `match_subtype`, `match_kind`, `match_title`; `milestone` edit
takes `milestones`, `match_title`, `match_kind`, `match_line`. A group edit changes only colour, sub-type, importance or
line, never titles or dates, and lists every chapter it changed. Voice: a new tool `colour` (what chapter, milestone,
line, row or project; name, names, title_has, all_of_subtype, subtype, colour, side). The voice `milestone` takes
`colour`. Main: lines and row tints through `settings` set planner (`lane_colours`, `row_tints`, `reset_row_tints`).

**Education sub-types.** `life_chapters.subtype`: school, university, course (a check). Kindergarten is said as school
(the brief gives both the same colour; a fourth value would add nothing). Without its own colour a chapter shows its
sub-type's colour: school light orange #F2B05E, university purple #8B6FD6, course teal #3A9E95 (the brief named no
course colour; teal is apart from every pillar). Live data is not changed here; the owner's study chapters get their
sub-types and colours by tool calls after deploy.

**Admin and Money, two yellows.** `shared/areas.js` has keys `money` (deeper golden: #B08300 light, #E9B52C dark) and
`admin` (lighter, softer: #C7AE3A light, #F0DD8A dark); `task` keeps the money colour for old pages; Maintenance and
Home now read as admin (Admin was purple in areas.css by a hand edit; areas.css is generated again). The pillar colours
are in `PPAreas.PILLAR` and as `--pillar-<key>` variables; the Time page's `--p-money` and `--p-admin` use them.
Text keeps the darker `-text` shades (4.5 : 1). Pages with their own `--p-admin` (Admin, Home) follow in their rounds.

**Year-only dates.** A year-only date sits on 1 July everywhere on the Life map (`PPTime.anchor`), chapters and
milestones alike; before, a year-only milestone sat on 1 January while the owner's year-only chapter borders were
stored on 1 July, so the 2000 move showed half a year early. A year- or month-only milestone on a row where one chapter
ends and the next begins in that year (or month) snaps onto that border; a move or a milestone linked to a chapter
also snaps to a chapter start in that year (`PPTime.snapMilestones`). Labels and tooltips say the year ("2000").
`get_timeline` returns `drawn_at` and `snapped`. *Other option:* 1 January for both (would move every year-only
chapter border on the map and make all chapters start at the same visual point as a new year).

**Row tints.** Behind each row (its main line and open sub-lines, gutter included) a band in the row's colour at 6 %
(light) and 8 % (dark): Places neutral grey, Study and work orange, People blue, Health green, Spirit purple (the
experience purple, since Spirit's own colour is white or grey), Money golden yellow. From `PPAreas.ROW_TINT`; an owner
tint by voice wins.

**People row.** Three sub-lines, always shown even when empty (the label goes faint): Family, Friends, Relationships.
The keys stay, so no data remap: people.main is now drawn as the Relationships sub-line (it was the row's main line),
people.friends Friends (now every person with relationship Friend, not only bands 1–2, since the line is "Friends"),
people.family Family. The row's own line keeps the general contacts and events. A partner's contacts go on
Relationships. The voice words friend, family and relationship map to these keys (both connectors).

**Study and work › Projects** is split into Work projects (work.projects) and Personal projects (work.personal, a new
key on both connectors' line lists), by the project's pillar: Work, or none, is Work; any other pillar is Personal.
"That's a personal project" by voice moves a project off the Work pillar: to Admin, unless it already had another
pillar. *Why the pillar and not a new field:* the brief says the pillar decides; a second switch could disagree with it.

**Admin tasks.** At week zoom (when day cells show) dated Admin tasks are small yellow squares in their day's cell,
done ones faded; tooltip and click open the day. `get_timeline` at zoom week returns `admin_tasks` (id, title, date,
done). Events and deadlines stay as they were.

**Migration** `20261224023100_v292_colours.sql` (after the round's backup): adds `life_chapters.subtype` (check),
a `#rrggbb` check on `life_chapters.colour` (not valid, so older values are not checked), `milestones.colour` (check),
`planner_settings.life_row_tints`. No data change. A missing column gives an error that names the migration.

**Versions and tests.** TIME_VER 28, areas.css ?v=6, areas.js ?v=4; connector version not bumped. Tests:
`_Memory/tests/mcptest/v292_time.mjs` (`mk_v292_time.cjs`, made-up data: colour save, echo and `get_timeline`, groups,
sub-type defaults, line words, the project split, the year-only anchor, admin tasks, the voice `colour` tool), and the
page on `_Memory/time292_test.html` (`mk_time292.js`), checked at desktop and 390 px, light and dark.

### V2.9.2 add-on — Metric lines that stopped early

**Cause.** Two things, both in the Time page's own code (not in a helper the Health page shares). (1) The Time page
read `health_daily` from 2015 onwards, oldest first, in one request. The server returns at most 1,000 rows per
request, so the history was cut about 1,000 days after its start, which fell in late November. The same single-read
cap applied to transactions (`limit(20000)` does not lift the server's cap), day moods, check-ins, day summaries,
person moments and activities. All of them are now read in pages of 1,000 (`ppAllRows`, ordered, so the pages are
stable). (2) The sleep and stress band was a weekly mean placed on each week's Monday, so even with all the data it
ended on the last Monday, not the last day.

**Fix at the source: `PPTime.metricLine(points, { maxGap, window })`** (`_shared/time.js`) builds every metric line
on the Life map. It averages the days that exist within a 7-day window (it never needs complete days or weeks) and has
one point per data day, so the line ends on the last data day. A gap of 1 or 2 missing days is bridged: the line goes
on, and that stretch is drawn dashed. A gap of 3 or more days breaks the line into a new segment. Net worth uses
`maxGap: Infinity` and no smoothing, because its balance dates are sparse snapshots and breaking them would scatter
the line. The Spirit curve already runs day by day in `PPSpirit.curve` (gaps skipped in its 7-day mean) and is
unchanged. Unit tests (made up) in `v292_time.mjs`: 1- and 2-day gaps are bridged, a 3-day gap breaks, the line
reaches the last day, and the smoothing uses only the days present.

### V2.9.2 add-on — Experiences that last

`experiences.end_date` already exists (since `20261211010100_spirit_data.sql`), so no migration was needed. An
experience with an end date after its start is drawn as a stretch on Spirit › Experiences, the same way trips and
milestone stretches are: a bar in the experience purple at least 6 px wide, with the dot at its start still sized by
how big it was. Hovering shows the dates and who was there (from `experiences.people`). The Time page now reads
`size` and `people` too; before, `size` was not loaded, so every dot was medium. Without an end date an experience
stays a dot. The shared geometry is `PPTime.stretchOf(start, end)` → `{ start, end, endExclusive, days }` or null.
`get_timeline` returns `experiences` (id, title, type, size, date, end_date, stretch, days, people). Test (made up):
a 3-week trip, a 3-day festival and a concert without an end date.

## V2.9.2 — Health

- **No skin layer any more.** The old "outer" layer is archived (tools/anatomy/archive/outer_layer.js keeps its region list, its part lines and its 2D shapes). The muscle layer is the body's surface. Layers are now muscle, skeleton, organ.
- **Surface regions on the muscle layer** (shared/body_regions.js R.SURFACE, 29 new): head, face, upper back (one each); upper arm, elbow, hand, hip, groin, front/inner/outer/back of the thigh, knee, shin, ankle, foot (left and right). Chest, belly (abs), back, neck, buttocks (glutes), shoulders, forearms and calves were already muscle regions. Each surface region has a 3D anchor part in shared/region_parts.js.
- **Skin notes sit on the outside.** R.FACING gives every surface region and muscle group a facing (front, back, inner, outer, up). A muscle-layer note's marker is cast outward from the part's centre in that direction and placed where the ray leaves the body (first hit followed by more than 2.5 cm of air). So a note on the right adductors shows on the inner thigh surface, not inside the leg. Falls back to the old centre-of-part position if no ray hits.
- **Connector words.** findRegion reads plain words ("upper inner right thigh", "cut on the left forearm", "rash on the belly"): skin words (cut, rash, abscess, spot, bruise, scar...) and soft-tissue words pick the muscle layer and a surface region first; thigh words choose front/inner/outer/back; the side comes from left/right. If a surface region is not yet in the database (migration not run), it saves the anchor part instead so nothing fails. body_note no longer offers the outer layer.
- **Migration 20261224023050_v292_body_surface** (not run; run after 20261224022900 backup). Copies body_notes, body_regions, body_region_parts into backup_20261224 first, adds the 29 regions and their parts, moves every outer-layer note to the nearest muscle surface region (by an old-region map plus inner/outer/back words for the thigh; side from the old region, then the stored point, then the word "left"), sets the anchor part and clears the old point, then retires the outer regions. Rollback restores from the backup.
- **No bare dashes on stat cards.** With no 30-day average the card shows the last reading in words ("last <value> · <date>"); with nothing at all it says "No data" and "no reading this week" / "no reading in 30 days". Body Battery uses the day's high, then the curve peak, then the current value, so its average is no longer empty. Active minutes average from one day of data upward (weekly figure = daily mean × 7).
- **One screen on desktop.** At 1100 px wide and 640 px tall or more the body page is held to the window height: compact stat cards in a 2×2 group, notes take the free height, actions list scrolls inside its frame, section sub-headings hidden, chart view opens as an overlay over the body. Checked with sample data at 1440×900 and 1920×1080 (page height equals window height). Phones still scroll.
- **Test notices stay in Settings.** A forced test failure from health-ingest sets meta.test and meta.last_test and does not add to the fail streak or fail days. If a real failure is open, a test does not replace it. The page banner skips test failures (flag or the "(This was a test.)" ending, which also hides the old stored test row). A good run clears the flag. Home's sync line needs no change because tests no longer reach fail days.
- **Recovery paint for Home.** PPBody3D.recoveryPaint(viewer, { sb, today, theme }) reads the last 7 days of workouts and sets, works out recovery per muscle with PPHealthScore.recovery and paints worked today / recovering / fresh. Returns false and leaves the body neutral when there is no data or anything fails.
- **Chart gaps.** H.linePaths in health/charts.js splits a series into a solid path and dashed bridges: gaps of up to 2 missing days are bridged with a dashed segment, longer gaps break the line. Used by the spark and trend charts. The other Health line drawers already joined across gaps, and the data ranges already reach today. The cause was inside health/*, not a shared helper.
- **Reads past 1,000 rows are paged.** The server returns at most 1,000 rows per read, so an oldest-first read over a long window lost its newest rows. H.allRows(make) in health/model.js reads page after page with .range(); used for workouts (365 days) and blood pressure (365 days) in the main load, measurements and resting heart rate (730 days) on the body page, weight (400 days) in the stat strip and weight/waist on the sub-page. Reads with short windows (90-day daily rows, activities, 120-day body metrics, 30-day check-ins and Daily log, 62-day meals) stay single reads; set reads go in chunks of 20 workouts. The chart gap rule stays in health/charts.js (H.linePaths, same 2-day rule as PPTime.metricLine) so the Health page does not load the Timeline helper.
- HEALTH_VER 34. Tests: _Memory/tests/mcptest/v292_health.mjs (made-up data), v28fn.mjs and body6.mjs updated for the new rules.

## V2.9.2 — Work and Admin

- **One tree, built once.** `shared/tree.js` (PPTree) + `shared/tree.css` draw Work, Admin › Projects and Admin › Everything. Flow mode puts goals in columns; canvas mode shows pillars side by side and lets you drag, zoom with the wheel or a pinch, and use "Fit to screen" and "Back to pillars". Each tree remembers what is open (`pp_tree_work`, `pp_tree_admin`, `pp_tree_all`; the canvas also keeps its view). Classes start with `ptr-` because the host pages already use names like `.late` and `.sub`.
- **Card sizes.**
  - Goals are big cards showing progress, projects open/done, tasks due this week, the next deadline and the last activity. Google goals show only status and dates.
  - Projects are medium cards showing status, open tasks and next due.
  - Tasks are text lines with a tick box and a due date. Tapping a project drops its tasks down: open first, then done, then a "+ task" line. Tapping again folds them.
- **Colours.** `_shared/colour.js` (PPColour: parse, shades, readableText, tint, adjust) drives every colour.
  - Each pillar has a base colour, the same one shared/areas.js uses: Work orange, Admin #C7AE3A.
  - Goals in a pillar get spread shades of that base, in stable created_at order, so the page and the connector compute the same colour.
  - A goal's projects get shades close to the goal's colour.
  - A stored colour always wins.
  - Text on a card is white or near-black, whichever passes WCAG contrast.
  - The Work timeline keeps its look, but its bars now use the same colours.
- **Colour by voice.** A colour can be a name, a hex (kept exactly as typed), a relative word ("darker", "lighter", "a bit paler", "much deeper"; each moves the current colour one step), or "automatic" (clears it). Unknown words are refused, with a reply that says so.
- **Pillar rule (which pillar a project shows on).**
  - Order: the project's own pillar, then its first old area, then its goal's pillar, then Admin.
  - Old areas map to pillars as follows: Maintenance/Home/Admin → admin, Career → work, Finance → money, Relationships → people, Sol/Growth/Self → spirit, Health → health, Learning/Skills → skills.
  - A goal's pillar is its own, then its area, then work if it has a side, then Admin.
  - If a project's second pillars include admin, it also shows on Admin, marked "also".
  - Projects that end up with no pillar land on Admin; the Projects view and get_week (`projects_without_pillar`) list them.
- **Admin, three views** (Week | Projects | Everything; the choice is kept in `pp_admin_view`).
  - **Week:**
    - The five counters stay. The Admin counter is now done against planned this week, and planned includes carried-over Admin tasks.
    - A red "Carried over" strip sits above the board.
    - An "Unscheduled" panel takes about 30 % of the width. It lists every open Admin task without a date, grouped by project ("no project" last), with no cap. Someday tasks are listed too, marked "someday".
    - Every task has one-tap Today / Tomorrow / Pick a day / Someday buttons and can be dragged onto a day.
    - The Home agent's overdue rule in `_shared/planner.js` is kept: missed repeats are not overdue, and stat counts overdue tasks in every pillar.
  - **Projects:** the Work tree in Admin yellows, sorted by priority, then due date. Overdue items and P0 are marked. Loose tasks sit under their goal.
  - **Everything:** every pillar → goal → project → task on a canvas. It starts with pillars only.
- **Google work** shows titles, dates and status only.
- **Kept but unused:** the old Work mind map (`work/map.js`, `mountOldMap`) and the old Admin `projects()` list, so either can come back without a rewrite.
- **Connector** (version not bumped):
  - `project` (create/edit) and `create_project`/`edit_project` take `colour`. Replies echo `colour`, `colour_said`, `pillar` and `second_pillars`.
  - `create_goal` and `edit_goal` resolve `colour` the same way; `edit_goal` echoes `colour`, `colour_said` and `colour_note`.
  - `get_project` adds `colour`, `colour_stored` and `pillar_shown`.
  - `get_week` adds `carried_over`, `unscheduled` and `projects_without_pillar`.
  - The voice `work` tool takes `item`, `colour`, `pillar` and `also`, and asks which one when two names match closely.
- **Migration** `20261224023200_v292_work_admin.sql` (idempotent, with a rollback): adds `projects.colour text` with a `#RRGGBB` check. It changes no data, and goals already had `colour`. Colour writes on projects fail until it is applied.
- **Tests:**
  - `_Memory/tests/mcptest/mk_v292_work.cjs` builds `v292_work.mjs`.
  - v292_work, v28, v291_home and planner7 pass.
  - work7 still fails on old tool counts (133/29) and a date-dependent voice sentence; those checks predate this round.

## V2.9.2 — Putting it together and going live
- **Migrations, in order:** 022900 (backup), 023050 (body surface), 023100 (colours), 023200 (projects.colour), all in the SQL editor. Each was checked first against the live constraints (the test database has none). For 023050 the editor's "potential issues" dialog was answered with "Run without RLS": the script turns on RLS for its backup tables itself, and its other table is temporary.
- **Down files keep data.** The colours and Work rollbacks drop new columns. They now copy whatever was set since go-live into `backup_20261224` first (archive, never delete).
- **index.html line endings.** Git treats index.html as non-text, so it never converts line endings. An edit had saved it with CRLF, which would have made a 46,000-line diff. It was converted back to LF, so the commit shows only the real change.
- **The V2.3 place test** mocked only Nominatim. Its mock now also answers the Overpass POST that the connector uses since the no-coordinates add-on, and it counts those lookups.
- **Connector 2.15.0, service worker build `2026-12-06-v2.9.2`.** HEALTH_VER 34; the other page versions as each section notes.

## V2.9.3 — Score UI on every pillar page
- **One component for all seven pages.** `shared/scorebar.js` (global `PPScoreBar`) and `shared/scorebar.css`. index.html loads the script in the head (`?v=1`) and hands it the page's Supabase client once (`PPScoreBar.useClient(sb)`).
- **How a page uses it.** It puts `<pp-scorebar pillar="…">` in its HTML.
  - The custom element works inside shadow roots and adds `scorebar.css` (same `?v=`) to whichever root it lands in, so no page has to list the stylesheet.
  - It loads `PPScores` (`supabase/functions/_shared/scores.js`) if it is not there yet, keeps all seven Scores for a minute, and repaints from that cache at once when a page re-renders (a stale copy first, then the fresh one).
  - Until the engine answers, the element keeps its children. Health puts its old score column inside as the fallback; the other pages leave it empty, and an empty bar is hidden.
  - `PPScoreBar.mount(el, score, opts)` is the plain renderer underneath, for anything that already has a Score.
- **Layout.** The bar uses the Health score look: a big number with its word, the parts as cards beside it (bar) or under it (column), and a frame label "<Pillar> score".
  - Phones: the number sits above the parts, which go two to a row. No sideways scroll at 390 px.
  - Health keeps its place on the right of the stat rows (`layout="column"`), so the one-screen desktop layout still fits.
  - Every other page has the bar right under its header: Money (main page only), Time and Place (outside `#head`, so the header refresh keeps it), People (under the header, clear of the right rail), Spirit (above the Mood and Life force cards, which are unchanged) and Admin (all three views).
  - On Work the bar leads the page, above the existing strip (hours, deadlines, money). The strip stays.
- **Part cards: one shared style.** A part card fills on hover with the Money cards' recipe (filled surface + `--lit`, the lit edge, `--elev-3`, a glow, lifted 1 px), always in green (Health green; deeper green in dark mode). Money is included, so its score cards turn green, not yellow; Money's own door cards are unchanged.
- **Override.**
  - Tap the big number to set a score from 0 to 100: until I change it, for this week (the coming Sunday) or until a date. The bar then shows a "set by you" pill, the date, and "Back to calculated (n)".
  - Tap a part's % to set its weight. The engine rescales the others, and its sentence is shown under the bar. Weights set by hand get a pencil mark and a "weights set by you · Reset weights" line.
  - After each change the bar fetches the scores fresh, repaints every bar on screen, and sends a `pp-score-change` window event.
- **How this is worked out.** A closed disclosure under the bar. It lists each part with its weight, today's value and its plain-words detail, then the engine's explain lines, "This week:" with `explain.moved`, and a one-line hint on how to override.
- **Grief.** With `grief: true` the bar shows no number, no part values, no explanation and no override. It shows only the pillar's name (not the word "score"), the calm words "Go gently" and the part names. Home's week rows and the Character tiles show no number and no "set by you" mark in grief.
- **Money hides amounts.** When Money hides amounts, the bar gets `hide-amounts` and blurs anything that looks like an amount in part details and explain lines. The score itself is not an amount, so it is not blurred, on Money or on Home.
- **Health order.** Rest, Training, Food, Medical: the engine's part order, and the old fallback column now in the same order. A Health part card still opens its page (`part-attr="data-tab"`). Clicks on the % chip or inside the forms stop at the bar.
- **Home.** Minimal edits, since Home's layout is being reworked at the same time.
  - A week row or Character tile that carries a Score object (`score: {…}`) shows `Score.score` as the main number.
  - A row or stat with a flat `set_by_you` (the engine's `asStat`) gets a small "set by you" mark.
- **Pages that size to the screen.** The bar sends a bubbling `ppscorebar-paint` event after it paints. Money listens for it and measures again.
- **Versions:** HEALTH_VER 35, PEOPLE_VER 21, FINANCE_VER 19, TIME_VER 29, HOME_VER 18, SPIRIT_VER 8, PLAN_VER 5, WORK_VER 18.
- **Tests (made-up data, gitignored):**
  - `_Memory/tests/scorebar_U.html`: all seven bars on a mock engine, light and dark. Add `?hide` to hide amounts and `#grief` for the grief view.
  - `_Memory/tests/scorebar_U_health.html`: the column inside Health's real stylesheets.

## V2.9.3 — Home (one screen, any day, the day in two lanes)
- **One screen on desktop.** At 1100 px wide and 620 px tall and up, Home is exactly one screen high (like Spirit: `#characterSection` goes edge to edge from 821 px, `home/home.css` sets the page to `100dvh` with a flex column). The body window and the week sit on the left, the day timeline fills the right and scrolls inside its card. If a window is too small for that, the inner page scrolls instead of being cut off. On a phone the page scrolls as before, never sideways (checked at 390 px).
- **Day switcher.** ‹ › next to the day name (Today, Yesterday, Tomorrow, otherwise the weekday) and the date. The ← / → keys step a day only while Home is on screen, never while typing in a field and never with a modifier key. A quick sideways swipe on a phone does the same, except on the body window. [ Today ] jumps back. Every block follows the day: the timeline, the body window's lines (that day's sleep, mood, Body Battery and Spirit word; a past day shows its Body Battery high, a future day shows "not yet"), the body's recovery colours (`PPBody3D.recoveryPaint(…, { at })` paints how they were at the end of a past day), and "How is the week going" for that day's week. The pillar scores are "now", so they show only on this week's rows; other weeks show the week measure. The "now" line, overdue, "Waiting on you" and the main thing show only on today. "Since yesterday" and the 21:00 nudge show only on today.
- **The day goes in the address:** `#home/YYYY-MM-DD`, so a reload or a link keeps it. Today has no date in the address. Leaving Home clears it, and returning to Home puts it back.
- **A past day is read-only.** Home offers no way to change it except its ticks (a repeat is ticked for that date). Tapping an item still opens it, as the owner's add-on asks.
- **The day in two lanes (owner's add-on).** One time axis: hour lines, half-hour ticks, 56 px an hour (`PPHomeBrief.LANE_PX`), so a 15-minute item still reads. **Planned** (Things): events and appointments with their length, place and people; dated tasks and deadlines as points with a tick, their project and pillar colour; tasks without a time and all-day items in a short list above the lane; the work hours as a band; planned workouts (kind `workout`) as bars; free gaps of an hour or more labelled "1 h 30 free" (today only after now; future days from 08:00; never on past days). **Gathered** (data): conversation cards at the time Claude saved (`time`, `time_end` from Agent E's `PPDay.build` cards, coloured by `colour`). A card without a time goes in a small "Talked about, no time saved" list and is never placed at a made-up time. Also gathered: notes (a journal entry shows only as "journal entry"), check-ins, Hevy workouts done, sleep (bedtime the evening before to waking, the score as a small mark), place stays with arrive and leave times (`PPPlaces.day` on the Day page's location rows), and music plays grouped into sessions (plays within 20 minutes of each other). On a phone the two lanes are tabs. The timeline opens at "now" on today and at the first thing of the day on another day (waking counts; a stay or sleep reaching in from midnight does not). Once the owner scrolls it, redraws keep the time at the top.
- **The assembly is shared and pure:** `PPHomeBrief.dayLanes(o)` in `supabase/functions/_shared/home.js`, tested with made-up data in `_Memory/tests/v293_home_lanes.cjs` (32 checks). `needsMe` and `howAmI` take optional `mode` / `when` / `happened`. A call without them (the connector's) answers exactly as before. On the page, `homeHappened(date)` reads the day the Day page's way (`dayLoadCore`, `PPDay.build`, `PPPlaces.day`) plus that Berlin day's music plays. It is cached for a minute for today and five minutes for a past day. Day page files (`day/*`) are not edited.
- **Not in the gathered lane yet:** emails and messages that came in (there is no cheap per-day read for them on the page yet), and a planned workout from the Hevy plan (only Things items of kind `workout` show).

## V2.9.3 — Health: days since the last workout
- The "Days since workout" card showed the 30-day average of the daily gap ("1.5 days"). It now shows the same whole number as the connector's `training.inputs.days_since_last`, written as "Today", "1 day" (small line: "last workout yesterday") or "4 days" (small line: "last workout 2 Dec"). The chart behind the card still shows the gap day by day.
- `PPHealthScore` (`supabase/functions/_shared/healthscore.js`) now counts in Berlin days throughout. A plain date stays as it is. An instant (a Date, or an ISO time with a zone such as a workout's `started_at`) becomes its Europe/Berlin date, never its UTC date. When `today` is missing, it is Berlin's today. New helpers: `berlinDay`, `day`, `daysSince(sessions, today)` → `{ days, last }`, and `sinceText(n)` → "today" / "yesterday" / "N days". The Health page's score uses Berlin's today too. Tested in `_Memory/tests/v293_since.test.cjs` (28 checks: midnight in winter and summer, the clock change, and the page card).

## V2.9.3 — Day page and day-summary cards

- **One full page, in the shared look.** The Day page keeps its own address (`#day/2026-12-02`, `#day/today`, `#day/trends`) and now uses the planner's shared tokens: the host loads `shared/ui/tokens.css` into the shadow root and the page's top element has class `ppui`, so the ground, raised cards (`--elev-*`, `--sheen`), frames, focus ring and the PP fonts match Home, Health and People in light and dark. The warm-paper serif look of V2.2 is gone. Full width (up to 2000 px), no panel or pop-up.
- **A board of cards.** Left: the timeline, then six small cards (Health: sleep, Body Battery, stress, readiness, resting HR, steps, training, meals; Mood and check-ins; People met or talked to; Money with Hide €; Music: every play of the day as a plain list from `music_plays`, no mood; Tasks and events with pillar dots). Right: the Day summary and the map. The small cards keep to 270 px (their content scrolls inside) and the summary list to the window height minus 520 px, so the whole board fits a 1440×900 screen as far as it can; at 1020 px and below it is one column (timeline, summary, cards, map), on phones the cards grow to their content. The six per-pillar cards and the stats strip of V2.2 are replaced by these cards; nothing they showed was dropped (project updates are in Tasks and events, experiences, journal suggestion and notes count in Mood).
- **Back and the day switcher.** The back button is always there. Without a back from the opener it returns to the page the day was opened from ("Back to People", "Back to the Command Center"); a day reached by its address goes back to Home. Time's openers keep their own back (Year grid, Life map, Week, Places). ‹ › buttons, the date field, "Today", plain ←/→ keys while the Day page is on screen (not while typing, inside the timeline or map, in an open ⋯ menu or with a modifier), and a clear sideways swipe on phones (70 px, mostly horizontal, under 0.7 s; not on the timeline or the map). Every opener goes through `openDay()`, which sets the route.
- **Readiness** comes from `health_daily.training_readiness` (Garmin's value as stored); the fallback read asks for the column too.
- **Summary cards in pillar colours.** Each card has a coloured left edge, a faint tint and its heading in the pillar's text shade (`--area-*-text`), so body text stays the page ink and readable in both modes. Health green, Money golden yellow, Work orange, People blue, Admin light yellow, Spirit the experience purple (#7A4CC2 / #B79AF2, as on the Life timeline, since Spirit's own token is white/grey), Time and Place the Time amber (`--pillar-time`). A guessed pillar says "guessed" next to the pillar name.
- **Time on cards.** `save_day_summary` cards take `time` ("14:30" or "18:45-19:20") and `time_end`; `PPDay.cardTimes` reads both forms (also an en dash or "to") and anything else is stored as no time: never made up. Cards are sorted by time (untimed ones after, in saved order) and sit at that time in a new "Day summary" lane of the timeline (a dot, or a bar for a span), in their pillar colour; clicking one scrolls to it in the summary. In get_day a card's `time` is now when it happened (null when not saved); the save time moved to `saved_at`.
- **Pillar on cards.** `pillar` may now be `time` (Time and Place). Without one, `PPDay.guessPillar` guesses from kind and words at read time: personal cards Spirit (People when only people words appear); practical cards the first of Work, Health, Money, People, Admin, Time, Spirit whose words appear (Work first, so a talk about building the Health page is Work), else a pillar named in the topics, else Work. get_day shows `pillar` and `pillar_guessed: true`. Changing it: `edit_day_entry` (card: `pillar`, `time`, `time_end`, `time: "none"` clears; setting a pillar drops the guessed mark) and voice `save_summary`, which now also takes `cards` (with pillar and time) and `refile` { card words, pillar, time } (asks which one when two titles fit). Tool descriptions and the server instructions tell Claude to set pillar and time.
- **Migration `20261225030600_v293_day_card_pillars.sql`** (not run; after 030000). The one data change of this area: cards with no pillar get the guess, stored as `pillar` plus `pillar_guessed: true`; titles, text, times and all other keys untouched; archived cards untouched; re-run safe. It copies `day_summaries` (id, date, cards) into `backup_20261225.day_summaries_cards_030600` first and ends with a list (date, card index, card id, kind, guessed pillar) without any card text. The SQL is generated from `PPDay.GUESS` by `_Memory/tests/mcptest/mk_v293_day.cjs`, so the page, connector and migration guess alike; the test checks it is up to date. The down file removes only `pillar`/`pillar_guessed` from cards still marked guessed, after copying the current cards into `backup_20261225.day_summaries_cards_030600_before_down`.
- DAY_VER 13. Tests: `_Memory/tests/mcptest/v293_day.mjs` (built by `mk_v293_day_test.cjs`, live_E.ts, port 9936; guesser, times, sorting, migration, connector and voice), `_Memory/tests/day_v293.html` (made-up day for visual checks: `?theme=dark`, `?empty=1`).

## V2.9.3 — Spirit stretch shapes

- **A stretch can fade or build.** `shape` on milestones and life_chapters (Spirit chapters are stretches too): `flat` (null = flat, the default; existing rows are untouched), `fading` (deepest or highest at its peak, easing back to the baseline by its end, no tail after it) or `building` (rising from its start to its peak, default its end, holding to the end, then the usual tail). Optional `peak` (with `peak_precision`) between start and end; a fading stretch without a peak is deepest at its start. A flat stretch ignores a peak.
- **One rule, smooth.** `PPSpirit.momentAt` (_shared/spirit.js) does it for the Spirit page, the Life timeline's Spirit row (time.js → PPSpirit.curve, metro.js unchanged), Home and the connector. Every join is a raised cosine and the ease-in starts at least 5 days before the peak, so there are no steps; flat equals the V2.9.1 curve day by day (tested). The V2.9.1 pull follows the shape (it reads momentAt). Ongoing: fading with a peak goes down to the peak and then lifts slowly from there; building holds its full depth; flat as before.
- **Connector.** `milestone` and `chapter` take `shape` and `peak` (null clears it); both are echoed (`shape`, `peak`, `peak_precision`) and `was` shows the old shape. The peak is checked against start and end at its own precision (a month peak in the start month is fine); a group edit refuses them. Voice `milestone`: "it got better each year" → fading, "it was hardest in March 2020" → peak 2020-03; the reply says "…, fading, hardest in Mar 2020" (best for a high), never scores or "improving". `get_timeline` gives shape and peak on Spirit stretches and Spirit chapters; `get_spirit_stat` gains `stretches` (title, high/low, strength, start, end, ongoing, shape, peak; no values). No data changed: the owner sets the stretch by voice.
- **Migration `20261225030300_v293_spirit_shape.sql`** (not run): columns and checks only. Down file copies every set shape/peak into `backup_20261225.v293_spirit_shape` before dropping. The pages select `shape,peak` explicitly, so the migration must run before the pages go live (a missing column empties those reads).
- Tests: `_Memory/tests/v293_shape_test.js` (flat/fading/building, with and without peak, clamping, ongoing, chapters, smoothness, mood still leads), connector part of `_Memory/tests/mcptest/v293_B.mjs`.

## V2.9.3 — Places: merge

- **Model.** A saved place (points_of_interest) keeps what it took in, in `merged_from` (jsonb list): `{kind: "cluster", name, keys: [~100 m cells of its stays], visits, hours, first, last, at}` or `{kind: "place", id, name, lat, lng, home, category, visits, hours, …}`. No visit row is rewritten. `PPPlaces.placeAt` is now the one rule for "which saved place is this stay at": a merged cell first (so future stays there count too), then the nearest saved place or absorbed place within reach (home 120 m, others 75 m; 150 m for naming). `P.name`, `P.known`, `P.timeAt` (so the Places page, Day page, list kind places, get_day_places, get_location_history) all use it; the Places page's "when I was there" list counts a merged place's stays too. The Life map only uses distances from Home, so nothing changes there.
- **Archived, not deleted.** An absorbed saved place gets `archived_at` and `merged_into`; a merged cluster's cached cells (location_names) get `merged_into` and `merged_at`. A place that is absorbed later carries its own merges along.
- **Connector.** `place` action `merge` (`from`, `into`; tool merge_place folded into place): from an auto place by its name on the Places list ("Main Street (west)"; also its cell key) or a saved place (name or id), into a saved place (name or id). The reply says visits and hours moved and that the source is archived; merging again answers "already merged" and changes nothing. Voice: a new `place` tool (action merge with from/into by name, reusing merge_place; action list = the saved places' names only). One or two plain sentences: "Moved 41 visits, about 115 hours, from X into Y; X is archived."; "X is already part of Y … Nothing changed." on a re-run; when two places fit a name it asks "Which one do you mean: A or B?" and changes nothing. No coordinates in any reply. The voice tool list grows by one.
- **Migration `20261225030310_v293_place_merge.sql`** (not run): the four columns. The Time and Day pages select `merged_from` explicitly: run it before the pages go live. Down file backs up merges into `backup_20261225.v293_place_merge_poi` / `_names` first.
- **One-time data migration `20261225030320_v293_merge_old_flat.sql`** (not run; after 030310): folds the auto place "the west auto place" into the saved place "the saved old-flat place" by names, finding the cluster the way P.known does (stays not already at a saved place, named by their cell's cached name or the nearest within 250 m, grouped 150 m apart, west = the more western of the two biggest groups). Guard: the west group must have 25–70 visits, else it stops and says what it found. It prints visits moved, hours, cells archived and the east check: whether "the east auto place" lies within 220 m of the old flat (yes/no and metres only; it is not merged). Re-run says "already merged". Down file backs up merged_from and takes the entry off. Not dry-run here (no local Postgres): run it in a rolled-back transaction first. Rounding of cell keys in SQL can differ from JavaScript's toFixed on an exact half (very rare); such a stay is simply not moved.
- Tests: `_Memory/tests/mcptest/v293_B.mjs` (built by `mk_v293_B.cjs`, live_B.ts, port 9933: cluster→saved by name, saved→saved by id, archived sources, counts, future stays, re-run safe, refusals, PPPlaces directly, and the voice place tool: list, merge, re-run, asks which one).

## V2.9.3 — Life map fit, Work and Admin trees, People partner lines, Admin week timeline (Agent D)
- **Life map (Time › Past) shares the screen height over every shown lane.** `PPMetro.share` (water-filling: in proportion to what each lane wants, never below what it needs) now gets the main rows *and* the open sub-lines together, inside the height `o.fit` gives. Opening Health (or any row) makes the other rows and the sub-lines thinner; closing gives the height back; the canvas height stays the same. With many rows open the least heights drop to 72 % (sub-lines 13 px, lines on a lane at least 8 px apart) before the page would scroll. A phone keeps the least heights and may scroll. TIME_VER (already 29 this round).
- **Card width in the trees, stored on the row.** New columns `goals.card_width` and `projects.card_width` (integer px, 160–1200, null = normal; migration `20261225030500_v293_card_width.sql` + rollback, not run). Chosen over a planner_settings map so a width goes with its row (archive, colour, voice) and needs no clean-up. `shared/tree.js`: a thin grip on the right edge of every goal and project card (drag; ← → on the grip in 20 px steps, Shift 80; Home or double-click = normal). Flow (Work, Admin › Projects): goal columns are now flex (normal 340 px, `flex:0 1 340px`), a set width fixes the column, a project wider than its goal widens the column; on a phone every column is the full width and a width never overflows it. Canvas (Everything): a wider goal or project widens its pillar's column. The page saves through `onCardWidth(kind, id, px|null)` → `treeCardWidth` in index.html (one update by id). Before the migration runs, a drag shows a "Couldn't save the width" toast and the width lasts until reload.
- **Width by voice and the main tools.** `edit_goal width`, `edit_project width`, `project width` and the voice `work` tool (`item` + `width`: wider, narrower, a bit / much, normal, or px). `PPWork.resolveWidth` steps 80 px (a bit 40, much 160) from the width now (normal: goal 340, project 300). The connector version is unchanged. `workRaw` now also reads `goals.second_pillars` (voice "also" on a goal kept the old ones only by chance before).
- **Icons back on the tree cards.** Every goal card shows its `map_icon` (a key from work/icons.js or an uploaded image) else its monogram badge, every project card its icon else the briefcase; goal icons 34 px (30 on the canvas), project icons 22 px. The trees get the signed upload links through `iconUrls()`. `planFetch` now signs goals' uploaded badges too. Icons set by voice (`map_icon`) show as before.
- **People constellation: a direct line from You** to every person with relationship Partner and to every circle-1 (or Inner band) person (`.spoke`, the partner's heavier). Their links to other people are drawn as before (on hover/selection, Show connections), never instead. PEOPLE_VER (already 21 this round).
- **Admin second pillars.** A project whose second pillars include admin shows on Admin › Projects and now also on Admin › Everything, marked "also" (`PPWork.tree(..., { second: true })`; before, Everything showed each project only under its main pillar). The owner's guarantee project (pillar people / old area Relationships, second_pillars ['admin']) is covered by this path: `secondPillars` lower-cases and aliases (`Admin`, `planner`).
- **No pillar branch on Everything.** `PPWork.tree(..., { noPillar: true })` adds an eighth branch, key `none`, "No pillar", in a neutral grey with a dashed pillar card: goals with no pillar, area or side (`PPWork.goalHasPillar`), projects whose pillar falls back (`projectPillar(...).from === "fallback"`), and open or done tasks with no pillar and no live parent (under its "No goal" node, no "+ task" there). Faint with "none" when empty. Admin › Projects keeps the V2.9.2 rule (a project with no pillar lands on Admin, with the note). Goals drop down their projects and projects their tasks as on Work. Voice moves things out: the voice `work` tool takes a task too for `pillar` ("put the passport task on Admin"); `edit_goal`, `edit_project`, `project` and `edit_action` set `pillar`, and their descriptions say so.
- **Admin › Week as a timeline** (default; "Timeline | Cards" switch, remembered on this device). Seven day columns on a vertical time axis (07–21, wider when something is earlier or later), Admin tasks and tasks with no pillar, deadlines (dashed, "due") and events (appointments, any pillar) at their time, side by side when they overlap; items with no time in a strip at the top of each day (with the + add form). Work hours from settings (the week model's work blocks) are a light band; a red line marks now on today; done items faded, overdue marked. Drag an item (or a carried-over / unscheduled task) to another day and time (15-minute steps) → `onMove(card, date, "HH:MM")`; onto a day's strip → no set time. `planMove` writes `time_of_day` (and `all_day = false`) when a time comes with the move; undo restores date, time and all_day. Fits one desktop screen (min 300 px of hours); a phone shows one day with the day arrows. PLAN_VER (already 5 this round), WORK_VER for tree.js/tree.css (already 18).
- Tests: `_Memory/tests/mcptest/v293_D.mjs` (built by `mk_v293_D.cjs`, live_D.ts, port 9935; tree, second pillars, No pillar, widths, Life map sharing, partner lines, connector and voice), V2.9.2 Work tests still pass. Visual harnesses on made-up data: `_Memory/v293_D_work_test.html`, `_Memory/v293_D_admin_test.html` (and `time292_test.html`, `people_test.html`).

## V2.9.3 — Score engine (Agent S)
- **One place.** `supabase/functions/_shared/scores.js` (global `PPScores`, UMD). index.html loads it in the head (`?v=1`); `load()` pulls in the other shared files it needs in the browser (`PPScores.ensure`), the connector imports it. Home's week rows, the pillar pages' score bars, get_character, the `score` tool, the voice `score` and `character` tools and every get_<pillar>_stat read the same Score, so the numbers agree.
- **Score** = `{ pillar, name, score (shown), calculated, manual, set_by_you, word, parts: [{ key, label, weight, weight_set_by_you, value, detail }], explain: { lines, moved }, as_of, grief, extra }`. A part without data is left out and the score is the weighted mean over the parts that have one (as Health always did). Word: good 75+, steady 50+, low below.
- **Storage.** `pillar_scores` (one row per pillar per day: shown and calculated score, manual, parts as key → value, grief; upsert on (user_id, pillar, date), owner-only RLS). `planner_settings.score_overrides` `{ pillar: { value, until, set_at } }` and `planner_settings.score_weights` `{ pillar: { w: { part: pct }, set: [parts set by hand], at } }`. `actions.status_changed_at` (a trigger sets it when the status changes) tells Admin how long a task has been waiting; older rows fall back to created_at. Migration `20261225030100_v293_scores` (rollback copies everything into backup_20261225 first). `load()` stores today's row at most once per pillar per day (and again only if the numbers changed).
- **Manual score.** The owner's number is shown; the calculated one stays alongside. `until` is the last day it holds; after it the calculated score shows again by itself. Words: "this week" = the coming Sunday (Berlin; on a Sunday, that day), "next week", "this month", "for 3 days", "tomorrow", or a date.
- **Weights.** Always sum to 100. Changing one part scales the others in proportion to what they had (evenly if they all had 0); parts the owner set by hand keep their weight while the rest can absorb the change, otherwise every other part scales. Stored to two decimals, the rounding left-over goes to the biggest free part. Reset goes back to the defaults. Health keeps the V2.9.1 maths exactly while its weights are not changed (PPHealthScore's own score, including "no Rest and no Training → no score"); with weights set by hand it is the weighted mean of the parts with data under the same rule.
- **Health:** Rest 35, Training 35, Food 0, Medical 30; Food on → 15 and the other three × 0.85 (29.75 / 29.75 / 15 / 25.5). Parts in the order Rest, Training, Food, Medical everywhere: PPHealthScore.out() and stat(), get_health_stat, the Health door cards (health/bodypage.js, now Rest 01, Training 02).
- **Money** had no 0–100 score, so one is defined from net worth only: Trend 60 (change since the end of last month: 50 + 50 × change ÷ scale, scale = the larger of 500 and 5 % of net worth; +5 % → 100, flat → 50, −5 % → 0) and Range 40 (where today's net worth sits between the lowest and highest month-end net worth of the past 12 months, from each account's last reading; 100 at the top). Words never carry an amount, so voice never speaks one.
- **Time and Place:** Sleep window 35, Work in bounds 30, Free time well used 35.
  - Sleep window: each of the last 7 nights scores 60 % minutes asleep inside the window (7 h inside = full; a window, not a 9-hour target), 20 % bedtime on time (full up to 30 min after the window starts, 0 at 2.5 h late) and 20 % wake-up on time (full up to 30 min after it ends, 0 at 2.5 h late); the mean over the nights with bed and wake times. Duration itself stays with Health → Rest.
  - Work in bounds: hours on work this week (Monday to today, the Time page's hours: the set block plus work outside it) against the set week to date; up to 110 % is full, then −2 per % over. Under-work is not penalised here.
  - Free time well used: free hours of the last 7 days (Time's free hours, today only up to now) against what went to people, health and experiences: logged entries on those pillars, 2 h per experience, 1 h per person contact; 40 % of free hours is full. Only what is logged counts.
  - The sleep window stored in settings is now always "set by you" (an older "garmin" label on a stored window is ignored); Garmin's own times (`PPTime.garminWindow`) stay beside it for comparison on the Time page ("set by you; Garmin 23:50–07:40") and in `Score.extra`.
- **Work:** Delivery 50 (work tasks due in the last 4 weeks: on time 1, late ½, still open 0; Work tasks = tasks under the Work goals' projects, under a Work goal, or loose with pillar work; Google: dates and status only), Momentum 30 (active projects that moved this week: a task done or a project milestone dated in the last 7 days; stalled = nothing done for 14+ days), Balance 20 (the same hours as Time; within ±10 % of the usual week is full, then −2 per % either way: overwork lowers it like underwork). Project milestones have no done state, so they count for Momentum, not Delivery.
- **People:** Contact 40, Tone 40, Follow-through 20, over the inner, close and good circles (band from closeness, else circle), weighted 3 / 2 / 1; wider, outer, in-memory and cut-off people are left out.
  - Contact per person: 100 while the days since the last contact are within their rhythm (else 7 / 14 / 30 days by band), falling to 0 at three times it; never in touch = 30. Contacts: last_contact_at (voice log_contact) and moments marked as contact; no phone import.
  - Home rule (done generally, no names): every day the owner's location shows them at the saved Home place (within 200 m; stays and live points, last 90 days) counts as a contact day with everyone whose home is linked to that place (people.home_place_id). Days are a set, so a logged contact the same day is not counted twice.
  - Tone per person: moments and day-summary card mentions of the last 90 days, positive 100, neutral 70, strained 25, conflict 0, recent ones count most (e^(−age/30)). A strained tie (under 45) counts double, so a strained inner tie pulls hardest.
  - Follow-through: birthdays of inner and close people in the last 30 days remembered (a contact from the day before to two days after) plus promises (tasks on the People pillar due in the last 4 weeks: on time 1, late ½, open 0).
- **Spirit:** Mood 60 (mean day mood of the last 14 days from PPMood; the owner's own word or check-in counts 3×, read from summaries and notes 2×, sleep and stress only 1×) and Life force 40 (PPSpirit battery today). Then each part under 30 pulls the total down by half the gap: total − 0.5 × (30 − part).
- **Admin (additive):** 100 − overdue points − waiting points + on-time bonus, clamped 0–100. Overdue: every task PPPillars.isOverdue counts (the same rule as Home and the Admin week), 5 points plus 1 per full week late, at most 15 each. Waiting: 3 per task waiting 14+ days, at most 30. On time: +1 per dated task done on time in the last two weeks, at most +10. **Weights in an additive score** act as multipliers: each part's points × (its weight ÷ its default weight: 60 / 25 / 15). The part cards show how clean each part is (Overdue 100 − points, Waiting 100 − 10 per stuck task, On time = share on time).
- **Grief.** One flag for all seven: a low Spirit stretch touching the last 30 days (PPSpirit.lowBands, the shaded band behind the curve), or a milestone or chapter about a loss or grief (loss, grief, died, death, passed away, funeral, bereaved, mourning) dated in the last year or still going. With grief the Score keeps its numbers for storage but `grief: true`, explain carries only the part details (no number, no "moved"), the connector hides score and part values and adds a grief_note, `asStat` gives Home no value (status quiet), and voice says no number.
- **What moved it:** the calculated score against the stored row from 7 days ago (5–9 days accepted), naming the part whose weighted change was biggest.
- **Connector.** get_character: each pillar keeps its old fields and gains score, score_word, calculated, set_by_you, manual, score_parts, explain, grief; plus `scores` (all seven). Home's week rows (pillarStatsNow → PPHomeBrief.week, and so get_today_overview and voice today) use the score as the main number (`PPScores.asStat`: value = score, label "score", Admin's overdue kept). New tool `score` (get, set, clear, weight, reset_weights) and voice `score`; voice `character` now says the seven scores (no money amount). get_health_stat, get_people_stat, get_spirit_stat, get_time_stat and get_money_stat add score_parts from the engine. A 20-second cache in the connector (60 s in the browser), cleared by every change.
- **Tests:** `_Memory/tests/scores.test.js` (every pillar's maths, inputs from rows, weight scaling, manual + until, grief, Health order, load/set/weight/history against an in-memory client); `_Memory/tests/mcptest/v293_scores.mjs` (built by `mk_v293_scores.cjs`, live_S.ts, port 9931); `_Memory/tests/scores_page.html` (browser: the shared files load by themselves). The V2.9.2 Home test's "week rows carry get_character's stat" now checks the score.


## V2.9.3 — Integration and go-live (lead)

- **Grief hides all seven scores for now.** The engine turns grief on when a low Spirit stretch touches the last 30 days or a loss milestone is still going, and one is still going. So every page, card and voice reply shows each part's words but no number ("Go gently"). The brief says no score near a loss, "Spirit and People most of all", which includes the other five, so I kept it rather than soften it. It ends when the owner gives that milestone an end date or a fading shape, by voice. Daily rows are still saved (with `grief: true`), so the history is there later.
- **Home week rows read the scores.** `homeStats` loads `PPScores` once and passes `PPScores.asStat` for each pillar; each row also carries its Score object, so "set by you" shows. The spoken line says "Health: score 81", not "81 score".
- **Home block selectors are scoped to the grid** (`.hb-grid > .b3`). The 3D body has a `.b3` class of its own, and the week card was being drawn into the body's slot.
- **Admin › Week: carried over and unscheduled sit beside the timeline**, in one sticky column as tall as the timeline (the brief: they "stay beside it"). The week now ends inside one 1440×900 screen. What still scrolls at 900 px is the sidebar with Data open, as on other pages that don't lock their height.
- **Place merge script.** The dry run (ending in a raised exception, so it rolled back) found that a CTE named `e` clashed with the PL/pgSQL record `e`; it was renamed `edges` before the real run. The place names in that file and its rollback were replaced by placeholders before commit, because the repository is public; the rollback finds the entry by its `by` tag instead.
- **Old day-summary cards:** the migration ran and changed nothing, because every card already had a pillar. No times were added.
- **Not tested on live data, on purpose:** card resize and score set/clear write to the owner's data. Both were tested on made-up data only (v293_D, scores.test, v293_scores).
- `time/places.js`: a `//` comment inside a one-line function cut off the rest of it, so the Places page would not load. It is now a block comment.

## V2.9.4 — Home Gathered by pillar, People row a drop-down (7 Dec 2026)

- **Gathered in pillar lanes.** The right half of "What needs me / What happened" is one upright lane per pillar, side by side on the same time axis: the Life timeline turned on its side. Each lane has a thin line in its pillar's colour; stretches (sleep, stays, workouts, music sessions, cards with an end) are bars on the line, moments (notes, check-ins, cards without an end) are stations (dots). Order follows the Life timeline: Places, Work, People, Health, Spirit, Money, Admin, then "Other" for anything without a pillar.
- **Which lanes show.** Places, Health and Spirit always show, so the lane keeps its shape from day to day (they are where the data comes from: location, Garmin, mood and music). Work, People, Money, Admin and Other show only on a day that has something timed in them. A card without a time stays in the "Talked about, no time saved" list above.
- **Width.** Gathered gets more room as it gets more lanes (1.35× Planned with three lanes, up to 1.7×). A narrow bar shows its title only; the full text (times, sleep score) is in the tooltip, and a bar widens on hover or focus. Overlapping bars in one pillar get columns inside that pillar's lane.
- **Phone.** Still two tabs; the Gathered tab shows the pillar names above its lanes.
- **Built in** `PPHomeBrief.dayLanes` (`gathered.lanes`, each item `lane` and `lcol`; `B.GATHER_LANES`), so the connector shares the layout. Tests added to `_Memory/tests/v293_home_lanes.cjs` (38 pass).
- **People on the Life timeline** opens and closes like every other row (▸ / ▾). Open, it shows all three lines (Family, Friends, Relationships), even an empty one, as V2.9.2 decided. Which rows are open is still remembered in this browser.

## V2.9.5 — Work › Week (7 Dec 2026)

- **Version number.** The brief called this V2.9.4, but `v2.9.4-live` was already taken by the Home Gathered / People drop-down release of the same morning, so this ships as **V2.9.5** (tags `live-before-v2.9.5`, `v2.9.5-live`). Connector **2.17.0**.
- **Where.** A third tab, **Week**, beside Tree and Timeline on the Work page. The choice of the three is remembered in this browser (`pp.work.view`). The week is built by `PPWork.week` in `supabase/functions/_shared/work.js`, the same code as `get_work` view "week" and the voice answer.
- **Which tasks count.** An action whose pillar is Work (its own, else its old area such as Career, else its project's or goal's pillar, the same chain the rest of the app uses) or that has Work in `second_pillars`. Archived tasks are left out. Events are not tasks and are not listed.
- **Days.** Monday to Sunday, Berlin calendar days (dates are stored as days, `raw.today` is the Berlin today). A task shows on its `date` (actions have one date, so "due or scheduled" is that date). Done tasks stay in their day, ticked and struck through. Timed tasks first, by time, then the rest by title.
- **Overdue strip.** Open tasks dated before the shown week and before today, oldest first; never also in a day column. On this week that means "from before Monday"; an open task from earlier this week stays in its own day, its title in the warning red. Looking ahead at a later week, anything open before today is in the strip. Someday tasks are never overdue.
- **No date.** Open tasks without a date, folded by default with the count; someday tasks last, marked.
- **Muted days.** Days outside the work days in Settings (Mon–Fri today) get a sunk background and faded text, their tasks still shown. The header line says the work days and hours when they are set ("work days Mon–Fri 09:00–17:00"). Hours inside a day do not mute single tasks: the brief's "outside the work hours" is read at day level.
- **Each task.** A box ticks or unticks it inline (same save as the tree's tick, with Undo in the toast); the title opens the existing task editor. Below: project name and a small side tag (Google / ArdForm Geo) in the Work colour; "waiting" and "someday" as small words. Google work: titles, dates and status only. No notes, no amounts (checked in the connector test).
- **Look.** Paper cards and mono labels as on the other pages; the Work orange is the only accent (today's border, the side tags, the ticks). Seven columns on desktop, one stacked list per day under 700 px, no sideways scroll.
- **Voice.** `work` with `view: "week"` (or item "work week"): "This week has N work tasks, D done[, and K older ones are still open]." then "Due today: …" or "Nothing is due today; next is … on <day>." Two sentences.
- **Not tested on live data, on purpose:** ticking from the week writes to the owner's tasks; it uses the same save path as the tree's tick and was tested on made-up data in the connector suite only. The page was checked against live data read-only: this week, next, the week before, This week, No date, the editor opening (closed without saving), 1440 px and a 375 px frame. The test switch of the remembered view was reset afterwards.

## V2.9.6 — OwnTracks stays (7 Dec 2026)

- **Why 6 and 7 Dec had no stay.** OwnTracks in Significant mode posts only when the phone moves, and resends the same
  fix when a post fails. Of the owntracks rows, nearly all were resent copies of two fixes, and a stay needed 10+ minutes
  of points. So a whole day at home produced one point and no stay.
- **One row per fix.** A resend (same time and position to 5 decimals) updates `last_seen_at` ("still here at") on the
  first row instead of adding a row. `received_at` is the first arrival. The copies already stored were moved to
  `backup_20261226.gps_pings_duplicates` (archive, not delete). A unique partial index stops new copies.
- **A place lasts until the next point**, capped at 16 hours after the last time it was confirmed (its last point or
  resend). Over the cap the time is "unknown", never guessed. The last place of today stays open until now; the last
  place of a past day runs to midnight within the cap. A new day starts with the last live point before midnight
  (`get_day_bundle` returns it), so a day at home starts at home.
- **Day boundaries** are Berlin days; a stay over midnight shows on both days, cut at midnight.
- **All readers follow:** Day timeline, Home, Time (Places, Year matrix), Life map, `get_day_places`, `get_location_history`,
  through the one rule `PPPlaces.group`.
- `get_sync_status.owntracks` gains `points_today`, `posts_today`, `stays_today` (posts are counted in
  `location_settings.post_day / post_count`).
- Stays kept from live points are `source = 'live'` (were `owntracks-kept`).

## V2.9.6 — Google export wins

- The Timeline export is the final record for the days it covers. On upload, live stays kept for that period are
  archived (not deleted) and live points in that period are no longer shown or counted. The upload reply and
  Settings say what the last export covers and how many live stays it replaced.
- Live trips show mode "unknown": only the export knows bus, train, U-Bahn or walking. Never guessed.

## V2.9.6 — Phone landscape

- `manifest.json` orientation `any`. Under 500 px high and landscape the sidebar becomes a 72 px icon rail, and pages
  use two columns where they fit. Pages with full-bleed margins got the landscape padding, so nothing scrolls sideways.
  Checked at 844 × 390 and 390 × 844 on Home, Health, Time, Work, People, Spirit, Admin, Day and Settings.

## V2.9.6 — Hevy auto-sync

- `hevy-sync` edge function, hourly at :17 (pg_cron) and "Sync now" in Settings › Health check. It reads Hevy's
  official API v1 (`/v1/workouts/events` since the last run, 10 minutes overlap) with `HEVY_API_KEY` (Hevy Pro; the
  owner adds the secret). Without the key it records "no key" with the fix, and does nothing else.
- Idempotent: workouts match by Hevy's id (`source = 'hevy'`, `source_id`). A workout saved by hand earlier (Hevy's
  short share id, or manual) on the same day within 20 minutes of the start, or with the same title when no start was
  saved, is the same workout: it is updated and takes the API id, never doubled. A deleted workout is archived.
- Backfill: the first run reads everything since 1 Dec (covers the brief's 2 Dec). Personal records: Hevy's API has no PR flag, so a set is a PR when its
  estimated one-rep max beats every earlier set of that exercise in the planner (one PR per exercise per workout).
- Routines come from Hevy's routines and fill `health_routines` (empty until the key is added, so the planned workout
  on gym days shows nothing yet).
- `get_sync_status.hevy`: last run, last workout, new and changed counts, failures with a plain reason.

## V2.9.6 — Garmin failures

- Settings › Health check lists Garmin's last success and last failure with the plain reason, then one line per step
  of the fix (e.g. login expired: run `py -3.12 tools/garmin_login.py`, put the output into the GitHub secret
  `GARMIN_TOKENS`, run the sync). Key problems link straight to making a new key.
- A forced test failure shows only in Settings (marked as a test), never as a page banner (kept from V2.9.2).

## V2.9.6 — Home as a Today page

- Three blocks: **My stats** (energy as a battery bar from Body Battery and sleep, mood or a one-tap check-in, the 7
  pillar score rings, the training streak, the body figure framed head to knees with open body notes), **What needs me**
  (at most 5: P0s, the next event, the planned workout on a gym day, today's tasks, overdue, waiting items; "+N more"
  opens the rest; then Done today by done time), **Today so far** (the day lanes from waking to now; slim until opened;
  pillar colours; lanes without anything fold away; the sleep bar reads "Sleep 00:46–08:29 · 72").
- A mood tap writes one `day_moods` row for today (source "me", confirmed); it is the owner's own entry, not data
  correction by Claude.
- Grief rule: under a loss the rings show "·" and "Shown quietly for now, without numbers."
- The week block moved off Home to the Character view.
- Places on the day lanes are grey (token `time`, label "Places") so the pillar colours stay readable.

## V2.9.6 — Reliability

- **Settings › Health check**: one list of every connection (Garmin, Hevy, OwnTracks, Timeline export, Spotify, bank,
  iCloud Mail, OneDrive), ✓ or ⚠ with last success, last failure, the plain reason and the one action that fixes it.
  The bank has no live link: the row says when the last statement was imported.
- **iCloud Mail** has not synced since 17 Nov: iCloud no longer accepts the stored app-specific password. This cannot be
  fixed from code; the owner makes a new app-specific password at account.apple.com › Sign-In and Security and
  reconnects in Communication. Home's waiting list and the Health check say exactly that.
- **Goal archive**: `list_goals` now leaves archived goals out unless `include_archived` (new field); archived rows carry
  `archivedAt`. Goal and project progress count live (not archived) tasks only.
- **Empty goal at 100 %**: not reproducible in today's data; the path that could cause it (only archived tasks counted
  as done) is fixed: no live tasks → 0 %, and a goal is never "done" without live tasks.
- **People tone bug (found by the old tests)**: V2.9.2 added `PPPeopleScore.mentions(p, src)` for the person panel,
  which replaced the scorer's own `mentions(people, notes, situations)`. Since 6 Dec note and situation tone did not
  count in connection scores (everyone read "tone neutral"). The scorer's function is now `scoreMentions`; scores and
  bands take tone into account again.
- **Old test suites**: pillars7, work7, dp8, people7, body6 and v27 are green (tool counts 134 / 31 voice, connector
  2.18.0, the V2.9.3 character shape). Also updated: v28, v295_week, life4, money7, proftool, spirit7, owntracks,
  v23, v291_places (the new stay rule), v293_home_lanes (lanes fold, sleep label), and the v293_day migration check
  (compared byte for byte; a Windows checkout's CRLF made it fail).
- **Consistency**: Spirit is purple everywhere (light #7A4CC2, dark #B79AF2), Admin and Money keep the two yellows.
  Measured on every pillar page: titles in PP Departure Mono, eyebrows in PP Plex Mono 12 px, text in PP Plex Sans; each
  page opens with eyebrow, title and the score bar. Work had its score bar above the title strip: moved under it, as on
  Money and People. Admin keeps the week range as its title (it is the page's main control).
- **Names**: the last personal first name left in the connector's tool examples and in older DECISIONS entries was replaced by a neutral example (Sam).

## V2.9.6 — Connector 2.18.0

- `get_sync_status`: `hevy` (new), `owntracks.points_today / posts_today / stays_today` (new).
- `list_goals`: `include_archived` (new, default false); `archivedAt` on archived rows.
- `get_day`: done items carry `doneAt` when their done date is that day.
- Tool counts unchanged: 134 owner tools, 31 voice tools.

## V2.9.7 — Scores always show

- **The bug**: the grief rule switched itself on because a loss milestone was ongoing, and then blanked every score
  (Home, the pillar pages, `get_character`, both connectors) and stored the daily rows without numbers. A loss no longer
  hides anything. The milestone itself is not touched.
- **Tender wording** replaces it: a loss counts for one year from its date (ongoing or not, `PPScores.TENDER_DAYS = 365`).
  While it counts, Spirit carries no "moved since last week" sentence and no trend arrow, nothing says "improving" or
  "recovery" about Spirit, and the voice connector does not read a score in the same breath as the loss. Numbers stay.
- **Quiet mode** (`planner_settings.quiet_mode`, default false) is the only thing that hides numbers. Settings › Scores
  says when it is on and why, one tap turns it off; every score bar also carries "Show the numbers" while it is on.
  The old field name `grief` stays on the Score as an alias of `quiet`, so older readers keep working.
- **Past days**: `PPScores.loadDay` gives a past day's stored row; a missing or old number-less row is worked out as of
  that day and stored. `PPScores.backfill(from, to)` does the same for a range. Honest limits, since the planner keeps no
  history for some inputs: a task done later counts as open on the earlier day, but a task's old due date, a goal's
  old status, a person's old band and a balance edited later are read as they are now. Manual overrides are not applied
  to past days (they had no date range in the past). Days before the first Garmin day have no Health score.
- **Home's day arrows**: a past day shows that day's rings; a day ahead shows the rings empty and faded with one line
  saying scores are for days that happened (today's numbers on a future day would read as a forecast).

## V2.9.7 — Home: design directions

Three directions were weighed for the two-column Home before building.

1. **Ledger.** No cards at all: hairline rules, mono labels, numbers in columns like an account book. Very calm and
   very "paper", but flat: the body figure and the rings would sit on the page with no stage, and seven rings in a
   ruled row read as a table, not as the first thing to look at.
2. **Instrument desk** (chosen). Two tall slabs on the paper ground. The left slab is a desk of instruments: the seven
   rings as one dial row across the top (the only large pillar colour on the page), under it the day's vitals as quiet
   mono read-outs beside a tall lit well in which the body stands, and "What needs me" as a short list with pillar
   edges. The right slab is one instrument: the day as two lanes on a single time axis, full height, with a breathing
   "now" line. Depth comes from the shared tokens (raised slabs, sunk wells), colour only from data.
3. **Poster.** The date and one hero number set very large, the body full-bleed behind everything, the rest as small
   captions. Striking for a second, but it hides the working parts (five things to do, the lanes) the page exists for,
   and a big figure behind text fights legibility in light mode.

**Why 2**: it is the only one that gives hierarchy (rings → body → list; one tall timeline) and uses the whole screen
without filler, and it is built from what the planner already is: PP Departure Mono numerals, Plex Mono labels, paper
surfaces, the elevation tokens. One risk taken on purpose: the body gets a real stage (a tall sunk well with a soft
floor light) instead of a thumbnail.

- **Layout**: desktop is `grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr)`, both slabs as tall as the window
  under the header; nothing scrolls except the lanes inside their slab (and the needs list if it is opened to "more").
  Left slab rows: rings · [vitals + What needs me | body well]. Phone portrait: My stats → What needs me → body →
  Today so far in one column. Phone landscape: two columns, the lanes at full width below.
- **Motion**: rings draw in once per day shown (stroke from 0, 700 ms, staggered 40 ms), the "now" line breathes
  (a 3 s soft pulse on its dot), a day switch cross-fades the slabs' contents (160 ms). All of it is off under
  `prefers-reduced-motion`.
- **Gathered labels**: every bar carries its text; a bar too short for text shows it on hover or tap in a small label
  that opens beside it. A workout and another Health entry covering the same time are one block (the workout's name
  first). Pillar lanes show only when the day has something in them.
- **Planned lane**: the work hours are a soft band behind the lane with "Work 09:00–17:00" written at its top, not a
  narrow rotated strip.

## V2.9.7 — Home: what was built

- Two slabs. Left: seven rings (number inside, trend arrow against the week before, "set by you"), Energy / Mood /
  Training as read-outs, What needs me (five at most, then "+n more"; the done list shows the shown day's ticks, four
  at most), and the body in a tall well with "Trained today" (muscle groups from that day's sets) and the open body
  notes under it. Right: the lanes from half an hour before waking to 21:00 or the last thing, opening at now; when
  the slab is taller than the day at 56 px an hour, the hours stretch to fill it.
- The 3D body keeps its size from first paint: the well is sized by the grid, not by the model. A part of the page is
  redrawn only when its HTML changed, so the rings draw in once per day shown and the body is never rebuilt by a refresh.
- The "Open / Close" switch on the lanes is gone (they are always full height).
- Music blocks read "Music · 7 tracks"; the most played artist moved to the full label (hover, focus, or first tap on
  a phone when the text is cut; the second tap opens the item).
- A waiting item (for example a mail account to reconnect) shows two lines; its full text is in the tooltip.
- Trained muscles come from `PPBody3D.trainedMuscles` (the same exercise → muscle table as the recovery colours).

## V2.9.7 — Connector 2.19.0

- Score: `quiet`, `tender`, `tender_note` (new); `grief` is an alias of `quiet`; `grief_note` reworded.
- `score`: actions `quiet` (`on`) and `day` (`date`) (new).
- Tool counts unchanged: 134 owner tools, 31 voice tools.


## V2.9.8 — Garmin and Hevy are manual sources

- Garmin and Hevy are now "sources Claude fills in", not syncs that can fail. Nothing about them is ever a warning:
  the red Home banner, the Settings › Health lines, the `get_sync_status` notices, the Health page block and the What
  needs me item are gone. In their place is one quiet line per source, "Garmin · last updated 8 Dec, 17:40" (newest
  `health_daily.updated_at`) and "Hevy · last workout 7 Dec" (newest `workouts.date`), Berlin time.
  *Why:* the nightly job needs a login the planner cannot keep alive, and Claude reading Garmin in the browser already
  writes the same rows. *Other options:* keep warnings but softer (rejected: the brief asks for none).
- `PPHomeBrief.MANUAL = {garmin, hevy}`; `syncProblem` and the connector's `syncNotices` skip them. Spotify and
  Timeline still warn as before (not named in the brief).
- The scheduled jobs stop, the code stays: the `schedule:` lines of `.github/workflows/garmin-sync.yml` are commented
  out (a comment says how to turn them on; `workflow_dispatch` still works), and the pg_cron job `hevy-sync` is
  unscheduled by the migration (the rollback puts it back from `backup_20261228.cron_job`).
- The connector carries a server instruction: Claude reads Garmin and Hevy in the browser, saves with `upsert_health`,
  and never tells the owner about a failed automatic sync.

## V2.9.8 — One stored day; "partial" until 17:00

- Energy card, Health page, Day page and Health score all read the same `health_daily` row, whoever wrote it. The
  stale Energy card ("sleep not in yet" while the row was stored) came from Home re-reading only What needs me on
  return; Home now reloads its health and score data when it is older than 60 s or the tab becomes visible again.
- A past day is partial only if its last write was before 17:00 Berlin on that day (`PPHomeBrief.isPartial`, one rule
  used by the Health page, Day page, `get_sync_status` and `upsert_health`). *Why 17:00:* a morning write misses the
  day's steps and stress; one after 17:00 has nearly all of it, and a later top-up moves `synced_at` forward. A write
  that changes no value still moves `synced_at`, so re-reading a day clears the mark. *Other options:* midnight (a
  day read at 22:00 would stay partial for ever); counting filled fields (Garmin leaves some empty on normal days).

## V2.9.8 — iCloud Mail status

- The status now follows the last successful read. New columns on `comm_accounts`: `last_ok_at` / `last_ok_via`
  (search, fetch, attachment, folders, sync, connect) and `last_failed_at` / `last_failed_via`. The account is failing
  only while `last_failed_at` is newer than `last_ok_at` (`PPHomeBrief.mailFailing`; the same rule in `_shared/work.js`
  and the connector). A failure shows with its date: "could not be read on 8 Dec".
- Cause of the stale 17 Nov warning: the background job (`comm-mail-sync`, every 10 minutes) skipped accounts marked
  "reconnect" for good, so one old failure never cleared, while mail search with the same stored password worked. The
  job now retries such accounts once an hour; any successful read clears the state. No password was asked for or
  stored.

## V2.9.8 — Admin: waiting

- Why the waiting items did not count: waiting counted only after 14 days, and the item marked waiting had waited one
  day; another said "Waiting" only in its title (no status, and filed under Money); a third conversation had its tasks
  marked done; one task with status waiting was already done. No pillar filter was involved. None of the owner's
  tasks were changed.
- A waiting task counts once it has waited more than N days (`planner_settings.waiting_days`, default 7, 1–60, set in
  Settings › Scores). Its loss: 10 points, plus 10 for each further full week, at most 40. The Waiting part is 100
  minus the losses; the Admin score loses 0.3 × the loss. The same N decides when it shows in What needs me ("follow
  up: …, waiting on … N days"). *Why:* one week is how long a reply normally takes; after that it is the owner's turn
  to chase. *Other options:* a flat 14 days (what hid them); a fixed loss per task (a two-month wait would weigh the
  same as eight days).
- "Since" is `waiting_since`, else the date the status changed, else when the task was made. A waiting task is never
  also counted overdue (the due date is someone else's to meet).
- Setting it: the task sheet has "Waiting on someone" with Who and Since; `edit_item` takes `waiting_on` /
  `waiting_since`; voice has `waiting`. "How this is worked out" names each task with its days, in all three parts
  (Overdue, On time, Waiting).

## V2.9.8 — Knowledge: reading scanned letters

- Engine: tesseract.js 5.1.1, run in the owner's browser by the existing Knowledge indexer. *Why:* edge functions get
  about two seconds of CPU per request, far too little for text recognition; the browser already downloads each file
  from OneDrive to index it, so the letter never goes anywhere new. Only the engine and the language models are
  fetched from the CDN; the letter's bytes stay on the device. *Other options:* a cloud OCR service (letters would
  leave the planner; left as an optional engine later, the stored `meta.ocr.engine` names which one read a file);
  a GitHub Action (the scans would pass through a public repository's runner).
- Languages: German + English first; if the confidence is below 55, Arabic + English is tried too and the better
  reading kept. A page is "poorly read" under 60 confidence or with fewer than 25 letters; those files carry a flag,
  a filter chip "Poorly read" and a note in the file's detail.
- Limits: 20 scanned pages per PDF, images up to 25 MB, images over 12 megapixels scaled down. Skipped pages are
  counted and shown.
- When it runs: at each sync (new and changed files are queued) and in the background while the planner is open on a
  computer (45 s after load, then every 10 minutes; never on a phone). No scan button.
- Per-folder switch: "Read scans (text recognition)" on each source; `knowledge_source` (`set_privacy`) takes `ocr`.
  Turning it on queues the files that were indexed with no text and the ones that failed.
- Suggestions (nice to have): a date, a subject, the sender, a due phrase and a likely pillar are read from the text;
  a suggested task can be added with one click. Nothing is filed automatically.

## V2.9.8 — Connector 2.20.0

- New: `edit_item` `waiting_on`, `waiting_since`; voice tool `waiting`; `knowledge_source` / `set_source_privacy`
  `ocr`; `comm_status` `lastRead`, `lastReadBy`, `failedAt`; score admin `tasks`, `wait_days`.
- Changed: `get_sync_status` `garmin_nightly` and `hevy` no longer report failures (see CONNECTOR.md).
- 134 owner tools, 32 voice tools.

## V2.9.8 — Found during the live check

- `comm_accounts` uses column grants (the stored password stays unreadable from the page). The four new status columns
  were not granted, so the page's whole mail query failed and the account silently dropped out of the Health check.
  `20261228060200_v298_mail_grants.sql` grants read on them (timestamps and a "via" word only).
- Turning OCR on first queued 218 files instead of 44: the "does this file have text?" check read chunks in bulk and
  the API caps a read at 1000 rows, so files with text looked empty. The check is now one row per file; the 174 files
  queued by mistake were put back from `backup_20261228.knowledge_items` within minutes (a re-read in between only refreshes a file's text).
- Health page: the header already said when Garmin and Hevy were last saved, so the extra note was a duplicate. The
  header now carries the quiet line ("Garmin · last updated 17:29", "Hevy · last workout yesterday"); HEALTH_VER 40.
- A file whose read never finishes is given up after 10 minutes (marked failed, "took longer than 10 minutes to read")
  and the engine restarted; the first catch-up stalled on one such file.
- Catch-up limit: one hour of reading in the owner's browser on this run; whatever is left is read in the background
  while the planner is open on a computer (every 10 minutes), so nothing needs a button.
- Text with a NUL character is refused by the database ("unsupported Unicode escape sequence"); two scans failed on it.
  The character is now dropped before saving, and those two were queued again.
- Catch-up result after its hour (19:10 Berlin): 70 files read by text recognition (43 PNG, 17 JPG, 10 PDF), 37 of them
  marked poorly read, 7 with no text found; 18 failed (14 pictures over the 25 MB limit, 2 over the 10-minute limit,
  2 on the NUL character, re-queued); 99 still queued (68 JPG, 30 PDF, 1 PNG), read in the background from here on.
- A dropped connection to iCloud (the 19:10 sync failed with "Unexpected close" ten minutes after a good one) counts as
  a failure only once no read has worked for an hour (`PPHomeBrief.MAIL_GRACE_MIN = 60`); a refused password still
  warns at once. *Why:* the brief asks for a warning only on a real, current failure; a single dropped connection that
  the next run clears is neither.

## V2.9.9 — One score everywhere

- **What happened with Admin 100 vs 95:** Home works the seven scores out once, when it opens, and never again while
  it stays open. The Admin page computed its score later. In between, tasks had turned overdue (the Admin "Overdue"
  part depends on the clock), so the page showed the newer 95 and Home the older 100. Both read the same code
  (`PPScores.load`) and the same stored row; Home was simply stale. Money at 1 on the same day was checked too: a real
  computed value (trend 0, range 2), not a bug.
- **Fix:** one stored score, refreshed when its parts change, and every reader told when it changes.
  - `PPScores.load` announces each fresh result for today (`pp-scores` event). Home's rings and every pillar page's
    score bar listen and repaint, so they can never disagree for longer than one refresh.
  - The page's database client tells `PPScores.changed(table)` about every write to a table that feeds a score
    (`PPScores.feeds`: the score tables plus `planner_settings`; never `pillar_scores` itself). After 1.5 s of quiet
    the scores are worked out again and stored.
  - The clock-only change (a task turning overdue) is caught by a 5-minute refresh while the page is visible.
  - The connector drops its 20-second score cache after any tool that writes (owner and voice), so `get_character`,
    `score` and voice `character` read the same stored row the page just wrote.
- *Other options:* removing the stored row and always computing (rejected: the history graphs and the agent read the
  stored rows); a database trigger per table (rejected: the score code is JavaScript and lives in the page and the
  connector, not in SQL).

## V2.9.9 — Linked day cards

- `save_day_summary` and voice `save_summary` take `links: { tasks, events, goals, projects, people }` per card: ids,
  or names that are matched with the same fuzzy match as voice (archived items count, so an old card can still point
  at them). A name that fits nothing or several things is not linked and is listed back (`not_found`, `unclear`), so
  Claude can ask. Stored on the card as `{ type, id, title, pillar }`.
- The Day page shows each link as a chip in its pillar's colour. A chip opens the item: a task or event in its editor,
  a project or goal on its page, a person on theirs. An archived item still shows, greyed, and opens read-only.
  *Why the title is stored as well:* the chip can draw at once, and it still has a name if the item is later archived.
- Old cards have no `links` and draw exactly as before.

## V2.9.9 — Honest location, Timeline first

- **Why there were no new points:** the receiver did not drop anything. On 9 Dec the phone posted 68 times, every time
  re-sending the same old fix (the same timestamp), so `last_seen_at` moved and nothing new was saved. The phone was
  not taking new positions. The receiver now counts what arrives per day in `owntracks_log` (counts only: message
  types, triggers, new, resent, stale = a fix more than 2 h old on arrival, refused), and `get_sync_status` says why in
  words and lists the phone settings to check when nothing new arrives.
- **A place lasts until its last fix plus an hour,** not until the next fix. A gym visit with no fix afterwards ends
  an hour after its last fix; the rest is "no location data" on the Day timeline, the map list and `get_day_places`
  (`no_location_data`). Stretches under 15 minutes are not shown. *Why an hour:* OwnTracks in Significant changes mode
  sends a fix every few hundred metres; standing still it may send nothing for long stretches, so some grace is
  needed, but 16 hours (the old cap) invented whole evenings.
- **Google Timeline wins** for every day it covers (unchanged rule, kept): live points there are not shown or counted.
- **Places shows the last Timeline upload** beside the upload button, with days since; after 14 days the line asks
  gently for a fresh export. With no recorded upload it falls back to the newest imported stay.
- **The upload itself:** a fresh export (the on-device format) parses offline in under a second. Two faults were
  found and fixed: a day that had imported points but no stays was read as new, so a re-upload would have saved its
  points twice; and a failed upload left no trace. Days with imported points now count as imported, a failure is
  recorded in `sync_status` with its reason, and a `dryRun` option reports what an upload would add.

## V2.9.9 — Sidebar items never move

- Chosen: **tabs at the top of the page.** The sidebar never unfolds; Time and Place (Past, Present, Future, Places,
  Day and trends), Things and My words show their parts as a row of tabs above the page. *Why:* tabs behave the same
  with a mouse, a touchpad and a finger, and nothing in the sidebar shifts when a page opens. A fly-out needs hover
  (no hover on a phone), and a sub-list for the current pillar only still pushes the items below it down.
- The tabs are made from the same links the sidebar used to unfold, so every route is unchanged; on a phone the row
  scrolls sideways.

## V2.9.9 — The wheel scrolls

- On Admin › Everything, the Work tree, the People constellation and the Life timelines the mouse wheel scrolls the
  page. Zoom is Ctrl/⌘ + wheel, a touchpad pinch (which the browser sends as Ctrl + wheel), a two-finger pinch on a
  phone, the + and − keys, or the buttons (the tree gained − and + beside Fit to screen). A sideways swipe still pans
  the timelines.
- The tree zooms out no further than half size (`PPTree.MIN_K = 0.5`, was 0.25), Fit to screen included, so cards
  stay readable; a big tree is moved by dragging.

## V2.9.9 — Home "What needs me"

- The main thing shows once: the starred line, with a tick (done) and "Tomorrow" (moves it to tomorrow). It is no
  longer repeated in the list below.

## V2.9.9 — A bigger body

- The 3D body's camera is placed from the free part of its box instead of a fixed distance. On a wide box the controls
  sit at the sides, so the body uses the whole height above the legend; on a phone it fills the band between the
  controls on top and the layer chips below (it used to fill about a third of the box there). The width is checked
  as well. No box changed size, so the page does not scroll more. HEALTH_VER 41.

## V2.9.9 — Voice finds the task meant

- `done`, `waiting`, `move` and `main_thing` use one fuzzy match (`_shared/match.js`): words in any order, stems,
  one letter off for longer words, the project and people of a task count a little.
  - One clear match: it acts and says which task.
  - Several close matches: nothing changes and up to five are listed ("I found 3 that fit: …. Which one? Nothing
    changed.").
  - None: it says so.
  - A done or archived task is used only when the request says so (`closed: true`) and it is the only match.

## V2.9.9 — `add` files the task where asked

- Voice `add` and `quick_add` read "in the … project", "under …", "for …" (a project or a pillar), a pillar name, a
  date, a time, a priority and "waiting on …". The words used for filing leave the title.
- A project that does not exist: the task is added without a project and the reply says so (`note`). No project is
  ever created from a spoken sentence.

## V2.9.9 — PayPal payments get their shop

- A "blind" PayPal line (PayPal in the bank text, no shop named, no category or the "PayPal (various)" placeholder)
  is matched to a PayPal receipt email in iCloud (read-only: search and read, nothing moved or marked): the same amount
  to the cent within 4 days either side. Exactly one receipt: the line becomes "PayPal · shop", the category rules run
  on the shop, and the bank's own words are kept in `bank_text`. None or several: it stays in To check. Never a guess.
- It runs over the open To check lines (`finance_to_check` `match_paypal: true`) and on every bank push.
- Blind PayPal lines no longer take a category from the rules ("PayPal" alone says nothing about what was bought).

## V2.9.10 — One project page, one task page, in the Work look

- **The Work project template is the project page.** Every project, whatever its pillar, already opened on it; it gets a
  top row of three cards (Progress, Goal, Tasks: open first by date, then done) in the same card style as the rest of
  Work. *Why:* it is already the redesigned page; a second project page would be a second style. The old entity page
  (Gantt and decision canvas) stays as the "Plan" button, not as the project page: it is a planning tool, not a page
  the brief named.
- **The task page reuses `work.css` and the `.ppui` components** (header, info bar, tabs, cards, form). No new style.
  The pillar colour is set on the page the way Work sets it (`--c` / `--cs` / `--ct`), so a Health task is green and a
  Money task yellow.
- **Every field the old task form had is on the page or in its Edit form**: status, kind, priority, waiting on/since,
  date, start, minutes, done on, someday, pillar, second pillars, project or goal, repeats, place, reminders, muted,
  people, decision; plus notes (autosaved) and history (the change log). Done / Not done and Archive are header buttons.
  "Not done" puts a waiting task back to waiting, not open.
- **Tasks have no sub-tasks and no direct email, document or transaction links in the data.** The page shows what exists:
  "Waits for" / "Needed by" (task dependencies) in place of sub-tasks, everything that links to the task (project, goal,
  person links) and the emails, documents and transactions on its project. *Why:* inventing a sub-task field was out of
  scope; showing the project's links is the honest nearest thing.
- **The old forms are kept as fallbacks**, renamed `editActionForm` / `editProjectForm` ("All fields" on the project
  page opens the old project form). `editAction` and `editProject`, which every page calls, now open the new pages, so
  Admin, Work, Everything, search, the palette, Day chips and the right-click "Open page" all land there in one change.
- **Search and the palette open the task page directly** (events keep their small sheet, which is still the only event view).
- **A done project is complete (100 %) in the shared Work model** (`_shared/work.js`), so the project page, the Work
  tree, Admin project cards and `get_work` agree, even when a task was left open in it.
- **The goal card shows the goal's own score when it is scored another way** (sleep, Net 0 …), otherwise its tasks done.
- **`#task/<id>` is a route** like `#project/<id>`, so a task page can be reloaded and linked.

## V2.9.10 — Net 0 reads the real finances

- **Net 0 is scored from the Money page's net worth**: `PPFin.model(...).netWorth`, the same function the Money page
  draws from (every account and investment balance minus every open loan, credit card and building-savings loan).
  At or above zero: 100 % and done. Below zero: the share of the starting debt covered,
  `(starting debt − debt now) / starting debt`, never below 0. The starting debt stays the one already stored on the
  goal, so history does not jump.
- **The legacy `fin_loans` table is not counted**: the Money page does not use it, and counting it would give a second
  net-worth figure, which the brief rules out. If the planner has no account balances at all, the old loan-based formula
  is used and the goal says so (`basis: "loans"`).
- **It updates on every push**: `push_finance` (balances) and `update_balance` (now also on shared accounts) call the
  goal refresh, which keeps one score value per day (the day's value is replaced, not appended).
- **One value everywhere**: `get_character` (Money pillar `net_zero`), the goal card, the Big picture and a line under the
  Money page's net worth read the stored score; voice `money` says it first. Before: 1.5 % (loans paid off against the first snapshot, assets not counted).
