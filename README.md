# app-boilerplate

A starting point for apps with a Bun + SQLite server, a web client, a native iOS client, external agent guides (`/llms.txt` and `/api.md`), and shared coding guidance (`AGENTS.md`, `DECISIONS.md`, `STYLE.md`, `design/`).

The repository ships with **Hello**, a real-time chat app like Slack that is public and free for anyone to join. Hello covers signup, sign-in, open and private channels, membership, inline replies, `@mentions`, pinned messages, full-text search, edits and deletes, emoji reactions, image and file attachments, user status, profile photos, live SSE updates with catch-up, device sessions, push notification hooks, and external agent pairing.

## Public crawlability vs. private apps

The boilerplate supports both public crawlable apps (such as a public SaaS or chat directory) and private apps, without forcing either policy:

- **Hello is public and crawlable by default (`crawlable: true` in `server/config.ts`).** Because anyone can create a free account and join open channels in Hello, open channel content is freely available while private channels and their files stay hidden from public pages and sitemaps. Hello publishes `/robots.txt`, `/sitemap.xml` (omitting private channels and empty or near-empty open channels), standalone `/about`, `/contact`, and `/privacy` pages (HTML and Markdown, configured via `--operator`, `--contact-email`, and `--operator-country`), and server-rendered HTML and Markdown fallbacks for `/` and every open channel (`/c/<id>`) via `server/public.ts` so search engines and non-JavaScript agents can read them directly.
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

The web app and HTTP API listen at `http://localhost:4040`.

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

1. Start the local server with `./dev` (listening on `http://127.0.0.1:4040`).
2. Open `ios/Chat.xcodeproj` in Xcode.
3. Select the `Chat` scheme and an installed iPhone simulator (for example, `iPhone 17`).
4. Run the app. The default server address is `http://127.0.0.1:4040` and can be changed under **Server address** on the sign-in screen or in **Settings**.

### Run from the command line

Run the iOS build and unit tests:

```sh
xcodebuild -project ios/Chat.xcodeproj -scheme Chat \
  -destination 'platform=iOS Simulator,name=iPhone 17' test
```

Run the live simulator UI test against a seeded local server:

```sh
TEST_RUNNER_CHAT_SERVER_URL=http://127.0.0.1:4040 \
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
  http://localhost:4040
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

Deployment artifacts live in `ops/hello.service`, `ops/hello-dev.service`, `ops/Caddyfile`, and `./deploy`. Both `server/config.ts` and `./deploy` read the app name (`hello`) from `package.json`, keeping it separate from the repository name (`app-boilerplate`).

### One-time host setup

1. Install Bun at `~/.bun/bin/bun` and `sqlite3`.
2. Enable user lingering so systemd user units stay running after SSH closes:

   ```sh
   loginctl enable-linger <user>
   ```

3. Create a writable daily log directory at `/var/log/hello` (for other projects, `/var/log/<name>`).
4. Create `~/hello-prod/` (which serves directly as the running checkout, with no `app/` subfolder) and put the secrets file (`mode 600`) at `~/hello-prod/.env.prod` using `.env.example` as a template. Using the `-prod` suffix prevents collisions with a working checkout at `~/hello`. Inside `~/hello-prod/`, `./data` holds the SQLite database, pre-migration backups, and uploaded files. In production, `./data` must be either a regular directory or an absolute symlink directly to a real `~/disk/<name>` directory on an attached volume (`server/data-path.ts` rejects scratch paths, relative links, chained links, and dev checkouts pointing at production storage). (For an optional dev service, also create `~/hello-dev/.env.dev` with its own regular `data` directory.)
   For a new installation, follow the database setup in `DECISIONS.md` before the first deploy. Production requires an initialized database.
5. Install `ops/hello.service` (`WorkingDirectory=%h/hello-prod`) as `~/.config/systemd/user/hello.service` (and optionally `ops/hello-dev.service` with `WorkingDirectory=%h/hello-dev` for dev), which configures `MemoryMax=1G`, `Restart=always`, `RestartSec=1`, and `PATH` for `~/.bun/bin`, then run:

   ```sh
   systemctl --user daemon-reload
   systemctl --user enable hello.service
   ```

6. Configure Caddy with `ops/Caddyfile` (replacing `app.example.com` with your domain) so Caddy retries `127.0.0.1:6800` during restarts and serves JSON or HTML `503` fallback responses with `Retry-After: 1`.
7. On a development machine, optionally set the local (uncommitted) Git config key so `./deploy` pushes `main` and runs over SSH on the server:

   ```sh
   git config deploy.host deploy@example.com
   ```

### Deploy a release

Run from a development machine (with `git config deploy.host` set) or directly on the server:

```sh
./deploy          # deploy production (same as ./deploy --prod)
./deploy --dev    # deploy an optional dev instance
```

`./deploy` keeps staging, locks, and archives in one shared `~/attic/` directory across all apps on the host. It serializes overlapping deploys with `flock` (`~/attic/.hello-prod.lock`), warns if `~/hello-prod/` has uncommitted or unpushed changes (still preserved in `~/attic/`), clones locally from `~/hello-prod/` and fetches `origin/main` into `~/attic/hello-prod-next` (or clones `origin` on first deploy), installs with `bun install --frozen-lockfile`, runs `./test` and `./build --prod` in parallel, and smoke-tests a snapshot of `~/hello-prod/data/app.sqlite` against both the new release and the current release (unless a new migration starts with `-- breaking`).

Next, `./deploy` stops `hello.service` briefly (Caddy retries for 30 s), moves `data` (preserving a regular directory or symlink) and `.env.prod` into the new release, runs migrations (`server/db.ts --prod`, saving a pre-migration backup in `data/backups/`), moves the old `~/hello-prod` into `~/attic/hello-prod-YYYYMMDDTHHMMSSZ-<shortsha>` (keeping the 5 newest per `<name>-<env>`), moves the new release into `~/hello-prod`, starts `hello.service`, and verifies `/api/version` matches the new commit. On migration or startup failure, `./deploy` moves `data` and `.env.prod` back to the previous release, restores it to `~/hello-prod`, saves any failed candidate at `~/attic/hello-prod-failed-YYYYMMDDTHHMMSSZ-<shortsha>`, and restarts the previous release.

If a release containing a `-- breaking` migration fails after the migration has started, `./deploy` leaves the old service stopped on purpose so old code does not run against a changed schema. Pre-migration backups live in `~/hello-prod/data/backups/`. While the service remains stopped, move the suspect `app.sqlite`, `app.sqlite-wal`, and `app.sqlite-shm` files aside before restoring a backup and starting the service again.

## Project layout

- `server/`: Bun HTTP/SSE server, SQLite migrations, auth, push notifications, and CLI.
- `src/`: Web client (built into `dist-dev/` or `dist-prod/`).
- `shared/`: Shared ASON codec, IDs, validation rules, TypeScript contract types, and fixtures.
- `ios/`: Native SwiftUI iOS Xcode project, ASON codec, offline cache, unit tests, and live UI test.
- `public/`: Static assets, app icons, and published external agent guides (`llms.txt`, `api.md`).
- `design/`: Client behavior specs linked to code via `Code:` lines.
- `ops/`: systemd user unit and Caddy configuration templates.

## TODO

- Mentions of a deleted account keep its old `@name` text, so a new account that takes the freed name looks mentioned in old messages (it is not notified or linked). Slack instead shows the deleted person's old name.
- An edit opened before a rename saves the old `@name`, which drops or redirects that mention.
