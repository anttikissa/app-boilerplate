// The service worker: shows push notifications and opens their channel when tapped. It caches nothing.
type Push = { title: string; body: string; url: string; tag: string; badge: number }
const sw = self as unknown as {
	addEventListener(
		type: 'push',
		fn: (e: { data: { json(): Push } | null; waitUntil(p: Promise<unknown>): void }) => void,
	): void
	addEventListener(
		type: 'notificationclick',
		fn: (e: { notification: Notification; waitUntil(p: Promise<unknown>): void }) => void,
	): void
	registration: ServiceWorkerRegistration
	clients: {
		matchAll(o: object): Promise<{ focus(): Promise<unknown>; navigate(url: string): Promise<unknown> }[]>
		openWindow(url: string): Promise<unknown>
	}
}

sw.addEventListener('push', (e) => {
	const n = e.data?.json()
	if (n)
		e.waitUntil(
			Promise.all([
				sw.registration.showNotification(n.title, { body: n.body, tag: n.tag, data: { url: n.url } }),
				navigator.setAppBadge?.(n.badge),
			]),
		)
})

sw.addEventListener('notificationclick', (e) => {
	e.notification.close()
	const url = new URL(e.notification.data.url, location.origin).href
	e.waitUntil(
		sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
			const w = windows[0]
			if (!w) return sw.clients.openWindow(url)
			await w.focus()
			return w.navigate(url)
		}),
	)
})
