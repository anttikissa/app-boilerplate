# Authentication

Code: src/views.ts, src/form.ts, src/copy.ts, ios/Chat/Views/AuthView.swift, ios/Chat/Core/Validation.swift

This spec describes how users create an account and sign in across the web and iOS clients. Visual styling remains provisional until the palette and typography are finalized in `STYLE.md`.

## Flows

- **Open signup:** Anyone can create an account with a username and password. The username is the nick displayed beside messages; the app has no separate display names or profile photos.
- **Sign in and create account:** Both clients provide a clean switch between signing in to an existing account and creating a new one. On public servers (`crawlable: true`), the web client opens directly into read-only guest browsing of public channels and opens a modal dialog (defaulting to Create account, with a switch to Log in) whenever a visitor clicks an interactive action such as reacting, replying, starting a channel, or using the sidebar or bottom-bar buttons. On private servers (`crawlable: false`), the web client displays the full-screen sign-in card with the app icon, name, and links to Privacy and the API guide.
- **Recognizable device labels:** When signing in or creating an account, each client sends a human-readable `label` (for example, `iOS App 0.1 on iPhone 17` or `Safari on macOS`) so the session is recognizable in Settings.
- **Token storage:** The web client uses an `HttpOnly` session cookie. The iOS client stores its bearer token in the iOS Keychain and sends it in the `Authorization: Bearer <token>` header.
- **Local server setting (iOS):** The sign-in screen includes a collapsible server address field defaulting to `http://127.0.0.1:4040` for local simulator testing.

## Form validation

Both clients enforce the same rules as `shared/rules.ts` before submitting, and the server validates every field again:

- **Username:** 2 to 21 letters in any script, digits, underscores, periods, or dashes, not ending with a period and not starting with `deleted-`, like Slack handles. Usernames are unique without regard to case. The web client checks username availability after a short pause while typing during account creation.
- **Password:** 8 to 200 characters.

Errors appear inline directly beneath the field rather than in modal alerts, and empty error slots collapse so valid forms keep even vertical spacing. Action buttons sit together in a horizontal action row below any form-level error. Unfinished values do not show errors while the user is still typing; validation runs when leaving a field or on submit, and an active error clears as soon as the value becomes valid. On submit, focus moves to the first invalid field.
