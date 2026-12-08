# app-boilerplate

A starting point for apps with a Bun + SQLite server, a web client, a native iOS client, external agent guides (`/llms.txt` and `/api.md`), and shared coding guidance (`AGENTS.md`, `DECISIONS.md`, `STYLE.md`, `design/`).

The repository ships with **Hello**, a real-time chat app like Slack that is public and free for anyone to join. Hello covers signup, sign-in, public channels, membership, inline replies, edits and deletes, emoji reactions, image and file attachments, live SSE updates with catch-up, device sessions, push notification hooks, and external agent pairing.

## Public crawlability vs. private apps

The boilerplate supports both public crawlable apps (such as a public SaaS or chat directory) and private apps, without forcing either policy:

- **Hello is public and crawlable by default (`crawlable: true` in `server/config.ts`).** Because anyone can create a free account and join any channel in Hello, channel content is freely available. Hello publishes `/robots.txt`, `/sitemap.xml` (omitting empty or near-empty channels), standalone `/about`, `/contact`, and `/privacy` pages (HTML and Markdown, configured via `--operator`, `--contact-email`, and `--operator-country`), and server-rendered HTML and Markdown fallbacks for `/` and every public channel (`/c/<id>`) via `server/public.ts` so search engines and non-JavaScript agents can read them directly.
- **Making a private app is a conscious choice.** If you copy this boilerplate for a private team chat or closed product, set `crawlable: false` in `server/config.ts` (which switches `/robots.txt` to disallow indexing, adds `X-Robots-Tag: noindex`, and disables `/sitemap.xml`), remove or restrict `server/public.ts`, and require authentication on every route that returns private data.

## First-time setup

```sh
./install
```

`./install` installs Bun if it is missing and adds it to your shell `PATH`, runs `bun install`, enables the repository's Git hooks (keeping `design/` specs in sync with client code; see [DECISIONS.md](DECISIONS.md#clients)), and creates a private `.env.dev` file (mode `600`) from `.env.example`. It skips steps that are already done, so you can re-run it safely (pass `-y` to skip the confirmation prompt).

## Local development (server and web)

Seed an empty local dev database before starting the server if you want disposable demo accounts (`alice` and `bob`, password `local-chat-demo`, with Alice's release question in `#builds`):

```sh
./cli seed
```

Start the dev server and live web client build:

```sh
./dev
```

The web app and HTTP API listen at `http://localhost:6810`.

Useful local CLI commands for builders (pass `--data <dir>` for an isolated checkout or test database):

```sh
./cli                                  # interactive REPL with help and tab completion
./cli import <dir>                     # validate and load a written company history into an empty database
./cli password <username>              # prompt without echo and set a password for an existing user
./cli sqlite 'select name from channels'
./cli logs
```

## Native iOS app (Xcode and Simulator)

The native iOS client lives in `ios/Chat.xcodeproj` with two shared schemes:

- `Chat`: builds the iOS app (`com.example.chat`) and runs the zero-network unit test suite (`ChatTests`).
- `ChatLiveUITests`: runs the opt-in live cross-client UI test (`CrossClientChatUITests`) against a running local server.

### Run in Xcode

1. Start the local server with `./dev` (listening on `http://127.0.0.1:6810`).
2. Open `ios/Chat.xcodeproj` in Xcode.
3. Select the `Chat` scheme and an installed iPhone simulator (for example, `iPhone 17`).
4. Run the app. The default server address is `http://127.0.0.1:6810` and can be changed under **Server address** on the sign-in screen or in **Settings**.

### Run from the command line

Run the iOS build and unit tests:

```sh
xcodebuild -project ios/Chat.xcodeproj -scheme Chat \
  -destination 'platform=iOS Simulator,name=iPhone 17' test
```

Run the live simulator UI test against a seeded local server:

```sh
TEST_RUNNER_CHAT_SERVER_URL=http://127.0.0.1:6810 \
TEST_RUNNER_CHAT_USERNAME=bob \
TEST_RUNNER_CHAT_PASSWORD=local-chat-demo \
TEST_RUNNER_CHAT_CHANNEL=builds \
TEST_RUNNER_CHAT_EXPECT_TEXT=release \
TEST_RUNNER_CHAT_REPLY_TEXT="Clear to ship from iOS." \
TEST_RUNNER_CHAT_REACTION="👍" \
xcodebuild -project ios/Chat.xcodeproj -scheme ChatLiveUITests \
  -destination 'platform=iOS Simulator,name=iPhone 17' test
```

### Capture screenshots (web and iOS)

Capture the active iOS Simulator screen:

```sh
xcrun simctl io booted screenshot /tmp/ios-chat.png
```

Capture the web client using Google Chrome headless mode:

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless --screenshot=/tmp/web-chat.png --window-size=1280,900 \
  http://localhost:6810
```

## Verification and smoke tests

Run typechecking and unit/API tests side by side:

```sh
./test
```

Build the production bundle and run the isolated production smoke test (requires no production secrets):

```sh
./build --prod
./test --smoke
```

Run the headless Chrome two-account browser check (`--expensive`), or run fast checks, production smoke, and browser checks together (`--all`):

```sh
./test --expensive
./test --all
```

## Deployment

Deployment artifacts live in `ops/app-boilerplate.service`, `ops/app-boilerplate-dev.service`, `ops/Caddyfile`, and `./deploy`.

### One-time host setup

1. Install Bun at `~/.bun/bin/bun` and `sqlite3`.
2. Create a writable daily log directory at `/var/log/app-boilerplate`.
3. Create the service root and secrets file (`mode 600`) at `~/app-boilerplate/.env.prod` using `.env.example` as a template. (For an optional dev service, also create `~/app-boilerplate-dev/.env.dev`.)
4. Install `ops/app-boilerplate.service` as `~/.config/systemd/user/app-boilerplate.service` (and optionally `ops/app-boilerplate-dev.service` for dev), then run:

   ```sh
   systemctl --user daemon-reload
   systemctl --user enable app-boilerplate.service
   ```

5. Configure Caddy with `ops/Caddyfile` (replacing `app.example.com` with your domain) so Caddy retries `127.0.0.1:6800` during restarts and serves JSON or HTML `503` fallback responses with `Retry-After: 1`.

### Deploy a release

Run on the service host (use `./deploy` without `--prod` for an optional dev instance):

```sh
./deploy --prod
```

`./deploy --prod` clones `origin/main` into `~/app-boilerplate/next`, installs dependencies, runs `./test`, builds `dist-prod/`, backs up the database, verifies schema compatibility against both the new and previous releases (unless a migration starts with `-- breaking`), links `.env.prod`, runs migrations, moves `next/` to `app/`, restarts `app-boilerplate.service`, verifies `/api/version`, rolls back automatically on failure, and keeps the 5 newest previous releases in `attic/`.

If a release containing a `-- breaking` migration fails after the migration has started, `./deploy` leaves the old service stopped on purpose so old code does not run against a changed schema. Pre-migration backups live in `~/app-boilerplate/data/backups/`. While the service remains stopped, move the suspect `app.sqlite`, `app.sqlite-wal`, and `app.sqlite-shm` files aside before restoring a backup and starting the service again.

## Project layout

- `server/`: Bun HTTP/SSE server, SQLite migrations, auth, push notifications, and CLI.
- `src/`: Web client (built into `dist-dev/` or `dist-prod/`).
- `shared/`: Shared ASON codec, IDs, validation rules, TypeScript contract types, and fixtures.
- `ios/`: Native SwiftUI iOS Xcode project, ASON codec, offline cache, unit tests, and live UI test.
- `public/`: Static assets, app icons, and published external agent guides (`llms.txt`, `api.md`).
- `design/`: Client behavior specs linked to code via `Code:` lines.
- `ops/`: systemd user unit and Caddy configuration templates.
