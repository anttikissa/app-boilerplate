# Crumb Oy: Channel Directory

Crumb starts on Monday 2026-06-15 with Hello's single default channel, `#company`. Every other channel opens organically when recurring work or social chatter overflows an existing channel.

All channel names obey Hello's validation rule (`^[a-zA-Z0-9_-]{1,40}$`). Crumb runs its own private Hello instance behind a login; at launch, every channel on the instance is visible to every signed-in account (including guests such as job candidates, contractors, advisors, and `antti`), with no DMs, no delete-channel command, and no formal archive command. On Friday 2026-09-18 (W14), `antti` ships **private channels** — private only from creation, never converted from an open channel (and declines DMs for good: "Use a private channel with two people. One feature, not two."). Mikko renames the old open `#hiring-debrief` and `#accounting` to `#old-hiring-debrief` and `#old-accounting`, creates brand-new private `#hiring-debrief` and `#accounting`, and adds the right members; later HR and finance talk goes into newly created private channels. When a temporary or completed channel retires, members leave it (dormant) or rename it with an `old-` or `archived-` prefix using Hello's `Rename` action.

## Summary index (30 channels)

| Channel | Created | Creator | Lifecycle |
|---|---|---|---|
| `#company` | 2026-06-15 (W01) | `mikko` (default) | Active through Dec 8 |
| `#random` | 2026-06-16 (W01) | `venla` | Active through Dec 8 |
| `#hello` | 2026-06-16 (W01) | `olli` | Active through Dec 8 (vendor channel with `antti`; ships fast, ends with open Dec 7-8 requests) |
| `#eng` | 2026-06-22 (W02) | `olli` | Active through Dec 8 |
| `#design` | 2026-06-29 (W03) | `venla` | Active through Dec 8 |
| `#pilot-pullapaja` | 2026-07-06 (W04) | `mikko` | Spikes W04-W07, dormant W11-W17, resurfaces W18, dormant after |
| `#old-accounting` | 2026-07-13 (W05) | `mikko` | Open `#accounting` W05-W14; renamed `old-accounting` Sep 18 when replaced by private `#accounting`; dormant after |
| `#sales` | 2026-07-20 (W06) | `sara` | Active through Dec 8 |
| `#interview-markus` | 2026-07-27 (W07) | `olli` | Temporary W07; renamed `archived-interview-markus` W08 |
| `#bread-pics` | 2026-07-30 (W07) | `venla` | Active through Dec 8 (real attached images from day one!) |
| `#pilot-auramaki` | 2026-08-05 (W08) | `sara` | Spikes W08-W11, quiet W12-W18, resurfaces W19 and W25 |
| `#interview-katja` | 2026-08-10 (W09) | `venla` | Temporary W09; renamed `archived-interview-katja` W10 |
| `#ml` | 2026-08-12 (W09) | `priya` | Active through Dec 8 |
| `#lunch` | 2026-08-18 (W10) | `sara` | Active through Dec 8 (sharp weekday 10:45-12:15 spikes) |
| `#memes` | 2026-08-25 (W11) | `henri` | Active through Dec 8 (real attached meme images!) |
| `#hiring` | 2026-09-02 (W12) | `mikko` | Active through Dec 8 (bursty around hiring waves) |
| `#interview-samuli` | 2026-09-14 (W14) | `priya` | Temporary W14; renamed `archived-interview-samuli` W15 |
| `#old-hiring-debrief` | 2026-09-15 (W14) | `mikko` | Open `#hiring-debrief` visibility scare Sep 16 (messages deleted); renamed `old-hiring-debrief` Sep 18; permanently dead |
| `#marketing` | 2026-09-16 (W14) | `noora` | Active through Dec 8 |
| `#accounting` | 2026-09-18 (W14) | `mikko` | **Created private Sep 18** (`created private` + `added`); replaces `#old-accounting`; active through Dec 8 |
| `#hiring-debrief` | 2026-09-18 (W14) | `mikko` | **Created private Sep 18** (`created private` + `added`); replaces `#old-hiring-debrief`; active through Dec 8 |
| `#pilot-kuura` | 2026-09-21 (W15) | `jussi` | Spikes W15-W18 (churn), dormant after W19 |
| `#ops` | 2026-09-23 (W15) | `mikko_t` | Active through Dec 8 (low baseline, sharp incident spikes) |
| `#office-move` | 2026-09-28 (W16) | `aada` | Heavy W16-W20, quiet W21-W24, resurfaces W25 for radiator & party |
| `#product` | 2026-10-19 (W19) | `mei` | Active through Dec 8 |
| `#slush-2026` | 2026-10-26 (W20) | `noora` | Massive spike W22-W23, wrap-up W24, dormant W25-W26 |
| `#pilot-solen` | 2026-11-03 (W21) | `linnea` | Active W21-W26 (Stockholm rollout) |
| `#pohjola-enterprise` | 2026-11-19 (W23) | `timo` | Active W23-W26 (enterprise discovery) |
| `#interview-paula` | 2026-11-23 (W24) | `helena` | Temporary W24; renamed `archived-interview-paula` W25 |
| `#pikkujoulu` | 2026-11-25 (W24) | `aada` | Spikes W24-W25 (Dec 4 party), brief Monday-after notes W26 |

---

## Core company channels

### `#company`
- **Created:** 2026-06-15 (W01), default workspace channel (initialized by `mikko`).
- **Purpose:** Company-wide announcements, new-hire introductions and greetings, funding updates, HQ moves, weekly Friday recaps, and major customer wins.
- **Tone:** Warm, brisk, celebratory on wins, candid on setbacks (such as the Kahvila Kuura churn post-mortem and Roope's departure). Primary channel for large emoji reaction pileups (`🎉`, `🥐`, `🚀`, `❤️`).
- **Typical members:** All full-time staff, plus investors/advisors (`kari_ang` reaction-only, `sanna_adv`, `ilkka_adv` reaction-only, `henrik_vc`).
- **Archived:** Never.

### `#random`
- **Created:** 2026-06-16 (W01) by `venla` ("so we stop clogging `#company` with Oodi power-outlet updates").
- **Purpose:** Non-work chatter, Helsinki weather and tram delays, weekend mokki notes, music/sauna tips, and early open-channel micro-pings ("hey tuomas check your email") before private channels ship in W14 (after W14, two-person private channels replace DMs).
- **Tone:** Casual, dryly funny, fragmentary. One of the few channels with light weekend activity.
- **Typical members:** Almost all staff; heaviest posters are `mikko`, `venla`, `henri`, `kasper`, `sara`, `aada`, `emmi`, `joonas`, `claire`. `mikko_t` lurks and reacts only.
- **Archived:** Never.

### `#lunch`
- **Created:** 2026-08-18 (W10) by `sara` (after the team hits 9 people at Maria 01; `aada` takes over lunch polls once she joins in W12).
- **Purpose:** Daily 11:15 vs 11:45 lunch coordination around Maria 01 (and later Konepaja/Vallila spots like Konepaja Biergarten, Thai Orchid, Sture21), plus urgent alerts whenever leftover bakery pulla lands on the kitchen counter.
- **Tone:** Fast, hungry, opinionated, very short bursts between 10:45 and 12:15 on weekdays.
- **Typical members:** Most Helsinki-based staff (`sara`, `aada`, `tomas`, `elena`, `kasper`, `kaisa`, `emmi`, `joonas`, `claire`, `venla`).
- **Archived:** Never.

### `#bread-pics`
- **Created:** 2026-07-30 (W07) by `venla`.
- **Purpose:** Reports from 04:30 AM bakery ride-alongs, sourdough crumb ratings, pastry photos from customer visits, and Friday pulla tax documentation. Because `antti` shipped image uploads back in W01 (~Jun 18), members attach real bakery photos directly in the channel.
- **Tone:** Affectionate, food-obsessed, competitive (Finnish `korvapuusti` vs Swedish `kanelbulle` vs French croissant lamination once `claire` joins).
- **Typical members:** `venla`, `sara`, `jussi`, `tomas`, `iida`, `linnea`, `elena`, `pinja`, `claire`, `ville_photo` (during shoots), and `ilkka_adv` (strictly reaction-only `🥐`).
- **Archived:** Never.

### `#memes`
- **Created:** 2026-08-25 (W11) by `henri` ("after the third Winpos CSV incident, I need a containment zone").
- **Purpose:** Internal jokes, POS encoding pain, "47.3 korvapuusti" remixes, Moccamaster vs La Marzocco propaganda, AI buzzword parody, Hello feature-debate jokes, and attached drawn croissant memes from the artifact manifest.
- **Tone:** Chaotic, lowercase, deadpan, high reaction density (`😂`, `💀`, `🔥`).
- **Typical members:** `henri`, `kasper`, `noora`, `lauri`, `sofia`, `joonas`, `emmi`, `mikko` (gets roasted good-naturedly), `olli` (drops one deadpan line a month).
- **Archived:** Never.

---

## Product, engineering, data, and operations channels

### `#eng`
- **Created:** 2026-06-22 (W02) by `olli`.
- **Purpose:** Core backend, frontend, POS ingestion, database schema, PR reviews, deploy notices, and early forecasting math before `#ml` splits out in W09.
- **Tone:** Pragmatic, concise, technical, alternating between calm `tuomas` release notes and `henri`/`kasper` CSV despair. Occasional interleaved debates because Hello has no separate threads.
- **Typical members:** `olli`, `tuomas`, `henri`, `kasper`, `mikko_t`, `daniel`, `emmi`, `lauri`, `lukas`, `kaisa`, `joonas`, plus `tomas`, `priya`, and `mei` when shipping cross-functional changes.
- **Archived:** Never.

### `#design`
- **Created:** 2026-06-29 (W03) by `venla` (the same Monday English starts, as bake-sheet UX gets serious).
- **Purpose:** Baker tablet UI, print CSS for 04:00 paper bake sheets, attached UI screenshots and mockups, Figma links, typography, brand system, and Slush booth/merch visual drafts. Screenshots attach directly from day one of `#design` (after W01 uploads ship), while designers still complain that Figma URLs lack rich link previews.
- **Tone:** Thoughtful, visual, detail-oriented, gently sarcastic about sparkle icons.
- **Typical members:** `venla`, `elena`, `sofia`, `kasper`, `emmi`, `lukas`, `mei`, `noora`, `ville_photo` (during shoots).
- **Archived:** Never.

### `#ml`
- **Created:** 2026-08-12 (W09) by `priya`.
- **Purpose:** Demand forecasting architecture, FMI weather features, holiday/event calendars, backtest scorecards, the September classical-vs-foundation-model bake-off, and grounded LLM explanation guardrails.
- **Tone:** Analytical, spirited, metric-heavy; home to the affectionate intellectual rivalry between `olli` and `priya` moderated by `tomas` and `daniel`.
- **Typical members:** `priya`, `tomas`, `olli`, `daniel`, `arjun`, `lauri`, `mei` (occasional scope checks), `jussi` (reality checks on dough lead times).
- **Archived:** Never.

### `#ops`
- **Created:** 2026-09-23 (W15) by `mikko_t`.
- **Purpose:** Production uptime, 03:00 AM bake-sheet cron execution, Postgres maintenance, backup alerts, and incident triage (including the Sunday 2026-10-25 DST double-run and Joonas's staging hiccup).
- **Tone:** Terse, low-noise, serious during incidents, completely silent for days between events. One of the rare channels with 03:00-05:00 AM or weekend incident spikes.
- **Typical members:** `mikko_t`, `olli`, `tuomas`, `henri`, `daniel`, `lauri`, `kaisa`, `lukas`.
- **Archived:** Never.

### `#product`
- **Created:** 2026-10-19 (W19) by `mei` (on her first day).
- **Purpose:** Weekly roadmap prioritization, synthesizing baker feedback from CS/sales, settling UI/scope tradeoffs (explanation text vs sparkles, offline mode vs enterprise SSO), and feature specs.
- **Tone:** Structured, decision-oriented, crisp numbered summaries.
- **Typical members:** `mei`, `venla`, `elena`, `tuomas`, `olli`, `tomas`, `priya`, `jussi`, `iida`, `mikko`.
- **Archived:** Never.

---

## Business, sales, marketing, finance, and office channels

### `#old-accounting` *(originally `#accounting`, open)*
- **Created:** 2026-07-13 (W05) by `mikko`.
- **Purpose:** Crumb's initial open bookkeeping and VAT (`ALV`) channel from W05 to W14 (keeping sensitive personal tax/payroll data strictly offline because guest accounts could read every open channel). On **Fri 2026-09-18 (W14)**, once `antti` ships private channels (private only from creation, never converted), `mikko` renames this channel to `#old-accounting` and opens a fresh private `#accounting`.
- **Tone:** Dry, exact, polite, punctuated by `petri_acc`'s curt receipt pings and `laura_law`'s Pre-seed SAFE redlines.
- **Typical members:** `mikko`, `aada`, `petri_acc`, `laura_law` (Pre-seed window), `sara`.
- **Archived:** Renamed `old-accounting` on 2026-09-18 (W14); permanently dormant thereafter.

### `#accounting` *(created private 2026-09-18)*
- **Created:** 2026-09-18 (W14) by `mikko` via `created private` (replacing `#old-accounting`; members enter only via `added`, never `joined`).
- **Purpose:** Private bookkeeping, VAT (`ALV`) filings, attached monthly bookkeeping and invoice PDFs, missing receipt chases, Business Finland Tempo grant reporting, customer invoicing, legal bills, and Q1 2027 budget drafts.
- **Tone:** Dry, exact, polite, punctuated by `petri_acc`'s curt receipt pings (W14-W22) and `matti`'s deadpan expense investigations (W22-W26). Even in a private channel, restricted offer letters, SAFE/term sheets, NDAs, and the embargoed W21-W23 Seed round stay offline.
- **Typical members:** `mikko` (creator), then added: `aada`, `petri_acc` (until Nov 13), `laura_law` (deal windows), `sara`, `matti` (from Nov 9), `timo`, `kaisa` (SEK billing).
- **Archived:** Never (private from creation on 2026-09-18).

### `#sales`
- **Created:** 2026-07-20 (W06) by `sara` (on her first day).
- **Purpose:** Field bakery visit notes, pipeline updates, pricing debates (EUR 149 vs 179), ResQ Club and clipboard objections, deal-won bells (`🔔`), and post-Slush lead triage.
- **Tone:** Energetic, vivid, competitive; contrasts `sara`'s early-morning van stories, `linnea`'s Stockholm polish, `timo`'s formal enterprise updates, and `roope`'s short-lived hustle-bro missteps in W21-W23.
- **Typical members:** `sara`, `mikko`, `jussi`, `linnea`, `timo`, `iida`, `roope` (W21-W24), `oskar`, `pinja`, `noora`, `sanna_adv`, `henrik_vc`, `kari_ang` (reaction-only).
- **Archived:** Never.

### `#hiring`
- **Created:** 2026-09-02 (W12) by `mikko`.
- **Purpose:** Open headcount priorities, job description drafts, referral requests, and scheduling logistics. Candidate evaluations stay in the private `#hiring-debrief` created on Sep 18 (and later HR talk uses newly created private channels).
- **Tone:** Practical, fast-moving, becomes far more structured once `helena` joins in W24 (pins hiring scorecards and open-role summaries).
- **Typical members:** `mikko`, `olli`, `venla`, `tomas`, `aada`, `priya`, `mei`, `helena`.
- **Archived:** Never.

### `#old-hiring-debrief` *(originally `#hiring-debrief`, open)*
- **Created:** 2026-09-15 (W14) by `mikko`.
- **Purpose:** Created by mistake as an open channel visible to every signed-in account (including guests and candidates) to discuss `samuli_cand` on Sep 15. On Sep 16 morning, `samuli_cand` politely alerts `priya` that he can see it in his sidebar, triggering an immediate delete scramble (leaving 5-6 `Message deleted` tombstones) and a request in `#hello`. Because private channels are private only from creation, on **Fri 2026-09-18** `mikko` renames this open channel to `#old-hiring-debrief` and retires it permanently.
- **Tone:** Brief visibility scare and frantic deletion scramble on Sep 16; dead afterward.
- **Typical members:** `mikko`, `olli`, `venla`, `tomas`, `priya`, `aada`.
- **Archived:** Renamed `old-hiring-debrief` on 2026-09-18 (W14); permanently dead.

### `#hiring-debrief` *(created private 2026-09-18)*
- **Created:** 2026-09-18 (W14) by `mikko` via `created private` (replacing `#old-hiring-debrief`; members enter only via `added`, never `joined`).
- **Purpose:** Crumb's permanent private HR and candidate-debrief channel from W14 onward, visible only to invited hiring managers and founders.
- **Tone:** Calm, candid private hiring debriefs from W15 through W26 (confidential offer letters still stay offline via email).
- **Typical members:** `mikko` (creator), then added: `olli`, `venla`, `tomas`, `priya`, `aada`, later `mei` and `helena`.
- **Archived:** Never (private from creation on 2026-09-18).

### `#marketing`
- **Created:** 2026-09-16 (W14) by `noora`.
- **Purpose:** Website copy, case studies, `crumb.fi` vs `getcrumb.ai` domain debate, bakery photo shoots, LinkedIn posts, and press kit drafts.
- **Tone:** Witty, editorial, allergic to fluff; lively tug-of-war between `noora`/`hanna_copy` and `mikko`.
- **Typical members:** `noora`, `mikko`, `sofia`, `venla`, `sara`, `linnea`, `claire`, `ville_photo` (shoots), `hanna_copy` (W21-W23).
- **Archived:** Never.

### `#office-move`
- **Created:** 2026-09-28 (W16) by `aada`.
- **Purpose:** Exiting Maria 01, touring Vallila/Konepaja lofts, floor plans, desk delivery, acoustic panels, the Moccamaster vs La Marzocco coffee cold war, and November radiator clanking.
- **Tone:** Opinionated, funny, practical; sharp commuter vs cyclist debates.
- **Typical members:** `aada`, `mikko`, `olli`, `venla`, `tomas`, `jussi`, `sofia`, `lukas`, `matti`, plus most Helsinki staff chiming in on coffee and desks.
- **Archived:** Dormant W21-W24, resurfaces briefly in W25 for radiator maintenance and office furniture; stays open.

### `#slush-2026`
- **Created:** 2026-10-26 (W20) by `noora`.
- **Purpose:** Messukeskus booth construction (Booth B12), "Bet on Europe" messaging, Seed round public rollout (Wed Nov 18), hoodie/print emergencies, pinned booth shift schedule PDF (Nov 17-19), user-status coordination ("at booth B12"), live demo panic, and post-Slush lead handoff.
- **Tone:** High-adrenaline, deadline-driven, packed with practical coordination ("who has the HDMI dongle at booth B12?"). Note for generators: no person can be simultaneously at the Messukeskus booth and at Konepaja desk during Nov 17-19!
- **Typical members:** `noora`, `sofia`, `mikko`, `aada`, `sara`, `linnea`, `timo`, `hanna_copy`, `ville_photo`, `priya`, `arjun`, `kasper`, `tuomas`, `roope`, `henrik_vc`, `sanna_adv`.
- **Archived:** Active W20-W24 (massive spike W22-W23), dormant W25-W26.

### `#pikkujoulu`
- **Created:** 2026-11-25 (W24) by `aada`.
- **Purpose:** Planning Crumb's first Finnish pre-Christmas party on Friday 2026-12-04 (dinner in Vallila + Konepaja building basement sauna). Dietary forms, glogi supply, practical sauna logistics (towel count, 18:30 warm-up timer, separate/mixed turn sign-up), and lighthearted Monday-after recaps.
- **Tone:** Festive, warm, practical Finnish party coordination (no folklore clichés).
- **Typical members:** `aada`, `sofia`, `helena`, `iida`, `claire`, `sara`, `kasper`, `henri`, `emmi`, `joonas`, `pinja`, `tomas`.
- **Archived:** Spikes W24-W25, quiet wrap-up W26.

---

## Customer pilot and enterprise channels

### `#pilot-pullapaja`
- **Created:** 2026-07-06 (W04) by `mikko`.
- **Purpose:** Onboarding and daily forecast tuning for Pilot #1, Kallio Pullapaja (Pertti Koskinen's 2 shops). Home of the "47.3 korvapuusti" realization and first tray-rounding ship.
- **Tone:** Scrappy, hands-on, joyful when Pertti becomes paying customer #1.
- **Typical members:** `mikko`, `olli`, `venla`, `tomas`, `tuomas`, later `jussi` and `iida`.
- **Archived:** Spikes W04-W07, quiet W08-W10, dormant W11-W17, resurfaces briefly W18 when Pertti upgrades to annual plan, dormant after.

### `#pilot-auramaki`
- **Created:** 2026-08-05 (W08) by `sara`.
- **Purpose:** Multi-site Tampere commissary pilot for Leipomo Aura-Maki (5 shops + central bakehouse). Dominated early on by Winpos Latin-1 semicolon CSV horrors and commissary crate allocation.
- **Tone:** Equal parts engineering troubleshooting and pride in landing a serious regional bakery.
- **Typical members:** `sara`, `henri`, `tomas`, `olli`, `jussi`, `priya`, later `lauri` and `pinja`.
- **Archived:** Spikes W08-W11, quiet W12-W18, resurfaces W19 (Oct 25 DST double-croissant incident!) and W25 (December Christmas pastry SKUs).

### `#pilot-kuura`
- **Created:** 2026-09-21 (W15) by `jussi`.
- **Purpose:** Pilot operations for Kahvila Kuura (3 Espoo mall cafes). Tracks declining closing-form adherence, the Oct 10 youth-hockey stockout dispute, and the candid churn post-mortem in W18.
- **Tone:** Earnest, gradually worried, then sober and constructive during the post-mortem.
- **Typical members:** `jussi`, `sara`, `tomas`, `priya`, `mikko`, `daniel`, `venla`.
- **Archived:** Spikes W15-W18, dormant W19 onward (renamed `old-pilot-kuura` in W20).

### `#pilot-solen`
- **Created:** 2026-11-03 (W21) by `linnea`.
- **Purpose:** Crumb's first international pilot (Bageri Solen, 6 shops in Stockholm). Covers SEK billing, Swedish holiday calendar (Fars dag Nov 8, Lucia Dec 13 prep), and Swedish UI strings.
- **Tone:** Upbeat, cross-border energetic, occasional playful pastry rivalry.
- **Typical members:** `linnea`, `kaisa`, `kasper`, `tomas`, `arjun`, `pinja`, `oskar`, `jussi`.
- **Archived:** Active through Dec 8.

### `#pohjola-enterprise`
- **Created:** 2026-11-19 (W23, Slush Day 2 evening) by `timo`.
- **Purpose:** Enterprise evaluation with Pohjola Ruoka (42 grocery in-store bakeries). Covers NDA review, 90-row security questionnaire, ERP export feasibility, and enterprise pricing.
- **Tone:** Focused, higher-stakes, formal `timo` updates balanced by `olli` and `oskar` realism.
- **Typical members:** `timo`, `oskar`, `mikko`, `olli`, `laura_law`, `matti`, `mei`, `daniel`.
- **Archived:** Active through Dec 8.

---

## Temporary candidate interview channels

All four channels exist strictly for one candidate's 1-week interview loop (take-home questions, scheduling, wrap-up). Each is retired by renaming to `archived-interview-<name>` the following Monday.

### `#interview-markus`
- **Created:** 2026-07-27 (W07) by `olli`.
- **Purpose:** Backend engineer interview loop with `markus_cand` (not hired; over-engineered Kubernetes/Kafka proposal).
- **Tone:** Polite, technical, gently bemused.
- **Typical members:** `olli`, `tuomas`, `mikko`, `markus_cand`.
- **Archived:** Renamed `archived-interview-markus` on 2026-08-03 (W08); permanently dead.

### `#interview-katja`
- **Created:** 2026-08-10 (W09) by `venla`.
- **Purpose:** Product designer interview loop with `katja_cand` (strong candidate who declines offer for Wolt).
- **Tone:** Warm, thoughtful, constructive design critique.
- **Typical members:** `venla`, `mikko`, `tomas`, `katja_cand`.
- **Archived:** Renamed `archived-interview-katja` on 2026-08-17 (W10); permanently dead.

### `#interview-samuli`
- **Created:** 2026-09-14 (W14) by `priya`.
- **Purpose:** Senior ML engineer interview loop with `samuli_cand` (not hired for seniority fit; famously alerts `priya` that `#hiring-debrief` is visible in his sidebar).
- **Tone:** Friendly, technical, briefly hilarious on Sep 16 morning.
- **Typical members:** `priya`, `tomas`, `olli`, `samuli_cand`.
- **Archived:** Renamed `archived-interview-samuli` on 2026-09-21 (W15); permanently dead.

### `#interview-paula`
- **Created:** 2026-11-23 (W24) by `helena`.
- **Purpose:** Enterprise CS interview loop with `paula_cand` (strong conversation; role paused for Q1 2027). Pinned schedule PDF at top; debrief notes stay cleanly inside private `#hiring-debrief`.
- **Tone:** Polished, welcoming, clean.
- **Typical members:** `helena`, `timo`, `jussi`, `paula_cand`.
- **Archived:** Renamed `archived-interview-paula` on 2026-11-30 (W25); permanently dead.

---

## Vendor channel

### `#hello`
- **Created:** 2026-06-16 (W01) by `olli`.
- **Purpose:** Direct vendor support and feature channel with `antti`, the creator of Hello. Crumb staff report bugs, request features grounded in real workflow pain, and celebrate rapid 1-to-3-day ships.
- **Tone:** Friendly, concise, developer-to-developer when `olli`, `tuomas`, or `kasper` post, and vividly practical when `venla`, `elena`, `aada`, `mei`, or `helena` describe needs. In W01-W02 (Finnish phase), `antti` replies briefly in English or simple Finnish; English from W03 onward. Over six months, `antti` ships images and file attachments (~Jun 18), display names (W02), read-only channel preview (Jul 10), type-to-focus (Aug 3), scroll-position pinning (Aug 23), pinned messages (Sep 4), Up-arrow edit (Sep 11), search (Sep 14), private channels (Sep 18 — private only from creation, never converted; declining DMs: "Use a private channel with two people. One feature, not two."), profile photos and `@mentions` (Sep 25), iOS offline cache (Oct 9), floating "What's new" update bar (Oct 29), and user status (Nov 4). Debates **threads** vs inline `reply-to` / subchannels without shipping threads.
- **Typical members:** `antti` (external Hello developer — posts only here), `olli`, `venla`, `mikko`, `tuomas`, `elena`, `kasper`, `aada`, `sara`, `lukas`, `emmi`, `helena`, `mei`.
- **Archived:** Never; intentionally ends on Dec 7-8 with **threads** plus five small unresolved requests waiting for `antti`: **Figma/link previews**, **"who reacted" list**, **unread/read markers**, **channel topics**, and **message forwarding**.
