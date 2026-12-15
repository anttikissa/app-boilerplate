# Starting a new project

## 1. Confirm with the user

1. What is the app name? Which GitHub repository should it use, and should
   that repository be public? Should the app itself be public or private?
2. Which languages and regions must the app support now? Which might it
   support later?
3. Is SQLite suitable now? Might the app need PostgreSQL later?
4. How should people sign in now and later? For example: username and
   password, email, or an anonymous device session stored in localStorage
   with a one-time code to sign in on another device.
5. Does the app need chat? If so, which parts of Hello should it reuse?

## 2. Create the project

1. Run this from the boilerplate directory. Replace `my-app` with the app slug.

   ```sh
   app=my-app
   mkdir "../$app" && git archive HEAD | tar -xf - -C "../$app" && cd "../$app"
   ```

2. Set `name` in `package.json`. Run `git init` and `./install`. Create the
   GitHub repository with the agreed visibility.
3. Record confirmed decisions in `DECISIONS.md` and possible future
   changes in `TODO.md` under *Deferred*.
4. Rename the two `ops/hello*.service` files and update their descriptions
   and working directories. Set the domain in `ops/Caddyfile`. Replace
   `com.example.chat` with the iOS bundle ID.
5. For a private app, set `crawlable: false` in `server/config.ts`, restrict
   public pages, and require authentication on data routes. For a public
   app, set `crawlable: true` and set `--operator`, `--contact-email`, and
   `--operator-country` in the production service unit.

## 3. Keep the foundation; trim Hello

Keep everything outside the Hello inventory below. For a chat app, keep and
adapt the agreed Hello features. Otherwise, remove the Hello pieces.

### Remove whole files

- **Server:** `server/api/channels.ts`, `server/api/channels/`,
  `server/api/messages/`, `server/api/messages/[id].ts`,
  `server/api/activity.ts`, `server/api/search.ts`,
  `server/api/emoji.ts`, `server/api/me/status.ts`, `server/chat.ts`,
  `server/activity.ts`, `server/search.ts`, `server/status.ts`,
  `server/import.ts`, `server/import.test.ts`, and `plugins/slack/`.
- **Shared:** `shared/chat.test.ts` and `shared/fixtures/conversation.json`.
- **Web:** `src/routes/{Activity,Channel,Thread,Search,ChatStyle}.tsx`,
  `src/components/{Sidebar,ChannelHeader,Timeline,MessageRow,Composer,Mentions,EmojiSuggest,EmojiPreview}.tsx`,
  their CSS files, and `public/chat-style/`.
- **iOS (`ios/Chat/Views/`):** `ChannelListView.swift`,
  `ChannelTimelineView.swift`, `ThreadView.swift`, `ComposerView.swift`,
  `MessageRowView.swift`, `EditMessageSheet.swift`, `NewChannelSheet.swift`,
  and `StatusSheet.swift`.
- **Examples:** `design/chat.md` and `seed/`.

### Remove or replace only the Hello parts

- **Database:** Remove `channels`, `members`, `messages`, `reactions`,
  `message_search`, `mentions`, `thread_reads`, `mirror_ids`, `custom_emoji`,
  and chat columns and indexes. Keep accounts, sessions, pairing codes,
  uploads, and the change log.
- **Server:** Replace channel pages in `server/public.ts`, chat access and
  routing in `server/static.ts`, chat changes in `server/sync.ts`, chat
  notifications in `server/push.ts`, and chat commands in `server/cli.ts`.
  Replace the chat write interface in `server/mirror.ts` and its wiring in
  `server/plugins.ts` if the app uses plugins. Keep account operations in
  `server/api/me.ts`. Replace channel ownership in `server/files.ts` and
  apply equivalent file-access checks to the new resources.
- **Shared and web:** Move reusable account and file types and helpers out of
  `shared/chat.ts`; remove its chat code. Trim chat fields from `shared/rules.ts`
  and `shared/preferences.ts`. Replace chat UI, state, and styles in
  `src/routes/Workspace.tsx`, `src/state.ts`, `src/copy.ts`, and `src/global.css`.
  Update `src/App.tsx` and `src/routes/Settings.tsx` imports. Remove Settings'
  Chat style entry, message integrations in `src/routes/Profile.tsx`, and custom
  emoji wiring in `src/emoji.ts` and `src/components/EmojiPicker.tsx`. Keep the
  shared controls, standard emoji picker, and profiles.
- **iOS:** Replace the chat shell in `ChatApp.swift` and `Views/RootView.swift`.
  Trim chat code from `Core/Models.swift`, `APIClient.swift`, `ChatStore.swift`,
  `OfflineCache.swift`, and `Validation.swift`. Keep sign-in, Settings,
  sessions, push registration, profiles, and offline storage.
- **Tests:** Replace chat scenarios in `server/api.test.ts`,
  `server/public.test.ts`, `server/smoke.ts`, `scripts/browser-check.ts`,
  `ios/ChatTests/`, and `ios/ChatUITests/`. Keep foundation coverage.
- **`DECISIONS.md`:** Replace *Example app: Hello*. Trim the chat-only rules
  in *Clients*, *Web controls*, *Plugins and mirrors*, and the chat CLI
  examples in *Tooling*. Keep the shared rules.
- **`AGENTS.md`:** Replace the app description and trim the chat-only rules
  in *Specific coding details* (composer, timelines, mentions, sending,
  and Slack mirrors). Keep the general coding and testing rules.
- **`README.md`:** Replace the Hello intro and examples in *Public
  crawlability vs. private apps*, *Local development*, *Native iOS app*,
  *Verification and smoke tests*, and *Deployment*. Remove the chat *TODO*
  section. In `TODO.md`, remove Hello tasks and keep the new app's plans.
- **`design/settings.md`:** Remove *Chat style (web)*, *User status (iOS)*,
  and the chat-style files from `Code:`.
- **`public/api.md`:** Replace *Channels, Messages, and Reactions*, the chat
  shapes in *Core Data Shapes*, the status endpoints, and chat examples
  in *Conventions*, *Files*, and *Sync, Catch-Up, and Server Info*.
- **`public/llms.txt` and `AGENT-ACCESS.md`:** Replace the chat walkthrough
  and cold-start scenarios. Keep the shared agent access rules.

## 4. Build and verify

1. Add the app's migrations, routes, and client views. Follow `DECISIONS.md`
   for API, sync, and database rules. Link client files from the feature specs
   in `design/`.
2. Replace *App identity* in `STYLE.md` with the approved styles. Keep *Shared
   rules*, the dev markers, and `/components`. Check the gallery in both
   themes. Replace the production and dev SVG icons and regenerate the PNGs
   and the iOS app icon.
3. Run `./test --all` and the cold-start check in `AGENT-ACCESS.md`.
   Run Xcode unit tests only if the project includes an iOS app.
4. Delete this guide and remove its references from `AGENTS.md` and
   *Tooling* in `DECISIONS.md`.
