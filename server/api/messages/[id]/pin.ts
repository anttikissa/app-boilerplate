// Pin (PUT) or unpin (DELETE) a message in a channel you belong to.
import * as chat from '../../../chat'
import { ok, route } from '../../../route'

export const PUT = route('user', (c) => ok(chat.pinMessage(c.params.id, c.auth.user.id, true)))
export const DELETE = route('user', (c) => ok(chat.pinMessage(c.params.id, c.auth.user.id, false)))
