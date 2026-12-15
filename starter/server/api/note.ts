// Apply each edit to the latest text, merging one made on an older version past the edits since.
import { maxLength } from '../../shared/note'
import { apply, conflicts, diff, transform, type Edit } from '../../shared/edit'
import { body, fail, privateText, pub } from '../http'
import { ok, route } from '../route'
import { Schema, v } from '../validate'
import { log, note, wake } from '../sync'
import { db } from '../db'
const text = new Schema<string>((x, path, issues) => {
	if (typeof x === 'string' && x.length <= maxLength) return x
	issues.push({ path, code: 'type', message: 'Enter up to ' + maxLength + ' characters.' })
	return ''
})
const seq = pub(v.int().min(0))
const edit = pub(v.string().max(40))
const conflict = () => fail(409, 'conflict', 'Someone else edited the note. Review their changes first.')

function save(base: number, e: Edit, id: string) {
	const current = note()
	if (base > current.seq) conflict()
	const after = log.filter((x) => x.seq > base)
	if (after.length !== current.seq - base) conflict()
	for (const p of after) {
		if (conflicts(e, p)) conflict()
		e = transform(e, p)
	}
	if (e.at + e.del > current.text.length) fail(422, 'invalid', 'The edit is outside the note.')
	const next = apply(current.text, e)
	if (next.length > maxLength) fail(422, 'invalid', 'Enter up to ' + maxLength + ' characters.', { field: 'ins' })
	const entry = { seq: current.seq + 1, at: e.at, del: e.del, ins: e.ins, edit: id, edited: Date.now() }
	db.query('UPDATE note SET text=?, seq=?, edited=?, edit=?').run(next, entry.seq, entry.edited, id)
	log.push(entry)
	if (log.length > 200) log.shift()
	queueMicrotask(wake)
	return entry.seq
}

export const GET = route('user', () => ok(note()))

const patch = body({ seq, at: pub(v.int().min(0)), del: pub(v.int().min(0)), ins: privateText(text), edit })
export const PATCH = route(
	'user',
	patch,
	({ body: b }) => ok({ seq: log.find((x) => x.edit === b.edit)?.seq ?? save(b.seq, b, b.edit) }),
	{ limit: 3000 },
)

// Agents send the whole text on the current version.
export const PUT = route('user', body({ text: privateText(text), seq, edit }), ({ body: b }) => {
	if (log.some((x) => x.edit === b.edit) || note().edit === b.edit) return ok(note())
	if (b.seq !== note().seq) conflict()
	save(b.seq, diff(note().text, b.text), b.edit)
	return ok(note())
})
