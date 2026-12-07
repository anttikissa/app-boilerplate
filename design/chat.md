# Channel chat

Code: src/views.ts, src/state.ts, src/api.ts, src/copy.ts, ios/Chat/Views/RootView.swift, ios/Chat/Views/ChannelListView.swift, ios/Chat/Views/ChannelTimelineView.swift, ios/Chat/Views/MessageRowView.swift, ios/Chat/Views/ComposerView.swift, ios/Chat/Views/NewChannelSheet.swift, ios/Chat/Core/ChatStore.swift, ios/Chat/Core/APIClient.swift, ios/Chat/Core/OfflineCache.swift

This spec describes the shared channel chat experience on web and native iOS. Visual styling remains provisional until approved in `STYLE.md`; native navigation and Dynamic Type apply on iOS.

## Navigation and channels

- **Channel list:** Displays joined channels sorted alphabetically, followed by other channels the user can browse and join. Each channel row shows its `#name` and member count (or an unread badge on iOS when new messages arrive in another channel). On narrow web viewports, the channel header includes a `Back` link to return to the channel list.
- **Create channel:** Opens a modal dialog (web) or sheet (iOS) asking for a channel name (1 to 40 letters, digits, dashes, or underscores). Creating a channel joins it automatically and opens its timeline.
- **Channel preview and membership:** Opening an unjoined channel loads its latest messages in a read-only timeline above an anchored bottom preview bar (`You are previewing #<name>`, `Join to send messages, react, and get live updates.`, and a `Join channel` button). Preview mode disables the message action menu and renders existing reaction counts as non-interactive pills, while keeping reply-quote jumps working. Joining switches the bottom bar to the composer, reloads the latest messages so nothing posted during preview is missed, and enables replies, reactions, and live stream updates. Leaving removes the user from the channel and returns the view to read-only preview.

## Timeline, replies, and reactions

- **Message history:** Displays messages oldest first with author nick, timestamp (formatted according to the user's 12/24-hour clock setting), and message body. Older pages load on demand using the `before` cursor until no earlier messages remain. Messages never show inline react or reply buttons beneath them; only messages with existing reactions render a reaction row.
- **Message action menu:** On desktop web, right-clicking a message in a joined channel opens a context menu anchored to the pointer with a quick emoji reaction row and a `Reply` item. On mobile web and native iOS, long-pressing a message opens the same action menu.
- **Inline replies:** Replies stay in the channel timeline with no separate thread screen. Each reply shows a compact tinted bar with an accent left border above the message body showing the original author's nick and a short excerpt. Activating that bar scrolls to the original message in the timeline and highlights it briefly.
- **Emoji reactions:** Each message with reactions shows rounded pill chips with the emoji and its count, highlighted with an accent fill and border when the current user has reacted. Selecting a reaction pill toggles the user's own reaction through idempotent `PUT` and `DELETE` requests. Users add new reactions from the message's right-click or long-press menu.
- **Composer and retries:** The composer sits below the timeline, displays an active reply banner when replying to a message, and attaches a short Crockford base32 client nonce to each send so retries after a dropped connection never create duplicate messages.

## Live updates, scroll position, and offline cache

- **No-gap sync:** On initial load, clients read the current change-log cursor from `GET /api/version`, load channels and active history, catch up with `GET /api/changes?since=<seq>`, and open an SSE stream on `GET /api/events`. Both clients store state keyed by ID, replace items on each change, and save `seq` only after applying updates.
- **Scroll-position preservation:** When a reader is at the bottom of the timeline, incoming messages scroll into view automatically. When the reader has scrolled back to read earlier messages, incoming messages leave the reading position unchanged and surface a jump control to return to the latest messages.
- **Offline cache (iOS):** The iOS client persists its state atomically as ASON and loads it synchronously on launch so the app opens on the last known channels and messages before the network responds. When disconnected, the app displays an offline or reconnecting status strip and catches up missed changes once reconnected.
- **Wire format:** Both clients send `Accept: application/ason` and `Content-Type: application/ason`, and obey `Retry-After` on `429` and `503` responses.
