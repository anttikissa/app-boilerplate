# Build the channel chat on a Mac

Work in `app-boilerplate` itself. This chat is the working example that
ships with the boilerplate. Do not follow NEW-PROJECT.md to fork it;
that guide is for the next app.

## Start here

1. Read AGENTS.md, then DECISIONS.md (especially Example app, Accounts,
   Clients and Live updates), STYLE.md and TODO.md. The decisions are
   the agreed scope. This handoff is a proposed work sequence.
2. Start from the checkout containing this handoff and the channel chat
   decision. Install Bun and Xcode on the Mac and run `bun install
   --frozen-lockfile` in the repo. Select an installed iPhone simulator
   in Xcode. There is no Xcode project, server or web client yet.
3. The starting `./test` reports no TypeScript inputs or tests in
   `server` and `src`. Keep the checks; run them again when the first
   real source and contract tests exist.

## First milestone: one conversation across two clients

- **Astra (contract and integration):** agree with both builders on the
  smallest shared contract for signup, login, channel membership,
  history, messages, replies and live catch-up. Write example requests,
  responses and events that both clients can use. Follow the existing
  ASON, ID and sync decisions. Bring a clickable style sample to Antti
  before either client settles on the visual design; record the approved
  choices in STYLE.md.
- **Opus (server and web):** implement that slice with SQLite, a web
  screen and a test for the membership boundary. Give Neon the actual
  local startup command and server address as soon as the server runs.
- **Neon (native iOS):** create the Xcode app project. Build against
  the agreed examples first, then switch to the local server. Commit
  the project and shared scheme. Record the actual project, scheme,
  simulator and launch steps once the app runs.

Run the server and open the web app on the Mac. Run the native app
from Xcode on the simulator. Alice creates a channel on the web;
Bob joins on iOS. Alice sends a message. Bob sees it without reloading
and replies. Alice sees the reply in the timeline and can open the
original. Use two accounts and the real server for this check.

## Finish and hand back

- Check reconnect: a missed message appears once. Incoming messages
  leave the reading position alone when the reader has scrolled back.
- Finish emoji reactions on web, iOS and the API. Adding and removing
  your reaction updates the count on the other client. Keep usernames
  as nicks. Leave out profile photos, display names, DMs and attachments.
- Starting with only the published agent guide, sign in, find a channel,
  reply and react through the documented API. Fix any step that needs
  knowledge of the server source.
- Run `./test` and the cross-client check. Record repeatable launch and
  verification instructions in the permanent project docs. Check the
  deploy and new-project instructions against the working app. Review
  TODO.md item by item: remove completed work, put lasting guidance in
  the relevant document and clearly mark what remains deferred.
