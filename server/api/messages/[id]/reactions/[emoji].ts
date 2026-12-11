// Add (PUT) or remove (DELETE) your reaction to a message.
import * as chat from '../../../../chat'
import { fail } from '../../../../http'
import { ok, route } from '../../../../route'
import { reactionEmojiProblem } from '../../../../../shared/rules'

const react = (on: boolean) =>
	route('user', async (c) => {
		const problem = reactionEmojiProblem(c.params.emoji)
		if (problem) fail(422, 'invalid', problem, { field: 'emoji' })
		return ok(await chat.react(c.params.id, c.auth.user.id, c.params.emoji, on))
	})

export const PUT = react(true)
export const DELETE = react(false)
