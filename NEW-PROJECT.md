# Making a real project from this boilerplate

Follow these steps to turn a copy of this boilerplate into a real project.
Use the index under **Where the app-specific parts are** in `AGENTS.md` to
tell the Hello chat layer apart from the reusable foundation.

## 1. Copy the repository and set up the project

1. Export only version-controlled files from this repository into a new
   directory with `git archive HEAD`. Never copy a working checkout
   wholesale, because `.env*` secrets, live SQLite databases, iOS user
   settings, and build outputs must not carry over.
2. Rename `"name"` in `package.json` to your app name (separate from the
   repository name; `server/config.ts` and `./deploy` read it
   automatically to set the flat checkout `~/<name>-prod/` with `./data`
   as a directory or symlink, shared staging and archives under
   `~/attic/`, `/var/log/<name>`, and the `<name>.service` unit). Also
   rename `ops/hello.service` and `ops/hello-dev.service` (updating
   `WorkingDirectory=%h/<name>-prod`, `%h/<name>-dev`, and their
   descriptions), update `ops/Caddyfile` with your domain, and replace
   the iOS bundle identifier `com.example.chat`.
3. Run `git init`, run `./install`, and create the new GitHub repository.
4. Replace the opening paragraph of `AGENTS.md` with a short description
   of what the new app is.
5. Check the user's language and region defaults (`DECISIONS.md`,
   *Clients*).
6. Decide whether the app is public or private:
   - For a **private** app, set `crawlable: false` in `server/config.ts`,
     remove or restrict `server/public.ts`, and require authentication on
     every data route.
   - For a **public** crawlable app or SaaS, keep `crawlable: true`,
     update `server/public.ts` with your app's public URLs and copy, and
     pass the real operator name, support email, and country
     (`--operator`, `--contact-email`, and `--operator-country`) in the
     production service unit so the `example.com` defaults are replaced.

## 2. Keep or remove Hello (the example chat)

This boilerplate ships with a full channel chat app on purpose, because
most apps built from it are chats and chat features are easy to get wrong
(see `DECISIONS.md`, *Example app: Hello*).

- **If the new project is a chat app:** keep Hello intact, rename it to
  your product name, and adapt its features and visual design instead of
  rebuilding chat from scratch.
- **If the new project is not a chat app:** remove the chat-specific files
  listed in `AGENTS.md` while keeping accounts, sessions, pairing, file
  uploads, push, sync, logging, secrets, and deployment:
  1. Delete the chat API routes (`server/api/channels*` and
     `server/api/messages*`), `server/chat.ts`, `server/import.ts`,
     `shared/chat.ts`, `shared/fixtures/conversation.json`,
     `design/chat.md`, and `seed/`.
  2. Replace the chat tables in `db/migrations/` (keep `users`,
     `sessions`, `pairing_codes`, and `changes`), replace the chat
     visibility query in `server/sync.ts`, replace the chat message
     notification helper in `server/push.ts`, drop the chat rules from
     `shared/rules.ts`, and remove the chat `seed` and `import` commands
     from `server/cli.ts`.
  3. Strip the chat views and state out of `src/views.ts`, `src/state.ts`,
     `src/copy.ts`, and `ios/Chat/` while keeping sign-in, Settings,
     device and agent sessions, push registration, and the offline cache
     layer.
  4. Replace the chat scenarios in `server/api.test.ts`,
     `server/public.test.ts`, `server/smoke.ts`,
     `scripts/browser-check.ts`, `ios/ChatTests/`, and `ios/ChatUITests/`.
  5. Replace the `Example app: Hello` section in `DECISIONS.md` with your
     own product decisions.

## 3. Add your own domain, routes, and specs

1. **Database schema:** add your tables in `db/migrations/NNNN_name.sql`.
   Put `-- breaking` on line 1 if a migration requires stopping old server
   instances before migrating. Record synced writes in `server/sync.ts`
   and filter each change by the viewer's permissions.
2. **API routes:** create one file per URL path under
   `server/api/<path>.ts`, using `[name]` segments for path parameters
   (for example, `server/api/items/[id].ts`). Export one `const` per HTTP
   method with `route()` from `server/route.ts`:

   ```ts
   import { body, privateText, pub, secret } from '../http'
   import { ok, route, rule } from '../route'

   const NewItem = body({
     title: pub(rule(titleProblem)),
     notes: privateText(rule(notesProblem)),
     pin: secret(rule(pinProblem)),
   })

   export const GET = route('user', (c) => ok({ items: listItems(c.auth.user.id) }))
   export const POST = route('user', NewItem, (c) => ok(createItem(c.auth.user.id, c.body), 201))
   ```

   Pick the access level for each method: `'public'` (no login), `'user'`
   (any login, including agent tokens), or `'owner'` (device logins only,
   never agent tokens). Every body field must carry a privacy tag from
   `server/http.ts` for the request log: `pub(...)` logs the value as
   sent, `privateText(...)` logs only its character length, and
   `secret(...)` omits it completely. Put shared field checks in
   `shared/rules.ts` so the server and clients return identical messages.
3. **Behavioral specs and clients:** write a `design/<feature>.md` spec
   for each main area of the app and list its web and iOS source files on
   the `Code:` line (`.githooks/commit-msg` keeps specs and client code in
   sync). Build the matching web views under `src/` and native iOS views
   under `ios/`.

## 4. Create a new design, styles, and app icons

Replace only the App identity section in STYLE.md. Keep everything from
Shared rules onward, including the spacing, control states and review
requirements. Keep the dev gallery at /components even when removing chat.
Verify it in both themes and compare the retained rules with the original.
Check the Web controls section of `DECISIONS.md` as well as `STYLE.md`
before deciding that the boilerplate has no rule for a control.

1. Agree on a visual direction with the user first — palette, typography,
   corner radius family, surface hierarchy, and both light and dark
   themes — and record the approved tokens in `STYLE.md`.
2. Update `src/style.css` and `ios/Chat/Theme/Theme.swift` to implement
   the new tokens. Keep the orange dev-environment markers described in
   `STYLE.md` so dev builds never pass for production.
3. Replace `public/icon.svg` and `public/icon-dev.svg` with your new app
   icon (see `STYLE.md`, *App icon*), generate the PNG sizes with
   ImageMagick, and copy `icon-1024.png` into the iOS asset catalog:

   ```sh
   cd public
   for v in '' -dev; do for s in 32 180 192 512 1024; do
     convert -background none -density 300 icon$v.svg -resize ${s}x$s icon$v-$s.png
   done; done
   cp icon-1024.png ../ios/Chat/Assets.xcassets/AppIcon.appiconset/icon-1024.png
   ```

## 5. Update public agent guides and verify

1. Pick one real task someone would delegate to an agent. Replace the chat
   walkthrough in `public/llms.txt` and the endpoint reference in
   `public/api.md` with your app's real task and shipped routes, then run
   the cold-start checks in `AGENT-ACCESS.md`.
2. Remove the boilerplate-specific sections from `AGENTS.md` (and delete
   `NEW-PROJECT.md`) once the new project is set up.
3. Run `./test --all` (and the Xcode unit test suite) to verify types, API
   tests, the production smoke check, and the headless browser check.
