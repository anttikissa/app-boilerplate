// The logged-in account: who it is, and deleting it.
import { checkPassword, revokeOthers, sessionOf } from '../auth'
import * as chat from '../chat'
import { db } from '../db'
import { body, fail, secret } from '../http'
import { log } from '../log'
import { setStatus, user } from '../status'
import { given, logoutHeaders, ok, route } from '../route'
import { currentVersion } from '../version'
import { closeSessions, lastSeq, preferences } from '../sync'

export const GET = route('user', (c) =>
	ok({
		seq: lastSeq(),
		version: currentVersion(),
		preferences: preferences(c.auth.user.id),
		user: user(c.auth.user.id),
		session: sessionOf(c.auth, c.auth.session.id),
	}),
)

// Deleting an account keeps its messages, so others' timelines and replies stay whole, under a name that
// cannot log in; it leaves every channel and ends every session.
export const DELETE = route('owner', body({ password: secret(given('password')) }), async (c) => {
	if (!(await checkPassword(c.auth.user.username, c.body.password)))
		fail(403, 'wrong_password', 'The password is wrong.', { field: 'password' })
	const id = c.auth.user.id
	const joined = db.query<{ channel_id: string }, [string]>('SELECT channel_id FROM members WHERE user_id = ?').all(id)
	for (const m of joined) chat.leave(m.channel_id, id)
	setStatus(id, null)
	const ended = revokeOthers(id, '')
	db.query('DELETE FROM pairing_codes WHERE user_id = ?').run(id)
	db.query(
		"UPDATE users SET username = 'deleted-' || id, username_key = 'deleted-' || id, display_name = NULL, password_hash = '', photo = NULL, photo_large = NULL, title = NULL, timezone = NULL, preferences = NULL, profile_fields = '[]' WHERE id = ?",
	).run(id)
	closeSessions(ended)
	log(`deleted account ${id}`)
	return { status: 204, headers: logoutHeaders(c) }
})
