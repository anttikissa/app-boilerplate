// A channel's members, for @mention suggestions.
import * as chat from '../../../chat'
import { ok, route } from '../../../route'

export const GET = route('user', (c) => ok({ members: chat.members(c.params.id, c.auth.user.id) }))
