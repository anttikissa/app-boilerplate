// This device's push address: a browser subscription or an APNs token.
import { body, fail, secret } from '../../../http'
import * as push from '../../../push'
import { Anything, route } from '../../../route'

export const PUT = route('owner', body({ web: secret(Anything), apns: secret(Anything) }), (c) => {
	const web = c.body.web as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined
	const apns = c.body.apns as { token?: unknown; sandbox?: unknown } | undefined
	if (web) {
		const sub = push.validSubscription(web)
		if (!sub)
			fail(422, 'invalid', 'This push subscription is not from a supported browser push service.', { field: 'web' })
		push.subscribeWeb(c.auth.session.id, sub)
	} else if (apns && typeof apns.token === 'string' && /^[0-9a-f]{64,200}$/i.test(apns.token))
		push.subscribeApns(c.auth.session.id, apns.token, apns.sandbox === true)
	else fail(422, 'invalid', 'Send {web: <PushSubscription JSON>} or {apns: {token, sandbox}}.')
	return { status: 204 }
})

export const DELETE = route('owner', (c) => {
	push.unsubscribe(c.auth.session.id)
	return { status: 204 }
})
