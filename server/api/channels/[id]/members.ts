// A channel's members, for @mention suggestions, and adding a member: the only way into a private channel.
import * as chat from '../../../chat'
import { body, pub } from '../../../http'
import { given, ok, route } from '../../../route'

export const GET = route('user', (c) => ok({ members: chat.members(c.params.id, c.auth.user.id) }))

export const POST = route('user', body({ username: pub(given('username')) }), (c) =>
	ok(chat.addMember(c.params.id, c.auth.user.id, c.body.username)),
)
