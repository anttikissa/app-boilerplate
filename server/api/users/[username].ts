// A user's public profile card: display name, photo, status, title, time zone, and custom About fields.
import { fail } from '../../http'
import { ok, route } from '../../route'
import { profileByUsername } from '../../status'

export const GET = route('guest', (c) => {
	const found = profileByUsername(c.params.username)
	if (!found) fail(404, 'user_not_found', 'No user has this username.')
	return ok({ user: found })
})
