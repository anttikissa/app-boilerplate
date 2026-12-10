# Crumb Oy: Seed Data Realism and Generation Guide

This specification defines statistical priors, temporal rhythms, prompt contracts, generator output format (`server/import.ts`), quality checks, and bot constraints for generating Crumb's ~50,000-message Hello history (`2026-06-15` to `2026-12-08 13:30` Europe/Helsinki). Cheap models generate the corpus channel-week by channel-week from `company.md`, `people.md`, `channels.md`, and `timeline.md`, using this guide to keep the transcript lifelike and directly importable via `./cli import <dir>`.

## 1. Corpus-level statistical priors

Treat every percentage below as a **corpus-level starting prior** conditioned on channel and persona, never as a rigid quota inside a 20-line batch. These are design priors rather than measured Slack averages.

### Message length (word count)

Count whitespace-separated tokens and count each URL as a single token.

- **1 to 3 words:** ~25% (confirmations, fragments, terse `#ops` updates, `wrong mikko`).
- **4 to 12 words:** ~45% (normal conversational turns, quick questions, lunch pings).
- **13 to 40 words:** ~25% (status updates, bakery visit reports, technical explanations).
- **41+ words:** ~5% (release notes, post-mortems, formal `timo` updates, milestone recaps).

### Interaction and editing rates

- **Explicit inline quoted replies:** 8% to 20% of posts. Most direct answers follow naturally in the timeline without quoting.
- **Reactions:** 15% to 35% of posts receive at least one reaction, normally from a single person. Reserve large reaction pileups (8 to 25+ people) for `#company` announcements, new-hire intros, public funding news, and major customer wins.
- **Inline emoji inside text:** 4% to 10% of posts, concentrated heavily in expressive personas (`mikko`, `sara`, `iida`, `sofia`, `henri`) and near zero for dry ones (`olli`, `mikko_t`, `matti`, `petri_acc`, `laura_law`).
- **Links:** 2% to 6% of posts (Figma, Google Drive, FMI weather radar, external press/docs; non-restricted manifest images and PDFs attach directly once uploads ship on `2026-06-18`).
- **Edits (`(edited HH:MM)`):** 1% to 3% of posts, clustered around fast typists and self-correctors (`emmi`, `mikko`, `kasper`, `henri`).
- **Deletes (`(deleted)`):** 0.1% to 0.4% of posts, including deliberate clusters such as the W14 `#hiring-debrief` privacy scramble and occasional wrong-channel slips.

### Participation skew and channel heterogeneity

Workplace channels differ sharply in cadence, vocabulary, and speaker distribution (see "Group Chat Ecology in Enterprise Instant Messaging", arXiv:1906.01756). Do not give every channel the same voice or a fixed minimum post floor.

- In mature weeks (W14 onward), the **top fifth of active posters** may account for 45% to 65% of messages.
- Allow joined **read-only lurkers** and **strictly reaction-only** accounts (`kari_ang`, `ilkka_adv`) who never author text.
- Pilot and project channels (`#pilot-pullapaja`, `#pilot-auramaki`, `#pilot-kuura`, `#office-move`, `#slush-2026`, `#pikkujoulu`) open only when recurring work requires them, spike sharply, go dormant, and resurface once or twice when follow-up events occur.

## 2. Temporal rhythm and volume scaling

- **Workday dominance:** Place 90% to 97% of messages on workdays, concentrated between `08:00` and `17:00` Europe/Helsinki.
- **Realistic exceptions:** Stagger `#lunch` bursts between `10:45` and `12:15`; allow early-morning bakery reports (`04:30` to `07:30`) from `jussi`, `sara`, `venla`, and ride-along hires; allow rare late-night or `03:00` to `05:00` incident bursts in `#ops` and founder evening bursts in `#company` or `#slush-2026`.
- **Conversational burstiness:** Generate conversations in bursts of **3 to 12 posts** separated by **8 seconds to 3 minutes**, followed by quiet gaps of **20 minutes to several hours** and occasional next-day answers.
- **Natural chat texture:** Include same-author multi-message fragments (2 to 4 rapid lines from `mikko`, `henri`, or `kasper`) and occasional overlapping interleaved conversations (especially in `#eng` and `#random`, since Hello has no threads).
- **Absences stay completely silent:** People on holiday, at a summer mokki, on a study day (`joonas` on Wednesdays), or already departed (`roope` after `2026-11-27 15:00`) must produce **zero messages and zero reactions** while absent, including evenings.
- **Volume scaling:** Scale the 50,000-message corpus across actual available person-days (roughly 20 to 28 posts per active person-day across the whole period, normalized to the weekly budgets in `timeline.md`).
- **Live cutoff:** On Tuesday `2026-12-08`, generate messages only through elapsed demo hours (`13:30` Helsinki time).
- **DST transition:** Finland moves from EEST (UTC+3) to EET (UTC+2) on Sunday `2026-10-25` at `04:00 -> 03:00`. Because `server/import.ts` parses wall-clock `HH:MM` without offsets, skip emitting timestamps inside the ambiguous repeated `03:00-03:59` hour on `2026-10-25` (log the Oct 25 DST bug discovery from `06:30` onward).

## 3. Prompt contract and orchestration pipeline

Separate planning and world state from message generation so cheap models stay coherent across 26 weeks and 30 channels.

### World-state ledger

Maintain a central machine-readable ledger tracking:
- **Visible facts with `knows_since` timestamps and privacy scope** (for example, `seed_round_public` starts at `2026-11-18 09:00` in `#company` and `#slush-2026`; the W21 term sheet and W23 Mon wire stay strictly offline and never enter Hello before `2026-11-18 09:00`).
- **Canonical entities and metrics** (exact shop names, MRR figures, MAPE numbers with units, artifact IDs, file paths, release dates, and each fact's first announcement channel and time).

### Channel-week prompt packet

Give each channel-week generation call only the slice it needs:
1. Eligible channel members for that week (excluding anyone not yet hired, already departed, or outside their contractor/candidate visit window), noting who has already joined vs who needs a `joined` line first.
2. Holiday, vacation, and physical-location calendar for that week (for example, the W23 Messukeskus booth vs Konepaja office split so no speaker is simultaneously in two places).
3. Persona activity weights, brief voice examples, and an explicit list of **facts this speaker does not know yet** (plus offline-only embargoed items that cannot appear in Hello).
4. Current Hello feature availability (what `antti` has shipped in `#hello` so far vs what remains open).
5. A **short prior-week summary** plus **10 to 20 actual prior transcript lines** from the end of the previous week in that channel, along with open topics/owners so conversations carry over cleanly with no artificial "Monday reset."
6. A **compact sample of the exact `server/import.ts` plain-text format** so the model writes directly importable lines with minimal token overhead.

### Planning, freezing, and conflict resolution

- A planner assigns target timestamps and small burst budgets so one channel-week can span several short completions rather than one giant brittle call.
- Accept outputs per item and re-run only failed scenes.
- **Freeze source events** (such as the `#hiring-debrief` privacy alert, the Oct 25 DST bug, or the Nov 18 09:00 Seed announcement) before generating dependent reactions in other channels.
- Store **world-state deltas** separately from chat transcripts and resolve any factual conflict before publishing downstream weeks.

## 4. Import format (`server/import.ts`) and generator rules

Hello already ships its history importer in `server/import.ts`, invoked via `./cli import <dir>`. Generators emit its plain-text format directly (far fewer tokens for cheap models than JSON or row-oriented ASON).

### Directory layout and syntax

A history directory contains `users.ason` (a list of `{ username, name, status?, photo? }`), `files/` for attachments, optional `photos/` for profile photos, and `chat/<channel>/*.txt` (one folder per channel; `.txt` files inside each folder are read in alphabetical filename order, e.g., `w01.txt`, `w02.txt`). All times are Europe/Helsinki wall-clock times:

```text
# 2026-06-15
09:00 mikko created
09:02 olli joined
09:03 venla joined
09:12 mikko: Huomenta! Oodi 3. kerros, ikkunapöytä tyhjänä
  otatko jatkojohdon mukaan olli
  + 👍 olli venla
  📎 menu.pdf
09:13 olli > mikko 09:12: joo, 10 min
09:14 venla (edited 09:16): kahvia ensin vai suoraan sinne?
09:15 mikko (deleted)
```

Supported system lines are `HH:MM user created`, `HH:MM user created private`, `HH:MM user joined`, `HH:MM user added <username>`, `HH:MM user left`, and `HH:MM user renamed <new-name>`. `HH:MM:SS` also works when sub-minute timing matters.

- **Private channels are private only from creation:** A channel never converts from open to private. Private channels start with `HH:MM user created private`, and every subsequent member enters with `HH:MM existing_member added <username>` (never `joined`). Because each channel folder under `chat/` needs a unique directory name on disk, place the retired open `#accounting` and `#hiring-debrief` in `chat/old-accounting/` and `chat/old-hiring-debrief/` (emitting `renamed old-accounting` and `renamed old-hiring-debrief` on `2026-09-18`) and place the brand-new private channels created on `2026-09-18` in `chat/accounting/` and `chat/hiring-debrief/`.
- **Attachments, `@mentions`, photos, status, and pins:** `server/import.ts` already supports `  📎 <file>` lines (referencing `files/<file>`, allowing empty message text), automatic `@username` mention indexing, and optional `photo` / `status` fields in `users.ason`. Only **pinned messages** do not have importer syntax yet and remain described in prose.

### What `server/import.ts` already enforces

The importer validates the whole directory before writing anything and handles these details automatically, so generators do not need to manage them:
- Allocates production user, channel, and message IDs with `tidAt` (never manual row keys).
- Breaks same-minute message ties by assigning ascending random seconds in written order.
- Verifies every username exists in `users.ason`, every actor has joined before posting or reacting (and has not left), and no user reacts twice with the same emoji on one message.
- Verifies chronological ordering, resolves `> user HH:MM` reply targets and extracts reply excerpts, rejects replies to deleted messages, and turns `(deleted)` lines into empty tombstones with cleared reactions.

### What generators must get right

Because `./cli import <dir>` rejects the batch if any rule fails, generators must strictly follow these constraints:
1. **Valid handles and channel names:** Every username must exist in `users.ason` and match `^[a-zA-Z0-9_]{2,20}$`; every channel folder and `renamed` target must match `^[a-zA-Z0-9_-]{1,40}$`, with no two channels ending on the same final name (case-insensitive). Message text must be non-empty and at most 4,000 JS code units.
2. **Lifecycle order:** `HH:MM user created` (or `HH:MM user created private`) must be the exact first event line of the channel's first file, once. For open channels, emit `HH:MM user joined` for every participant before their first message or reaction — including strictly reaction-only accounts (`kari_ang`, `ilkka_adv`), since the importer only creates users who appear in at least one event. For private channels, never emit `joined`; an existing member must emit `HH:MM member added <username>`. Never emit posts or reactions after a user's `left` line.
3. **Chronological headers and strict ordering:** Start each day with `# YYYY-MM-DD` before any timed line, keep lines strictly non-decreasing within and across a channel's files, skip the ambiguous DST hour (`2026-10-25 03:00-03:59`), and stop at `2026-12-08 13:30`.
4. **Same-day replies and edits:** `> user HH:MM` matches an **older, live (non-deleted)** message from `user` at that exact `HH:MM` on the **same `# YYYY-MM-DD` day**. Use unquoted text for next-day answers. `(edited HH:MM)` must be on the same day and later than the message's own time.
5. **Clean deletions and reactions:** A `(deleted)` line takes no `: text`, no indented continuation lines, and no `  + ` reaction line beneath it. Every reaction token must be a single valid Unicode pictograph or flag (at most 32 code units). Note Hello's quick-reaction palettes for realistic frequency bias: Web shows `👍 ❤️ 😂 🎉 😮 😢` and iOS shows `👍 👀 🎉 ❤️ 🔥 😂`; Crumb-specific reactions (`🥐`, `🥖`, `🧊`) are normal Unicode emoji, never custom image emoji.

## 5. Steering cheap models away from synthetic chat

### Prompting patterns

- Include **one concrete negative/positive example pair** in every generation prompt showing the difference between robotic AI chat and grounded coworker chat.
- Anchor messages in **mundane operational context** that readers infer (missing USB-C dongle, 11:15 lunch poll, Latin-1 decimal comma, flour on a tablet screen) instead of narrator exposition or stage directions.
- **Allow natural friction and open ends:** let two people hold competing operational constraints (for example, `sara` wanting a 06:00 demo fix vs `olli` protecting deploy freeze), and let questions occasionally stay unanswered across a handoff without forcing one loose end into every single scene.
- **Avoid catchphrase cycling:** treat each persona's catchphrases in `people.md` as rare spice, not mandatory tags to rotate through every conversation. Preserve understated deadpan and genuine personal variation.
- **Skip typed praise** ("Great idea!", "Love this!", "Totally agree!") whenever a single emoji reaction (`👍`, `🥐`, `🔥`) communicates the same thing.

*Negative example (reject):*
> `09:12 mikko: Great idea, Venla! I really appreciate your thoughtful feedback on our bakery UX. Let's make sure we align on the tray sizes before our exciting pilot launch!`

*Positive example (accept):*
> `09:12 mikko: yeah fair, pertti literally laughed at 47.3 buns`
> `09:12 mikko: tuomas can we round to 12/16 trays by thu?`

### Automated and human QA checks

Sample both **whole-day single-channel transcripts** and **multi-channel cross-sections** for the same hour. Flag and inspect:
- Repeated sentence openings or shared 4-to-8-grams appearing across different channels.
- Identical message rhythm across distinct personas (everyone writing 18-word polite sentences) or mechanical catchphrase repetition.
- Mechanical reply cadence (such as every 3rd message quoting the previous one).
- Future knowledge leaks, embargo breaches before `2026-11-18 09:00`, impossible double locations, activity during leave, or every reply coming from founders once the team passes 12 people.
- Repetitive synthetic praise (`Great idea!`, `Awesome work!`, `Thanks for sharing!`). Flag rather than hard-reject natural recurrent short words such as `joo`, `ok`, `fixed`, or `kiitos`.

## 6. Finnish workplace and bilingual realism

- **Language switch:** All messages from `2026-06-15` through `2026-06-28` (W01-W02) run in natural spoken Finnish with proper diacritics (`ä`, `ö`). From Monday `2026-06-29` (W03) onward, shared channels run in English with occasional natural Finnish interjections (`joo`, `noniin`, `kahvi`, `ALV`). Never print English translations underneath Finnish lines.
- **Natural understated Finnish miniature example (W02 `#eng`):**
  ```text
  11:04 venla: ajatko sen uudestaan?
  11:05 olli: ajan lounaan jälkeen
  ```
- **Individuals, not stereotypes:** Distinguish people by profession, age, and personal habits rather than nationality clichés.
- **Finnish calendar and working life:** Ground holiday rhythms in real Finnish workplace practice (see InfoFinland's "Finnish working life" and "Holidays and leaves"): quiet Midsummer Eve (`2026-06-19`), staggered July summer-holiday schedule (`olli` W05, `venla` W07), All Saints' Day (`2026-10-31`), and Independence Day (`2026-12-06`, Sunday with Linnan juhlat chatter). When sauna comes up (such as the Dec 4 Konepaja pikkujoulu), mention one practical detail (18:30 stove timer, towel count, separate/mixed turn sign-up) rather than cultural folklore.

## 7. Hello feature evolution, `#hello`, workspace privacy, and artifacts

### Workspace privacy boundary

Crumb runs its own **private Hello instance behind a login**, not a public service. However, job candidates (`markus_cand`, `katja_cand`, `samuli_cand`, `paula_cand`), contractors (`petri_acc`, `laura_law`, `ville_photo`, `hanna_copy`), advisors and investors (`kari_ang`, `sanna_adv`, `ilkka_adv`, `henrik_vc`), and external Hello developer `antti` all hold accounts on the instance.

- **Pre-W14 open visibility:** Until private channels ship on `2026-09-18`, every channel on the instance is visible to every signed-in account. That directly causes the W14 `#hiring-debrief` visibility scare when candidate `samuli_cand` sees `#hiring-debrief` in his sidebar on `2026-09-16`.
- **Never leak embargoed or confidential material into Hello:** Even after Mikko retires `#old-hiring-debrief` and `#old-accounting` and creates fresh private `#hiring-debrief` and `#accounting` on `2026-09-18`, guest accounts can still read every open channel (`#company`, `#sales`, `#slush-2026`), and sensitive legal/HR/embargoed deals stay off chat altogether. Confidential offer letters, SAFE/term sheets, NDAs, salaries, and the embargoed EUR 2.8M Seed round stay strictly on email, restricted Drive, or in-person calls. Zero messages, reactions, attachments, or links disclosing the Seed amount, Nordic Table Ventures, or `art-44`/`art-47` may appear anywhere in Hello before `2026-11-18 09:00` (and `henrik_vc` joins Hello only after that embargo lifts).

### Fast-shipping feature timeline in `#hello`

Hello pleases its users: `olli` opens `#hello` on `2026-06-16` (W01) with `antti`, requested features ship within 1 to 3 story days, and subsequent chat actively uses them. Generators must respect every ship date (never use a feature before it ships, and use it naturally afterward):

- **Concrete trigger -> request -> rapid ship:** Introduce each request through a real workflow snag (for example, Venla emailing a wireframe on Jun 15, or the Sep 16 `#hiring-debrief` scare), followed by a crisp reply and ship from `antti` in `#hello`.
- **Shipped during Crumb's history:**
  - `~2026-06-18` (W01): **Images and file attachments** (`#design`, `#bread-pics`, `#memes` carry real attached images and non-restricted PDFs attach in channels thereafter).
  - W02 (`2026-06-22` to `06-28`): **Display names**.
  - `2026-07-10` (W04): **Read-only channel preview bar**.
  - `2026-08-03` (W08): **Type-to-focus** on desktop.
  - `2026-08-23` (W10): **Scroll-position pinning**.
  - `2026-09-04` (W12): **Pinned messages** (used for onboarding checklists, `#accounting` rules, and the Slush shift schedule).
  - `2026-09-11` and `2026-09-13` (W13): **Up-arrow edit** (next day) and **message search** (within days).
  - `2026-09-18` (W14): **Private channels** — private only from creation, never converted (`"Shipped private channels. Make a new private channel and invite people."`); Mikko renames open `#hiring-debrief` and `#accounting` to `#old-hiring-debrief` and `#old-accounting`, creates new private `#hiring-debrief` and `#accounting`, and adds the right people. **DMs are declined for good** (`"Use a private channel with two people. One feature, not two."`).
  - `2026-09-24` to `09-25` (W15): **Profile photos** and **`@mentions`**.
  - `2026-10-09` (W17): **iOS offline cache & smooth reconnect**.
  - `2026-10-29` (W20): **Floating "What's new" update bar**.
  - `2026-11-04` (W21): **User status** (used at Slush: `"at booth B12"`, `"at Konepaja"`).
- **Still open on `2026-12-08 13:30`:** Leave **threads** (debated at length in W17, W25, and W26 because they clash with inline `reply-to`; `antti` floats subchannels instead) plus five small Dec 7-8 requests (**Figma/link previews**, **"who reacted" list**, **unread/read markers**, **channel topics**, and **message forwarding**) open and unshipped so the real `antti` can respond and build live. Never fabricate Figma link-preview cards before cutoff.

### Manifest artifacts

- Starting `2026-06-18` (once attachments ship in W01), every attached screenshot, photo, meme, or PDF must reference a **non-restricted** entry in the artifact manifest (`art-02` through `art-57` in `timeline.md`), may appear **only on or after** its release date, and must be verified against the **actual generated file on disk** (not just its calendar ID in the manifest). Prior to `2026-06-18`, `art-01` is exchanged via email only.
- Restricted offline artifacts (`art-08`, `art-09`, `art-12`, `art-17`, `art-39`, `art-44`, `art-53`, plus `art-47` prior to `2026-11-18 09:00`) are referenced only indirectly ("sent by email") and never attached or linked in Hello.
- Produce artifacts cheaply using purely synthetic data (zero real personal data or real customer records):
  - Browser screenshots matching exact chat events: stale v1 Pullapaja forecast with a mislabeled tray unit (`art-06`), v2 explanation prototype before grounding (`art-24`), and Kuura's 10 empty closing-shift log days (`art-34`).
  - Original two-panel drawn croissant, Winpos, Madonna-in-Kallio, DST, and coffee memes (`art-14`, `art-22`, `art-26`, `art-41`, `art-52`).
  - Pilot handover, invoice, NDA, and case-study PDFs printed from HTML matching the exact fictional shop and date discussed in chat (such as `art-13`, Pullapaja's first-four-weeks results covering Jul 6-31).
  - An SVG baker shift sheet with a coffee ring stain (`art-16`).
- Reuse non-restricted artifacts naturally across channels and revisions (for example, `art-13` referenced in `#pilot-pullapaja`, `#sales`, and `#marketing`).

## 8. Non-LLM bot persona rules

Several Crumb accounts will later run as lightweight non-LLM bots (Markov chains, trigger tables, or reaction-only observers).

- **Date-frozen knowledge:** Freeze each bot persona's allowed vocabulary and facts at the current timeline date so a bot never references a future office, hire, or round.
- **Strict reaction-only accounts:** Personas designated reaction-only (`kari_ang`, `ilkka_adv`) must **never** author text messages under any fallback or trigger condition (they still emit a single `joined` line per channel so `server/import.ts` registers their membership).
- **Cascade protection:** Cap trigger-table reply depth (maximum one bot-to-bot hop), forbid self-triggers, and add per-channel cooldowns to prevent echo loops.
- **Clean Markov training:** Train each persona's Markov model exclusively on approved, verified text authored by that exact persona (never pooled across other speakers or rejected drafts).

## Notes on the bible

- **Private Hello instance and guest-account privacy boundary:** Crumb runs its own private Hello instance behind a login (never public or crawlable), where guests (job candidates, contractors, advisors, and `antti`) hold accounts and can read every open channel. That accounts for both the W14 `#hiring-debrief` visibility scare (before private channels ship on Sep 18) and keeping the W21 Seed term sheet, W22 embargoed press draft, W23 Mon wire, offer letters, and NDAs strictly offline until the Nov 18 09:00 embargo lifts and `henrik_vc` joins.
- **Fast-shipping `#hello` arc:** `#hello` opens in W01 (`2026-06-16`) and `antti` ships requested features within 1 to 3 story days (attachments, display names, preview bar, type-to-focus, scroll pinning, pins, Up-arrow edit, search, private channels — private only from creation, never converted, while declining DMs — profile photos, `@mentions`, iOS offline cache, update bar, and user status), while keeping threads plus five small Dec 7-8 requests open at cutoff. Section 4 matches `server/import.ts` (`created private`, `added`, `📎`, `@mentions`, `photo`, `status`); only pinned messages remain prose-only until importer support lands.
- **Calendar and ownership alignments:** Pullapaja's pilot runs Jul 6 to Jul 31 (four working weeks, not 30 days; reflected in `timeline.md` W07 and `art-13`). `#lunch` is created by `sara` in W10 (`2026-08-18`), and `aada` takes over lunch polls upon joining in W12 (`2026-08-31`); both `people.md` and `channels.md` match. All Slush references use **Booth B12** and **shift schedule**.
