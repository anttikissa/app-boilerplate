// Change the password; other devices and agents stay logged in.
import { checkPassword, setPassword } from '../../auth'
import { body, fail, secret } from '../../http'
import { given, route, rule } from '../../route'
import { passwordProblem } from '../../../shared/rules'

const NewPassword = body({ current: secret(given('current')), password: secret(rule(passwordProblem)) })

export const PUT = route(
	'owner',
	NewPassword,
	async (c) => {
		const { current, password } = c.body
		if (!(await checkPassword(c.auth.user.username, current)))
			fail(403, 'wrong_password', 'The current password is wrong.', { field: 'current' })
		await setPassword(c.auth.user.id, password)
		return { status: 204 }
	},
	{ limit: 5 },
)
