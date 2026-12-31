# Decisions

By topic. Each entry: the decision, then the reason when it is not
obvious.

## Environments

- Production only by default, at `<service>.<root domain>`; it may
  move to its own domain later. A dev environment is optional, made
  only when a change needs testing outside production, at
  `dev.<service>.<root domain>`. A `/dev` path is out: absolute URLs,
  cookie paths and the service worker scope break.
- One flag, `--prod`, for local commands (`./dev`, `./run`, `./build`,
  `./cli`); without it they run as dev. `./deploy` defaults to
  production (`./deploy` or `./deploy --prod`) and uses `--dev` for an
  optional dev instance.
- Only `./deploy` publishes web files. It moves the candidate bundle
  into `web-release/` before activating the release. Builds, tests and
  watch mode write elsewhere, even in the running checkout.
- Dev builds must not pass for production at a glance. They keep the
  production theme and add orange markers; `STYLE.md` lists them.
- Data and secrets live in the home folder, or on a mounted disk when
  large; never in `/var/lib`.
- Configuration for every environment is in the committed
  `config.ts`. Secrets are in gitignored `.env.dev` and `.env.prod`:
  secrets only, no configuration. `config.ts` reads them; Bun's
  automatic `.env` loading is not used, so keys stay out of
  `process.env` and child processes.
- Running locally against production: copy `.env.prod` and run with
  `--prod`.

## Example app: Hello (channel chat)

- The boilerplate keeps a full chat app on purpose instead of starting
  from a blank shell. Most projects built from this boilerplate are chat
  apps (such as Ghost, Ping, and Hal), and chat apps have repeatedly
  been hard to get right because live sync, catch-up after sleep,
  keyboard focus, offline caching, and message timelines all fail in
  subtle ways. A new chat project keeps and adapts Hello instead of
  repeating those bugs, while a project that is not a chat removes the
  chat layer (see `NEW-PROJECT.md`) and keeps the shared foundation.
- Ship **Hello**, a usable real-time chat app like Slack that is public
  and free for anyone to join. People can create and join open channels,
  preview messages in unjoined open channels in read-only mode above a
  bottom join bar, join to post, react, and receive live updates, and
  create private channels visible only to invited members. Keep the chat
  separate from reusable parts such as accounts, file uploads, avatars,
  and sync.
- Guests who open `/` start at the beginning of `#this-is-hello` on
  phones and desktops so they can read the introduction from the first
  paragraph. Direct links and saved reading positions take precedence.
- Channels record their creator as `owner_id` and support a generic
  `replies_only` mode (announcement channels). Only the owner can toggle
  `replies_only`, and while it is on only the owner can post new
  top-level messages, broadcast thread replies to the channel, rename
  the channel, add people, or pin messages; everyone else can join and
  leave silently, react, and reply in threads. Empty-thread root
  messages in a replies-only channel show a one-tap "Reply in thread"
  strip so visitors on phones and desktops can start a thread directly.
- The boilerplate does not force a public or private indexing policy.
  `config.crawlable` in `server/config.ts` selects between a public
  crawlable app (`/robots.txt` allowing crawlers, `/sitemap.xml`
  omitting private channels and empty or near-empty open channels,
  standalone `/about`, `/contact`, and `/privacy` HTML/Markdown pages
  fed by `config.operator`, server-rendered HTML/Markdown in
  `server/public.ts` with no SSR framework, and read-only guest
  browsing of open channels on the web with an in-place Create account
  / Log in modal for interactive actions) and a private app (`Disallow: /` in `/robots.txt`, `X-Robots-Tag:
  noindex`, and no sitemap, while keeping `/privacy`, `/about`, and
  `/contact` reachable with `noindex` for App Store requirements). Hello
  sets `crawlable: true` and exposes its open channels while keeping
  private channels and their files hidden from public pages, sitemaps,
  and non-members; private apps built from the boilerplate must flip
  `crawlable` to `false` and restrict `server/public.ts`.
- Slack-compatible threads (`db/migrations/0012_threads.sql`,
  `GET /api/messages/:id/replies`, `src/threads.ts`, `ThreadView.swift`)
  replace inline quote-replies (reversing the earlier no-threads choice,
  migrating existing inline replies under their root message). Threads
  are strictly one level deep (`threadId` always points to the root
  message, even when replying to a reply). Regular thread replies stay
  out of `GET /api/channels/:id/messages` and appear only in the thread;
  replies posted with `alsoSend: true` broadcast to both the channel
  timeline (with a `replied to a thread:` link back to the root) and the
  thread (with an `Also sent to #<channel>` label). Root messages carry
  a computed `thread` summary (`count`, `lastReplyAt`, and unique
  `participants` ordered most recent replier first) rendered on a
  full-width reply strip whose avatar row adapts dynamically to the
  strip width. Posting or deleting a thread reply records both the reply
  change and a change for the root message so reply strips update live.
  Deleting a root message with active replies keeps the thread readable
  and open to follow-up replies; replying to a deleted message with no
  active replies returns `409 deleted`. Inside a thread, the root message
  and broadcast replies link back to their position in the channel
  timeline (`Open in channel`). On web, the open thread lives in `/c/:channelId/t/:threadId`
  (with crawlable HTML/Markdown pages for open channels) inside a
  resizable right-hand split pane on desktop (min 300 px, max 60% of the
  pane) and a full-screen thread view on mobile; on iOS, threads push
  onto the navigation stack. Search hits and pins inside a thread jump
  directly into that thread and highlight the target reply.
- Push alerts are for personal mentions and replies in watched threads,
  including replies also posted to the channel. The Home Screen badge
  counts unread mentions in joined channels and unread watched replies
  once each, excluding the reader's own posts. The server sends the
  current count with Web Push and live sync. Mirrors notify only for
  new live messages, never for history, edits, or replayed events.
- Web Activity shows unread items first, newest first within each group.
  Each unread thread shows how many messages it adds to the badge. All
  also shows other people's reactions to your messages. They do not
  affect Unreads, the badge or notifications. Imported reactions without
  a known time appear with the original message and show no time. A
  history refresh preserves the times of live reactions. All
  and Threads group replies by thread and open the first unread reply,
  or the latest incoming reply if caught up. Mentions lists each mention
  separately. Unreads works with each filter. Opening the list does not
  mark messages read. Back restores the filter and reading position.
- When the mirror has no thread position, it starts after the later of
  the reader's last reply and the last reply older than 24 hours. History
  imports never send alerts or overwrite existing positions.
- Read positions and `Mark as unread`
  (`db/migrations/0013_read_positions.sql`, `PUT /api/channels/:id/read`,
  `PUT /api/messages/:id/read`): each member stores one read position
  per channel (`members.last_read_id`) and per watched thread
  (`thread_reads`), compared by message ID order. Like Slack, only
  watched threads count as unread (the root author, repliers,
  `@mentioned` users, and anyone who marked a reply unread), so busy
  channels do not flood readers with thread noise. `Mark as unread` is
  the feature Antti relies on most, so it sets a sticky `marked_unread`
  flag. On web, channels and threads share the same reading rules:
  touching a message reads through it. For 3 seconds after Mark as unread,
  a plain touch on that message and ordinary scrolling do not resume reading.
  A newer message, a long press, or an action such as a reaction or reply
  counts immediately. Reopening ends the pause. Time alone never reads.
  On native iOS, the flag blocks automatic reading until the reader
  marks the conversation read or posts there. Clients pin the `New`
  line at the read position on entering a channel or thread.
- The web channel unread line (decided with Antti in a clickable
  simulator, 2026-12-11): a channel is read as you go (each fully seen
  message, and everything at the bottom) rather than all at once at the
  bottom, so the counts go down while reading and leaving halfway keeps
  the rest unread. The line's pill reads `New messages · Mark read`
  with no number, and the down button carries the only count, because
  two numbers that disagree confuse. The pill stays even when the line
  is below the screen: it goes to where reading starts, while the down
  button goes to the newest message. The unread color is blue
  (`light-dark(#2a75dc, #5a9ef5)`); red reads as danger and unread is
  not. Opening a channel alone leaves it unread. A forward scroll,
  a 24 px upward swipe at the bottom, or a downward wheel gesture
  advances reading. At the bottom the line waits 150 ms after scrolling
  stops and fades over 200 ms. A second touch restarts the wait on release.
  After Mark as unread, a plain touch on the marked message leaves it
  unread for 3 seconds, but a forward swipe or wheel scroll reads at once.
  Reading and dismissal use the same bottom threshold (under 40 px), and
  a late read confirmation also triggers dismissal at the bottom.
  The scroll place is remembered for 10 minutes,
  in memory only. At the
  bottom, marking a message unread moves older messages up so the last
  message stays in view. Motion:
  only the messages between the old and new line positions slide
  (200 ms). When the reader moves the line or taps Mark read, the old
  line retracts evenly to the label edges (200 ms) as the messages start
  sliding. A replacement line draws outward at the same time. The label
  fades in and out evenly over 200 ms each way. Newer text stays still.
  Reduced motion keeps only fades.
- Open questions about the unread line, noted for later: tapping
  `New messages` means something different after reading some, leaving,
  and coming back (the line then marks a later place); and it jumps to
  the first unread message even after reading 95 of 100, since the
  pill marks where reading started.
  Counts are computed per request in SQL (no stored
  counters to drift); the change log carries `member` and
  `thread_read` changes only to the reader.
- Authors can edit or delete their own messages, and members can rename
  joined channels. Edited messages show an `(edited)` label; deleted
  messages stay in place as a `Message deleted` tombstone with cleared
  text, files, and reactions so history and change-log catch-up stay
  intact.
- Creating, joining, leaving, renaming a channel, adding a member, or
  pinning or unpinning a message each record a system message
  (`created`, `joined`, `left`, `renamed`, `added`, `pinned`, or
  `unpinned`) authored by the acting user and rendered with muted body
  text (`added` stores the added user's display name or username at that
  moment; `pinned` and `unpinned` have empty `text`). Members can react
  to system messages, but cannot reply to, edit, delete, or pin them,
  and system messages do not send push notifications.
- Pinned messages (`db/migrations/0005_pins.sql`): joined members can
  pin or unpin normal non-deleted messages (`PUT`/`DELETE
  /api/messages/:id/pin`, idempotent), and `GET /api/channels/:id/pins`
  returns a channel's pinned messages newest pin first (guest-readable
  on open channels on public servers, `404` for non-members and guests
  on private channels). Pinning or unpinning records `message` and
  `channel` changes (updating `Channel.pinCount`) and a `pinned` or
  `unpinned` system message with no push notification; deleting a pinned
  message clears its pin and decrements `pinCount` via a `channel`
  change without adding an `unpinned` system message. There is no cap on
  pinned messages, and pins are omitted from static public HTML and
  Markdown channel pages.
- Message search (`db/migrations/0006_search.sql`, `server/search.ts`,
  `server/api/search.ts`): full-text search across visible channels
  (open channels plus private channels the viewer belongs to) using
  SQLite FTS5 maintained by database triggers, with no new dependency
  and automatic indexing of imported history. Search skips system
  messages, deleted messages, and empty text, matches every word as a
  diacritic-insensitive prefix (`ove` finds `oven`), ranks adjacent
  words in typed order first and then newest first, returns 20 results
  per page with no filters, and logs only `q=<N chars>` so query text
  never reaches server logs. Jumping to a search hit (or a reply quote
  or pinned message) fetches a window around that message via
  `GET /api/channels/:id/messages?around=<id>` with `before` and `after`
  cursors so deep history opens directly; while viewing an older window,
  live messages are not appended below it, the round jump-to-latest button or sending a
  message returns to the latest page, and iOS does not save older
  windows to its offline cache. On web, search lives in the URL at
  `/search?q=<text>` (the server serves the app shell at `/search` with
  `noindex`, pushing one history entry on entering search and replacing
  it on later keystrokes so Back and reload work), and `Cmd+F` on macOS
  (`Ctrl+F` elsewhere) opens search and selects the query when no dialog is open.
  Guests and members can also open search from the top-bar magnifying glass.
- Private channels (`db/migrations/0007_private.sql`): a channel is
  private only from its creation (`POST /api/channels` with `private:
  true`), with no conversion between open and private afterward. Making
  an existing open channel's history secret would surprise its readers;
  to get privacy, create a new private channel. Only members see a
  private channel in API responses, change streams, public pages, and
  the sitemap (non-members get `404`). There is no self-join for private
  channels; members add others via `POST /api/channels/:id/members`, and
  leaving removes the channel from the leaver's list. Creating a channel
  whose name matches a hidden private channel still returns `taken`
  (accepted leak). Direct messages will not be built: a private channel
  with two people does that job.
- `@mentions` (`db/migrations/0009_mentions.sql`, `src/mentions.ts`):
  typing `@` in the composer suggests up to 5 channel members (from
  `GET /api/channels/:id/members`, excluding the current user) by
  username prefix or display-name word prefix. Mentions are saved at
  write time on post, edit (replaced), and import, and cleared on
  delete. Real `@username` tokens (any case) highlight in the accent
  color (with a soft accent background when mentioning the reader), and
  posting notifies mentioned users with `<name> mentioned you in
  #<channel>` (including non-members in open channels, never the author,
  never non-members of a private channel, and never on edits). No
  `@channel` or `@everyone`, and no separate "my mentions" list.
- Show a count for each emoji reaction inside rounded pills (matching
  Slack and iOS), with a `+` button beside existing reactions to add any
  standard or custom emoji. Selecting a pill toggles the user's own
  reaction immediately on both desktop and touch. Each reaction includes
  the people who reacted in chronological order; hovering a reaction on
  desktop or long-pressing it on touch opens a compact page-themed
  preview card (`src/emoji-preview.ts`, 48 px image in a 56 px tile)
  clear of the message text showing who reacted and the `:shortcode:`.
  Inline custom emoji in message text render at `1.25em` inside normal
  selectable text so drag-selection and copy-paste glide across them; a
  tap or long-press on touch (or hover pause / click on desktop, never
  while dragging to select text) opens the same compact preview with any
  aliases sharing the image file.
- Keep message history uncluttered: on desktop web, hovering or focusing
  a non-deleted message reveals a compact floating action bar at its top
  right with three quick emoji reactions (`👍`, `👀`, `❤️`), `Reply in
  thread`, and `More actions` (plus right-click context menu anywhere on
  the message); on mobile web and iOS, actions live in the long-press
  menu, never as permanent inline buttons under every message.
- Web text is selectable by default, including Settings and desktop
  messages. Buttons, icons and dropdowns do not select text. On touch,
  a long press on a message opens its menu with `Copy text`. The message
  editor keeps native text selection.
- The web app, native iOS app and documented API support the same
  chat actions. STYLE.md defines one distinctive look for both apps;
  use native navigation and text sizing on iOS.
- Messages can carry up to 10 image or file attachments (at most 100 MB
  each), stored as `Message.files` (`db/migrations/0004_files.sql`),
  with no new dependency. Clients shrink photos before upload (at most
  2048 px at quality 0.85, WebP with JPEG fallback on web and JPEG on
  iOS). Replies to file-only messages and push notifications summarize
  files as `📎 <name>`.
- Channel names follow Slack's rules on every client: 1 to 80
  lowercase letters in any script, digits, dashes, or underscores, so
  a Slack mirror can keep every name as it is (such as `bönthö`).
- Usernames follow Slack handles: 2 to 21 letters in any script,
  digits, underscores, periods or dashes, not ending with a period, and
  unique without regard to case. A period right after a mention ends
  the sentence. A mirrored person takes their Slack display name when
  it fits, else their handle, and follows Slack renames. Message text
  keeps readable `@name` mentions; a rename rewrites the person's
  mentions in stored messages, so search and every reader keep working
  without id tokens in the text. The rewrite is one transaction that
  records only the user change (plus broadcast replies whose parent
  excerpt changed), however many messages it touches; each client
  rewrites the mentions in what it holds, refetches a message it cannot
  patch safely (two people swapped names), and reloads open pins,
  search results, Activity and mention suggestions when the user change
  is marked `renamed`. A message change
  says whether it adds the message (`created`), so a later change that
  reaches a reader who never held the message does not count it as
  unread again.

## Accounts

- Signup is open to anyone by default. Gating only when the user asks.
- Sign in with a username and password. Users have an optional display
  name; clients show the display name when set and fall back to the
  username. Signup does not set a display name, and users can edit their
  display name and profile details afterward.
- User profiles (`db/migrations/0011_profiles.sql`,
  `GET /api/users/:username`, `GET`/`PUT /api/me/profile`,
  `src/profile.ts`, `ProfileSheet.swift`, `EditProfileSheet.swift`) add
  an optional `title`, IANA `timezone` (rendered as live local time
  obeying the viewer's 12/24-hour clock setting), and up to 20 arbitrary
  `{ label, value }` text fields stored as ASON under `About` so future
  bridges (such as Slack) can surface any extra workspace attribute
  without schema bloat. Message payloads keep the compact `User` shape;
  clients load full `Profile` objects on demand and keep them current
  via `user` change events. On desktop web, hovering an author avatar,
  name, or `@mention` shows a quick-card popover and clicking opens a
  right-hand `Profile` panel saved in `?profile=<username>`; on mobile
  web, one tap opens the full-screen profile, as in Slack (the bottom-sheet
  quick card is gone because it cost a second tap); on iOS, tapping
  opens a full-height sheet. Other
  people's profiles are read-only (no `Copy @`, no `Message` button, no
  presence indicator), while a user's own card offers `Edit profile` and
  `Set status`.
- On phones, web view changes slide like iPhone and Android apps, with
  `document.startViewTransition` and CSS (about 15 lines of JS). Browsers
  without it (Safari before 18, Chrome before 111, Firefox before 144)
  change views without the slide. The browser's own swipe Back keeps its
  own animation. Tap transitions ease out in both directions so the view
  moves immediately. Forward takes 250 ms and Back takes 200 ms.
- Profile photos (`db/migrations/0008_photos.sql`, `PUT /api/me/photo`,
  `DELETE /api/me/photo`) reverse the earlier decision excluding them.
  Clients crop images to a square of up to 1024 px (WebP with JPEG
  fallback on web, JPEG on iOS) and reuse `POST /api/files`. The server
  saves each photo in two WebP sizes with the built-in `Bun.Image` (no
  new dependency, migration `0017_photo_sizes.sql`): `photo`, at most
  192 px, for avatars (64 points at 3x), and `photoLarge`, at most
  1024 px, only in full profiles for the profile page and zoom. Lists of
  people carry only the small file, so a channel with 500 people never
  downloads large photos. Uploads, the Slack mirror (`image_1024`) and
  history imports share one code path, and the server sizes older photos
  once at startup. Users without a photo show deterministic initials on one
  of 8 per-username colors. Profile photos remain readable by anyone at
  `/files/<photo>`, and updating or removing one broadcasts a `user`
  change event so every client refreshes immediately.
- Users can set a short status (text of 1 to 100 characters, optional
  emoji, and optional end time in `db/migrations/0010_status.sql`).
  Crumb asks for it in `#hello` and uses it for live notes such as "At
  booth B12" during Slush. Keep the feature small: no presets (typing a
  short line is faster than maintaining defaults), a fixed list of end
  times (`Never`, `30 minutes`, `1 hour`, `4 hours`, `Today`, `This
  week`) instead of a custom date picker, and the author name beside
  messages as the only place it shows (Hello has no member list).
- Changing a password does not log out other devices or revoke agent
  tokens. Settings lists every logged-in device and active agent token
  with a recognizable label (such as "iOS App 0.6.1 on iPhone 15 Pro"
  or "Home screen web app on iPhone 8"), when it was added, and when it
  was last used. Users can revoke individual entries or log out all
  other devices at once while keeping the current device signed in.
- External agents pair with a short, single-use code generated in
  Settings and exchange it over HTTP for a bearer token, so neither the
  password nor the long-lived token passes through chat. The server
  stores only token hashes and blocks agent tokens from
  account-management actions (password change, device or token
  management, and account deletion).

## Clients

- A web app installable to the home screen (iOS and Android) and an
  iOS app with feature parity; Android later.
- `design/` is the shared behavioral spec and source of truth for every
  client, so web, iOS, and later Android stay aligned instead of drifting
  apart as changes land. Each `design/*.md` file lists its client source
  files on a `Code:` line. The `.githooks/commit-msg` hook runs
  `scripts/design-check.ts` and rejects any commit that stages a listed
  client file without updating its matching spec, unless the commit
  message includes a `Design: no change (<reason>)` trailer (for pure
  refactors or fixes that do not alter client behavior).
- iOS has an offline cache from the start: the app opens on the last
  state before the network answers.
- English from the start; localization later. Settings have a 24-hour
  clock option from the start, defaulting to the device setting. At
  project start, ask the user about language and region defaults.
- Push notifications are built in from the start: Web Push (so browsers
  and home-screen web apps receive notifications) and iOS APNs (which
  requires a paid Apple Developer account to ship); Android FCM comes
  later with the Android client. Settings includes a test button to send
  a test notification to any logged-in device. The permission prompt
  still comes only from a user action that needs it, never on first
  load.
- Home Screen web apps on iOS blur content under the status bar. Never
  set `apple-mobile-web-app-status-bar-style` to `black-translucent`,
  and add a fixed 11px top strip in the page color with
  `background-clip: text`, in standalone mode only.
- Mobile web chat and full-height app shells stay in normal document
  flow at `100%` height rather than `position: fixed` or `100dvh`, and
  never chase `visualViewport.pageTop` or call `scrollTo(0, 0)` during
  keyboard animations. Because iOS WebKit animates keyboard and
  QWERTY-to-Emoji pans on its 120 Hz compositor thread, JavaScript
  viewport chasing lags one frame behind and causes visible tremble.
  Setting `html` to `min(100lvh, calc(100% + env(safe-area-inset-top)))`
  and `overscroll-behavior-y: none` works around WebKit bug 301108 in iOS
  Home Screen web apps while still letting Android's
  `interactive-widget=resizes-content` shrink `100%` cleanly and keeping
  the outer shell from rubberbanding past its bounds. The root allows
  horizontal gestures and pinch zoom. Only inner panes accept vertical
  drags, because dragging the page back to the top hides the composer
  behind the keyboard. WebKit still pans the page when a field gets
  focus. Every scrollable pane (`.sidebar-body`, `.timeline`,
  `.thread-timeline`, `.settings-body`, `.search-scroll`, `.profile-body`, and
  `.style-controls`) sets `overscroll-behavior-y: contain` and keeps at
  least 1 px of vertical overflow on iOS WebKit so short or edge-scrolled
  lists rubberband inside the pane instead of dragging the shell;
  timelines wrap their items in `.timeline-body` with
  `min-height: calc(100% + 1px)`, pad their top by `--kb` when iOS pans
  the document up (`trackKeyboard()` in `src/dom.ts`), bottom-align
  short lists so that padding fills empty space instead of pushing items
  down while the keyboard slides in, and settle once to true bottom when
  the keyboard grows (such as switching to Emoji). Touch
  inputs stay at least `16px` so iOS Safari never auto-zooms on focus.
- Tap-top-to-scroll-up works in every scrollable web view from both the
  iOS status bar and a tap on the pane header's non-interactive area
  (`topJump()` and `onHeaderTopTap()` in `src/dom.ts`). On iOS WebKit,
  `body` is 1 px taller than the viewport (`height: calc(100% + 1px)`
  with `padding-top: 1px`) and `trackKeyboard()` parks `window.scrollY`
  at `1` while idle, so a status-bar tap drops `scrollY` to `0` (or
  drops it on frame 1 while the keyboard is open without a touch or
  resize) and scrolls the active inner pane to the top. Jumps within
  two viewport heights scroll smoothly; longer jumps fade the list out
  over 180 ms, dismiss the keyboard in parallel if open, jump to the
  top, and fade back in. In channels with multi-year histories, tapping
  the top scrolls to the top of the currently loaded messages rather
  than teleporting years back to message #1, then loads the next older
  page quietly above the landed message so another swipe or tap steps
  further back; threads land on their root message at the top of the
  pane. Any view that wants a first-page jump instead (such as a short
  1-on-1 chat) passes `hasEarlier` and `loadTop` to `topJump()`.

## Web controls

- Double taps never zoom the web page. Keep scrolling, pinch zoom and
  custom gestures available.
- In an empty channel or thread composer, Command-Left and Command-Right
  navigate browser history. Any text, even a space, keeps native cursor movement.
- Chat style and clock format belong to the account. Signed-in browsers
  receive changes immediately. Chat style applies to channels and threads. Serve the Latin web fonts locally so reading
  a chat never contacts a font provider. Keep separate light and dark
  weights because light text on a dark background looks heavier.
- Measure the same rounded quarter-line gap from the last text line to
  the visible reply avatars and reaction pills in chat and its preview.
  Exclude transparent tap padding from that measurement. Message spacing
  sets the gap between groups in channels, threads and the preview. Keep
  messages inside a group together regardless of that setting.
- Sidebar channel list order lives in a one-tap cycle button beside `+`
  on the Channels header: `Unread first` (unread messages and unread
  threads pinned above a hairline divider, then joined channels A-Z),
  `Mine` (joined channels A-Z), and `All` (joined and unjoined together,
  unread joined channels first, hiding the separate Other channels
  section). Store the choice locally per device in `localStorage`.

The first time the app needs one of these, build it as an app
component; later uses reuse it.

- Dialogs: the `<dialog>` element, opened as a modal. Never `alert`,
  `confirm` or `prompt`: they title themselves with the domain
  ("example.com says") and block the page.
- A dialog opens with focus on its first input, or on the least
  destructive button for actions that can't be undone.
- Focus: style only `:focus-visible`, never `:focus`, and detect no
  input method in code. The browser then shows the style on text fields
  at every focus and on other controls only after keyboard use. Show it
  as a bright 1 px border (plus an `outline` fallback under
  `forced-colors: active`), never a blurred halo (it looked out of focus
  on iPhone) and never an offset `outline` outside a bordered field
  (which produces double-decker lines). Touch devices have no keyboard
  focus, so button and link focus styles apply only on devices that can
  hover; a dialog that focuses a button on open would otherwise show it
  after a tap. Never remove focus indication without a replacement.
- Type-to-focus: in screens with a primary message input (such as a
  channel composer), typing any printable character or `Backspace`
  outside other inputs, selects, contenteditable elements, and open
  modal dialogs (without `Ctrl`, `Cmd`, or `Alt`, and leaving `Space`
  on focused buttons and links alone) moves focus to the active visible
  input (`{ preventScroll: true }`) so the key lands directly in it.
  Pasting plain text outside fields and dialogs inserts at its caret.
  Desktop opens and joins focus the composer without scrolling; touch
  devices (`pointer: coarse`) never auto-focus. Arrow keys stay native
  for scrolling, except plain `ArrowUp` when the composer is empty opens
  edit on the newest own message.
- Dropdowns: a `<select>` styled with customizable select
  (`appearance: base-select`). Chrome and Safari support it; Firefox
  shows its own list for now, with only the text of each option. Put
  spaces between the parts of a rich option (icon, name, description)
  so that text reads well.
- Numbers: a text input with `inputmode="numeric"`, parsed in code. A
  number input drops leading zeros, accepts "e" and changes its value
  on scroll.
- Dates and times: an app picker. Browser pickers follow the system
  locale and ignore the app's 24-hour clock setting.
- Tooltips: an app component that shows at once on hover and on
  keyboard focus. Never the `title` attribute: it shows after a long
  delay and never on touch. Add tooltips only where users will want
  more information, or where a control is unclear on first use but
  obvious afterwards. Touch has no hover, so needed information never
  lives only in a tooltip.
- Emoji picker and composer autocomplete: an app popover component
  (`src/emoji-picker.ts`, sharing catalog and alias logic in
  `src/emoji.ts`) with no dependency, backed by `public/emoji.txt`
  (generated by `scripts/emoji-data.ts` with 1,914 Emoji 17.0 entries
  plus standard `:shortcode:` names) and the server's `custom_emoji`
  catalog. Sections render incrementally in chunks so workspaces with
  thousands of custom emoji open immediately. Search matches both
  `:shortcode:` and English names, and a bottom preview bar shows the
  enlarged emoji and its shortcode. Each browser stores its 24 most
  recent picks in `localStorage`. In channel, thread, and edit
  composers, typing `:something` opens `:shortcode` autocomplete
  (`src/emoji-suggest.ts`) across custom and standard emoji, and an
  emoji button beside the attachment button opens the full picker.
  Status keeps standard Unicode emoji only and offers a `No emoji`
  button to clear an existing choice. iOS keeps a plain text field for
  status because the system emoji keyboard is one tap away.

## Forms

- No browser validation: every form has `novalidate`, and the app
  shows its own message under each field.
- Validate with one shared helper: `server/validate.ts` (copied from
  https://github.com/anttikissa/building-blocks) checks every API
  request body using the shared field rules in `shared/rules.ts`.
  Clients reuse those same rules for instant feedback, and the server
  always validates again.
- Show errors when they help:
  - While the user types, unfinished values get no error. "Too short"
    after one character is wrong. Check when the user leaves the field,
    or on submit.
  - Once a field shows an error, check it on every keystroke, so the
    error goes away as soon as the value is fixed.
  - Run checks that only the server can do (for example, "name taken")
    while the user types. Send the request after a short pause (about
    300 ms), and ignore answers for older values.
  - On submit, check every field and move focus to the first error.
- Link each error to its field (`aria-describedby`), so screen readers
  read it.

## Updates

- Web clients detect a new server version and show a floating update bar
  using the app's slightly rounded corner family:
  `( Update app | What's new? | X )`. Update app reloads; What's new
  shows the recent changelog with a running-vs-latest version summary,
  highlighting commits newer than the running version (`New`) and
  marking the running version (`Current`); X closes the pill and a toast
  says the update stays available in Settings, which shows the current
  version, controls, and changelog. Home screen apps have no reload
  button, so this is their only way to update.
- One source of truth for the web version: `scripts/build.ts` reads the
  current git short hash on each build, embeds it as `BUILD_VERSION`,
  and writes the same hash into `dist/version.txt`. The server reads
  `dist/version.txt` dynamically for `GET /api/version`, SSE `hello`,
  and `GET /api/changelog` (falling back to `git HEAD` only when no
  build exists), so reloading after an update is guaranteed to clear the
  update pill.
- The app's page shell is sent with `cache-control: no-store` (in both
  the main app and `starter/`). With `no-cache`, Chrome and iOS Home
  Screen web apps still restored a stale shell from disk after a crash
  or suspend; that shell asked for `/assets/` files a deploy had
  removed, and the app stayed blank. A deploy keeps no old assets.
- Embed a small inline boot guard (`src/lib/boot.ts`) in `Document.tsx`
  that catches asset load failures, startup crashes, and hung boots,
  reports them to a rate-limited `POST /api/client-log` endpoint (no
  private content), reloads once on a missing asset, and shows a visible
  recovery screen instead of a blank page. Log static shell loads and
  all 4xx/5xx static responses in `server/app.ts` so missing-bundle
  failures are visible in server logs.

## HTTP API

- Serve and accept standard JSON (`application/json`) by default so
  external agents and standard tools work out of the box. Our own web
  and iOS clients request ASON with `Accept: application/ason` and send
  `Content-Type: application/ason`; the server parses both JSON and ASON
  request bodies through `ason.ts`.
- Make write endpoints idempotent: use `PUT` and `DELETE` for state
  changes, and accept a short client nonce backed by a unique
  `(author, nonce)` index on create endpoints so retrying after a
  dropped connection returns the existing record instead of creating a
  duplicate.
- The web composer saves each send locally before clearing the text and
  uploaded attachments. Channel messages and thread replies show their
  delivery status inline while the composer stays available. A refusal
  stays editable. The sender-only nonce lets either the HTTP response
  or a live update confirm the same send. Hello retries uncertain sends
  with the same nonce.
- Return accurate HTTP status codes, separating `401` (missing or
  invalid credentials) from `403` (not permitted), with one consistent
  error body containing a stable machine code and a plain sentence
  explaining what went wrong and what to do next:
  `{ "error": "not_member", "message": "Join this channel before posting." }`.
  Return `429` with the limit reason and a `Retry-After` header when
  rate-limited, and return `404` for unknown paths instead of serving
  the web app's HTML shell with `200` (while keeping valid client routes
  returning `200`).
- Reusable file uploads (`server/files.ts`, `server/api/files.ts`, the
  `uploads` table, `config.files`, `/files/`, and `src/attach.ts`)
  accept a raw request body at `POST /api/files?name=<name>` (max 100
  MB), save it under `<data>/files/<16-char secret id>.<ext>`, and serve
  it at `/files/<file>` through the app's access check (`mayOpen` in
  `server/chat.ts`, using the cookie or bearer token when present).
  Profile photos, files sent in open channels, and legacy files uploaded
  before `uploads` tracking open for anyone so plain `<img>` tags and
  iOS `AsyncImage` work directly; files sent in a private channel open
  only for signed-in members (others get `404` even with the link);
  unsent uploads open only for their uploader. A file belongs to the
  first channel it is sent in, and attaching a file to a message or
  profile photo checks `mayOpen` so former members or other users cannot
  re-expose private or unsent uploads. PNG, GIF, JPEG, WebP, MP4, MOV,
  and WebM serve inline, with byte ranges so videos can seek; PDFs and
  every other type download with `Content-Disposition: attachment`.
  Every `/files/` response sends
  `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; sandbox`
  and `X-Content-Type-Options: nosniff` so uploaded files never run on
  the site. Unattached uploads older than 30 days are pruned on an
  hourly schedule while message attachments, profile photos, and custom
  emoji stay intact. Responses are cached with
  `Cache-Control: private, max-age=31536000, immutable`.

## Security

- Session cookies are named `s` (with fallback reading of legacy
  `session` cookies and clearing both on logout), using `HttpOnly`,
  `SameSite=Lax`, `Path=/`, and `Secure` in production. Production
  responses and `ops/Caddyfile` send
  `Strict-Transport-Security: max-age=31536000` so non-`.dev` domains
  enforce HTTPS, alongside `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`, and
  `Content-Security-Policy`.
- Cookie writes require a same-host `Origin` header, non-Bearer writes
  reject `Sec-Fetch-Site: cross-site` and foreign or malformed `Origin`
  headers (including `Origin: null`), non-empty JSON/ASON bodies require
  `application/json` or `application/ason`, and request bodies are
  stream-capped before buffering.
- Client IPs behind Caddy come only from the last `X-Forwarded-For`
  entry when the peer is loopback; `X-Real-IP` is stripped in
  `ops/Caddyfile` and never trusted. Short-code redemptions (pairing,
  device, and OAuth codes) carry both per-IP and global rate limits, and
  open SSE streams are capped per IP with fault-tolerant teardown.
- Apps that add email verification keep pending addresses non-unique
  until confirmed by one-time code, answer identically when another
  account already verified the address (notifying the real owner by
  email), and send sign-in codes only to verified addresses
  asynchronously. Apps that fetch external user-supplied URLs (such as
  OAuth client metadata or remote MCP endpoints) pin DNS against
  private/mapped IPs, disable automatic redirects, cap response bodies,
  sanitize remote metadata, and always delete local connection rows
  before best-effort remote revocation.

## Live updates

- App state syncs in real time from the start: an edit on one client
  shows on the others.
- Server-sent events plus plain HTTP requests, unless the app needs
  two-way messages on one connection. `EventSource` reconnects by
  itself and sends `Last-Event-ID`, which is the catch-up cursor.
- One change log table with a sequence number; every write adds to it.
  Live events tail it; `GET /api/changes?since=<seq>` serves catch-up.
  Both paths enforce normal access checks (`user` changes reach all
  signed-in users, `channel` changes reach viewers who may see the
  channel, `member` changes reach only the affected user, and `message`
  changes reach only channel members), callers save the new cursor only
  after applying the changes so a crash does not skip events, and
  clients skip unknown change types so the server can add new ones (such
  as `user` for status and profile photo updates) without breaking older
  clients. Long polling, webhooks, and change-log pruning (`410`) are
  deferred until an app needs them.
- Client state: one store keyed by id; each event replaces the item.
  Web: Solid 2 store. iOS: `@Observable`. Android: Compose state.

## Database

- Production data lives only in a regular `~/<instance>-prod/data`
  directory or an absolute symlink directly to a real
  `~/disk/<instance>` directory (never a chained symlink, relative
  symlink, scratch directory or another instance's storage).
  Development uses a regular local directory and rejects symlinks or
  `--data` paths inside `~/disk` or any `~/*-prod` directory. One
  helper (`server/data-path.ts`) enforces this in `server/config.ts`
  before SQLite opens and in `./deploy` before reading the database or
  stopping the service.
- Production opens only an existing database with applied migrations.
  For a new installation, run `bun --no-env-file server/db.ts --data <new-directory>`
  in a development checkout and install the resulting `app.sqlite` in
  the service's data directory before the first deploy. If an existing
  installation loses its database, restore it from backup.
- Tests use fresh temporary data directories. Deploy rejects a candidate
  with its own data or secrets before stopping the service. Otherwise a
  directory move could hide the live database inside another directory.
- Numbered migrations. A `-- breaking` migration stops the server
  before it runs; other migrations run while the old server serves.
  Expand-contract migrations are declared explicitly.
- Back up before migrating. When a backup takes over 2 s, it may be
  skipped for trivial migrations.

## Deployment

- `package.json` holds the app name (for Hello: `hello`), separate from
  the repository name (`app-boilerplate`). Both `server/config.ts` and
  `./deploy` read it automatically with a flat layout (no `app/`
  subfolder): `~/<name>-prod/` IS the running production checkout itself
  (`WorkingDirectory=%h/<name>-prod`), and an optional dev instance
  lives directly at `~/<name>-dev/` (`WorkingDirectory=%h/<name>-dev`).
  Inside `~/<name>-<env>/`, `./data` holds the SQLite database,
  pre-migration backups, and uploaded files (in production, either a
  regular directory or an absolute symlink directly to a real
  `~/disk/<name>` directory; in development, a regular directory;
  `server/config.ts` defaults `data` to `./data` for both dev and
  prod), and `.env.<env>` (mode 600) lives directly beside it. Production logs live in `/var/log/<name>`, and the
  systemd user unit lives at `~/.config/systemd/user/<name>.service`
  (with `MemoryMax=1G`, `Restart=always`, `RestartSec=1`, `PATH` for
  `~/.bun/bin`, and user lingering enabled via
  `loginctl enable-linger <user>`). The `-prod` suffix avoids colliding
  with a working checkout at `~/<name>`.
- One shared `~/attic/` directory holds staging, locks, and release
  archives across all apps on the host: temporary staging at
  `~/attic/<name>-<env>-next`, `flock` lock files at
  `~/attic/.<name>-<env>.lock`, archived releases at
  `~/attic/<name>-<env>-YYYYMMDDTHHMMSSZ-<shortsha>` (keeping the 5
  newest per `<name>-<env>`), and failed candidates at
  `~/attic/<name>-<env>-failed-YYYYMMDDTHHMMSSZ-<shortsha>`.
- One process, zero downtime without two servers: Caddy retries the
  closed port (`lb_try_duration 30s`) while the app restarts, then
  shows a bundled 503 page. On SIGTERM the app closes its port, lets
  open requests finish, and exits; systemd kills it after 10 s.
- `./deploy` runs either from a development machine (when local
  `git config deploy.host` is set, pushing `main` and running over SSH)
  or directly on the server. It queues overlapping runs on
  `~/attic/.<name>-<env>.lock`, warns if `~/<name>-<env>/` has
  uncommitted or unpushed changes, clones locally from `~/<name>-<env>`
  and fetches `origin/main` into `~/attic/<name>-<env>-next` (or clones
  `origin` on first deploy), installs with `bun install
  --frozen-lockfile`, runs `./test` and `./build --prod` in parallel,
  and smoke-tests a snapshot of `~/<name>-<env>/data/app.sqlite` against
  both the new release and the current release (unless a new migration
  starts with `-- breaking`). It then stops the unit briefly, moves
  `data` (preserving a directory or symlink) and `.env.<env>` into the
  new release, runs migrations (`server/db.ts --prod` for prod, writing
  a pre-migration backup in `data/backups/`), moves the old
  `~/<name>-<env>` into `~/attic/`, moves the new release into
  `~/<name>-<env>`, starts the unit, and verifies `/api/version`. On
  migration or startup failure, it moves `data` and `.env.<env>` back to
  the previous release, restores it to `~/<name>-<env>`, saves any
  failed candidate in `~/attic/`, and restarts the previous release
  (leaving it stopped if a `-- breaking` migration had started).
- The 503 page reloads every 0.5 s. API requests get JSON with status
  503 and `Retry-After`; every client obeys it.
- Another instance of the same code on one host, such as a private
  mirror, deploys with `./deploy --name <instance>` to
  `~/<instance>-prod`. Its unit `<instance>.service` holds its flags
  (`--name`, `--port`, `--origin`, `--private`, `--plugins`), so host
  names stay out of the public repository; `./deploy` reads the port
  from the unit.

## Plugins and mirrors

- A plugin is a folder `plugins/<name>/` in this repository whose
  `index.ts` exports `start(ctx)`. `--plugins <a,b>` starts them
  after the server listens. Keeping plugins in the same repository lets
  projects merge boilerplate changes without a fork.
- A plugin writes only through `server/mirror.ts`: ghost users (no
  password; `./cli password` lets one log in), read-only channels,
  memberships, and messages with their original times. Writes are
  idempotent by outside id, so a plugin can sync the same history again
  after a reconnect.
- Only the plugin changes mirrored channels, so they stay as the outside
  service has them. A plugin may register a relay for the person whose
  outside account it uses (`mirror.relay`); for that person, posts,
  thread replies, files, edits, deletes, and reactions go to the outside
  service first, and KK shows them once the mirror has the result.
  Rename, leave, add member, and pin stay outside. Everyone else reads
  only. Members still move their read positions. The chat functions
  validate each write once and then choose the database or the relay;
  the plugin runs relayed writes in its event queue (so an older result
  never overwrites a newer outside event) and converts ids, emoji, and
  @mentions. The mirror stores the nonce when it can identify the
  Slack post. A retry with that nonce returns the first post. If delivery
  is uncertain, KK web keeps the message pending without resending it.
  The sender can discard it or explicitly send a new copy after a
  duplicate warning.
- A plugin reads its secrets from the env file as `<NAME>_<KEY>`.
- `--private` closes an instance: no guests, crawlers, or sign-up.
- The Slack plugin signs in with a person's web session (an xoxc-
  token plus the `d` and `dbd` cookies), because a public workspace
  will not install an app for a non-admin. It mirrors only the
  channels that person is in: 90 days of history at first (all that
  free Slack shows), then live
  changes over Slack's real-time WebSocket, with catch-up after each
  reconnect. Referenced channel ids (`<#C...>`) resolve against known
  channel names first and `conversations.info` otherwise, redundant
  Slack auto-labels (`<https://example.com/|example.com>`) emit the
  bare URL, and `sync()` repairs unresolved channel ids and redundant
  link labels in already imported messages in place. Workspace custom
  emoji are mirrored one-way from Slack (`emoji.list` on sync and
  `emoji_changed` events): aliases pointing to standard emoji resolve
  to Unicode, custom image URLs on Slack's HTTPS CDN are downloaded
  once per unique URL (bounded to 2 MB and 2048 px, with aliases
  sharing one stored file) into `custom_emoji` (`GET /api/emoji` and
  live `emoji` changes), and custom emoji reactions are stored as
  lowercase `:name:` codes (validated against the catalog on add,
  always removable, while status emoji remain Unicode-only). On
  `--private` servers, `/files/` requires a signed-in viewer before
  checking `uploads`. Outbound custom emoji uploads are not mirrored
  yet.
- Slack files are real uploads here: each Slack file id is downloaded
  once (only from files.slack.com, at most 100 MB) and tied to its
  channel, so whoever can see the channel can open it. A file that
  cannot be saved shows as a 📎 name in the text, and each sync tries
  those messages again.
- Slack link previews (unfurls) are stored as message `previews` and
  shown as cards under the message. Preview images are fetched only
  through Slack's image proxy and saved as channel files, so neither the
  browser nor the server loads arbitrary outside URLs.
- Channels mirrored with a shorter history window are backfilled to 90
  days once, one channel per queued job so live events keep flowing.
  The channel's sync meta is `<last ts> <window start ts>`. After a
  backfill, the read position takes Slack's `last_read` even backward,
  once, so channels unread in Slack with older messages are unread
  here. Imported history never sends pushes.
- Read positions sync both ways at channel level: reading a channel here
  calls `conversations.mark`, and Slack's `*_marked` events move the
  position here. Each sync's `last_read` only moves it forward, because
  Slack can lag behind reads made here. Watched threads sync separately:
  `subscriptions.thread.getView` advances reads on reconnect, live
  `thread_marked` events can also move them back, and local reads and
  Mark as unread use `subscriptions.thread.mark` with the reply timestamp.
- Never call a mirror "at parity" without listing the outside features
  it does not mirror yet (now: outbound custom emoji,
  changing the files of a sent message, and on iOS link preview cards
  and hiding rename and leave on mirrors).
- Restore confirmed memberships in known channels and apply live join
  events before fetching message history. A history failure must not
  leave the membership stale. On initial import, add membership after
  history so the channel starts with its history marked as read.
- Inline HTTP(S) URLs in Hello messages are tokenized alongside
  `@mentions` in `shared/chat.ts` (`messageParts` and `mentionNames`,
  mirrored in `MessageRowView.swift` on iOS) so web timelines, threads,
  public HTML pages, and iOS all render clickable links, exclude
  `@user` path segments inside URLs from mention matching, and trim
  trailing punctuation and unmatched closing brackets without breaking
  balanced parentheses inside URLs.

## Logs

- The server writes plain log lines with local timestamps
  (`2026-12-08 13:54:28.181`, without `T` or `Z`) to stdout and to one
  daily file in `/var/log/<app>/`. Log files are kept forever for now; a
  log service with a viewer and search comes later.
- Every API request logs two lines linked by a base-36 request number:
  `<n> > <ip or local> <user id> [agent] GET /api/x <body>` when it
  starts, and `<n> < GET /api/x 200 3ms [error code and field] [slow]`
  when it finishes (marking non-streaming requests over 500 ms as
  `slow`, and logging event streams when they close). Static files are
  not logged.
- Every request body field carries a privacy tag in its
  `server/validate.ts` schema: public fields log as sent (with long
  strings truncated), private text logs only its character length,
  secrets are omitted, and undeclared fields never reach the log. Query
  strings redact `q` the same way (`q=<N chars>`) so search terms stay
  private.
- At start, without delaying listening, the server logs disk sizes for
  logs, the database, server code, and client bundles.
- While running, the server logs `thread blocked N ms` whenever the
  event loop stalls for over 1 s, and writes an hourly `stats:` line
  with request count, server errors, slow requests, open event streams,
  and resident memory.

## Tooling

- For a web app, `./dev` and `./run` print the address to open when
  the server starts, such as `http://localhost:4711/`, so the user can
  open it directly from the output.
- `./cli` runs one command (`./cli seed`, `./cli import <dir>`,
  `./cli password <username>`) or, alone, opens a REPL with help and
  tab completion. `./cli import` validates a written company history
  directory (including `📎 <name>` file attachments from `files/`,
  indented `📌 <username>` pin lines under messages, private channel
  lines `HH:MM user created private` and `HH:MM user added <username>`
  while rejecting `joined` in a private channel, `@username` mention
  recording, and optional active `status` and `photo` paths in
  `users.ason`) and loads it into an empty database with its original
  timestamps; imported users have no password and cannot sign in until
  one is set with `./cli password <username>` (which prompts without
  echo). `sqlite` opens `sqlite3` on the configured database.
- Coding agents can run and verify the app alone locally: start the
  server, seed test data, sign in to disposable accounts without
  production secrets, inspect database state and logs, and capture
  screenshots of each client showing the same screen. Keep these
  commands in repository docs, never in `/llms.txt` or `/api.md`.
- New projects follow `NEW-PROJECT.md`. Run `./eject` on a fresh copy
  to remove Hello while keeping the working foundation.
