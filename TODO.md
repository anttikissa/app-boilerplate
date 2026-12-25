# TODO

Who: **Antti** writes it; **agent** drafts it, Antti reviews.

Keep only unfinished, partial, or deferred work here. Completed work is documented in `README.md`, `DECISIONS.md`, `AGENT-ACCESS.md`, and `design/`.

## Unfinished and partial

- [ ] **Visual style (`STYLE.md`):** Finalize the approved look in `STYLE.md` after Antti reviews the clickable style sample, then replace the provisional tokens in `src/style.css` and `ios/Chat/Theme/Theme.swift`.
- [ ] **Real Linux host deployment and live push:** `./deploy` was rehearsed on macOS with local Bun servers and a `systemctl` stand-in, and `ops/Caddyfile` was validated locally for `503` + `Retry-After`. Still untested on a real Linux host with systemd user units, live Caddy TLS, and real Web Push / APNs delivery on a physical device.
- [ ] **Expand-and-contract migration guidance:** Copy expand-and-contract migration steps into `AGENTS.md` (currently covered in `DECISIONS.md` and enforced via `./deploy`'s old-release smoke test).

## Deferred

- [ ] **Android client and multi-client trailers:** Add the Android client (Compose state and FCM push notifications), document how `design/` specs reach every client, and define "tested" trailers for clients a given host cannot build.
- [ ] **Logging rotation and viewer:** Decide log rotation/retention and an optional log viewer and search service beyond daily plain-line files in `/var/log/<app>/`.
- [ ] **Additional building blocks:** Survey Hal and Ping for more self-contained modules worth copying alongside `shared/ason.ts` and `shared/tid.ts` (for example, `live-file.ts`).
- [ ] **Message edits and deletes in sync:** Extend the change log and client stores for edits and deletes when an app adds mutable records.
- [ ] **Region phone codes:** Add phone country-code defaults when an app needs phone numbers (the 12/24-hour clock device default is implemented).
- [ ] **Hidden mobile dev/prod switch:** Add a dev/prod server switch for Release builds once a hosted dev environment exists.
- [ ] **`__Host-s` session cookie prefix:** Optional future hardening to prevent cookie injection from untrusted sibling subdomains under the same parent domain (deferred while `s` is kept simple).
