// A channel's history (the newest page, or one before, after or around a message), and posting to it.
import * as chat from '../../../chat'
import { attachment } from '../../../files'
import { body, fail, privateText, pub } from '../../../http'
import { log } from '../../../log'
import * as push from '../../../push'
import { ok, route, rule } from '../../../route'
import { v } from '../../../validate'
import { messageProblem, nonceProblem } from '../../../../shared/rules'

export const GET = route('guest', (c) => {
	const q = c.url.searchParams
	const limit = q.has('limit') ? Number(q.get('limit')) : 50
	if (!Number.isInteger(limit) || limit < 1 || limit > 100)
		fail(422, 'invalid', 'limit must be a whole number from 1 to 100.', { field: 'limit' })
	const at = { before: q.get('before'), after: q.get('after'), around: q.get('around') }
	return ok(chat.history(c.params.id, c.auth?.user.id ?? '', limit, at))
})

const NewMessage = body({
	text: privateText(v.string('text must be a string.').default('')),
	files: pub(
		v
			.array(v.object({ file: v.string('file must be a string.'), name: v.string('name must be a string.') }))
			.max(10, 'Attach at most 10 files.')
			.default([]),
	),
	nonce: pub(rule(nonceProblem)),
	threadId: pub(v.string('threadId must be a message id.').optional()),
	alsoSend: pub(v.boolean('alsoSend must be a boolean.').default(false)),
})

export const POST = route('user', NewMessage, async (c) => {
	const { text, files, nonce, threadId, alsoSend } = c.body
	if (alsoSend && !threadId) fail(422, 'invalid', 'alsoSend requires threadId.', { field: 'alsoSend' })
	// A message needs text or a file.
	const problem = messageProblem(text)
	if (problem && (!files.length || text.trim())) fail(422, 'invalid', problem, { field: 'text' })
	const relay = chat.relayed(c.params.id, c.auth.user.id)
	if (relay) {
		if (files.length) fail(422, 'invalid', 'Files cannot be sent to a mirrored channel yet.', { field: 'files' })
		const root = threadId && chat.message(threadId, c.auth.user.id)
		if (root && root.channelId !== c.params.id) fail(422, 'invalid', 'threadId is in another channel.')
		const id = await relay.post(c.params.id, text, root ? (root.threadId ?? root.id) : null, alsoSend)
		return ok(chat.message(id, c.auth.user.id), 201)
	}
	const attached = files.map((f) => attachment(f.file, f.name))
	const { message: m, created } = chat.post(
		c.params.id,
		c.auth.user.id,
		text.trim() ? text : '',
		attached,
		threadId ?? null,
		nonce,
		alsoSend,
	)
	if (created) push.notify(m).catch((e) => log(`push ${m.id} failed: ${e.message}`))
	return ok(m, created ? 201 : 200)
})
