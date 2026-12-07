// Settings: clock, notifications, logged-in devices and agent tokens, agent pairing, password, update and
// account controls.
import type { Session } from '../shared/chat'
import { passwordProblem } from '../shared/rules'
import { api } from './api'
import { copy } from './copy'
import { bind, dialog, h, replace, toast } from './dom'
import { field, form } from './form'
import { buildVersion, type Clock, setClock, setState, state } from './state'
import { showChangelog } from './views'

const when = (iso: string) =>
	new Intl.DateTimeFormat(undefined, {
		dateStyle: 'medium',
		timeStyle: 'short',
		hour12: state.clock === 'auto' ? undefined : state.clock === '12',
	}).format(new Date(iso))

export function settingsView() {
	const el = h('section', { class: 'settings' })
	const sessions = h('ul', { class: 'sessions' })
	const load = async () => {
		const { sessions: list } = await api<{ sessions: Session[] }>('GET', '/api/sessions')
		sessions.replaceChildren(...list.map(sessionRow))
	}
	function sessionRow(s: Session) {
		const actions: Node[] = []
		if (s.push) {
			const b = h('button', { type: 'button' }, copy.testNotification)
			b.addEventListener('click', () =>
				api('POST', `/api/sessions/${s.id}/test-push`).then(
					() => toast(copy.testSent),
					(e) => toast(e.message),
				),
			)
			actions.push(b)
		}
		if (!s.current) {
			const b = h('button', { type: 'button' }, copy.revoke)
			b.addEventListener('click', () => api('DELETE', `/api/sessions/${s.id}`).then(load, (e) => toast(e.message)))
			actions.push(b)
		}
		const tags = [s.current && copy.thisDevice, s.kind === 'agent' && copy.agent, s.readOnly && copy.readOnly].filter(
			Boolean,
		)
		return h(
			'li',
			{},
			h('div', { class: 'label' }, s.label, tags.length ? ` (${tags.join(', ')})` : ''),
			h(
				'div',
				{ class: 'meta' },
				`${copy.added} ${when(s.createdAt)}, ${copy.lastUsed} ${when(s.lastUsedAt)}`,
				s.expiresAt ? `, ${copy.expires} ${when(s.expiresAt)}` : '',
			),
			h('div', { class: 'actions' }, actions),
		)
	}
	bind(
		() => state.path === '/settings',
		(open) => open && load().catch((e) => toast(e.message)),
	)

	const logOutOthers = h('button', { type: 'button' }, copy.logOutOthers)
	logOutOthers.addEventListener('click', () => api('DELETE', '/api/sessions').then(load, (e) => toast(e.message)))

	const clock = h(
		'select',
		{ id: 'clock' },
		(
			[
				['auto', copy.clockAuto],
				['12', copy.clock12],
				['24', copy.clock24],
			] as const
		).map(([v, t]) => h('option', { value: v, selected: state.clock === v }, t)),
	)
	clock.addEventListener('change', () => setClock(clock.value as Clock))

	const pushStatus = h('p', {})
	const pushButton = h('button', { type: 'button' }, copy.turnOnNotifications)
	pushButton.addEventListener('click', async () => {
		pushStatus.textContent = await enablePush().catch((e) => e.message)
		load()
	})

	const update = h('div', {})
	bind(
		() => state.serverVersion !== buildVersion,
		(available) =>
			replace(
				update,
				h('p', {}, available ? copy.updateAvailable : copy.upToDate),
				available &&
					h('button', { type: 'button', class: 'primary', onclick: () => location.reload() }, copy.updateApp),
				h('button', { type: 'button', onclick: showChangelog }, copy.whatsNew),
			),
	)

	const logOut = h('button', { type: 'button' }, copy.logOut)
	logOut.addEventListener('click', () => api('DELETE', '/api/sessions/current').finally(() => location.assign('/')))
	const del = h('button', { type: 'button', class: 'danger' }, copy.deleteAccount)
	del.addEventListener('click', deleteAccount)

	el.append(
		h('header', {}, h('h1', {}, copy.settings)),
		h('h2', {}, copy.clock),
		h('label', { for: 'clock', class: 'visually-hidden' }, copy.clock),
		clock,
		h('h2', {}, copy.notifications),
		pushStatus,
		pushButton,
		h('h2', {}, copy.devices),
		sessions,
		logOutOthers,
		h('h2', {}, copy.connectAgent),
		pairingForm(load),
		h('h2', {}, copy.changePassword),
		passwordForm(),
		h('h2', {}, copy.updateApp),
		update,
		h('h2', {}, copy.logOut),
		logOut,
		del,
	)
	return el
}

// Asks for permission (only here, after the user's click), subscribes and registers this device.
async function enablePush() {
	if (!('serviceWorker' in navigator) || !('PushManager' in window)) return copy.notificationsUnsupported
	const { publicKey } = await api<{ publicKey: string | null }>('GET', '/api/push/key')
	if (!publicKey) return copy.notificationsUnavailable
	if ((await Notification.requestPermission()) !== 'granted') return copy.notificationsBlocked
	const reg = await navigator.serviceWorker.ready
	const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
	await api('PUT', '/api/sessions/current/push', { web: sub.toJSON() })
	return copy.notificationsOn
}

function pairingForm(reload: () => void) {
	const readOnly = h('input', { type: 'checkbox', id: 'pair-ro' })
	const expiry = h(
		'select',
		{ id: 'pair-exp' },
		h('option', { value: '' }, copy.never),
		[1, 7, 30, 365].map((n) => h('option', { value: String(n) }, copy.days(n))),
	)
	const result = h('div', { class: 'pairing', role: 'status' })
	const make = h('button', { type: 'button', class: 'primary' }, copy.makeCode)
	make.addEventListener('click', async () => {
		try {
			const { code, expiresAt } = await api<{ code: string; expiresAt: string }>('POST', '/api/pairing-codes', {
				readOnly: readOnly.checked,
				expiresInDays: expiry.value ? Number(expiry.value) : null,
			})
			result.replaceChildren(
				h('p', { class: 'code' }, code.toUpperCase()),
				h('p', {}, copy.connectAgentHelp, ' ', copy.codeExpires(when(expiresAt))),
			)
			setTimeout(reload, 10_000)
		} catch (e) {
			toast((e as Error).message)
		}
	})
	return h(
		'div',
		{},
		h('label', {}, readOnly, ' ', copy.readOnlyToken),
		h('label', { for: 'pair-exp' }, copy.tokenExpiry),
		expiry,
		make,
		result,
	)
}

function passwordForm() {
	const current = field(
		copy.currentPassword,
		{ name: 'current', type: 'password', autocomplete: 'current-password' },
		(v) => (v ? '' : 'Enter your current password.'),
	)
	const next = field(
		copy.newPassword,
		{ name: 'password', type: 'password', autocomplete: 'new-password' },
		passwordProblem,
	)
	const f = form([current, next], h('button', { type: 'submit' }, copy.changePassword), async () => {
		await api('PUT', '/api/me/password', { current: current.value(), password: next.value() })
		f.reset()
		toast(copy.passwordChanged)
	})
	return f
}

function deleteAccount() {
	const password = field(copy.password, { name: 'password', type: 'password', autocomplete: 'current-password' }, (v) =>
		v ? '' : 'Enter your password.',
	)
	const cancel = h('button', { type: 'button', onclick: () => d.close() }, copy.cancel)
	const d = dialog(
		copy.deleteAccount,
		[
			h('p', {}, copy.deleteAccountHelp),
			form(
				[password],
				h('button', { type: 'submit', class: 'danger' }, copy.deleteAccount),
				async () => {
					await api('DELETE', '/api/me', { password: password.value() })
					setState((s) => void (s.me = null))
					location.assign('/')
				},
				cancel,
			),
		],
		password.input,
	)
}
