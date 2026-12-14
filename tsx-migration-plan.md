# TSX migration plan

This plan moves the web client from hand-built DOM (`h()` in
`src/dom.ts`) to Solid 2 `.tsx` components built by Vite, as in Ghost.
`AGENTS.md` holds the target rules: the file layout, the component
rules and the CSS rules. Read them and the Solid 2 skill before you
start.

The end state:

- `./dev` serves the client through Vite. A saved style change shows
  at once, and a saved component changes in place, without a reload.
- `./build` makes the production client with Vite.
- `./run`, `./deploy` and the server read the build the same way as
  now.

## Rules for the whole migration

- Every step leaves a working app: `./test --all` passes and the
  server serves the client. Commit and push after each step.
- Move one screen at a time. Old and new code live side by side until
  the last screen moves.
- Keep behavior and looks. Compare each moved screen with a screenshot
  taken before the move, on a phone width and a desktop width.
- Keep every rule in `AGENTS.md` and `STYLE.md` that is not about the
  old DOM helpers (scroll position, focus, touch, dialogs, keyboard
  shortcuts, text selection).

## Step 1: Vite build with no screen changes

Add the packages:

```sh
bun add solid-js@2.0.0-rc.19 @solidjs/web@2.0.0-rc.19
bun add -d vite@8.3.5 @solidjs/vite-plugin@3.0.0-next.52
```

Use the versions Ghost uses. Keep `solid-js` and `@solidjs/web` at the
same version.

Add `vite.config.ts`:

```ts
// Builds and serves the web client: Solid's Vite plugin in client start mode, as in Ghost.
import { defineConfig } from 'vite'
import solid from '@solidjs/vite-plugin'

export default defineConfig({
	plugins: [solid({ start: true })],
})
```

In `tsconfig.json`, add `"jsx": "preserve"` and
`"jsxImportSource": "@solidjs/web"`, add `"vite/client"` to `types`,
and add `vite.config.ts` to `include`.

Add `src/Document.tsx` with what `src/index.html` holds now: the meta
tags, the title, the service-doc link and the icon and manifest links
(the `<!--public-->` links in `scripts/build.ts`). Keep the
`<!--head-->` marker in the head and `<main id="loading"><!--body--></main>`
in the body, because `server/static.ts` fills them for public pages.

Add `src/App.tsx`. In this step it only runs the old entry: it imports
what `src/main.ts` does and mounts the old views into the body. Delete
`src/index.html` and `src/main.ts` when `App.tsx` takes over their work.

Build-time constants: replace `BUILD_VERSION` and `BUILD_DEV` with
Vite's `define` in `vite.config.ts` (`BUILD_DEV` becomes
`import.meta.env.DEV`). The version still comes from git HEAD inside
every build, and `version.txt` keeps the exact same value; see the
single-version rule in `AGENTS.md`.

Production build: `./build` runs `bun --bun vite build` and then the
steps Vite does not do, in `scripts/build.ts`:

- Move Vite's `dist/client/` output into `dist-dev`, `dist-prod` or
  `dist-test` (Vite's `--outDir`, or `build.outDir` from the mode, as in
  Ping's `vite.config.ts`).
- Build `src/sw.ts` to `sw.js` with `Bun.build`, as now. The service
  worker is not part of the page bundle.
- Copy `public/`, swap the dev icons and the dev manifest name for
  dev builds, and write `version.txt`.

Vite already copies `public/`, so drop the copy in the script if
Vite's copy gives the same result.

Dev server: copy Ghost's `server/dev.ts`. Vite serves the client on
`config.port`, and the API server runs on the next port. Vite proxies
`/api` (including the `/api/events` stream) to the API server. Also
proxy every path that `server/static.ts` answers itself: `/files/`,
`/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/api.md`, the info pages,
and the public channel pages that render server-side. `./dev` runs
`bun --watch server/dev.ts`, so server edits restart only the server.

Check: `./dev` serves the app, and a change in a CSS file shows at
once without a reload. `./build --prod` gives a `dist-prod` that
`./run --prod` serves. `./test --all` passes.

## Step 2: Shared parts as components

Move the shared parts first, because every screen uses them:

- `src/dom.ts`: `dialog()`, `toast()` and `updatePill()` (in
  `src/views.ts`) become components in `src/components/`. `typeToFocus`,
  `topJump`, `onHeaderTopTap`, `trackKeyboard` and `pastedFiles` move
  to `src/lib/` as plain functions that components call.
- `src/tooltip.ts`, `src/avatar.ts`, `src/emoji-picker.ts`,
  `src/emoji-preview.ts`, `src/emoji-suggest.ts` and `src/mentions.ts`
  become components in `src/components/`.
- `src/form.ts`, `src/attach.ts`, `src/viewer.ts`, `src/crop.ts` and
  `src/range.ts` become components where they draw UI and stay in
  `src/lib/` where they do not.

Move `src/components.ts` (the `/components` gallery) to
`src/routes/Components.tsx` and load it only in dev builds.

## Step 3: Screens, one by one

Move each screen into its own file in `src/routes/`, in this order:

1. `authView()` from `src/views.ts` (login and signup).
2. `appView()` from `src/views.ts`: the channel list and the channel.
   It is about 2,600 lines, so split it into the channel list, the
   channel header, the message list and the composer.
3. `threadPaneView()`, `threadStripView()`, `broadcastBannerView()` and
   `hoverBarView()` from `src/threads.ts`.
4. `searchView()` from `src/search.ts`.
5. `activityView()` from `src/activity.ts`.
6. `profilePane()` and `openEditProfile()` from `src/profile.ts`.
7. `settingsView()` from `src/settings.ts`.
8. `chatStyleView()` from `src/chat-style.ts` with
   `src/chat-style.css`.

Move the screen's CSS from `src/style.css` into a CSS file next to it,
and rewrite the selectors by the CSS rules in `AGENTS.md`.

`src/state.ts` stays the one live store. A screen reads it and never
copies its data into a local signal.

Delete each old view function in the same commit as its new screen.

## Step 4: Clean up

- Delete `src/dom.ts` when nothing imports it.
- What remains of `src/style.css` becomes `src/global.css`: the custom
  properties for colors, radii and type sizes, and the base element
  styles.
- Remove the AGENTS.md rules that name the old helpers (`h()`, `bind()`,
  `scope()`).
- Update `NEW-PROJECT.md` and `README.md` where they name the old
  files.

## Check after every step

- `./test --all` passes.
- `./dev`: a CSS change and a component change show without a reload.
- On a phone width: scroll position, the keyboard and dialogs work as
  before.
- `./build --prod && ./run --prod` serves the app.
