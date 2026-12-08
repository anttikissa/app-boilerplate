// One message: read, edit or delete it.
import * as chat from '../../chat'
import { body, privateText } from '../../http'
import { ok, route, rule } from '../../route'
import { messageProblem } from '../../../shared/rules'

export const MessageText = privateText(rule(messageProblem))

export const GET = route('user', (c) => ok(chat.message(c.params.id, c.auth.user.id)))

export const PATCH = route('user', body({ text: MessageText }), (c) =>
	ok(chat.editMessage(c.params.id, c.auth.user.id, c.body.text)),
)

export const DELETE = route('user', (c) => ok(chat.deleteMessage(c.params.id, c.auth.user.id)))
