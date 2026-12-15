# Live editing of the shared note

This is the handoff for live merging in the starter's shared note: the
constants, the edit format, and the server and client work. The
reconnect fix, the offline toggle and the clash panel are already built.

1. **Edits per second: at most 50 per account.** A fast typist writes
   500 words a minute, about 50 characters a second. The client sends
   one edit at a time and queues each new input separately. Note
   edits get their own server limit of 3,000 a minute per account. All
   other writes keep 60 a minute. Agents send whole sentences in one
   edit.
2. **Edit history: the last 200 edits, held in memory.** A device whose
   edit is based on an older version gets the clash panel (Keep mine,
   Keep theirs, Merge). A restart empties the history, which gives the
   same panel.
3. **Note size: up to 10,000 characters.** Each edit carries only its
   change and a version number. The whole note travels only on first
   load and in the clash choice.
4. **Pause between saves: none.** The next edit goes out as soon as the
   previous one returns.

## Edit format

An edit replaces a span: `{ at, del, ins }` removes `del` UTF-16 units
starting at `at` and inserts `ins` there. Typing, deleting and pasting
are each one edit. Pass the caret position after input to `diff` so it
can tell which copy of repeated text changed. Never split a UTF-16
surrogate pair at either end of an edit.

`shared/edit.ts` holds `apply(text, e)`, `diff(a, b, caret?)` and
`transform(e, p)`. `transform` moves edit `e` past edit `p`, which the
server applied first:

- `p` ends at or before `e.at`: shift `e.at` by `p.ins.length - p.del`.
  Two inserts at the same point: `p` goes first, so `e` shifts.
- `p` starts at or after the end of `e`'s span: `e` is unchanged.
- The spans overlap: `e` drops the part `p` already removed and keeps
  the rest. If a deletion surrounds another writer's insertion, the
  server and client require a choice before either edit can erase it.

Its header comment says that this suits short texts of a few kB, where
each keypress can send its edit with version info. It is not meant for
large documents. Server tests cover `transform` and `diff`.

## Server

1. **Limit:** set `maxLength` in `shared/note.ts` to 10,000 and update
   `public/api.md`.
2. **Edit log:** keep the last 200 applied edits in memory as
   `{ seq, at, del, ins, edit }`. A restart empties it.
3. **PATCH /api/note** takes `{ seq, at, del, ins, edit }`:
   - If `edit` is already in the log, return that entry (a retry).
   - If `seq` is the current version, apply the edit as is.
   - If `seq` is older and the log holds every edit after it, transform
     the edit past each of them in order, then apply it.
   - Otherwise, return 409 `conflict`.
   - Reject a result over `maxLength` with 422.
   - Save the text, add the edit to the log with the next `seq`, wake
     the streams and return `{ seq }`.
4. **PUT /api/note** stays for agents and the iPhone app. It still
   requires the current version. The server turns the whole text into
   one edit with `diff` and logs it like a PATCH.
5. **Stream:** `changes(since)` returns the log entries after `since`
   as `{ seq, at, del, ins, edit, edited }`. When the log no longer
   reaches back to `since`, it returns one snapshot `{ seq, text, edit,
   edited }`.
6. **Rate limit:** note edits use their own key, 3,000 a minute per
   account, and skip the shared limit of 60 writes a minute. Add an
   option on `route()` for that, in `server/app.ts`.
7. **ASON on the stream:** `/api/events?format=ason` encodes each event
   in ASON. Without it, the stream stays JSON. The browser's
   `EventSource` cannot send an `Accept` header, which is why it is a
   query parameter.

## Client (`src/lib/note.ts`)

1. **State:** Keep the confirmed note and a queue of unconfirmed edits.
   Persist both with the draft. Never turn separate inputs into one
   replacement, even after a reload.
2. **On input:** Compare the field with its previous value using the
   new caret position. Append the edit with its own stable ID.
3. **Send:** Send the first edit when the queue becomes nonempty.
   Retry it after reconnecting with the same ID.
4. **Confirm:** Only a matching stream event removes the first edit.
   Send the next immediately. Ignore late request failures for edits
   already confirmed. Retry a failed save even if the stream stayed up.
5. **Remote edit:** Move the remote edit through the queue in order,
   adjusting each local edit in turn. The remote edit wins ties. Apply
   the resulting edit to the field.
6. **Cursor:** Move both selection ends past the resulting edit as
   zero-length inserts. Keep the field's scroll position.
7. **Snapshot event:** set `base` to it. If edits are pending, show the
   clash panel.
8. **409:** show the clash panel: My changes and Remote changes, with
   Keep mine, Keep theirs and Merge. Keep mine sends one edit over the
   whole text. Merge shows the live saved note in the field and keeps
   my text below it as a reference ("Your changes") until Done.
9. **After reconnecting:** done. The client reconnects by itself every
   2 seconds and sends pending text once connected. Keep this working.
10. **Undo:** none of our own. The browser's undo may act oddly after a
   remote edit, which is acceptable.
11. **Offline toggle:** done. "Simulate offline" in the top bar, in every
   build, lives in `App.tsx`. It makes `fetch` fail and closes open
   `EventSource` streams; new ones fail at once. Turning it off lets the
   client reconnect from the last seen `seq`.
12. **Stream format:** open `/api/events?since=<seq>&format=ason` and
   parse each event with `parse` from `shared/ason`.
