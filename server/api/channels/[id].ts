// One channel: read it or rename it.
import * as chat from '../../chat'
import { ok, route } from '../../route'
import { ChannelName } from '../channels'

export const GET = route('guest', (c) => ok(chat.channel(c.params.id, c.auth?.user.id ?? '')))

export const PATCH = route('user', ChannelName, (c) => ok(chat.renameChannel(c.params.id, c.auth.user.id, c.body.name)))
