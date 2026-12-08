// A channel's history, newest page first, and posting to it.
import * as chat from '../../../chat'
import { body, fail, pub } from '../../../http'
import { log } from '../../../log'
import * as push from '../../../push'
import { ok, route, rule } from '../../../route'
import { v } from '../../../validate'
import { nonceProblem } from '../../../../shared/rules'
import { MessageText } from '../../messages/[id]'

export const GET = route('user', (c) => {
	const q = c.url.searchParams
	const limit = q.has('limit') ? Number(q.get('limit')) : 50
	if (!Number.isInteger(limit) || limit < 1 || limit > 100)
		fail(422, 'invalid', 'limit must be a whole number from 1 to 100.', { field: 'limit' })
	return ok(chat.history(c.params.id, c.auth.user.id, q.get('before'), limit))
})

const NewMessage = body({
	text: MessageText,
	nonce: pub(rule(nonceProblem)),
	replyTo: pub(v.string('replyTo must be a message id.').optional()),
})

export const POST = route('user', NewMessage, (c) => {
	const { text, nonce, replyTo } = c.body
	const { message: m, created } = chat.post(c.params.id, c.auth.user.id, text, replyTo ?? null, nonce)
	if (created) push.notify(m).catch((e) => log(`push ${m.id} failed: ${e.message}`))
	return ok(m, created ? 201 : 200)
})
