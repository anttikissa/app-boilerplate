// Name the device in the list of active sign-ins.
import { api } from '../api'
// Without a code, create a new account; with one, join the account that issued it.
export async function login(code?: string) {
	await api('POST', code === undefined ? '/api/users' : '/api/sessions', { code, label: deviceLabel(), cookie: true })
	location.reload()
}
export function deviceLabel() {
	const ua = navigator.userAgent
	const os = /iPhone/.test(ua)
		? 'iPhone'
		: /iPad|Macintosh/.test(ua) && navigator.maxTouchPoints > 1
			? 'iPad'
			: /Android/.test(ua)
				? 'Android'
				: /Mac OS X/.test(ua)
					? 'macOS'
					: /Windows/.test(ua)
						? 'Windows'
						: 'Linux'
	if (matchMedia('(display-mode: standalone)').matches) return `Home screen web app on ${os}`
	const browser = /Edg\//.test(ua)
		? 'Edge'
		: /Firefox\//.test(ua)
			? 'Firefox'
			: /Chrome\//.test(ua)
				? 'Chrome'
				: 'Safari'
	return `${browser} on ${os}`
}
