// A thread's parent message and replies (oldest first, with before/after/around cursors).
import * as chat from '../../../chat'
import { fail } from '../../../http'
import { ok, route } from '../../../route'

export const GET = route('guest', (c) => {
	const q = c.url.searchParams
	const limit = q.has('limit') ? Number(q.get('limit')) : 100
	if (!Number.isInteger(limit) || limit < 1 || limit > 100)
		fail(422, 'invalid', 'limit must be a whole number from 1 to 100.', { field: 'limit' })
	const at = { before: q.get('before'), after: q.get('after'), around: q.get('around') }
	return ok(chat.replies(c.params.id, c.auth?.user.id ?? '', limit, at))
})
