// Create an anonymous account and its first device together.
import { signup } from '../accounts'
import { config } from '../config'
import { db } from '../db'
import { body, fail } from '../http'
import { authLimit, Cookie, Label, limited, logIn, route } from '../route'
export const POST = route('public', body({ label: Label, cookie: Cookie }), (c) => {
	if (!config.signup) fail(403, 'signup_closed', 'New accounts are closed.')
	authLimit(c.ip)
	limited('signup:' + c.ip, 5, 3600000, 'Too many new accounts from this address.')
	return db.transaction(() => logIn(signup(), c.body.label, c.body.cookie, 201))()
})
