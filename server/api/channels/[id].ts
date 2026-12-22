// One channel: read it, rename it, or toggle replies-only mode.
import * as chat from '../../chat'
import { body, fail, pub } from '../../http'
import { ok, route } from '../../route'
import { Schema, v } from '../../validate'
import { channelNameSchema } from '../channels'

// Reject empty or invalid names when sent while preserving omitted name as unchanged.
const OptionalName = new Schema<string | undefined>((value, path, issues) =>
	value === undefined ? undefined : channelNameSchema.check(value, path, issues),
)

const EditChannel = body({
	name: pub(OptionalName),
	repliesOnly: pub(v.boolean('repliesOnly must be true or false.').optional()),
})

export const GET = route('guest', (c) => ok(chat.channel(c.params.id, c.auth?.user.id ?? '')))

export const PATCH = route('user', EditChannel, (c) => {
	if (c.body.name === undefined && c.body.repliesOnly === undefined)
		fail(422, 'invalid', 'Send name or repliesOnly to update.')
	return ok(chat.updateChannel(c.params.id, c.auth.user.id, c.body))
})
