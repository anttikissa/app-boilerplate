// Live merge for short texts of a few kB, where each keypress sends its edit with a version.
// It is not meant for large documents.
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
