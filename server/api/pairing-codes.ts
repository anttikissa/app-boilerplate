// A one-time code the owner gives an agent to get its own token.
import { createPairingCode } from '../auth'
import { body, pub } from '../http'
import { ok, route } from '../route'
import { v } from '../validate'

const days = 'expiresInDays must be a whole number from 1 to 365, or left out.'
const NewCode = body({
	readOnly: pub(v.boolean('readOnly must be true or false.').default(false)),
	expiresInDays: pub(v.int(days).min(1, days).max(365, days).optional()),
})

export const POST = route('owner', NewCode, (c) =>
	ok(createPairingCode(c.auth.user.id, c.body.readOnly, c.body.expiresInDays ?? null), 201),
)
