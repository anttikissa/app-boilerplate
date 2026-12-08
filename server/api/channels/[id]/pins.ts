// A channel's pinned messages, newest pin first.
import * as chat from '../../../chat'
import { ok, route } from '../../../route'

export const GET = route('guest', (c) => ok({ messages: chat.pins(c.params.id, c.auth?.user.id ?? '') }))
