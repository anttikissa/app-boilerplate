// The server fetches registered push addresses, so only browser push services pass.
import { expect, test } from 'bun:test'
import { validSubscription } from './push'

const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) }

test('only browser push services with well-formed keys are accepted', () => {
	for (const endpoint of [
		'https://fcm.googleapis.com/fcm/send/x',
		'https://web.push.apple.com/abc',
		'https://updates.push.services.mozilla.com/wpush/v2/x',
		'https://wns2-par02p.notify.windows.com/w/?token=x',
	])
		expect(validSubscription({ endpoint, keys })?.endpoint).toBe(endpoint)
	for (const endpoint of [
		'http://fcm.googleapis.com/x',
		'https://fcm.googleapis.com:8443/x',
		'https://user:pw@fcm.googleapis.com/x',
		'https://fcm.googleapis.com.example.com/x',
		'https://169.254.169.254/latest',
		'https://localhost/x',
	])
		expect(validSubscription({ endpoint, keys })).toBe(null)
	expect(validSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: { ...keys, auth: 'short' } })).toBe(null)
})
