// The web client's screens: login, the channel list, a channel's timeline and composer, and the update pill.
// Settings live in settings.ts.
import type { Message } from '../shared/chat'
import { channelNameProblem, messageProblem, passwordProblem, usernameProblem } from '../shared/rules'
import { api } from './api'
import { copy } from './copy'
import { deep, getOwner, snapshot } from 'solid-js'
import { bind, dialog, h, list, replace, scope, toast } from './dom'
import { field, form } from './form'
import {
	buildVersion,
	channelOf,
	createChannel,
	join,
	leave,
	loadOlder,
	navigate,
	send,
	setState,
	showOriginal,
	state,
	toggleReaction,
} from './state'
import { settingsView } from './settings'

// A label that tells this browser apart in Settings, such as "Home screen web app on iPhone".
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

export function authView() {
	let signup = false
	const title = h('h1', {}, copy.logIn)
	const username = field(
		copy.username,
		{ name: 'username', autocomplete: 'username', autocapitalize: 'none' },
		(v) => (signup ? usernameProblem(v) : v ? '' : 'Enter your username.'),
		async (v) =>
			signup && !(await api<{ available: boolean }>('GET', `/api/usernames/${encodeURIComponent(v)}`)).available
				? copy.usernameTaken
				: '',
	)
	const password = field(copy.password, { name: 'password', type: 'password', autocomplete: 'current-password' }, (v) =>
		signup ? passwordProblem(v) : v ? '' : 'Enter your password.',
	)
	const submit = h('button', { type: 'submit', class: 'primary' }, copy.logIn)
	const toggle = h('button', { type: 'button', class: 'link' }, copy.needAccount)
	toggle.addEventListener('click', () => {
		signup = !signup
		title.textContent = submit.textContent = signup ? copy.signUp : copy.logIn
		toggle.textContent = signup ? copy.haveAccount : copy.needAccount
		password.input.autocomplete = signup ? 'new-password' : 'current-password'
		username.show('')
		password.show('')
	})
	const f = form([username, password], submit, async () => {
		await api('POST', signup ? '/api/users' : '/api/sessions', {
			username: username.value(),
			password: password.value(),
			label: deviceLabel(),
			cookie: true,
		})
		location.reload()
	})
	return h('main', { class: 'auth' }, h('div', { class: 'auth-card' }, title, f, toggle))
}

export function appView() {
	const channelId = () => channelOf(state.path)
	const sidebar = h('nav', { class: 'sidebar', 'aria-label': copy.channels })
	const ul = h('ul', { class: 'channel-list' })
	list(
		ul,
		() =>
			Object.values(state.channels)
				.filter((c) => c.joined)
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((c) => c.id),
		(id) => {
			const a = h('a', { href: `/c/${id}` })
			bind(
				() => [state.channels[id]?.name, channelId() === id] as const,
				([name, current]) => {
					a.textContent = `#${name}`
					if (current) a.setAttribute('aria-current', 'page')
					else a.removeAttribute('aria-current')
				},
			)
			return h('li', {}, a)
		},
	)
	const newChannel = h('button', { type: 'button' }, copy.newChannel)
	newChannel.addEventListener('click', openNewChannel)
	const browse = h('ul', { class: 'channel-list other' })
	list(
		browse,
		() =>
			Object.values(state.channels)
				.filter((c) => !c.joined)
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((c) => c.id),
		(id) => {
			const a = h('a', { href: `/c/${id}` })
			bind(
				() => [state.channels[id]?.name, state.channels[id]?.memberCount, channelId() === id] as const,
				([name, count, current]) => {
					a.textContent = `#${name} (${count})`
					if (current) a.setAttribute('aria-current', 'page')
					else a.removeAttribute('aria-current')
				},
			)
			return h('li', {}, a)
		},
	)
	const me = h('span', { class: 'me' })
	bind(
		() => state.me?.username ?? '',
		(n) => (me.textContent = n),
	)
	const settingsLink = h('a', { href: '/settings', class: 'settings-link' }, copy.settings)
	bind(
		() => state.path === '/settings',
		(current) => {
			if (current) settingsLink.setAttribute('aria-current', 'page')
			else settingsLink.removeAttribute('aria-current')
		},
	)
	sidebar.append(
		h('div', { class: 'sidebar-section' }, h('h2', {}, copy.channels), ul, newChannel),
		h('div', { class: 'sidebar-section' }, h('h2', {}, copy.otherChannels), browse),
		h('div', { class: 'sidebar-foot' }, me, settingsLink),
	)

	const content = h('div', { class: 'content' })
	const timelines = new Map<string, HTMLElement>()
	const settings = settingsView()
	const owner = getOwner()
	bind(
		() => [state.path, channelId()] as const,
		([path, id]) => {
			content.replaceChildren()
			if (path === '/settings') return content.append(settings)
			if (!id) return content.append(h('p', { class: 'empty' }, copy.pickChannel))
			if (!timelines.has(id)) scope(() => timelines.set(id, channelView(id)), owner)
			content.append(timelines.get(id)!)
		},
	)
	const offline = h('div', { class: 'offline', role: 'status' }, copy.reconnecting)
	bind(
		() => state.connected,
		(c) => (offline.hidden = c),
	)
	return h('div', { class: 'app' }, sidebar, h('main', {}, offline, updatePill(), content))
}

// Links inside the app change the view without a page load.
document.addEventListener('click', (e) => {
	const a = (e.target as Element).closest?.('a')
	if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.origin !== location.origin)
		return
	if (!/^\/(c\/|settings$|$)/.test(a.pathname)) return
	e.preventDefault()
	navigate(a.pathname)
})

function openNewChannel() {
	const name = field(copy.channelName, { name: 'name', autocapitalize: 'none' }, channelNameProblem)
	const cancel = h('button', { type: 'button' }, copy.cancel)
	const d = dialog(
		copy.newChannel,
		[
			form(
				[name],
				h('button', { type: 'submit', class: 'primary' }, copy.create),
				async () => {
					await createChannel(name.value())
					d.close()
				},
				cancel,
			),
		],
		name.input,
	)
	cancel.addEventListener('click', () => d.close())
}

const time = (iso: string, clock: string) => {
	const d = new Date(iso)
	const today = d.toDateString() === new Date().toDateString()
	return new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		...(today ? {} : { month: 'short', day: 'numeric' }),
		hour12: clock === 'auto' ? undefined : clock === '12',
	}).format(d)
}

const emojis = ['👍', '❤️', '😂', '🎉', '😮', '😢']

function channelView(id: string) {
	const title = h('h1', {})
	const leaveButton = h('button', { type: 'button', class: 'quiet' }, copy.leave)
	leaveButton.addEventListener('click', () => leave(id).catch((e) => toast(e.message)))
	bind(
		() => state.channels[id]?.name ?? '',
		(n) => (title.textContent = `#${n}`),
	)

	const scroller = h('div', { class: 'timeline' })
	const start = h('div', { class: 'timeline-start' })
	const items = h('div', { role: 'log', 'aria-live': 'polite' })
	scroller.append(start, items)
	list(
		items,
		() => state.timelines[id]?.ids ?? [],
		(mid) => messageView(mid),
	)
	const older = h('button', { type: 'button', class: 'quiet' }, copy.loadOlder)
	older.addEventListener('click', () => loadOlder(id))
	bind(
		() => [state.timelines[id]?.before, state.timelines[id]?.ids.length ?? 0] as const,
		([before, count]) =>
			start.replaceChildren(
				before === null ? h('p', { class: 'empty' }, count ? copy.firstMessage : copy.noMessages) : older,
			),
	)

	// Stay at the bottom while the reader is there; otherwise keep the message they look at in place.
	let atBottom = true
	let anchor: { el: Element; top: number } | null = null
	scroller.addEventListener('scroll', () => {
		atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40
		const first = [...items.children].find(
			(el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
		)
		anchor = first ? { el: first, top: (first as HTMLElement).offsetTop - scroller.scrollTop } : null
		if (scroller.scrollTop < 200 && state.timelines[id]?.before) loadOlder(id)
	})
	new MutationObserver(() => {
		if (atBottom) scroller.scrollTop = scroller.scrollHeight
		else if (anchor?.el.isConnected) scroller.scrollTop = (anchor.el as HTMLElement).offsetTop - anchor.top
	}).observe(items, { childList: true, subtree: true, characterData: true })

	const previewTitle = h('p', { class: 'join-title' })
	bind(
		() => state.channels[id]?.name ?? '',
		(n) => (previewTitle.textContent = copy.previewing(n)),
	)
	const joinButton = h('button', { type: 'button', class: 'primary' }, copy.join)
	joinButton.addEventListener('click', () => join(id).catch((e) => toast(e.message)))
	const joinBar = h(
		'div',
		{ class: 'join' },
		h('div', { class: 'join-copy' }, previewTitle, h('p', {}, copy.joinToParticipate)),
		joinButton,
	)

	const composer = composerView(id)
	bind(
		() => !!state.channels[id]?.joined,
		(joined) => {
			joinBar.hidden = joined
			composer.hidden = !joined
			leaveButton.hidden = !joined
		},
	)
	return h(
		'section',
		{ class: 'channel' },
		h('header', {}, h('a', { href: '/', class: 'back' }, copy.back), title, leaveButton),
		scroller,
		joinBar,
		composer,
	)
}

function replyIcon() {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.setAttribute('viewBox', '0 0 16 16')
	svg.setAttribute('width', '16')
	svg.setAttribute('height', '16')
	svg.setAttribute('fill', 'none')
	svg.setAttribute('stroke', 'currentColor')
	svg.setAttribute('stroke-width', '1.5')
	svg.setAttribute('stroke-linecap', 'round')
	svg.setAttribute('stroke-linejoin', 'round')
	svg.setAttribute('aria-hidden', 'true')
	for (const d of ['M6.5 4.25 2.75 8 6.5 11.75', 'M3.25 8H9.5A3.75 3.75 0 0 1 13.25 11.75']) {
		const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
		path.setAttribute('d', d)
		svg.append(path)
	}
	return svg
}

function messageView(id: string) {
	const el = h('article', { class: 'message', id: `m-${id}` })
	const currentJoined = () => {
		const raw = state.messages[id]
		if (!raw || !state.channels[raw.channelId]?.joined) return null
		return snapshot(deep(raw))
	}

	let pressTimer: ReturnType<typeof setTimeout> | null = null
	let pressStart: { x: number; y: number } | null = null
	let longPressedAt = 0
	const clearPress = () => {
		if (pressTimer) clearTimeout(pressTimer)
		pressTimer = null
		pressStart = null
	}

	el.addEventListener('pointerdown', (e) => {
		if (e.pointerType !== 'touch' || (e.target as Element)?.closest('button, a')) return
		if (!currentJoined()) return
		pressStart = { x: e.clientX, y: e.clientY }
		pressTimer = setTimeout(() => {
			const m = currentJoined()
			const point = pressStart
			clearPress()
			if (!m || !point) return
			longPressedAt = Date.now()
			window.getSelection()?.removeAllRanges()
			openMessageMenu(m, el, point)
		}, 450)
	})
	el.addEventListener('pointermove', (e) => {
		if (!pressStart) return
		if (Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 10) clearPress()
	})
	el.addEventListener('pointerup', clearPress)
	el.addEventListener('pointercancel', clearPress)

	el.addEventListener('contextmenu', (e) => {
		const m = currentJoined()
		if (!m) return
		e.preventDefault()
		if (Date.now() - longPressedAt < 500) return
		openMessageMenu(m, el, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : undefined)
	})

	bind(
		() => {
			const raw = state.messages[id]
			const m = raw && snapshot(deep(raw))
			return [m, state.clock, state.highlight === id, !!(m && state.channels[m.channelId]?.joined)] as const
		},
		([m, clock, highlighted, joined]) => {
			if (!m) return
			el.classList.toggle('highlight', highlighted)
			if (highlighted) el.scrollIntoView({ block: 'center' })
			replace(
				el,
				m.replyTo &&
					h(
						'button',
						{ type: 'button', class: 'reply-to', onclick: () => showOriginal(m.channelId, m.replyTo!.id) },
						h('span', { class: 'nick' }, m.replyTo.author.username),
						' ',
						m.replyTo.excerpt,
					),
				h(
					'header',
					{},
					h('span', { class: 'nick' }, m.author.username),
					' ',
					h('time', { datetime: m.createdAt }, time(m.createdAt, clock)),
				),
				h('p', { class: 'text' }, m.text),
				m.reactions.length > 0 &&
					h(
						'div',
						{ class: 'reactions' },
						m.reactions.map((r) =>
							joined
								? h(
										'button',
										{
											type: 'button',
											class: 'reaction',
											'aria-pressed': String(r.mine),
											onclick: () => toggleReaction(m, r.emoji).catch((e) => toast(e.message)),
										},
										`${r.emoji} ${r.count}`,
									)
								: h('span', { class: 'reaction reaction-static' }, `${r.emoji} ${r.count}`),
						),
					),
			)
		},
	)
	return el
}

function openMessageMenu(m: Message, anchor: HTMLElement, point?: { x: number; y: number }) {
	const mine = new Set(m.reactions.filter((r) => r.mine).map((r) => r.emoji))
	const reactionButtons = emojis.map((e) =>
		h(
			'button',
			{
				type: 'button',
				class: 'menu-emoji',
				'aria-label': e,
				'aria-pressed': String(mine.has(e)),
				onclick: () => {
					d.close()
					toggleReaction(m, e).catch((x) => toast(x.message))
				},
			},
			e,
		),
	)
	const replyButton = h(
		'button',
		{
			type: 'button',
			class: 'menu-item',
			onclick: () => {
				d.close()
				setState((s) => void (s.replyTo = m.id))
				document.querySelector<HTMLTextAreaElement>(`#composer-${m.channelId}`)?.focus()
			},
		},
		replyIcon(),
		h('span', {}, copy.reply),
	)
	const d = h(
		'dialog',
		{ class: 'message-menu', tabindex: -1, 'aria-label': `${m.author.username} message actions` },
		h('div', { class: 'menu-reactions', role: 'group', 'aria-label': copy.react }, reactionButtons),
		h('div', { class: 'menu-divider', role: 'separator' }),
		replyButton,
	)
	d.addEventListener('click', (e) => {
		if (e.target === d) d.close()
	})
	d.addEventListener('contextmenu', (e) => {
		if (e.target === d) {
			e.preventDefault()
			d.close()
		}
	})
	d.addEventListener('close', () => {
		anchor.classList.remove('menu-open')
		d.remove()
	})
	anchor.classList.add('menu-open')
	document.body.append(d)
	d.showModal()
	if (point && window.innerWidth > 640) {
		d.classList.add('anchored')
		const rect = d.getBoundingClientRect()
		const pad = 8
		const left = Math.min(Math.max(pad, point.x), Math.max(pad, window.innerWidth - rect.width - pad))
		const top = Math.min(Math.max(pad, point.y), Math.max(pad, window.innerHeight - rect.height - pad))
		d.style.left = `${left}px`
		d.style.top = `${top}px`
	}
	if (point) d.focus({ preventScroll: true })
	else replyButton.focus()
}

function composerView(channelId: string) {
	const input = h('textarea', {
		id: `composer-${channelId}`,
		rows: 1,
		placeholder: copy.messagePlaceholder,
		'aria-label': copy.messagePlaceholder,
	})
	const error = h('div', { class: 'field-error', role: 'alert' })
	const replying = h('div', { class: 'replying' })
	bind(
		() => {
			const r = state.replyTo && state.messages[state.replyTo]
			return r && r.channelId === channelId ? r.author.username : null
		},
		(name) => {
			replying.replaceChildren()
			if (!name) return
			const cancel = h(
				'button',
				{ type: 'button', class: 'quiet', onclick: () => setState((s) => void (s.replyTo = null)) },
				copy.cancelReply,
			)
			replying.append(copy.replyingTo(name), ' ', cancel)
		},
	)
	const submit = async () => {
		const text = input.value
		const problem = messageProblem(text)
		if (problem) return (error.textContent = problem)
		error.textContent = ''
		const replyTo = state.replyTo && state.messages[state.replyTo]?.channelId === channelId ? state.replyTo : null
		input.value = ''
		setState((s) => void (s.replyTo = null))
		try {
			await send(channelId, text, replyTo)
		} catch (e) {
			input.value ||= text
			error.textContent = (e as Error).message
		}
	}
	input.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault()
			submit()
		}
	})
	const button = h('button', { type: 'button', class: 'primary', onclick: submit }, copy.send)
	return h('div', { class: 'composer' }, replying, h('div', { class: 'composer-row' }, input, button), error)
}

// ( Update app | What's new? | X ) when the server runs a newer version than this page.
export function updatePill() {
	const pill = h(
		'div',
		{ class: 'pill update', role: 'status' },
		h('button', { type: 'button', onclick: () => location.reload() }, copy.updateApp),
		h('button', { type: 'button', onclick: showChangelog }, copy.whatsNew),
		h(
			'button',
			{
				type: 'button',
				'aria-label': copy.close,
				onclick: () => {
					setState((s) => void (s.updateHidden = true))
					toast(copy.updateLater)
				},
			},
			'×',
		),
	)
	bind(
		() => state.serverVersion !== buildVersion && !state.updateHidden,
		(show) => (pill.hidden = !show),
	)
	return pill
}

export async function showChangelog() {
	const { commits } = await api<{ commits: { hash: string; subject: string }[] }>(
		'GET',
		`/api/changelog?since=${buildVersion}`,
	)
	const close = h('button', { type: 'button', onclick: () => d.close() }, copy.close)
	const d = dialog(
		copy.changelog,
		[
			h(
				'ul',
				{ class: 'changelog' },
				commits.map((c) => h('li', {}, c.subject)),
			),
			h('div', { class: 'dialog-actions' }, close),
		],
		close,
	)
}
