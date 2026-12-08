// The channel list, with search, and new channels.
import * as chat from '../chat'
import { body, pub } from '../http'
import { ok, route, rule } from '../route'
import { channelNameProblem } from '../../shared/rules'

export const ChannelName = body({ name: pub(rule(channelNameProblem)) })

export const GET = route('user', (c) =>
	ok({ channels: chat.channels(c.auth.user.id, c.url.searchParams.get('q') ?? '') }),
)

export const POST = route('user', ChannelName, (c) => ok(chat.createChannel(c.auth.user.id, c.body.name), 201))
