# Agent access

This is a draft spec for making apps built from this boilerplate work
well with agents. It covers two kinds of agents:

- **External agents** operate a running app on someone's behalf using
  only its public URL. They never see this repository.
- **Coding agents** build and verify the app from this checkout
  (alongside `AGENTS.md`) and need local tools to run and inspect it.

## Public guide (`/llms.txt`)

Serve a short, public plain-text guide at `/llms.txt` so an external
agent can use the app without JavaScript, an account, or the source
code. Make it discoverable from the home page in three ways:

- A visible "Use the API" link in the page body.
- `<link rel="service-doc" href="/llms.txt">` in the HTML `<head>`.
- `Link: </llms.txt>; rel="service-doc"` in the HTTP response headers.

Return HTTP `404` for unknown paths instead of serving the web app's
HTML shell with `200`, so an agent probing URLs gets a clear error.

Start `/llms.txt` with one sentence saying what the app does, then walk
through one real task a person would ask an agent to do. For the example
chat app, that task is: "Reply to Alice's release question in the builds
channel and add a thumbs-up reaction to her message."

Walk through the task in three steps, using copyable HTTP examples
against the server's own origin:

1. **Sign in:** Show how to authenticate as the intended account, when
   an agent should create its own account instead, and that a rejected
   token must be reported rather than triggering a silent signup.
2. **Find the message:** Show how to list visible channels, resolve a
   name to an ID (asking the user if multiple channels match), join a
   channel only when required and permitted, and page through history
   until the target message is found.
3. **Reply and react:** Show how to post a reply using the channel and
   original message IDs, add the thumbs-up reaction to the original
   message (not the reply), verify both changes, and return the reply's
   ID or link to the user.

Carry real IDs and pagination cursors from each response into the next
request, and use placeholders only for user inputs such as credentials
or message text. Show complete responses so an agent can follow the
guide without a browser, an SDK, or prior knowledge of ASON.

## API reference (`/api.md`)

Link from `/llms.txt` to `/api.md` for the full public contract. Expose
the same HTTP endpoints and permission checks that the web and iOS
clients use, rather than building a separate, privileged bot API.

Document only shipped endpoints. For every endpoint, include:

- HTTP method, path, authentication requirement, content type, and
  required vs. optional fields.
- A sample request, a sample response, and the error responses it can
  return.
- For list endpoints: sort order, page size bounds, and how to tell when
  no more pages remain.
- For write endpoints: whether the action sets a value or toggles it,
  and how to check the outcome after a dropped connection so callers do
  not blindly retry a toggle or post a duplicate message.

## API rules

- **ASON format:** Use the app's ASON wire format instead of adding a
  separate JSON API for agents. Include literal ASON bodies in `/api.md`
  along with a brief guide to reading and writing ASON.
- **Program tokens:** Let account owners create a named bearer token for
  each agent or script, and list or revoke tokens individually. Clients
  send the token in the `Authorization` header, never in URLs. Proposed:
  tokens survive a password change so rotating a login password does not
  break running automations.
- **Errors and rate limits:** Return the right HTTP status code, clearly
  separating `401` (missing or invalid credentials) from `403` (not
  permitted), with a plain sentence stating what failed and what to do
  next. Document actual rate limits and which endpoints share a limit.
  Return `429` with the limit reason and a `Retry-After` header, and
  return `503` with `Retry-After` during deploys.
- **Catch-up and live updates:** Short-lived agents resume from their
  last seen sequence number with `GET /api/changes?since=<seq>`;
  long-running clients stream events over SSE. Callers save the new
  sequence number only after applying the changes, so a crash does not
  skip events. Both endpoints enforce channel membership. Long polling
  (`GET /api/wait`) and signed webhooks are deferred until a real task
  needs them.

## Cold-start check

Verify the public guide and API by testing an agent that has no access
to the repository:

1. Seed Alice's question in a local instance of the app.
2. Give a fresh agent only the local server URL, test credentials, and
   the walkthrough task.
3. Let the agent discover `/llms.txt`, find Alice's message, post a
   reply, and add the thumbs-up reaction on its own.
4. Confirm in a client signed in as Alice that both the reply and
   reaction appear.
5. Revoke the agent's token and verify that a follow-up read fails with
   `401` while Alice's session keeps working.

If the agent gets stuck or needs help with a route, field, or example,
fix the guide or the API and rerun the check from scratch. Update the
examples whenever API behavior changes.

Projects created from this boilerplate keep this check, replacing the
chat task, seed data, and expected outcome with their own.

## Local tools for coding agents

Keep developer commands in the repository documentation, never in
`/llms.txt` or `/api.md`. Document the exact local commands that let a
coding agent run and inspect the app alone:

- Start the server and seed test data.
- Sign in to disposable test accounts without production secrets.
- Inspect database state and read server logs.
- Capture screenshots of the web app and the iOS simulator showing the
  same screen.
