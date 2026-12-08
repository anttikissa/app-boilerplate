// A test notification to one device, from Settings.
import { sessionOf } from '../../../auth'
import { fail } from '../../../http'
import * as push from '../../../push'
import { ok, route } from '../../../route'

export const POST = route('owner', async (c) => {
	const s = sessionOf(c.auth, c.params.id)
	if (!s.push) fail(409, 'no_push', 'This device has not turned on notifications.')
	const result = await push.test(s.id)
	if (result !== 'sent' && result !== 'test: no push')
		fail(502, 'push_failed', `The notification was not sent: ${result}.`)
	return ok({ sent: true })
})
