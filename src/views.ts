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

function messageView(id: string) {
	const el = h('article', { class: 'message', id: `m-${id}` })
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
			const reply = joined ? h('button', { type: 'button', class: 'quiet' }, copy.reply) : null
			reply?.addEventListener('click', () => {
				setState((s) => void (s.replyTo = id))
				document.querySelector<HTMLTextAreaElement>(`#composer-${m.channelId}`)?.focus()
			})
			const add = joined ? h('button', { type: 'button', class: 'quiet', 'aria-label': copy.react }, '+') : null
			add?.addEventListener('click', () => pickReaction(m))
			const showBar = joined || m.reactions.length > 0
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
				showBar &&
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
						add,
						reply,
					),
			)
		},
	)
	return el
}

function pickReaction(m: Message) {
	const buttons = emojis.map((e) =>
		h(
			'button',
			{
				type: 'button',
				class: 'emoji-option',
				'aria-label': e,
				onclick: () => (d.close(), toggleReaction(m, e).catch((x) => toast(x.message))),
			},
			e,
		),
	)
	const cancel = h('button', { type: 'button', onclick: () => d.close() }, copy.cancel)
	const d = dialog(
		copy.react,
		[h('div', { class: 'emoji-grid' }, buttons), h('div', { class: 'dialog-actions' }, cancel)],
		undefined,
		'dialog-compact',
	)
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
