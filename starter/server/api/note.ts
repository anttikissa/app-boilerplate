// Compare and replace one revision so two writers cannot silently overwrite one another.
import { maxLength } from '../../shared/note'
import { body, fail, privateText, pub } from '../http'
import { ok, route } from '../route'
import { Schema, v } from '../validate'
import { note, wake } from '../sync'
import { db } from '../db'
const text = new Schema<string>((x, path, issues) => {
	if (typeof x === 'string' && x.length <= maxLength) return x
	issues.push({ path, code: 'type', message: 'Enter up to ' + maxLength + ' characters.' })
	return ''
})
const update = body({ text: privateText(text), seq: pub(v.int().min(0)), edit: pub(v.string().max(40)) })
export const GET = route('user', () => ok(note()))
export const PUT = route('user', update, ({ body }) => {
	const result = db
		.query('UPDATE note SET text=?, seq=seq+1, edited=?, edit=? WHERE seq=?')
		.run(body.text, Date.now(), body.edit, body.seq)
	const saved = note()
	if (!result.changes) {
		if (saved.seq === body.seq + 1 && saved.edit === body.edit && saved.text === body.text) return ok(saved)
		fail(409, 'conflict', 'Someone else edited the note. Review their changes first.')
	}
	queueMicrotask(wake)
	return ok(saved)
})
