// Settings: profile photo, clock, notifications, logged-in devices and agent tokens, agent pairing, password,
// update and account controls.
import { nameOf, type Session } from '../shared/chat'
import { passwordProblem } from '../shared/rules'
import { api } from './api'
import { copy } from './copy'
import { bind, dialog, h, onHeaderTopTap, replace, toast, topJump } from './dom'
import { field, form } from './form'
import { upload } from './attach'
import { avatar, paintAvatar } from './avatar'
import { cropPhoto } from './crop'
import { openEditProfile } from './profile'
import { buildVersion, type Clock, openProfile, removePhoto, savePreferences, setPhoto, setState, state } from './state'
import { showChangelog } from './views'
import { chevronLeftIcon } from './threads'

const when = (iso: string) =>
	new Intl.DateTimeFormat(undefined, {
		dateStyle: 'medium',
		timeStyle: 'short',
		hour12: state.clock === 'auto' ? undefined : state.clock === '12',
	}).format(new Date(iso))

export function settingsView() {
	const el = h('section', { class: 'settings' })
	const sessions = h('ul', { class: 'sessions' })
	let list: Session[] = []
	const load = async () => {
		list = (await api<{ sessions: Session[] }>('GET', '/api/sessions')).sessions
		sessions.replaceChildren(...list.map(sessionRow))
	}
	bind(
		() => state.clock,
		() => sessions.replaceChildren(...list.map(sessionRow)),
	)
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
		) as string[]
		return h(
			'li',
			{ class: 'session-row' },
			h(
				'div',
				{ class: 'session-main' },
				h(
					'div',
					{ class: 'label' },
					h('span', {}, s.label),
					tags.map((t) => h('span', { class: 'badge' }, t)),
				),
				h(
					'div',
					{ class: 'meta' },
					`${copy.added} ${when(s.createdAt)}, ${copy.lastUsed} ${when(s.lastUsedAt)}`,
					s.expiresAt ? `, ${copy.expires} ${when(s.expiresAt)}` : '',
				),
			),
			actions.length ? h('div', { class: 'actions' }, actions) : null,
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
	bind(
		() => state.clock,
		(value) => {
			clock.value = value
		},
	)
	clock.addEventListener('change', () => savePreferences({ clock: clock.value as Clock }))

	const pushStatus = h('p', { class: 'status-note' })
	const pushButton = h('button', { type: 'button' }, copy.turnOnNotifications)
	pushButton.addEventListener('click', async () => {
		pushStatus.textContent = await enablePush().catch((e) => e.message)
		load()
	})

	const update = h('div', { class: 'settings-stack' })
	bind(
		() => state.serverVersion,
		(latest) => {
			const available = latest !== buildVersion
			replace(
				update,
				h('p', {}, available ? copy.updateAvailable(latest, buildVersion) : copy.upToDate(buildVersion)),
				h(
					'div',
					{ class: 'actions' },
					available &&
						h('button', { type: 'button', class: 'primary', onclick: () => location.reload() }, copy.updateApp),
					h('button', { type: 'button', onclick: showChangelog }, copy.whatsNew),
				),
			)
		},
	)

	const photo = avatar('large')
	const picker = h('input', { type: 'file', accept: 'image/*', hidden: true })
	const changePhoto = h('button', { type: 'button', onclick: () => picker.click() }, copy.changePhoto)
	const removeButton = h('button', { type: 'button' }, copy.removePhoto)
	const profileSummary = h('div', { class: 'settings-profile-summary' })
	const editProfileBtn = h('button', { type: 'button', onclick: openEditProfile }, copy.editProfile)
	const viewProfileBtn = h(
		'button',
		{ type: 'button', onclick: () => state.me && openProfile(state.me.username) },
		copy.viewProfile,
	)
	picker.addEventListener('change', async () => {
		const file = picker.files?.[0]
		picker.value = ''
		if (!file) return
		try {
			const cropped = await cropPhoto(file)
			if (cropped) await setPhoto((await upload(cropped)).file)
		} catch (e) {
			toast((e as Error).message)
		}
	})
	removeButton.addEventListener('click', () => removePhoto().catch((e) => toast(e.message)))
	bind(
		() => [state.me?.photo, state.me?.photoLarge, state.me?.username, state.me?.displayName, state.me?.title] as const,
		() => {
			if (state.me) {
				paintAvatar(photo, state.me, true)
				const shown = nameOf(state.me)
				replace(
					profileSummary,
					h('div', { class: 'settings-profile-name' }, shown),
					shown !== state.me.username && h('div', { class: 'meta' }, `@${state.me.username}`),
					state.me.title && h('div', { class: 'meta' }, state.me.title),
				)
			}
			removeButton.hidden = !state.me?.photo
		},
	)

	const logOut = h('button', { type: 'button' }, copy.logOut)
	logOut.addEventListener('click', () => api('DELETE', '/api/sessions/current').finally(() => location.assign('/')))
	const del = h('button', { type: 'button', class: 'danger' }, copy.deleteAccount)
	del.addEventListener('click', deleteAccount)

	const section = (title: string, ...children: (Node | false | null | undefined)[]) =>
		h('section', { class: 'settings-section' }, h('h2', {}, title), ...children)

	const head = h(
		'header',
		{},
		h('a', { href: '/', class: 'back', 'aria-label': copy.back }, chevronLeftIcon()),
		h('h1', {}, copy.settings),
	)
	const body = h(
		'div',
		{ class: 'settings-body' },
		h(
			'div',
			{ class: 'settings-content' },
			section(
				copy.profile,
				h(
					'div',
					{ class: 'profile-photo' },
					photo,
					h(
						'div',
						{ class: 'settings-stack' },
						profileSummary,
						h('div', { class: 'actions' }, editProfileBtn, viewProfileBtn, changePhoto, removeButton),
					),
					picker,
				),
			),
			section('Chat style', h('a', { href: '/settings/chat-style' }, 'Customize chat style')),
			section(copy.clock, h('label', { for: 'clock', class: 'visually-hidden' }, copy.clock), clock),
			section(copy.notifications, pushStatus, h('div', { class: 'actions' }, pushButton)),
			section(copy.devices, sessions, h('div', { class: 'actions' }, logOutOthers)),
			section(copy.connectAgent, pairingForm(load)),
			section(copy.changePassword, passwordForm()),
			section(copy.updateApp, update),
			section(copy.account, h('div', { class: 'actions' }, logOut, del)),
		),
	)
	onHeaderTopTap(head, topJump(body))
	el.append(head, body)
	return el
}

// Asks for permission (only here, after the user's click), subscribes and registers this device.
async function enablePush() {
	if (!('serviceWorker' in navigator) || !('PushManager' in window)) return copy.notificationsUnsupported
	if ((await Notification.requestPermission()) !== 'granted') return copy.notificationsBlocked
	const { publicKey } = await api<{ publicKey: string | null }>('GET', '/api/push/key')
	if (!publicKey) return copy.notificationsUnavailable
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
			const upper = code.toUpperCase()
			const copyButton = h('button', { type: 'button' }, copy.copyCode)
			copyButton.addEventListener('click', () =>
				navigator.clipboard?.writeText(upper).then(
					() => toast(copy.codeCopied),
					() => {},
				),
			)
			result.replaceChildren(
				h('div', { class: 'code-row' }, h('p', { class: 'code' }, upper), copyButton),
				h('p', { class: 'meta' }, copy.connectAgentHelp, ' ', copy.codeExpires(when(expiresAt))),
			)
			setTimeout(reload, 10_000)
		} catch (e) {
			toast((e as Error).message)
		}
	})
	return h(
		'div',
		{ class: 'pairing-form' },
		h('label', { class: 'checkbox' }, readOnly, h('span', {}, copy.readOnlyToken)),
		h('div', { class: 'field' }, h('label', { for: 'pair-exp' }, copy.tokenExpiry), expiry),
		h('div', { class: 'actions' }, make),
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
