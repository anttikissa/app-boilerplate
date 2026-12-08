// Whether a username is free, for the signup form.
import { db } from '../../db'
import { ok, route } from '../../route'
import { usernameProblem } from '../../../shared/rules'

export const GET = route('public', (c) => {
	const name = c.params.name
	return ok({ available: !usernameProblem(name) && !db.query('SELECT 1 FROM users WHERE username = ?').get(name) })
})
