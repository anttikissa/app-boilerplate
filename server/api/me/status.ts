// The signed-in user's status (Hello): read, set or clear it.
import { body, pub } from '../../http'
import { ok, route, rule } from '../../route'
import { setStatus, user } from '../../status'
import { v } from '../../validate'
import { emojiProblem, statusTextProblem } from '../../../shared/rules'

const NewStatus = body({
	text: pub(rule(statusTextProblem).transform((s) => s.trim())),
	emoji: pub(
		v
			.string('Send the emoji as text.')
			.refine((s) => !emojiProblem(s), 'Use one emoji.')
			.optional(),
	),
	expiresAt: pub(
		v
			.string('Send expiresAt as an ISO time, such as 2026-11-20T16:00:00Z.')
			.transform((s) => Date.parse(s))
			.refine((ms) => ms > Date.now(), 'Choose an end time in the future, as an ISO time.')
			.optional(),
	),
})

export const GET = route('user', (c) => ok({ status: user(c.auth.user.id).status }))

export const PUT = route('user', NewStatus, (c) => {
	const { text, emoji, expiresAt } = c.body
	setStatus(c.auth.user.id, { text, emoji: emoji ?? null, expiresAt: expiresAt ?? null })
	return ok({ status: user(c.auth.user.id).status })
})

export const DELETE = route('user', (c) => {
	setStatus(c.auth.user.id, null)
	return { status: 204 }
})
