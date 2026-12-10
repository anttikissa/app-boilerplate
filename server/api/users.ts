// Signup: a new account and its first device login.
import { signup } from '../auth'
import { config } from '../config'
import { body, fail, pub, secret } from '../http'
import { log } from '../log'
import { authLimit, Cookie, Label, limited, logIn, route, rule } from '../route'
import { passwordProblem, usernameProblem } from '../../shared/rules'

const Signup = body({
	username: pub(rule(usernameProblem)),
	password: secret(rule(passwordProblem)),
	label: Label,
	cookie: Cookie,
})

export const POST = route('public', Signup, async (c) => {
	if (!config.signup) fail(403, 'signup_closed', 'This server takes no new accounts.')
	authLimit(c.ip)
	const { username, password, label, cookie } = c.body
	limited(`signup:${c.ip}`, 5, 3_600_000, 'Too many new accounts from this address.')
	const user = await signup(username, password)
	log(`signup ${user.id} ${username}`)
	return logIn(user, label, cookie, 201)
})
