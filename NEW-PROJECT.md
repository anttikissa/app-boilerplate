# New project

An agent follows these steps to start a new project from the boilerplate.

1. Export only version-controlled files from this repository using `git archive HEAD` into the new directory (never copy a working checkout wholesale, so `.env*` secrets, live SQLite databases, iOS user settings, and build outputs are never carried over). Rename `app-boilerplate` everywhere (including `package.json`, `ops/app-boilerplate.service`, `ops/app-boilerplate-dev.service`, `ops/Caddyfile`, `deploy`, and the iOS bundle identifier `com.example.chat`), run `git init`, run `./install`, and create the GitHub repository.
2. Replace the first paragraph of `AGENTS.md` with what the app is.
3. Ask the user about language and region defaults (`DECISIONS.md`, Clients).
4. Replace the placeholder icon (`STYLE.md`, App icon). Generate the PNGs from the two SVGs with ImageMagick and copy `icon-1024.png` into the iOS asset catalog:

   ```sh
   cd public
   for v in '' -dev; do for s in 32 180 192 512 1024; do
     convert -background none -density 300 icon$v.svg -resize ${s}x$s icon$v-$s.png
   done; done
   cp icon-1024.png ../ios/Chat/Assets.xcassets/AppIcon.appiconset/icon-1024.png
   ```

5. Decide whether the app is public or private. For a private app, set `crawlable: false` in `server/config.ts`, remove or restrict `server/public.ts`, and require authentication on every data route. For a public crawlable app or SaaS, keep `crawlable: true`, update `server/public.ts` for the app's public URLs and copy, and pass the real operator name, support email, and country (`--operator`, `--contact-email`, `--operator-country`) in the production service unit (replacing the `example.com` defaults).
6. Replace the channel chat routes, schema, web views, iOS views, and `design/*.md` specs with the new app's domain while keeping the reusable accounts, sessions, sync, push, secrets, and deployment layers.
7. Pick one real task someone would delegate to an agent. Replace the chat walkthrough in `public/llms.txt` and endpoint docs in `public/api.md` with the new app's task and shipped endpoints, then run the cold-start checks in `AGENT-ACCESS.md`.
