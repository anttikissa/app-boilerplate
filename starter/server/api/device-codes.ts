// Device codes cannot be exchanged for agent access or outlive the issuing session.
import { secretId } from '../../shared/tid'
import { db } from '../db'
import { route, ok, limited } from '../route'
export const POST = route('owner', (c) => {
	limited('device:' + c.auth.user.id, 5, 60000, 'Too many sign-in codes.')
	db.query('DELETE FROM device_codes WHERE expires_at<=? OR issuer=?').run(Date.now(), c.auth.session.id)
	const expiresAt = Date.now() + 600000
	for (;;) {
		const code = secretId(6)
		if (db.query('INSERT OR IGNORE INTO device_codes VALUES(?,?,?)').run(code, c.auth.session.id, expiresAt).changes)
			return ok({ code, expiresAt }, 201)
	}
})
