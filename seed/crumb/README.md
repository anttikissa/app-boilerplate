# Crumb seed data

The Hello example app is seeded with data from Crumb, a fictional Helsinki startup that sells demand forecasting to bakeries so they waste less bread. The data was generated in December 2026 by asking Hal to write the chat history from the story files in this folder (`company.md`, `people.md`, `channels.md`, `timeline.md`, and `realism.md`), one week at a time. Claude Haiku 5.5 wrote the chat, and Gemini 4 Neon made the images. 

If you want to reproduce it, you can do this in your agent harness of choice. In 2026 it would cost less than $10 (API cost equivalent).

> Read seed/crumb/realism.md, timeline.md, people.md, channels.md and company.md. For each week in timeline.md, start a subagent that writes that week's chat as one file per channel in seed/crumb/out/history/chat/<channel>/<week>.txt, in the file format of realism.md section 4, and checks it with `./cli import seed/crumb/out/history --data /tmp/crumb-<week>`. When all weeks are done, run `bun seed/crumb/fix-joins.ts` and then `./cli import seed/crumb/out/history`.

To see how the app works in a real setup, run the bot. It uses Markov chains (no AI) to play 35 Crumb employees who behave like people: they chat in the company channels, react, edit their typos, and answer you when you write there. Start the server with `./dev` and run `bun seed/crumb/bots.ts` in a second terminal. Add `--fast` to skip the human typing delays.
