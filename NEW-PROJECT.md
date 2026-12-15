# Starting a new project

Clone this project to keep its history, or use `git archive` for a smaller repository without history. Run `./eject` in the fresh copy unless the user wants to build on Hello's chat.

```sh
mkdir ../my-app && git archive HEAD | tar -xf - -C ../my-app
cd ../my-app && ./eject && git init -b main
```

For a clone, remove the boilerplate remote before adding the new one.
Keep the whole working project. Replace the shared note with the new feature. Do not copy selected files into an empty repository.

## 1. Confirm with the user

1. What is the app name? Which GitHub repository should it use, and should
   that repository be public? Should the app itself be public or private?
2. Which languages and regions must the app support now? Which might it
   support later?
3. Is SQLite suitable now? Might the app need PostgreSQL later?
4. How should people sign in now and later? For example: username and
   password, email, or an anonymous device session in a secure cookie
   with a one-time code to sign in on another device.
5. Does the app need chat? If so, which parts of Hello should it reuse?

## 2. Configure and verify

1. Run `./install` and `./dev`. Try the note in two browser profiles. Run the SharedNote scheme in the iOS simulator.
2. Record decisions in `DECISIONS.md` and client behavior in `design/`. Keep the shared sections of `STYLE.md` and the Controls gallery. Update the app name in package.json, service units, web manifest and clients, the bundle ID, icons, domain and production origin.
3. Keep the migrations, logging, live updates, tests and deployment scripts. Adapt the account policy, API and agent walkthrough. Follow `AGENT-ACCESS.md` for apps that agents can use.
4. Run `./test --all` and verify the native app. Create a remote only with the agreed visibility. Local development and deployed production are enough unless the user requests another environment.
