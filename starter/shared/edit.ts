// How two people edit the same note
//
// The editor shows each writer's changes immediately. To merge the two
// drafts, we adjust the position of each edit to account for what the other
// writer changed. This is called operational transformation (OT).
//
// Alice and Bob both start with "cat". Alice adds "red " before the
// word, then adds an "s" at the end. Bob types an "o" between the "c"
// and the "a". Neither writer has seen the other's changes yet.
//
//   Alice sees:   cat -> red cat -> red cats -> red coats
//   Bob sees:     cat -> coat    -> red coat -> red coats
//
// If Alice sent only "red cats", a comparison with "cat" would suggest
// that she replaced the entire word. Her two separate edits tell us that
// she left the space between the "c" and the "a" alone.
//
// How the editors and the server stay in sync
//
// The server saves the shared copy of the note. Each time it accepts an
// edit, it gives the new text a version number. Each editor keeps a copy
// of the last version it received. Changes travel in two directions:
//
//   Editor -> server: The editor keeps a queue of unconfirmed edits in
//   typing order. It sends them one at a time, each with the version number
//   it started from. The writer sees the result of applying all the queued
//   edits to the last confirmed text, even while the network is down.
//
//   Server -> editors: The server sends each accepted edit to every connected
//   editor in version order. This sequence of messages is the incoming stream.
//   When Alice's editor receives its own edit ID, it removes that edit from
//   the queue and sends the next one. Alice already sees what she typed, so
//   the editor must not insert it a second time.
//
// Suppose the server saves Bob's "coat" first. Alice's edits still
// refer to the older text. To rebase them means to adjust them so they work
// on the newer text. "red " still goes at the start. The "s" must move one
// letter to the right because Bob added an "o". In Alice's editor the
// reverse adjustment is just as important: Bob's "o" must go after the
// "c" in "red cats", four places farther right than it went in "cat".
//
// The server adjusts each edit for every change it has saved since the
// writer's version.
// The editor adjusts an incoming edit for each change still in its queue.
//
// How this editor handles conflicting edits
//
// 1. Different letters in the same word
//
// Alice changes "cast" to "fast". Bob changes "cast" to "cart".
// They changed different letters, so the editor merges their edits
// without asking. Both writers see "fart". Neither is particularly pleased.
//
// 2. One writer deletes a sentence while the other changes a word in it
//
// Alice deletes "The kitten ate the mouse." Bob changes "ate" to "chased".
// If the server saves Bob's edit first, Alice's deletion would erase his
// new word. The editor shows Alice both drafts and asks her to keep one
// or combine them. If the server saves Alice's deletion first, Bob gets
// that choice instead. The fate of the mouse hangs in the balance.
//
// 3. Both writers replace the same word
//
// In "Run!", Alice replaces "Run" with "Stop" and Bob replaces it with
// "Go". Both edits remove exactly the same letters, so the editor removes
// them once and inserts both new words in the order the server accepted
// them. If Alice's edit came first, both see "StopGo!". The editor asks
// no questions. Anyone following those instructions should.
//
// What survives a disconnection
//
// The database keeps the text and version. The server keeps the last 200
// edits in memory. A restart clears that history even if it takes only a
// second. The delay itself does not matter. If Alice's editor still has
// the current version, it can send her edits as soon as it reconnects.
//
// Suppose Bob saved a change just before the server crashed and Alice
// missed it. Or Alice lost Wi-Fi and missed more than 200 edits. The server
// can send the latest text but cannot replay every change she missed. With
// no pending edits, Alice's editor displays the saved text. If her pending
// edits leave her with a different draft, it shows her both versions.
//
// Alternative ways to handle simultaneous edits
//
// Saving the whole note and rejecting outdated saves is simpler, but even
// two writers typing at opposite ends would have to merge their drafts.
// A text CRDT (conflict-free replicated data type) can let devices merge
// without a server deciding which edit came first. Many text CRDTs give
// each character a stable ID so it can still be found when its position
// changes. The devices must keep extra data to do that.
//
// Matthew Weidner illustrates why positions move, then shows a third option:
// keep the server but tell it which character to insert after by ID.
// https://mattweidner.com/2025/05/21/text-without-crdts.html
//
// Why we chose OT for this note
//
// The editor can compare the entire note on each keystroke because the app
// limits a note to 10,000 UTF-16 units (shared/note.ts). An English letter
// counts as one unit. Many emoji count as two. A long spell offline costs
// extra work: the editor checks each incoming edit against every edit that
// the writer still has in the queue.
//
// This was the simplest way we found to merge independent edits as people
// type. It took 79 more lines than saving whole notes, including 43 in this
// file. In exchange for keeping so little history, we ask the writer to
// resolve differences when the server can no longer explain what changed.
//
// Count positions the same way as a browser text field: in UTF-16 units.
// Skip `at` units, remove `del` units, then insert `ins` in their place.
export type Edit = { at: number; del: number; ins: string }

// The server builds the next saved version. The editor uses the same rule
// to update its confirmed copy and to show another writer's change.
// apply("cat", { at: 1, del: 0, ins: "o" }) -> "coat"
export const apply = (text: string, e: Edit) => text.slice(0, e.at) + e.ins + text.slice(e.at + e.del)

// The editor compares the text before and after each input. The server also
// uses diff when an API caller sends the whole note instead of one edit.
// diff("cast", "fast") -> { at: 0, del: 1, ins: "f" }
// In "boook", which "o" did the writer add? The cursor just after the new
// letter tells us. Keep both halves of a UTF-16 surrogate pair together.
export function diff(a: string, b: string, caret = b.length): Edit {
	let start = 0,
		end = 0
	const limit = Math.min(a.length, b.length)
	// Match the unchanged text after the cursor first. Once we know where
	// the edit starts, we can also exclude unchanged text before the cursor.
	function matchSuffix(stop: number) {
		while (end < stop && a.at(-1 - end) === b.at(-1 - end)) end++
	}
	matchSuffix(Math.min(limit, b.length - caret))
	while (start < limit - end && a[start] === b[start]) start++
	matchSuffix(limit - start)
	if (start && /[\uD800-\uDBFF]/.test(a[start - 1])) start--
	if (end && /[\uDC00-\uDFFF]/.test(a[a.length - end])) end--
	return { at: start, del: a.length - start - end, ins: b.slice(start, b.length - end) }
}

// Would edit a erase the text that edit b adds? The deletion must extend beyond
// both ends of the text b replaced. An insertion at either edge survives.
function swallows(a: Edit, b: Edit) {
	return b.ins.length > 0 && a.at < b.at && a.at + a.del > b.at + b.del
}

// The server checks before saving. The editor checks before changing a
// draft. In the kitten example, conflicts returns true regardless of which
// writer's edit arrives first.
export function conflicts(a: Edit, b: Edit) {
	return swallows(a, b) || swallows(b, a)
}

// The web editor (src/lib/note.ts) calls rebase for another writer's edit.
// Each step starts with two edits to the same text. Use the original pair
// to calculate both adjustments before changing either edit.
//
// For "red coats", the first step moves the incoming "o" past "red ".
// The second moves the queued "s" past the new "o". The queue now applies
// to "coat". The returned edit inserts "o" into the visible "red cats".
// On null, the caller discards the partly updated queue and keeps the
// visible draft so the writer can compare it with the saved note.
export function rebase(pending: Edit[], remote: Edit) {
	for (const local of pending) {
		if (conflicts(local, remote)) return null
		const next = transform(remote, local, true)
		Object.assign(local, transform(local, remote))
		remote = next
	}
	return remote
}

// The server (server/api/note.ts) and editor both ask: how do we apply e
// now that p has changed the text? To make "cat" plural after it became
// "coat", move the "s" one place to the right:
// transform({ at: 3, del: 0, ins: "s" }, { at: 1, del: 0, ins: "o" })
//   -> { at: 4, del: 0, ins: "s" }
// If both writers insert at the same place, the first edit the server
// accepted goes first. The editor sets eFirst when e is that earlier edit.
// It also treats each end of a selection as an empty insertion to find
// where the selection belongs after the text changes.
export function transform(e: Edit, p: Edit, eFirst = false): Edit {
	const pEnd = p.at + p.del
	const eEnd = e.at + e.del
	if (pEnd <= e.at && !(eFirst && p.at === e.at)) return { ...e, at: e.at + p.ins.length - p.del }
	if (p.at >= eEnd) return e
	const before = Math.max(0, p.at - e.at)
	const after = Math.max(0, eEnd - pEnd)
	if (before && after) return { at: e.at, del: before + p.ins.length + after, ins: e.ins }
	if (p.at < e.at && pEnd > eEnd) return { at: p.at, del: 0, ins: '' }
	const first = e.at < p.at || (e.at === p.at && (eEnd < pEnd || (eEnd === pEnd && eFirst)))
	return { at: first ? e.at : p.at + p.ins.length, del: before + after, ins: e.ins }
}
