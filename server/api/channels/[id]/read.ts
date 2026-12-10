// Marks a channel read up to a message (or latest), or marks it unread starting from a message.
import * as chat from '../../../chat'
import { body, fail, pub } from '../../../http'
import { ok, route } from '../../../route'
import { v } from '../../../validate'

const ReadBody = body({
	messageId: pub(v.string('messageId must be a message id.').optional()),
	unreadFrom: pub(v.string('unreadFrom must be a message id.').optional()),
})

export const PUT = route('user', ReadBody, (c) => {
	const { messageId, unreadFrom } = c.body
	if (messageId && unreadFrom)
		fail(422, 'invalid', 'Pass either messageId or unreadFrom, not both.', { field: 'unreadFrom' })
	return ok(chat.markChannelRead(c.params.id, c.auth.user.id, { messageId, unreadFrom }))
})
