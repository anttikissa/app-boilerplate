// Check the current device without creating one or sending a login challenge to visitors.
import { authenticate } from '../auth'
import { ok, route } from '../route'
import { HttpError } from '../http'
export const GET = route('public', ({ req }) => {
	try {
		return ok({ user: authenticate(req)?.user ?? null })
	} catch (e) {
		if (e instanceof HttpError && e.status === 401) return ok({ user: null })
		throw e
	}
})
