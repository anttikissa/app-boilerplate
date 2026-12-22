// The channel list, with search, and new channels; { private: true } makes one only its members see,
// and { repliesOnly: true } lets only the owner post top-level messages while others reply in threads.
import * as chat from '../chat'
import { body, pub } from '../http'
import { ok, route, rule } from '../route'
import { v } from '../validate'
import { channelNameProblem } from '../../shared/rules'

export const channelNameSchema = rule(channelNameProblem)
const name = pub(channelNameSchema)
export const ChannelName = body({ name })
const NewChannel = body({
	name,
	private: pub(v.boolean('private must be true or false.').default(false)),
	repliesOnly: pub(v.boolean('repliesOnly must be true or false.').default(false)),
})

export const GET = route('guest', (c) =>
	ok({ channels: chat.channels(c.auth?.user.id ?? '', c.url.searchParams.get('q') ?? '') }),
)

export const POST = route('user', NewChannel, (c) =>
	ok(chat.createChannel(c.auth.user.id, c.body.name, c.body.private, c.body.repliesOnly), 201),
)
