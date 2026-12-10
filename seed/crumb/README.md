# Crumb Oy seed data

Crumb Oy is a fictional Helsinki startup. This folder holds seed data for Hello: half a year of realistic chat history (`2026-W01` through `2026-W26`, 45 accounts, 30 channels, about 50,000 messages, 21 user photos, and 56 attachments), plus live bots that keep chatting on a running server.

The story files are `company.md`, `people.md`, `channels.md`, `timeline.md`, and `realism.md`. Account records live in `users.ason`. Generated output goes to `out/`, which Git ignores.

## How to run it

- **Import the history:** Run `./cli import seed/crumb/out/history`. Add `--data <dir>` to use a different data folder.
- **Run the live bots:** Run `bun seed/crumb/bots.ts [--url http://localhost:4040] [--data data] [--tokens <file>] [--ambient <sec>] [--fast] [--dry-run]`. The bots play 35 personas with a Markov text model (`personas.ts` and `markov.ts`), with no AI and no API cost, over Hello's real HTTP and SSE API.
- **Run the bot tests:** Run `bun test seed/crumb`.
- **Regenerate the history:** Run Hal subagents so each writes one week or part of a week using `out/week-prompt.md` and `out/style.md` (these two prompts are not in Git yet). Write each part to `out/history/chat/<channel>/2026-W<nn><part>.txt` and verify it with `./cli import` into a throwaway `--data` folder. Then run `bun seed/crumb/fix-joins.ts` to add missing join lines and remove duplicate joins between parallel parts, and import the finished history.

## Generation cost

These figures come from Hal's usage records through Hal's `scripts/cost`, valued at API list prices:

- **Writing the chat:** 67 Claude Haiku 5.5 jobs cost about $4.70 at list price ($0.10 per million input tokens and $0.50 per million output tokens) and produced about 4.6 million output tokens.
- **Model pilots:** Comparing Claude Haiku 5.5, GPT-6 Luna, and GPT-6.1 Terra on week 1 cost about $0.22.
- **Orchestration:** The parent Claude Opus 5.5 session accounted for up to $16. That amount also includes unrelated feature work in the same session, so the seed share is lower.
- **Story writing and docs:** This work ran on Gemini 4 Neon through a Google subscription. Hal has no list price for it, so it is not included above.

The writing jobs ran on Claude subscriptions rather than API billing (57 jobs on one account, 9 on another, and 1 that switched between them). The only meter reading was taken before the last big wave (`W12-W26`), so the exact share of each subscription's limit is unknown. All three writing waves together took about 1 hour of wall-clock time on 2026-12-08 (`12:35-12:52`, `13:22-13:31`, and `15:59-16:33`).

## Open items

- `out/week-prompt.md` and `out/style.md` still need to move into `seed/crumb/` and be committed.
- Many later weeks skipped a second style check.
- A few files mentioned in the story exist only as text references, not as real attachments.
- User profile fields are still being added to `users.ason`.
