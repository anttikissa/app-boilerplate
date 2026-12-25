// Spend a device code once, or manage this account's signed-in devices.
import { readCode } from '../../shared/tid'
import { sessions, revokeOthers } from '../auth'
import { body, fail, secret } from '../http'
import { authLimit, Cookie, Label, given, limited, logIn, ok, route } from '../route'
import { db } from '../db'
import { closeSessions } from '../sync'
export const POST = route('public', body({ code: secret(given('code')), label: Label, cookie: Cookie }), (c) => {
	authLimit(c.ip)
	limited('device-code:global', 60, 60_000, 'Too many sign-in code attempts.')
	return db.transaction(() => {
		const row = db
			.query<{ issuer: string }, [string, number]>(
				'DELETE FROM device_codes WHERE code=? AND expires_at>? RETURNING issuer',
			)
			.get(readCode(c.body.code), Date.now())
		if (!row) fail(401, 'invalid_code', 'This code is incorrect or has expired. Get a new code on your other device.')
		const user = db.query<{ id: string }, [string]>('SELECT user_id AS id FROM sessions WHERE id=?').get(row.issuer)!
		return logIn(user, c.body.label, c.body.cookie, 201)
	})()
})
export const GET = route('owner', (c) => ok({ sessions: sessions(c.auth) }))
export const DELETE = route('owner', (c) => {
	closeSessions(revokeOthers(c.auth.user.id, c.auth.session.id))
	return { status: 204 }
})
