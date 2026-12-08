// Join or leave a channel.
import * as chat from '../../../../chat'
import { ok, route } from '../../../../route'

export const PUT = route('user', (c) => ok(chat.join(c.params.id, c.auth.user.id)))

export const DELETE = route('user', (c) => ok(chat.leave(c.params.id, c.auth.user.id)))
