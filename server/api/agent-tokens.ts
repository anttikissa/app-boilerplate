// An agent trades a pairing code for its token.
import { redeemPairingCode, sessions } from '../auth'
import { body, fail, secret } from '../http'
import { log } from '../log'
import { authLimit, given, Label, limited, ok, route } from '../route'

export const POST = route('public', body({ code: secret(given('code')), label: Label }), (c) => {
	authLimit(c.ip)
	limited('agent-code:global', 30, 60_000, 'Too many pairing attempts.')
	const paired = redeemPairingCode(c.body.code, c.body.label)
	if (!paired)
		fail(401, 'invalid_code', 'This pairing code is wrong, used or expired. Ask the account owner for a new one.')
	log(`paired agent ${paired.id} for ${paired.user.id}`)
	const session = sessions({
		user: paired.user,
		session: { id: paired.id, kind: 'agent', readOnly: false, cookie: false, expiresAt: null },
	}).find((s) => s.id === paired.id)
	return ok({ user: paired.user, token: paired.token, session }, 201)
})
