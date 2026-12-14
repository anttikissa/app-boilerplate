# Starting a new project

## 1. Create and configure the project

1. Run this command from the boilerplate directory to create the new
   project directory:

   ```sh
   mkdir ../<app> && git archive HEAD | tar -x -C ../<app> && cd ../<app>
   ```

2. Run `git init` and `./install`. Create the new GitHub repository.
3. Set `"name"` in `package.json` to `<app>`.
4. Rename `ops/hello.service` and `ops/hello-dev.service` to
   `ops/<app>.service` and `ops/<app>-dev.service`. Update
   `WorkingDirectory` and `Description` in both files.
5. Put your domain in `ops/Caddyfile`.
6. Replace `com.example.chat` with your iOS bundle identifier.
7. Replace the opening paragraph of `AGENTS.md` with what the new app
   does.
8. Check the user's language and region defaults in `DECISIONS.md`
   (*Clients*).
9. Configure public or private access:
   - **Private app:** set `crawlable: false` in `server/config.ts`,
     remove or restrict `server/public.ts`, and require authentication
     on every data route.
   - **Public app:** keep `crawlable: true`, update `server/public.ts`
     for your URLs and copy, and pass `--operator`, `--contact-email`,
     and `--operator-country` in `ops/<app>.service`.

## 2. Keep or remove Hello

- **Chat app:** keep Hello, rename it to your product name, and adapt
  it.
- **Non-chat app:** remove the files under **App-specific parts (Hello
  chat)** in `AGENTS.md`, and keep the files under **Reusable
  foundation**:
  1. Delete the standalone chat routes, domain files, shared chat files,
     `design/chat.md`, and `seed/`.
  2. In `db/migrations/`, replace the chat tables and keep `users`,
     `sessions`, `pairing_codes`, `uploads`, and `changes`.
  3. Replace the chat logic in `server/sync.ts`, `server/push.ts`,
     `shared/rules.ts`, and `server/cli.ts`.
  4. Remove the chat views and state from `src/` and `ios/Chat/`,
     keeping sign-in, Settings, sessions, push registration, and offline
     caching.
  5. Replace the chat tests in `server/api.test.ts`,
     `server/public.test.ts`, `server/smoke.ts`,
     `scripts/browser-check.ts`, `ios/ChatTests/`, and
     `ios/ChatUITests/`.
  6. Replace the `Example app: Hello` section in `DECISIONS.md` with
     your product decisions.

## 3. Add domain, routes, and specs

1. Add tables in `db/migrations/NNNN_name.sql`. Put `-- breaking` on
   line 1 if old servers must stop before migrating.
2. Record synced writes and viewer permission checks in `server/sync.ts`.
3. Add one route file per URL path under `server/api/<path>.ts`, using
   `[name]` for path parameters. Export each HTTP method with `route()`
   (`'public'`, `'user'`, or `'owner'`), tag every body field with
   `pub()`, `privateText()`, or `secret()`, and put shared field checks
   in `shared/rules.ts`:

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

4. Write `design/<feature>.md` for each main area with a `Code:` line
   listing its web and iOS files. Build the views under `src/` and
   `ios/`.

## 4. Style and icons

1. Agree on palette, typography, corner radii, surfaces, and light/dark
   themes with the user.
2. Replace only the *App identity* section in `STYLE.md`. Keep *Shared
   rules*, the `/components` dev gallery, the orange dev markers, and
   the control rules in `DECISIONS.md` (*Web controls*).
3. Apply the new tokens in `src/style.css` and
   `ios/Chat/Theme/Theme.swift`. Verify `/components` in light and dark
   mode.
4. Replace `public/icon.svg` and `public/icon-dev.svg`, then run:

   ```sh
   (cd public && for v in '' -dev; do for s in 32 180 192 512 1024; do
     convert -background none -density 300 icon$v.svg -resize ${s}x$s icon$v-$s.png
   done; done && cp icon-1024.png ../ios/Chat/Assets.xcassets/AppIcon.appiconset/icon-1024.png)
   ```

## 5. Agent guides, cleanup, and verification

1. Replace the task walkthrough in `public/llms.txt` and the route
   reference in `public/api.md`, then run the cold-start checks in
   `AGENT-ACCESS.md`.
2. Remove the boilerplate-only sections from `AGENTS.md` and delete
   `NEW-PROJECT.md`.
3. Run `./test --all` and the Xcode unit tests.
