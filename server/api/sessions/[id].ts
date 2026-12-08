// Log out one other device or agent.
import { revoke, sessionOf } from '../../auth'
import { route } from '../../route'
import { closeSessions } from '../../sync'

export const DELETE = route('owner', (c) => {
	sessionOf(c.auth, c.params.id)
	revoke(c.auth.user.id, c.params.id)
	closeSessions([c.params.id])
	return { status: 204 }
})
