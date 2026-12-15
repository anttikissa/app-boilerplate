// How two people can type in one short note
//
// In v0, a save replaced the whole note if its version still matched.
// That prevented silent overwrites, but even writers at opposite ends
// had to resolve a conflict. The missing information was what each did.
//
// Start with "ab". Alice inserts L at 0, then R at 3. Bob inserts X at 1
// in his copy of "ab". If we compare only "ab" and "LabR", Alice seems
// to have replaced the whole note. Keep her two inputs separate and we
// can see that she never touched the gap where Bob typed:
//
//   Alice first:  ab -> Lab -> LabR -> LaXbR  (X moves from 1 to 2)
//   Bob first:    ab -> aXb -> LaXb -> LaXbR  (R moves from 3 to 4)
//
// Moving an edit to account for another edit is operational transformation
// (OT). One server sets the order. It moves each incoming edit past the
// edits its author hasn't seen (server/api/note.ts). For two insertions
// at the same offset, the one the server accepted first goes first.
//
// The web editor (src/lib/note.ts) shows the last confirmed text plus
// its queue of local edits. It sends only the first edit. Its own edit
// coming back on the ordered stream confirms it and frees the next one.
// When a different writer's edit arrives, rebase adjusts both that edit
// and the queued edits so each still applies to the right text.
//
// What this buys and what it costs
//
// A text CRDT (conflict-free replicated data type) typically gives characters
// stable identities so copies can converge without a server choosing the
// order of arrival. That extra metadata can be worth keeping if peers must
// merge after long periods apart. Here we store plain text and a version,
// and keep only the last 200 edits in server memory. After a restart or a
// longer gap, writers with unsaved changes may have to reconcile two drafts.
//
// Agreement doesn't imply intent. Two replacements of the same word can
// leave both new words side by side. If a deletion strictly surrounds
// someone else's insertion, we ask the writer rather than erase it.
// Scanning the text on each input and walking the queue on each remote
// edit are reasonable for a short note. Revisit both for a large document.
//
// Further reading:
// Big Iron compares OT and CRDTs with worked examples.
// https://www.bigiron.cc/guides/crdt-vs-ot-how-real-time-collaborative-editing-actually-works
// Matthew Weidner shows a different server design: insert after an element ID.
// https://mattweidner.com/2025/05/21/text-without-crdts.html
// Paul Butler, "You Might Not Need a CRDT" (talk on document sync).
// https://www.youtube.com/watch?v=0d73MdQkJOk
// Zak Knill explains why shared text is harder than independent form fields.
// https://zknill.io/posts/collaboration-no-crdts/
//
// For one short note and one server, this is the simplest design we found
// that lets both writers type immediately, merges independent edits and
// keeps v0's manual fallback. Compared with v0, it took 79 extra lines
// across the note editor, server and shared code, including 43 here.
// We get immediate feedback and automatic merging without having to
// keep a permanent identity for every character.
export type Edit = { at: number; del: number; ins: string }

export const apply = (text: string, e: Edit) => text.slice(0, e.at) + e.ins + text.slice(e.at + e.del)

// The caret after input disambiguates edits in repeated text. Never split a UTF-16 pair.
export function diff(a: string, b: string, caret = b.length): Edit {
	let start = 0,
		end = 0
	const limit = Math.min(a.length, b.length)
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

function swallows(a: Edit, b: Edit) {
	return b.ins.length > 0 && a.at < b.at && a.at + a.del > b.at + b.del
}

export function conflicts(a: Edit, b: Edit) {
	return swallows(a, b) || swallows(b, a)
}

// Each pair starts in the same text. Compute both moves before changing
// either edit. The updated local stays in the queue; the updated remote
// now shares a starting text with the next local. At the end it applies
// directly to the visible text. On null, discard the partly updated queue
// and keep the writer's visible draft for conflict resolution.
export function rebase(pending: Edit[], remote: Edit) {
	for (const local of pending) {
		if (conflicts(local, remote)) return null
		const next = transform(remote, local, true)
		Object.assign(local, transform(local, remote))
		remote = next
	}
	return remote
}

// Moves e past p, which was applied first. With eFirst, e wins a tie of two inserts at one point.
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
