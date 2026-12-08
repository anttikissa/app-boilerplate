// Device logins: log in, list them, and log out all others.
import { checkPassword, revokeOthers, sessions } from '../auth'
import { body, fail, pub, secret } from '../http'
import { hit, reset, wait } from '../limits'
import { authLimit, Cookie, given, Label, logIn, ok, route, tooMany } from '../route'
import { closeSessions } from '../sync'

const Login = body({
	username: pub(given('username')),
	password: secret(given('password')),
	label: Label,
	cookie: Cookie,
})

export const POST = route('public', Login, async (c) => {
	authLimit(c.ip)
	const { username, password, label, cookie } = c.body
	const key = `login:${username.toLowerCase()}`
	const seconds = wait(key, 10, 15 * 60_000)
	if (seconds) throw tooMany(seconds, 'Too many wrong passwords for this username.')
	const user = await checkPassword(username, password)
	if (!user) {
		hit(key)
		fail(401, 'wrong_password', 'The username or password is wrong.')
	}
	reset(key)
	return logIn(user, label, cookie, 200)
})

export const GET = route('owner', (c) => ok({ sessions: sessions(c.auth) }))

export const DELETE = route('owner', (c) => {
	closeSessions(revokeOthers(c.auth.user.id, c.auth.session.id))
	return { status: 204 }
})
