# App boilerplate

A starting point for apps with a server, a web client, an iOS client
and later an Android client. A new project copies it and replaces this
paragraph with what the app is. Read `DECISIONS.md` before changing
behavior. Record decisions that future contributors might otherwise
reverse, grouped by topic. To turn this
boilerplate into a real project, follow `NEW-PROJECT.md`.

## General coding guidance

Climb the lazy ladder: skip code that need not exist; prefer the
standard library, native platform features (Bun, Web APIs), installed
dependencies, one line, then the minimum code that works. Never cut
trust-boundary validation, data-loss handling, security,
accessibility or explicit requirements.

Use as few dependencies as possible, above all ones that reach users
(the server at runtime, the client bundle); dev-only type packages
such as `@types/bun` are fine. No new dependency without the user's
approval.

Avoid defensive, just-in-case code. Rate how often each case occurs:
always, often, sometimes, rarely, almost never or practically never.
For a case rated "rarely" or below, ask the user whether to handle it
before you write code for it.

Generalize every bug fix. Find the root cause: the design choice or
missing rule that made this bug possible. Search for its other
instances on every client, fix them, or list them for the user if the
fix is not straightforward. Then add a rule to this file (or the spec)
that prevents the whole class of bugs. State to the user which rule
you added. If no rule can prevent it, say why.

Never defend a bug or bad design because it already exists ("it was
already there", "it came first", "another change added it"). Unless
the user chose it (in `DECISIONS.md`, in an approved spec, or in
chat), say what is wrong and propose a fix.

Two non-negotiable UI invariants apply to every web app, dialog,
standalone HTML page, simulator, and preview:
1. Scroll position is sacred: once the user has scrolled somewhere,
   nothing (loads, media, new content, refreshes, resizes) may move it.
2. Never allow Safari double-tap zoom: double-tapping a button (enabled
   or disabled) or any other surface must never trigger Safari's zoom
   gesture. Set `:where(*) { touch-action: manipulation; }` in the base
   stylesheet (`src/shell.css`) and in every standalone HTML page or
   preview — never only on `html` or `body`, because `touch-action` is
   not inherited across buttons, dialogs, and nested scrollers. Never
   set `touch-action: auto`. Preserve scrolling, pinch zoom, and custom
   gesture surfaces (`none`, `pan-x pinch-zoom`, `pan-y`), and verify
   rapid double taps on controls, text, and empty space with touch
   input.
3. Never let iOS WebKit pop up "Undo Typing" outside active text editing:
   clear the page-wide `NSUndoManager` by detaching a hidden `about:blank`
   `<iframe>` (touching `contentDocument` first) on text-field `focusout`
   (0 ms and 350 ms), `<dialog>` `close`, `visibilitychange` (blurring any
   empty focused text field on hide and clearing on both hide and return),
   and `pageshow` whenever no text field is focused (`installIosUndoReset`
   in `src/lib/dom.ts`).

Never let production create or start on an empty database. Production
data must live in a regular `~/<instance>-prod/data` directory or an
absolute symlink directly to a real `~/disk/<instance>` directory,
never in scratch storage or another instance's folder. Development
uses its own regular directory and never symlinks or points `--data`
into `~/disk` or any `~/*-prod` directory. `server/data-path.ts`
enforces this rule at server startup, migrations and deploy. Tests use
fresh temporary data directories. Deploy checks run on copies and stop
before the swap or cleanup if a candidate or archive holds `data` or
an env file.

Use `apiCall` in `server/apiUsage.ts` from the first external API call.
Record each attempt separately, including failures and retries, so we
can count calls and diagnose blocks after server logs rotate away.
For paid calls, record the billable units, unit price and currency when
known. Use fixed operation names. Keep URLs, credentials, private messages
and request and response bodies out of usage records. Store valuable
responses separately as application data.

Start each source file with a comment that says why the module exists.

Ids come from `tid()`, secrets (sessions, tokens) from `secretId()`.
Never use UUIDs or a hand-written random string. Raw random bytes are
only for crypto keys, IVs, salts and protocol fields.

Use the shortest code that keeps the risk acceptable. Estimate the number
of guesses possible during its lifetime after rate limits, including
multiple sources. Multiply by the number of live codes and divide by
32 raised to the code length for an upper bound on the chance of any hit.
Weigh the harm of a hit and how easily it could go unnoticed. A visible
new device and a silent reader of private data carry different risks.
Four base32 characters have the entropy of six digits.

Encode alphanumeric ids and codes in Crockford base32: write lower
case, read leniently (any case; o as 0; i and l as 1).

Store and send data as ASON. Use UUIDs or JSON only where an external
system's protocol requires them.

Stack: Bun, bun:sqlite, TypeScript. Format with `bunx oxfmt`.
Typecheck with `bun check`.

## Writing

Write prose for humans to read on the first pass. Every sentence must
have a clear reason to exist, say something concrete, and state it
concisely and unambiguously.

Use complete sentences with explicit subjects, articles, and verbs
instead of telegraphic fragments ("headlinese"). Avoid garden-path
sentences: human readers are likely to misunderstand them (e.g., "Design
draft for review, not a reference for a running service." makes "Design"
look like either a noun or a verb; write "This is a draft spec for
review, not a reference for a running service.").

Keep one consistent perspective within a section or list: do not mix
instructions for the author with instructions for the reader or end
user.

## Specific coding details

Read `STYLE.md` before working on the UI.

Reference rules for agents (humans can skip this section).

Open every SQLite database with `PRAGMA busy_timeout=5000;` BEFORE
`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;`. Without
`busy_timeout` set first, concurrent openers crash with
`SQLITE_BUSY_RECOVERY` during WAL initialization/recovery; without
WAL+NORMAL, the default mode waits for the disk on every write
(35 ms per UPDATE measured on a network volume) and blocks the thread
meanwhile.

### Security rules

Read client IPs behind Caddy from the last `X-Forwarded-For` entry only
when the socket peer is loopback, and never trust `X-Real-IP` because
Caddy forwards a client's `X-Real-IP` header untouched. Strip `X-Real-IP`
in `ops/Caddyfile` (`header_up -X-Real-IP`), and pass the real client IP
explicitly whenever an internal handler (such as an MCP router) invokes
the app router so rate limits never collapse onto loopback.

Name the browser session cookie `s` (accepting legacy `session` as a
fallback when migrating an existing app and clearing both on logout)
with `HttpOnly; SameSite=Lax; Path=/` and `Secure` in production. Send
`Strict-Transport-Security: max-age=31536000` in production from both
the server and `ops/Caddyfile` (`.dev` domains enforce HTTPS at the TLD
level, while `.fi`, `.com`, and other domains depend on HSTS). Set
`X-Content-Type-Options: nosniff` on API, static, SSE, and file
responses, and set `Referrer-Policy: same-origin`,
`X-Frame-Options: DENY`, and `Content-Security-Policy` (with
`frame-ancestors 'none'`) on HTML responses. Use `?` prefixes in
`ops/Caddyfile` `header` blocks so Caddy supplies security headers on
502/503 proxy error pages without duplicating headers the app already
sent.

Enforce CSRF checks on every mutating route without Bearer
authentication, including `public`-routed and anonymous-owner writes.
Reject `Sec-Fetch-Site: cross-site`, parse `Origin` with `URL.parse()`
so malformed values such as `Origin: null` return `403` instead of
`500`, require a same-host `Origin` on every cookie write, and reject
foreign `Origin` headers on non-Bearer writes. Require
`Content-Type: application/json` or `application/ason` on non-empty
JSON/ASON bodies (returning `415` for `text/plain` or missing types),
and stream-cap every request body with `readBytes()` before buffering so
oversized JSON, image, or file uploads fail with `413` before exhausting
memory.

Key authenticated write rate limits by user rather than IP so people
behind shared Wi-Fi or NAT never collide. Enforce both per-IP and global
rate limits on short-code redemptions (pairing codes, device codes, and
OAuth codes) so distributed guesses across many IPs cannot beat the code
entropy, and tighten limits on password changes and sensitive account
routes. For expensive AI or upstream work, bound concurrency per user
(and serialize low-credit accounts to one in-flight call) alongside a
global upstream cap instead of a tiny global slot pool that lets one
user starve everyone else.

When an app supports email addresses, never bind an unverified address
uniquely to an account and never let an unverified address sign in.
Store pending addresses non-uniquely until confirmed by a one-time code;
multiple accounts may hold the same pending address without blocking one
another. When another account has already verified an address, return
the exact same HTTP response and notify the real owner by email instead,
which prevents squatting, pre-hijacking, and verified-email enumeration.
Send sign-in codes only to verified addresses, asynchronously so
response timing never reveals whether an account exists.

Before fetching any user-supplied or external metadata URL (such as
OAuth client metadata, remote MCP servers, or webhooks), require
`https:`, resolve DNS and block private, loopback, CGNAT, link-local,
ULA, multicast, and `::ffff:` IPv4-mapped IPv6 addresses, connect
directly to the checked IP (DNS pinning), set `redirect: 'manual'`,
stream-cap the response body, and rate-limit outbound lookups. For
remote MCP or OAuth connections, bind service calls to the entered
origin and OAuth calls (including revocation) to the verified issuer's
origin; always delete the local connection row in SQLite before
attempting remote revocation and treat remote revocation as best-effort
so a broken or hostile service can never block a user from removing it.
Sanitize and cap remote metadata (client names, `serverInfo.name`) to
one short control-character-free line before storing or showing it,
persist in-flight OAuth approvals in SQLite rather than memory, and
prune unused dynamic OAuth client registrations on a schedule. For local
MCP servers, cap request body size, JSON-RPC batch length, and per-user
request rate.

Verify file view access (`mayOpen`) whenever a user attaches an uploaded
file to a record or profile photo so other users and former members of a
private channel cannot steal or re-expose private or unsent files. Serve
every `/files/` response with
`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; sandbox`
and `X-Content-Type-Options: nosniff`, and force PDFs and all
non-image/non-video types to download with
`Content-Disposition: attachment` instead of opening inline on the app
origin. Rate-limit uploads per user and prune unattached uploads older
than 30 days on a schedule while leaving attached files, profile photos,
and custom emoji intact. On public upsert endpoints (such as waitlists),
never let an unauthenticated repeat submission overwrite the original
submitter's primary fields, and rate-limit per target key across IPs.

Cap open SSE streams per IP (`maxStreamsPerIp`), wrap every
`controller.enqueue` and `controller.close` in `try/catch` with
idempotent teardown so one broken connection never stalls broadcasts or
keepalive timers, and isolate per-tab server state by user ID. On iOS,
keep App Transport Security enforced (at most `NSAllowsLocalNetworking`
for local development, never `NSAllowsArbitraryLoads`) and store session
tokens in Keychain with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`.

In the web client, trap and wrap `Tab` / `Shift-Tab` across visible
focusable descendants of the topmost open `dialog:modal` so focus
never escapes to `document.body` or lands on the `<dialog>` container
itself in WebKit or Safari.

Web client stack: Solid 2 (RC) with Vite and `@solidjs/vite-plugin` in
client start mode, as in Ghost. `src/App.tsx` holds the app,
`src/Document.tsx` holds the page shell, each screen is one file in
`src/routes/`, shared parts go in `src/components/`, and logic without
UI goes in plain `.ts` files in `src/lib/`. `./dev` serves the client
through Vite, so style and component changes show at once without a
reload. Each component is one `.tsx` file with one exported component.
Read props as `props.x`, never destructure them.

Web data: one source of truth per fact, everything else derived. The
live store owns the data; a view never copies it into its own
`createSignal`, because a copy goes stale when a live event changes the
source. Derive with a function or `createMemo`, and keep only data the
source lacks in a local signal, merged inside the memo. No writes in a
memo or effect compute; write in handlers, `onSettled` or the apply half
of `createEffect(compute, apply)`.

Web CSS: plain CSS, no frameworks. Each component has one CSS file next
to its `.tsx`. Its root element has a class named after the component in
PascalCase, and every rule nests under it with the child combinator
(`.Chat { > .title {...} }`). A component styles only its own direct
children or its own class names, never bare nested element selectors
(`.Chat header`), because they leak into components nested in it, like
a sheet. State is a class on the element (`.mine`, `.picked`). All
colors, radii and type sizes are custom properties in `src/global.css`.
Before deleting a CSS rule, grep every client for its class names; a
rule removed with one view can still style another view.

Once per session, before writing or reviewing SolidJS, read the installed version's
`node_modules/solid-js/skills/solid-2.0/SKILL.md` and
`node_modules/solid-js/CHEATSHEET.md`. SolidJS 2.0 differs from SolidJS
1.x and React, especially in how writes and effects run (no `onMount`,
no one-argument `createEffect`, no `solid-js/store`).

A dialog or menu is a component in the tree, shown by a signal through
`<Show>`; short questions from handlers go through
`await confirmDialog()`, which passes only text. Never build JSX in an
event handler, after an `await` or in an effect's apply half: its
reactive parts have no owner, leak and warn `NO_OWNER_EFFECT`, or halt
Solid with `PRIMITIVE_IN_EFFECT_CALLBACK`. Render changing content
through `<Show>` or `<For>` instead of `replaceChildren`. Keep the dev
console free of Solid warnings.

In the SolidJS web client, every controlled `<select>` whose
`<option>` or `<optgroup>` children are rendered dynamically
(`<For>` / `<Show>`) must set `selected={...}` on each `<option>` AND
sync `el.value` in a `createEffect` tracking both the selected value
and the options list, because replacing `<option>` DOM nodes resets
the browser's `selectedIndex` to `0`.

For web keyboard shortcuts, use `Cmd` (without `Ctrl`) on macOS and
`Ctrl` elsewhere rather than `e.metaKey || e.ctrlKey` so macOS Emacs
editing keys (`Ctrl+A/E/K/B/L/P/N`) stay free; never intercept
browser-owned shortcuts (`Cmd/Ctrl+L`, `R`, `T`, `W`); and never
hijack editor keys in capture-phase listeners when an editable
element is focused.

In any web screen with a primary composer or message input, wire
`typeToFocus()` from `src/lib/dom.ts`: printable keys and `Backspace` typed
outside editable fields and open `<dialog>` elements (without `Ctrl`,
`Cmd`, or `Alt`, not composing, and leaving `Space` on focused buttons
and links intact) focus the active visible input with
`{ preventScroll: true }` so the key lands directly in it; global
paste forwards clipboard files/images to the active input (via a
cancelable `paste-files` event) before falling back to inserting
plain text at its caret; desktop auto-focuses the
composer on channel open/join (never while another text field has
focus, such as search being emptied) while touch (`pointer: coarse`) does not;
and arrow keys stay native except plain `ArrowUp` on an empty composer
edits the newest own message.

Keep one source of truth for the deployed web version: `scripts/build.ts`
reads the current git commit inside every build, embeds `BUILD_VERSION`,
and writes the exact same value to `dist/version.txt`, while the server
reads `dist/version.txt` dynamically (falling back to `git HEAD` only
when no build exists). Never compute client and server versions
independently at process startup, or reloading after an update can leave
the update pill permanently stuck.

Always serve the app's HTML page shell (`/index.html` and app routes)
with `cache-control: no-store` (never `no-cache`) and hashed `/assets/*`
files with `cache-control: public, max-age=31536000, immutable`, in both
`server/static.ts` and `starter/server/static.ts`, because a stored
shell after a deploy requests deleted JS bundles and leaves the app
blank. Log static shell loads and all 4xx/5xx static responses in
`server/app.ts`. Keep the inline boot guard (`src/lib/boot.ts`) in
`src/Document.tsx` and `starter/src/Document.tsx` so failed asset loads,
startup crashes, and hung boots report to `POST /api/client-log`,
auto-reload once on a missing asset, and show a visible recovery screen
instead of a blank page. Never leave an initial auth or startup check
without a timeout and visible retry state.

In web CSS, never transition the `background` shorthand between a
`linear-gradient` and a solid color, because `background-image` drops to
`none` immediately while `background-color` interpolates from
`transparent`, flashing the background underneath; keep a solid
`background-color` at rest, keep any subtle sheen as a constant
translucent `background-image`, and transition only `background-color`.
For `:focus-visible`, turn the control's 1 px border bright (accent on
fields and plain buttons, `--fg` on filled primary buttons), with a
`forced-colors: active` outline fallback; never a blurred, translucent
or wide `box-shadow` halo (it looks out of focus on phones) and never
an offset `outline` outside an existing border. Touch devices have no
keyboard focus: put every button and link `:focus-visible` style inside
`@media (hover: hover)`, because a dialog that focuses a button on open
shows its focus style after a tap; only text fields show focus on touch.
Set `-webkit-tap-highlight-color: transparent` on buttons and links.
Keep `:active` fills on touch for press feedback (`src/App.tsx` adds
an empty passive `touchstart` listener, without which iOS Safari never
applies `:active`), but put `transform` nudges inside
`@media (hover: hover)`. Give any focusable link or button
that wraps a rounded image or media element `display: block` (or
`inline-block`) and the same `border-radius` as the media inside it so
its focus edge matches the rounded corners. Never use an
offset `box-shadow` as a drag insertion indicator on rounded elements
(it curves around their corners); draw a straight `::before` or
`::after` bar centered in the gap instead. Give any `position: fixed`
or `absolute` element centered with `left: 50%` and a `-50%` translate
`width: max-content` and a `max-width` that fits the viewport, because
its shrink-to-fit width otherwise stops at the right edge and wraps
text at half the screen width. Put every `:hover` style inside
`@media (hover: hover)`, because iOS applies `:hover` to whatever a
finger touches, including at the start of a scroll, and keeps it
until the next tap elsewhere. Keep adjacent
pane headers and footers full-bleed at matching heights so horizontal
dividers meet the vertical seam cleanly. Anchor fixed top overlays that
float over the pane header (such as `.pill`) to
`env(safe-area-inset-top)` and vertically center them on
`(var(--pane-head) - 1px) / 2` (using `translate: -50% -50%`) rather
than a hardcoded `top` offset, so they stay clear of the iOS status bar
and align with the header text beneath them.

On phones, view changes slide like a native app: a deeper view comes in
from the right and Back moves it out to the right.
Route every web view change (push, replace, Back) through `slide()` in
`src/state.ts`, which wraps it in `document.startViewTransition` and picks the direction
from view depth; keep the motion itself in CSS. Skip the slide when the
`popstate` event has `hasUAVisualTransition`, because the browser's
own swipe Back already animated. Code that acts on the new view awaits
the navigation, because the view changes one frame later.

In a thread summary, let the browser allocate space for all labels and
controls before counting the avatars that fit. Check a busy thread with
unread replies at phone width. Neither the row nor the channel may scroll
sideways.

Serve every user photo in the size its display needs: `photo` (192 px)
for avatars beside names, `photoLarge` (1024 px) only in full profiles
for the profile page and zoom. Every photo source (uploads, mirrors,
imports) goes through `photoSizes()` and `savePhoto()` in
`server/files.ts`; never put a large file in lists of people.

In the web client, format every shown time in a reactive expression that reads
`state.clock` (keeping the data it formats), so changing the Clock
setting updates times already on screen, never only newly drawn ones.

Keep web text selectable by default. Disable selection only on controls
or where a gesture conflicts with selection, such as a touch message
row with a long-press menu. Keep editors selectable and offer Copy in
menus for copyable content. Never clear selection in JavaScript.
In SwiftUI, use `.textSelection(.enabled)` outside long-press rows.

Never gate a web `click` handler on coordinates recorded by an
element-local `pointerdown` listener: on iOS Safari, touch-target
fuzzing can deliver `click` to an interactive element whose
`pointerdown` landed outside it (leaving stored coordinates stale or
zero), and keyboard or assistive clicks fire without `pointerdown`.
Track mouse drag selection on `window` instead. Touch long-press
handlers on container rows (such as `MessageRow`) must skip
`[role="button"]` alongside native `button`, `a`, and `textarea` so
nested custom interactive controls are not hijacked by the row menu.

In `server/validate.ts`, `''` and `null` count as missing (`undefined`
in `.optional()`), so in `PATCH` endpoints where an empty string clears
a field while omitting it preserves the current value, use a custom
`Schema<string | undefined>` that preserves `''` instead of
`v.string().optional()`.

iOS 26 and newer blur the top edge of Home Screen web apps. Two
things cause it: the `black-translucent` status bar style, and content
that scrolls under the status bar. Never set
`apple-mobile-web-app-status-bar-style`. Keep the empty `.status-strip`
first in `<body>` in `src/Document.tsx` and its rule in `src/shell.css`:
an 11 px fixed strip in `--bg` with `background-clip: text`, so WebKit
reads a solid page color there and skips its blur. Keep both when you
rewrite or port the page shell. When someone reports a top blur or
gradient, check these two causes first.

For full-height web app or chat shells, keep the shell in normal
document flow at `height: 100%` inside `html:has(.app)` with
`height: min(100lvh, calc(100% + env(safe-area-inset-top)))` (fixing
WebKit bug 301108 in iOS Home Screen web apps while still shrinking on
Android `interactive-widget=resizes-content`) and
`overscroll-behavior-y: none` so the outer shell never rubberbands into
blank space when iOS `body` carries the 1 px status-bar tap overflow.
Set `touch-action: pan-x pinch-zoom` on the app's document root only.
Overscroll protection stops bounce, but a drag can still undo the keyboard
pan within the page's scroll range. Keep vertical touch scrolling in the
inner panes. Verify that a drag on the reply box cannot move the page
after the keyboard pans it, and that the message list still scrolls.
Never use `position: fixed`, `100dvh`, or per-frame `visualViewport`
chasing on the chat shell, because iOS animates keyboard and
QWERTY-to-Emoji pans on its compositor thread and JavaScript chasing
trembles. Give every scrollable web pane (`.sidebar-body`, `.timeline`,
`.thread-timeline`, `.settings-body`, `.search-scroll`, `.profile-body`,
and any new pane) `min-height: 0`, `overscroll-behavior-y: contain`, and
at least 1 px of vertical overflow on iOS WebKit (`min-height: calc(100% + 1px)`
on its inner wrapper or a `calc(100% + 1px)` `::after` sentinel inside
`@supports (-webkit-touch-callout: none)`) so even short or edge-scrolled
lists stay contained inside the pane instead of chaining drags to the
outer shell. Bottom-align that wrapper's content
(`justify-content: flex-end`): `--kb` top padding arrives in one step at
keyboard open, and on top-aligned content it pushes visible items down
and back up. Use `trackKeyboard()` from `src/lib/dom.ts` to set `html.kb`
and `--kb` for top scroll padding and keyboard pan settling, and keep
touch inputs at `font-size: max(16px, 1rem)` so iOS Safari never
auto-zooms on focus. In iOS Safari browser mode (outside standalone or
fullscreen), give `html.kb:has(.app) body::after` 200 px of block height
so `visualViewport.height` is not clamped to `doc.scrollHeight - scrollY`
when shrinking from Emoji back to ABC; reserve `body::after` for this
headroom (put fixed overlays such as the dev stripe on `body::before`),
compute pan targets from the `.app` and active `.Composer` bottom in
document space rather than `doc.scrollHeight`, wait 320 ms after keyboard
growth before panning so JavaScript never collides with Safari's native
Emoji pan, and unpan on keyboard shrink with a 320 ms settle check. Wire every scrollable web pane with
`topJump()` and `onHeaderTopTap()` from `src/lib/dom.ts` and pass
`onTopTap`/`isTopJumping` to `trackKeyboard()`: on iOS WebKit
(`@supports (-webkit-touch-callout: none)`), give `html:has(.app) body`
`height: calc(100% + 1px)` and `padding-top: 1px` so `window.scrollY`
parks at `1` while idle and an iOS status-bar tap (idle or frame-1 with
the keyboard open) scrolls the active inner pane to its top. Pause
older-page loading while a top jump is in flight so prepends never
cancel a smooth scroll or shift a fade jump, and never mark unread
messages read on an upward top jump.

In Swift, never parse Server-Sent Events (or any protocol where blank
lines delimit frames) with `URLSession.AsyncBytes.lines`, because
Foundation's `AsyncLineSequence` drops empty lines; iterate raw bytes
and split on `\n` (stripping trailing `\r`) instead.

In Swift, assign pre-encoded path segments to
`URLComponents.percentEncodedPath`, never `URLComponents.path`, because
`.path` percent-encodes `%` a second time and breaks URL-encoded emoji
or other path parameters.

In SwiftUI, moving a view with a finger must never change its layout.
On iOS, move content that ignores the safe area, or a paged `TabView`,
with a `GeometryEffect` through `.ignoredByLayout()`, never with
`.offset`: an offset gives pages a new safe area and height on each
drag step and makes the photo shake. Read a drag in a stationary
coordinate space (the window, `.global`, `clientY`), never in the view
it moves, and sample positions during the drag in tests. Remove buttons
that hide during a drag from the view tree (`if`) instead of hiding
them with `.opacity(0)`, which can leave them visible but dead to taps
after snapping back.

Clients skip change types they do not know, so the server can add new
ones.

In the SolidJS web client, never pass an object read from the store
(`state.*`) to `reconcile` or an `upsert*` helper; reconciling the
store's own proxy onto itself clears its fields (it zeroed a channel's
unread count on every open). Reconcile only fresh server data.
Never compare a stored object to its original by identity. The browser
wraps it in a proxy, even when the server-side test runtime does not.

When jumping to a message, load its page and position it on screen before
recording reads. Never show the newest page first: doing so marks unseen
messages as read. Start the highlight timer on the rendered frame so a
slow render cannot consume the highlight interval.

Channels and threads show unread state with the same parts (the unread
line and pill in `UnreadLine`, the count on `JumpLatest`); never give
one view its own variant.
Web channels and threads must share `timelineReader` so a manual unread
mark protects that message from plain touches and scrolling for 3 seconds.
A direct interaction reads through its target, never through later visible rows.
A manual unread protection ignores only incidental touches; an explicit
forward gesture always reads. Use the same bottom threshold for reading
and dismissal. A new gesture may stop further reads but must not strand
a confirmed read's marker at the bottom.
Queue only forward progress and discard queued reads on a manual pause so
an earlier automatic read cannot undo a later manual mark.
When inserting an unread line at the bottom of a fully loaded timeline,
keep the bottom anchored so the line cannot push the last message out of view.
Mark as unread keeps the marked message itself still, never the row above
it, so a tall message cannot slide out of view. A scripted smooth scroll
keeps its target until it arrives or the reader takes over; never let a
mid-flight distance threshold cancel it. Check both with a message taller
than half the screen.
Only forward gestures and message interactions advance channel reads. Opening, resizing
and receiving messages do not. Measure the anchored edge during divider
animations because regrouping can change a message's header height.
Check text positions from the first frame of a divider move or dismissal,
both midway through the channel and at the bottom. Keep exit copies in
stationary coordinates. Use the same visible span for drawing and retracting
lines. With reduced motion, check both directions for fades without movement.
Measure both line lengths and the rendered label in consecutive frames
for both moving and dismissing the marker. Computed opacity alone does
not show what reached the screen.
Position overlays on their own layer so they never change the offset
parent of messages. Check that the offline banner preserves screen positions.

Read-as-you-go must treat reaching the bottom of a fully loaded timeline
as reading everything, never rely only on per-message visibility
(fractional pixels can leave the last message "unseen" forever). A
cached timeline view must decide its scroll position each time it is
shown again (restored place, unread line, or bottom), because
reattaching a DOM node resets its scroll. A scroller that holds a
reading position (bottom or anchor) re-applies it whenever its content
or the scroller itself changes size, because mobile browser toolbars,
the composer and the keyboard resize it without any DOM change. A
hidden scroller (detached, or `display: none` under a covering view) has
no layout and reads as "at the bottom" with height 0: scroll, resize and
read handlers must ignore it, and so must a scroller whose content has
not loaded yet (a thread opened before its replies arrive), and a view change that keeps the same
scroller (opening or closing a thread) must not remount it.

In web and iOS client actions that update derived counts after an HTTP
write, never compute a delta (`++`/`--`) from state captured before
`await`, because live SSE changes can arrive before the HTTP response
resolves and double-apply the change; compare against the store's
current state after `await` (inside the same store update), or use the
authoritative value from the server.

In interactive CLI loops built with `node:readline`, close the
`readline` interface before running each command (preserving its
`history` array) and recreate it for the next prompt, because
`readline` holds `process.stdin` in raw mode even while paused and
breaks child processes (`stdin: 'inherit'`) and secondary prompts. For
hidden input such as passwords, read `process.stdin` in raw mode
(`setRawMode(true)`) and restore `wasRaw` on exit instead of spawning
`stty -echo` with synchronous `prompt()`, which hangs in raw mode and
leaves terminal echo disabled on interrupt.

In web UI hover popovers (cards, tooltips), never suppress a hover
trigger just because a side panel already displays the same item (the
control looks broken when hovered), never open a tooltip when its text
is empty or whitespace-only, and anchor message-scoped hover popovers
clear of the hovered message's text (above the message, below the
message, or beside it) rather than below the header over the message
body.

In web CSS where the base `button` rule sets `justify-content: center`,
any left-aligned flex `<button>` must explicitly set
`justify-content: flex-start` (and `align-self: flex-start` inside a
flex column when it should not stretch full-width).

Parse inline links and `@mentions` together with URL spans taking
precedence (`messageParts` and `mentionNames` in `shared/chat.ts`, and
matching URL-first span exclusion in Swift): allow only validated
`http:` and `https:` URLs, trim trailing sentence punctuation and
unmatched closing brackets while keeping balanced brackets inside URLs,
and never let `@username` matches split a URL path.

Mentions keep pointing at the same person across renames: change a
username only through `renameUser()` in `server/chat.ts`, which also
rewrites that person's `@mentions` in stored messages. A rename records
one `user` change, never one change per message; each client rewrites
that person's mentions in every copy it holds (timelines, threads,
caches, pins, search) and refetches a message where the new name is
already another mention's. The server marks that user change
`renamed`; clients count these (never infer a rename from what they
hold, and never keep only the last user change, which a batch
overwrites), reload server-side views (pins, search with as many
results as shown, Activity, suggestions) on each. Every reloadable view
lets only its latest request write (one counter across new queries,
refreshes and next pages), and only the latest refetch of a message
writes, never after a newer change to it. iOS leaves a channel out of
the offline cache while one of its messages waits for a refetch. Count a message as unread only
on the change marked `created`, never because the client did not hold
it. Look usernames
up by `username_key` (`usernameKey()`), never by `username`, because
SQLite's `NOCASE` folds only A to Z.

Persist each web send before clearing the composer. Show its status
inline and reconcile with the confirmed message by nonce, never by text.
An uncertain upstream write must not retry automatically without
end-to-end idempotence.

Relay writes to an outside service go through the same chat function
as local writes: it validates once, then dispatches to the database or
the relay. The plugin runs each relayed write in its event queue, and a
retried post with the same nonce never posts twice.

In mirror plugins, pre-populate known channel names before importing
history and resolve unmirrored referenced IDs (channels as well as
users) through the upstream API with caching, treating empty labels
(such as `<#C123|>`) as missing (`||`, never `??`) so imported messages
never store raw outside IDs or bare `#`.

A mirror plugin passes every outside text it stores (message text,
preview titles and texts) through one markup converter, which also
turns links to mirrored content into links here.

A mirror stores each outside value as it is. When a local field rule
is narrower than the outside service, widen the rule in the app's own
part, never strip or transliterate the value in the mirror.

When refreshing mirrored reactions, keep unchanged rows so their live
reaction times survive changes to other reactions on the same message.

After importing history, sync membership and seed missing thread watches
from the stored conversation. Never wait for a live reply to start
tracking a participant or send historical pushes.

In mirror plugins, a catch-up sync (at startup or on reconnect) only
moves per-person state such as read positions forward; only live
outside events may move it back, because the outside service can lag
behind changes made here.
Sync channel and watched thread positions separately. Check partial
reads, Mark as unread and reconnects in both directions. Never send an
imported read back to its source.

When a badge counts individual messages but a list groups them, show
how many unread messages each group contributes. Check that the counts
add up even when newer reactions appear.

Check keyboard hints with no pointing device as well as with a mouse.
A keyboard-only browser can report `pointer: none`.

After a startup redirect, load the destination from the updated URL.
Check the visible content as well as the address, because Solid can
still return the previous path immediately after a store write.

Close every web `EventSource` on `pagehide` and reopen it on `pageshow`
when `e.persisted` is true. Without `pagehide` cleanup, browser bfcache
keeps old SSE streams open across navigations and exhausts the
6-connection HTTP/1.1 per-origin limit, freezing later requests.

In browser checks, wait for the view transition to finish before
simulating a keyboard pan. Verify where the touch actually landed.
A hit test before dispatch cannot confirm that.

## Tests

Before asking someone to reproduce a bug in their browser, read and
adapt the one-tap example: [page](examples/browser-test/index.html),
[browser test](examples/browser-test/check.ts) and
[report receiver](examples/browser-test/receive.ts). Use the actual app
code and sample data. One **Run test** tap must reproduce the action,
check what stays visible, show a large PASS or FAIL and send the result
with a test-page image on failure. Require another tap only if the
interaction needs it. If only the user can judge, let Yes and No send
the answer. Keep private data out of the page and report.

Run `bun examples/browser-test/receive.ts <Hal file directory>` in the
background on the sharing host. Open the generated page through Hal's
signed-in file link. Verify delivery with `#verify` and `#verify-fail`
and check that the image shows the same content at the same scroll
position. Send the plain link first, then the button
name. Read the incoming report and continue without waiting for a reply.

Skip code tests for documentation-only changes. For code changes, run
`./test` (typecheck and unit tests). For shared routes, payloads or
client flows, run `./test --all` instead. It includes the fast checks
plus smoke and browser checks. Full and browser checks must build into `dist-test`,
never into the web bundle served by a running deployment.

Tests are maintenance debt; add one only if it catches a plausible
regression worth its cost. Keep full suites for self-contained modules
that could be libraries, for contracts between parts (API, stored
data, sync) and for trust boundaries. Write no tests for experimental
code; all UI code starts experimental.

Give prefix search tests their own distinct prefix so earlier fixtures
cannot fill a limited result list and hide the expected match.

Tests never use the network. Delete a flaky test; never retry it,
lengthen its timeout or skip it. Test behavior, not source text.
When checking a posted message, wait for its confirmed row with a server
ID. The pending row appears before the server confirms the post.

## Git

Commit as soon as each change works and is verified; don't leave
finished work uncommitted. Several agents share this checkout, so
stage and commit only your own changes: name files explicitly (never
`git add -A` or `.`), and when a file also holds someone else's
edits, stage only your hunks.

Wrap commit messages at 72 columns. End with these trailers:

    Implemented by: <model id>
    Session: <session id>

After every commit, run `git pull --rebase` and `git push`. Deploy only
when the running app changes, including published files. Run `./deploy` in
its own shell call with `unsafeToStop: true` so it is not
interrupted mid-swap.

The repository is public. Never write a private host name or a path on
someone's machine (a home folder, a checkout) into a file, a commit or
a commit message. Use example.com in examples.

## Secrets

Secrets live in gitignored `.env.dev` and `.env.prod` (mode 600),
which hold only secrets; `config.ts` reads them. Never read them,
print them or log their values; the server logs only the names of
missing keys.
