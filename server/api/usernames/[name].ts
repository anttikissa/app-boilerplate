// Whether a username is free, for the signup form.
import { db } from '../../db'
import { ok, route } from '../../route'
import { usernameKey, usernameProblem } from '../../../shared/rules'

export const GET = route('public', (c) => {
	const name = c.params.name
	return ok({
		available: !usernameProblem(name) && !db.query('SELECT 1 FROM users WHERE username_key = ?').get(usernameKey(name)),
	})
})
