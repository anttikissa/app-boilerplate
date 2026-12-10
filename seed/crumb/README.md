# Crumb seed data

The Hello example app is seeded with data from Crumb, a fictional Helsinki startup that sells demand forecasting to bakeries so they waste less bread. The data was generated in December 2026 by asking Hal to write the chat history from the story files in this folder, one week at a time. Claude Haiku 5.5 wrote the chat, and Gemini 4 Neon made the images.

If you want to reproduce it, a prompt like this would do the trick:

```
Read `seed/crumb/` and generate the full chat history into `seed/crumb/out/history/`, one week (or slice of a week) per subagent. Use a cheap subagent like Haiku. When done, run `bun seed/crumb/fix-joins.ts`.

Generate profile photos into `seed/crumb/out/history/photos/` and chat images into `seed/crumb/out/history/files/`. Use an image-capable model like Neon for this. Add them to `seed/crumb/out/history/users.ason` and the chat files, then import everything with `./cli import seed/crumb/out/history`.
```

To see how the app works in a real setup, this folder also includes a company simulator (`bots.ts`). It uses Markov chains (no AI) to play 35 Crumb employees who behave like people: they chat in the company channels, react, edit their typos, and answer you when you write there. On startup it needs local access to the SQLite database (`data/app.sqlite`) to train on the history and mint agent tokens for those accounts; after that it talks over the HTTP API. Start the server with `./dev` and run `bun seed/crumb/bots.ts` in a second terminal. Add `--fast` to shorten the human typing delays.
