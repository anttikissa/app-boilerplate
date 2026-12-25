# Style

Replace only the app identity below. Keep the shared rules and the component gallery in every project.

## App identity — replace this section

### App icon

- Two overlapping rounded speech bubbles on a white square (`#ffffff`):
  light pink (`#ff9cce`) at the upper right and light green (`#5edbac`)
  at the lower left, meeting in blue-purple (`#707ff4`) at the overlap
  (`public/icon.svg`).
- The dev environment's icon uses the same full-size mark in bright
  orange (`#ff7a18`) at the upper right and near-black (`#1b1d24`) at
  the lower left, meeting in red (`#e02820`) at the overlap, so a dev
  tab or home screen icon never passes for production
  (`public/icon-dev.svg`).

### Controls

- This app uses slightly rounded corners across buttons, inputs, nav items
  (8 px), badges (6 px), floating bars (12 px outside, 4 px padding, 8 px
  inside), and dialogs (14 px). Chat reaction chips stay pills.
- Dropdowns: the open list is a 12 px card with a 4 px inset, a soft
  shadow, and 8 px rows. It opens below the field and flips up only
  when it does not fit. The chosen row has a blue check at the left.

## Shared rules — keep everything from here on

Every component uses these values and the app's existing CSS. When a
needed value is missing, pick a plain default, add it here marked
placeholder and tell the user.

### Dev environment

- PNG sizes: 32 (favicon), 180 (iOS home screen), 192 and 512 (web
  manifest), 1024 (iOS app). `NEW-PROJECT.md` has the command that
  makes them.
- The dev site is marked with orange, oklch(0.72 0.17 55) (`#f3821d`):
  the orange-and-black dev icon, the theme color, an orange DEV pill
  beside the app name and a 3 px orange stripe down the left edge of
  the window. The tab title starts with "Dev - ", and the installed web
  app is named the app name followed by " Dev". Everything else matches production.

### Look

- Contrast: every shape stands out from what lies behind it, by WCAG
  contrast ratio. A fill: at least 1.2:1 in a light theme and 1.35:1
  in a dark one (aim for 1.5:1). A border that is the only edge: at
  least 2:1 in a light theme; in a dark one 2.5:1 at 1 px or wider and
  3:1 below 1 px. No edge is thinner than 0.5 px.
- Interactive states: design and verify contrast for every state a
  control can enter — resting, hover, active (pressed), selected or
  current, focus-visible, and disabled — in both light and dark themes.
  Check controls placed on tinted or elevated surfaces as well as the
  page background so a hover or active fill never blends into its
  container or drops text below readable contrast.
- Spacing and containers: containers own layout rhythm through explicit
  padding and flex or grid gap on a 4 px scale. Headings and paragraphs
  inside UI containers carry zero outer margin so top, bottom, and side
  insets stay balanced (above all in dialogs and sidebars). Distinct
  elements — especially rounded controls, cards, and framed boxes — never
  touch edge-to-edge with zero spacing: separate siblings with explicit
  container gap (at least 4 px inside compact switchers, 8 px between
  related controls, and 16 px between stacked dialog or screen blocks),
  or join them inside one shared container with square inner seams and
  1 px dividers. Never place sibling controls or labels in an unspaced
  inline or block flow, and never use `display: contents` inside a
  parent without an explicit flex or grid gap; wrap related buttons in
  an action row and inputs in a field stack with explicit gap. Collapse
  empty error, status, and action slots so valid screens keep even
  rhythm without dead gaps.
- Give controls explicit padding. Keep icons, arrows and other accessories
  inside the same padded area as the text, with a gap between them.
- Dark type: light text on dark looks heavier (the irradiation
  illusion), so a dark theme sets each font weight one step lighter:
  400 becomes 300.
- Review: with a dark theme, add dark screenshots for a new component
  or a new combination of colors or backgrounds; UI built from existing
  ones needs one theme.
- Shapes: Use consistent shapes for similar roles. Mix shapes only to
  express function or hierarchy. Pills and circles belong together.
  Keep closely nested corners concentric.
- Pill padding: side padding at least half the pill's height; less
  only beside a trailing mark such as a chevron.
- Focus: one focus style for the whole app, keyboard only
  (`:focus-visible`): the control's 1 px border turns bright (accent,
  or the text color on a filled primary button), with a `forced-colors`
  outline fallback. Never use a blurred or translucent glow, which looks
  out of focus. Never draw an offset `outline` outside an already
  bordered control, which creates double-decker lines. Touch devices
  have no keyboard, so buttons and links never show focus there; only a
  text field shows it while you type.
- Pressed: a pressed control darkens its fill on every device; the small
  downward nudge is for mouse only. Touch shows no grey tap box.
- Pane seams: side-by-side panes (such as the channel sidebar and main
  pane) pin their top header and bottom footer full-bleed at matching
  heights so horizontal dividers meet the vertical seam in unbroken
  T-junctions without inset gaps or vertical steps.
- Row dividers: when a list puts dividers between rows, either the
  dividers run edge to edge across the container or rows get no
  background fill on hover or focus. Never let an inset divider end
  mid-edge against a tinted row.
- Hover transitions: never transition the CSS `background` shorthand
  between a gradient (`background-image`) and a solid color
  (`background-color`), because `background-image` snaps to `none` while
  `background-color` fades from `transparent`, causing a brief flash.
  Keep a solid `background-color` at rest, keep any subtle top sheen as
  a constant translucent `background-image`, and transition only
  `background-color`.
- One meaning per spot: a place in a row (such as the number at a
  sidebar row's right edge) shows one kind of value on every row and
  every client. A new value gets its own labeled place or replaces the
  old one; it never shares a spot with a different kind of value.
- One highlight: a list or menu fills one item at a time (pointer
  first, else keyboard). Fills that must touch merge into one shape,
  never two rounded boxes side by side.
- No accent stripes: never put a colored bar on one side of a box,
  neither as a thick one-sided border nor as a separate inset bar. A
  rounded box with a colored left border is a well-known AI design
  cliche. A box keeps one border width and color on all sides; mark
  state with fill and border color.
- Native controls: when CSS opts a native control into custom styling
  (such as `appearance: base-select` on a dropdown), style every part
  it exposes — the field, its arrow, the open list, each option, the
  check mark, and every state — or leave the control fully native. A
  half-styled control shows browser defaults that clash with the app.
- Never use `alert()`, `confirm()` or `prompt()` in the web client.
  Use the app's `Dialog` component, or `confirmDialog()` for short
  questions from handlers. Focus the first input or, for irreversible
  actions, the safest button.
- Component gallery: the dev site shows every basic control in its
  states at `/components` (`src/components.ts`). Add each new basic
  control there, and check the page in light and dark after a change
  to shared control styles.
- Marks: icons are SVG paths centered in their view box. Their ink
  centers within 0.5 px on their shape, or on the middle of the
  capitals of the text beside them (above the line's middle). Measure
  in the pixels; fix any off-center mark on sight.
- Double-tap zoom: never let double-tapping a button (enabled or
  disabled) or any other surface trigger Safari's zoom gesture. Keep
  `:where(*) { touch-action: manipulation; }` in the base stylesheet
  and in every standalone HTML page or preview (never only on `html`
  or `body`, because `touch-action` is not inherited), never reset it
  to `auto`, and preserve scrolling, pinch zoom, and custom gesture
  surfaces.

### Animation rules

Use motion to show what changed, where a view came from, or how the app
responded. The more often someone sees it, the less it should move.
Skip animation for keyboard shortcuts and very frequent actions.

Keep most transitions under 300 ms. Ease out on both entry and exit so
motion starts promptly and settles gently. For Back, use separate
keyframes to reverse the travel. Reversing the animation also reverses
the easing and makes Back start slowly. Open menus from the control
that triggered them. If the user changes direction, continue from the
current position instead of starting over.

Prefer `transform` and `opacity` to changes that force layout. With
Reduce Motion on, use color or opacity instead of movement.

Read [Emil Kowalski's animation review skill](https://github.com/emilkowalski/skills/blob/main/skills/review-animations/SKILL.md)
only for detailed animation design or refinement. For ordinary link
navigation, follow the guidance in `AGENTS.md`.
