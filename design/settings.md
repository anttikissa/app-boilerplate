# Settings, devices, and agent pairing

Code: src/settings.ts, src/chat-style.ts, src/range.ts, src/profile.ts, src/avatar.ts, src/crop.ts, src/copy.ts, ios/Chat/Views/SettingsView.swift, ios/Chat/Views/ProfileSheet.swift, ios/Chat/Views/EditProfileSheet.swift, ios/Chat/Views/AvatarView.swift, ios/Chat/Views/PhotoCropView.swift

This spec describes account settings, device management, push notifications, and external agent pairing across the web and iOS clients.

## Layout and navigation

- **Structured sections:** Each settings group sits inside its own divided section in a bounded reading column, with a fixed header at the top and a back chevron (`<`) on narrow web viewports to return to the channel list.
- **Control spacing:** Form controls stack cleanly with labels paired above their fields, and related buttons (such as `Log out` and `Delete account`, or `Update app` and `What's new?`) sit inside explicit action rows with clear separation.

## Preferences

- **Chat style (web):** Settings opens a live preview at `/settings/chat-style`. Users can shuffle the examples, preview either theme, choose a preset or adjust the typeface, size, leading, space after a name, paragraph spacing and each theme's message weight. Chat style and clock format save to the account and update across signed-in browsers. The Hello default uses the system font at 16/22 px, 1.25 lines after the name, half a line between paragraphs and weights of 400 in light mode and 300 in dark mode.
- **Slider gestures:** Only a drag that starts on the thumb adjusts the value. A tap on the track sets it on release. Check that a vertical swipe on the track scrolls without changing the value and that a thumb drag can start vertically without scrolling.

- **Profile and photo:** A `Profile` section at the top of Settings on both web and iOS displays the user's current round photo (or deterministic initials), shown name, `@username`, optional title, `Edit profile` and `View profile` actions, a `Change photo` button, and a `Remove photo` button (hidden when no photo is set). Picking an image opens a `Move and zoom` circular crop dialog (`src/crop.ts`) or sheet (`PhotoCropView.swift`) supporting drag, wheel, arrow keys, or a zoom slider on web and drag, pinch, or a zoom slider on iOS (1x to 4x zoom, clamped to cover the circle). Confirming exports a 256 px square (WebP with JPEG fallback on web, JPEG on iOS), uploads it via `POST /api/files`, and sets it with `PUT /api/me/photo`; removing calls `DELETE /api/me/photo`. `Edit profile` updates display name, title, IANA time zone, and `About` `{ label, value }` fields via `PUT /api/me/profile`.
- **User status (iOS):** A `Status` section in Settings (below `Profile`) opens the status sheet (`Emoji`, `Status`, `Clear after`, plus `Keep until <time>` when an end time is set, and `Clear status`, `Cancel`, and `Save`). On web, the same dialog opens from the user's name in the sidebar footer or from the user's own profile card (see `design/chat.md`).
- **Clock format:** Users can choose between a 12-hour and 24-hour clock (defaulting to the device setting). Changing the setting updates message and session timestamps immediately.

## Push notifications

- **Explicit opt-in:** Neither client prompts for notification permission on first load. Users turn on notifications explicitly from Settings, which registers a Web Push subscription (web) or APNs device token (iOS) with `PUT /api/sessions/current/push`.
- **Test notification:** Settings includes a button to send a test notification to any logged-in device that has push enabled (`POST /api/sessions/:id/test-push`).

## External agent pairing

- **One-time pairing codes:** An account owner generates a single-use 4-character Crockford base32 pairing code in Settings (`POST /api/pairing-codes`), with optional read-only access and optional token lifetime in days.
- **Expiry and copy:** Settings displays the code clearly in monospace type alongside a copy action and its 10-minute expiration time. The owner hands the code to an external agent, which exchanges it over HTTP for its own bearer token without ever seeing the owner's password.

## Devices, agents, and account security

- **Active sessions list:** Lists every active device session and agent token (`GET /api/sessions`) with its recognizable label, whether it is the current device or an agent (including read-only and expiry status), when it was added, and when it was last active.
- **Revocation:** Users can revoke any individual session or agent token, or sign out all other devices and agents at once while keeping the current device signed in.
- **Password change:** Users can change their password after confirming the current password. Settings explicitly notes that changing the password keeps other logged-in devices and agent tokens active; they are revoked explicitly from the list above.
- **Web app updates:** When the web client detects a new server version (matching the built bundle's `version.txt`), it shows a non-blocking floating update bar (`Update app | What's new? | X`) in the app's slightly rounded corner family. Dismissing the bar keeps the update and changelog available in Settings, which displays the running version and available version. Opening `What's new` lists the recent changelog with a version summary, highlights commits newer than the running version (`New`), marks the running version (`Current`), and includes an `Update app` button when an update is available.
