// Log out this device or agent.
import { revoke } from '../../auth'
import { logoutHeaders, route } from '../../route'
import { closeSessions } from '../../sync'

export const DELETE = route('user', (c) => {
	revoke(c.auth.user.id, c.auth.session.id)
	closeSessions([c.auth.session.id])
	return { status: 204, headers: logoutHeaders(c) }
})
