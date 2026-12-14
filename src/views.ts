// The web client's screens: login, the channel list, a channel's timeline and composer, and the update pill.
// Settings live in routes/Settings.tsx.
import {
	type Attachment,
	isImage,
	isVideo,
	type Message,
	nameOf,
	type Preview,
	summaryOf,
	systemText,
} from '../shared/chat'
import {
	channelNameProblem,
	customEmojiNameOf,
	messageProblem,
	passwordProblem,
	statusTextProblem,
	usernameProblem,
} from '../shared/rules'
import Activity from './routes/Activity'
import { api } from './api'
import { upload } from './attach'
import { avatar, paintAvatar } from './avatar'
import { copy } from './copy'
import { deep, getOwner, onCleanup, snapshot } from 'solid-js'
import { render } from '@solidjs/web'
import {
	append,
	bind,
	dialog,
	h,
	list,
	onHeaderTopTap,
	pastedFiles,
	replace,
	scope,
	toast,
	topJump,
	topTargetFor,
	trackKeyboard,
	typeToFocus,
} from './dom'
import { field, form } from './form'
import { messageNodes, mentionSuggest } from './mentions'
import { rememberEmoji } from './emoji'
import { pickEmoji } from './emoji-picker'
import { bindReactionPreview } from './emoji-preview'
import { emojiSuggest } from './emoji-suggest'
import { tooltip } from './tooltip'
import {
	buildVersion,
	channelOf,
	clearLocalDivider,
	clearStatus,
	closeThread,
	addMember,
	createChannel,
	deleteMessage,
	discardSend,
	editMessage,
	firstUnreadId,
	getPins,
	join,
	leave,
	loadLatest,
	loadNewer,
	loadOlder,
	markChannelRead,
	markThreadRead,
	navigate,
	openInChannel,
	openThreadRoute,
	pendingIds,
	pinMessage,
	sendAgain,
	setStatus,
	shownStatus,
	renameChannel,
	send,
	setState,
	showMessage,
	state,
	readOnly,
	threadOf,
	toggleReaction,
	unpinMessage,
} from './state'
import Settings from './routes/Settings'
import { applyChatStyle } from './lib/chatStyle'
import ChatStyle from './routes/ChatStyle'
import { bindProfileTrigger, setStatusOpener } from './lib/profile'
import Profile from './routes/Profile'
import {
	broadcastBannerView,
	chevronLeftIcon,
	hoverBarView,
	jumpLatestButton,
	atReadEnd,
	readInteractions,
	readPause,
	timelineReader,
	threadPaneView,
	threadStripView,
} from './threads'
import { openViewer } from './viewer'
import SearchButton from './components/SearchButton'
import { searching } from './lib/search'
import Search from './routes/Search'

const BUILD_DEV = import.meta.env.DEV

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

function buildAuthForm(initialSignup: boolean, onToggle: (signup: boolean) => void, cancel?: HTMLButtonElement) {
	let signup = initialSignup
	const username = field(
		copy.username,
		{ name: 'username', autocomplete: 'username', autocapitalize: 'none' },
		(v) => (signup ? usernameProblem(v) : v ? '' : 'Enter your username.'),
		async (v) =>
			signup && !(await api<{ available: boolean }>('GET', `/api/usernames/${encodeURIComponent(v)}`)).available
				? copy.usernameTaken
				: '',
	)
	const password = field(
		copy.password,
		{ name: 'password', type: 'password', autocomplete: signup ? 'new-password' : 'current-password' },
		(v) => (signup ? passwordProblem(v) : v ? '' : 'Enter your password.'),
	)
	const submit = h('button', { type: 'submit', class: 'primary' }, signup ? copy.signUp : copy.logIn)
	const toggle = h('button', { type: 'button', class: 'link' }, signup ? copy.haveAccount : copy.needAccount)
	toggle.hidden = !state.signup
	toggle.addEventListener('click', () => {
		signup = !signup
		submit.textContent = signup ? copy.signUp : copy.logIn
		toggle.textContent = signup ? copy.haveAccount : copy.needAccount
		password.input.autocomplete = signup ? 'new-password' : 'current-password'
		username.show('')
		password.show('')
		onToggle(signup)
	})
	const f = form(
		[username, password],
		submit,
		async () => {
			await api('POST', signup ? '/api/users' : '/api/sessions', {
				username: username.value(),
				password: password.value(),
				label: deviceLabel(),
				cookie: true,
			})
			location.reload()
		},
		...(cancel ? [cancel] : []),
	)
	return { form: f, toggle, username }
}

function brandMark() {
	return h('img', { class: 'brand-icon', src: '/icon-32.png', alt: '', width: 24, height: 24 })
}

function openAuthModal(initialSignup: boolean, reason: string) {
	const cancel = h('button', { type: 'button' }, copy.cancel)
	const note = h('p', { class: 'dialog-reason' }, reason)
	const {
		form: f,
		toggle,
		username,
	} = buildAuthForm(
		initialSignup,
		(signup) => {
			const heading = d.querySelector('h2')
			if (heading) heading.textContent = signup ? copy.signUp : copy.logIn
		},
		cancel,
	)
	const d = dialog(
		initialSignup ? copy.signUp : copy.logIn,
		[note, f, h('div', { class: 'auth-toggle-row' }, toggle)],
		username.input,
		'auth-dialog',
	)
	cancel.addEventListener('click', () => d.close())
	d.addEventListener('click', (e) => {
		if (e.target === d) d.close()
	})
}

export function authView() {
	const title = h('h1', {}, copy.logIn)
	const { form: f, toggle } = buildAuthForm(false, (signup) => {
		title.textContent = signup ? copy.signUp : copy.logIn
	})
	return h(
		'main',
		{ class: 'auth' },
		h(
			'div',
			{ class: 'auth-card' },
			h(
				'div',
				{ class: 'auth-brand' },
				brandMark(),
				h('span', { class: 'brand' }, copy.appName),
				BUILD_DEV && h('span', { class: 'dev-pill' }, copy.dev),
			),
			title,
			h('p', { class: 'meta' }, copy.privateWorkspaceHelp),
			f,
			toggle,
			h(
				'div',
				{ class: 'auth-links' },
				h('a', { href: '/privacy' }, copy.privacy),
				' · ',
				h('a', { href: '/llms.txt' }, copy.useApi),
			),
		),
	)
}

export function appView() {
	bind(() => ({ ...state.chatStyle }), applyChatStyle)
	const guest = !state.me
	const channelId = () => channelOf(state.path)
	const sidebar = h('nav', { class: 'sidebar', 'aria-label': copy.channels })
	sidebar.onpointerdown = (e) => {
		if (e.isPrimary && e.pointerType === 'touch')
			(e.target as Element).closest('.channel-list a, .settings-link')?.classList.add('pressed')
	}
	sidebar.onpointerup = sidebar.onpointercancel = () => sidebar.querySelector('.pressed')?.classList.remove('pressed')
	const plusIcon = () => {
		const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
		svg.setAttribute('viewBox', '0 0 16 16')
		svg.setAttribute('width', '14')
		svg.setAttribute('height', '14')
		svg.setAttribute('fill', 'none')
		svg.setAttribute('stroke', 'currentColor')
		svg.setAttribute('stroke-width', '1.8')
		svg.setAttribute('stroke-linecap', 'round')
		svg.setAttribute('aria-hidden', 'true')
		const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
		p.setAttribute('d', 'M8 3.25v9.5M3.25 8h9.5')
		svg.append(p)
		return svg
	}
	const newChannel = h(
		'button',
		{
			type: 'button',
			class: 'quiet new-channel-btn',
			title: copy.newChannel,
			'aria-label': copy.newChannel,
		},
		plusIcon(),
	)
	newChannel.addEventListener('click', () =>
		guest ? openAuthModal(true, copy.guestNewChannelReason) : openNewChannel(),
	)
	const channelLink = (id: string) => {
		const a = h('a', { href: `/c/${id}` })
		bind(
			() => {
				const ch = state.channels[id]
				return [
					ch?.name ?? '',
					!!ch?.private,
					ch?.joined ? ch.unreadCount : 0,
					ch?.joined ? ch.threadUnreadCount : 0,
					channelId() === id,
				] as const
			},
			([name, isPrivate, unread, threadUnread, current]) => {
				const prefix = h('span', { class: 'ch-prefix' }, isPrivate ? lockIcon() : '#')
				const parts: Node[] = [prefix, h('span', { class: 'ch-name' }, name)]
				if (unread > 0) {
					parts.push(h('span', { class: 'unread-badge', title: copy.unreadMessages(unread) }, String(unread)))
				} else if (threadUnread > 0) {
					parts.push(
						h(
							'span',
							{ class: 'unread-badge thread-unread-badge', title: copy.unreadReplies(threadUnread) },
							String(threadUnread),
						),
					)
				}
				a.replaceChildren(...parts)
				a.classList.toggle('has-unread', unread > 0)
				if (current) a.setAttribute('aria-current', 'page')
				else a.removeAttribute('aria-current')
			},
		)
		return h('li', {}, a)
	}
	const sidebarHead = h(
		'div',
		{ class: 'sidebar-head' },
		brandMark(),
		h('span', { class: 'brand' }, copy.appName),
		BUILD_DEV && h('span', { class: 'dev-pill' }, copy.dev),
		SearchButton() as HTMLElement,
	)
	if (guest) {
		const pubList = h('ul', { class: 'channel-list' })
		list(
			pubList,
			() =>
				Object.values(state.channels)
					.sort((a, b) => a.name.localeCompare(b.name))
					.map((c) => c.id),
			channelLink,
		)
		const blurb = h(
			'div',
			{ class: 'guest-blurb' },
			h('p', {}, copy.guestBlurb),
			h(
				'div',
				{ class: 'guest-links' },
				h('a', { href: '/about' }, copy.about),
				h('a', { href: '/privacy' }, copy.privacy),
				h('a', { href: '/llms.txt' }, copy.useApi),
			),
		)
		const signUpBtn = h(
			'button',
			{ type: 'button', class: 'primary', onclick: () => openAuthModal(true, copy.guestSignUpReason) },
			copy.signUp,
		)
		const logInBtn = h(
			'button',
			{ type: 'button', class: 'quiet', onclick: () => openAuthModal(false, copy.guestLogInReason) },
			copy.logIn,
		)
		const sidebarBody = h(
			'div',
			{ class: 'sidebar-body' },
			blurb,
			h(
				'div',
				{ class: 'sidebar-section' },
				h('div', { class: 'sidebar-section-head' }, h('h2', {}, copy.publicChannels), newChannel),
				pubList,
			),
		)
		onHeaderTopTap(sidebarHead, topJump(sidebarBody))
		sidebar.append(sidebarHead, sidebarBody, h('div', { class: 'sidebar-foot guest-foot' }, signUpBtn, logInBtn))
	} else {
		const ul = h('ul', { class: 'channel-list' })
		list(
			ul,
			() =>
				Object.values(state.channels)
					.filter((c) => c.joined)
					.sort((a, b) => a.name.localeCompare(b.name))
					.map((c) => c.id),
			channelLink,
		)
		const browse = h('ul', { class: 'channel-list other' })
		list(
			browse,
			() =>
				Object.values(state.channels)
					.filter((c) => !c.joined)
					.sort((a, b) => a.name.localeCompare(b.name))
					.map((c) => c.id),
			channelLink,
		)
		const otherSection = h('div', { class: 'sidebar-section' }, h('h2', {}, copy.otherChannels), browse)
		bind(
			() => Object.values(state.channels).some((c) => !c.joined),
			(hasOther) => (otherSection.hidden = !hasOther),
		)
		const meAv = avatar('me-av')
		const meName = h('span', { class: 'me' })
		const me = h('button', { type: 'button', class: 'me-btn quiet', onclick: openStatus }, meAv, meName)
		bind(
			() =>
				[
					state.me?.username ?? '',
					state.me?.displayName ?? null,
					state.me?.photo ?? null,
					shownStatus(state.me?.status),
				] as const,
			([n, , , st]) => {
				if (state.me) paintAvatar(meAv, state.me)
				meName.textContent = st ? `${n} ${st.emoji ?? '💬'}` : n
				me.setAttribute('aria-label', `${n}, ${st ? copy.statusLabel(st.text) : copy.setStatus}`)
			},
		)
		const count = h('span', { class: 'unread-badge' })
		const activity = h('a', { href: '/activity', class: 'settings-link' }, copy.activity, count)
		bind(
			() => state.badge,
			(n) => {
				count.hidden = !n
				count.textContent = String(n)
			},
		)
		bind(
			() => state.path === '/activity',
			(current) => (current ? activity.setAttribute('aria-current', 'page') : activity.removeAttribute('aria-current')),
		)
		const settingsLink = h('a', { href: '/settings', class: 'settings-link' }, copy.settings)
		bind(
			() => state.path.startsWith('/settings'),
			(current) => {
				if (current) settingsLink.setAttribute('aria-current', 'page')
				else settingsLink.removeAttribute('aria-current')
			},
		)
		const sidebarBody = h(
			'div',
			{ class: 'sidebar-body' },
			activity,
			h(
				'div',
				{ class: 'sidebar-section' },
				h('div', { class: 'sidebar-section-head' }, h('h2', {}, copy.channels), newChannel),
				ul,
			),
			otherSection,
		)
		onHeaderTopTap(sidebarHead, topJump(sidebarBody))
		sidebar.append(sidebarHead, sidebarBody, h('div', { class: 'sidebar-foot' }, me, settingsLink))
	}

	const content = h('div', { class: 'content' })
	const timelines = new Map<
		string,
		{ el: HTMLElement; stick: () => void; leaveView: () => void; enterView: () => void }
	>()
	let shown: string | null = null
	// Old and new screens live side by side until the port ends; a component screen mounts in its own root.
	let disposeTsx = () => {}
	const mountTsx = (el: HTMLElement, C: () => any) => void (disposeTsx = render(C, el))
	const settings = !guest
	const activity = !guest
	const owner = getOwner()
	const threadPane = threadPaneView({
		renderMessage: (mid, opts) => messageView(mid, opts),
		renderComposer: composerView,
		channelTitle,
		onGuestLogIn: () => openAuthModal(false, copy.guestLogInReason),
		onGuestJoin: (name) => openAuthModal(true, copy.guestReplyReason(name)),
		onJoin: (cid) => join(cid).catch((e) => toast(e.message)),
	})
	bind(
		() =>
			activity && state.path === '/activity'
				? 'activity'
				: searching()
					? 'search'
					: state.path.startsWith('/settings')
						? state.path
						: (channelId() ?? 'empty'),
		(mode) => {
			// Opening or closing a thread keeps the channel mounted; remounting resets its scroll.
			if (mode === shown) return
			if (shown) timelines.get(shown)?.leaveView()
			shown = null
			disposeTsx()
			disposeTsx = () => {}
			content.replaceChildren()
			if (mode === 'activity') return mountTsx(content, Activity)
			if (mode === 'search') return mountTsx(content, Search)
			if (mode === '/settings/chat-style' && settings) return mountTsx(content, ChatStyle)
			if (mode.startsWith('/settings')) {
				if (settings) return mountTsx(content, Settings)
				queueMicrotask(() => openAuthModal(false, copy.guestSettingsReason))
				return content.append(h('p', { class: 'empty' }, copy.guestSettingsReason))
			}
			if (mode === 'empty') {
				if (!guest) return content.append(h('p', { class: 'empty' }, copy.pickChannel))
				const hasChannels = Object.keys(state.channels).length > 0
				return content.append(
					h(
						'div',
						{ class: 'empty guest-empty' },
						h('p', {}, hasChannels ? copy.pickChannel : copy.guestEmpty),
						h(
							'div',
							{ class: 'join-actions' },
							h('button', { type: 'button', onclick: () => openAuthModal(false, copy.guestLogInReason) }, copy.logIn),
							h(
								'button',
								{ type: 'button', class: 'primary', onclick: () => openAuthModal(true, copy.guestSignUpReason) },
								copy.signUp,
							),
						),
					),
				)
			}
			if (!timelines.has(mode)) scope(() => timelines.set(mode, channelView(mode)), owner)
			const view = timelines.get(mode)!
			content.append(view.el, threadPane.resizer, threadPane.pane)
			shown = mode
			view.enterView()
		},
	)
	bind(
		() => {
			const id = channelId()
			return [id, !!(id && state.channels[id]?.joined), threadOf(state.path)] as const
		},
		([id, joined, tid]) => {
			if (!id || !joined || tid || matchMedia('(pointer: coarse)').matches) return
			queueMicrotask(() => {
				if (document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea')) return
				content.querySelector<HTMLTextAreaElement>(`#composer-${id}`)?.focus({ preventScroll: true })
			})
		},
	)
	typeToFocus(
		() => {
			if (searching()) return content.querySelector<HTMLInputElement>('.Search input')
			const id = channelId()
			if (!id || !state.channels[id]?.joined || readOnly(id)) return null
			if (state.editing) return content.querySelector<HTMLTextAreaElement>('.edit-input')
			const tid = threadOf(state.path)
			if (tid) return content.querySelector<HTMLTextAreaElement>(`#thread-composer-${tid}`)
			return content.querySelector<HTMLTextAreaElement>(`#composer-${id}`)
		},
		() => {
			const id = channelId()
			if (!id || !state.channels[id]?.joined || readOnly(id) || state.editing) return false
			const tid = threadOf(state.path)
			const inThreadComposer = !!document.activeElement?.closest('.thread-pane')
			const ids =
				tid && (inThreadComposer || !document.activeElement?.closest('.channel'))
					? (state.threads[tid]?.ids ?? [])
					: (state.timelines[id]?.ids ?? [])
			for (let i = ids.length - 1; i >= 0; i--) {
				const m = state.messages[ids[i]]
				if (m && !m.deletedAt && !m.kind && m.author.id === state.me?.id) {
					setState((s) => void (s.editing = m.id))
					return true
				}
			}
			return false
		},
	)
	const activeTopTarget = () => {
		for (const sel of [
			'.Profile:not([hidden]) > .body',
			'.thread-pane:not([hidden]) .thread-timeline',
			'.channel .timeline',
			'.Search > .scroll',
			'.Activity > .scroll',
			'.Settings > .body',
			'.ChatStyle .controls',
			'.sidebar .sidebar-body',
		]) {
			const el = document.querySelector<HTMLElement>(sel)
			if (el && el.clientHeight > 0 && el.offsetParent !== null) {
				const target = topTargetFor(el)
				if (target) return target
			}
		}
		return undefined
	}
	trackKeyboard({
		onGrow: () => {
			if (document.activeElement?.closest('.thread-pane .composer')) {
				threadPane.stick()
				return true
			}
			const id = channelId()
			if (!id || !document.activeElement?.closest('.composer')) return false
			timelines.get(id)?.stick()
			return true
		},
		onTopTap: (blurKb) => activeTopTarget()?.go(blurKb),
		isTopJumping: () => !!activeTopTarget()?.active(),
	})
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key !== 'Escape' || e.defaultPrevented) return
		if (document.querySelector('dialog[open]') || state.editing || state.profile) return
		if (threadOf(state.path)) {
			e.preventDefault()
			closeThread()
		}
	}
	document.addEventListener('keydown', onKeyDown)
	onCleanup(() => document.removeEventListener('keydown', onKeyDown))
	const offline = h('div', { class: 'offline', role: 'status' }, copy.reconnecting)
	bind(
		() => state.connected,
		(c) => (offline.hidden = c),
	)
	return h(
		'div',
		{ class: 'app' },
		sidebar,
		h('main', {}, offline, updatePill(), content),
		Profile({ onSetStatus: openStatus }) as HTMLElement,
	)
}

// Links inside the app change the view without a page load.
document.addEventListener('click', (e) => {
	const a = (e.target as Element).closest?.('a')
	if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.origin !== location.origin)
		return
	if (!/^\/(c\/|settings(?:\/chat-style)?$|activity$|$)/.test(a.pathname)) return
	e.preventDefault()
	if (a.matches('.channel .back') && history.state?.fromActivity) return history.back()
	navigate(a.pathname)
})

// "#name", or a lock and the name for a private channel.
const channelTitle = (name: string, isPrivate: boolean) => (isPrivate ? [lockIcon(), name] : [`#${name}`])

function openNewChannel() {
	const name = field(copy.channelName, { name: 'name', autocapitalize: 'none' }, channelNameProblem)
	const isPrivate = h('input', { type: 'checkbox' })
	const cancel = h('button', { type: 'button' }, copy.cancel)
	const f = form(
		[name],
		h('button', { type: 'submit', class: 'primary' }, copy.create),
		async () => {
			await createChannel(name.value(), isPrivate.checked)
			d.close()
		},
		cancel,
	)
	f.insertBefore(
		h('label', { class: 'checkbox' }, isPrivate, h('span', {}, copy.privateChannel)),
		f.querySelector('.form-error'),
	)
	const d = dialog(copy.newChannel, [f], name.input)
	cancel.addEventListener('click', () => d.close())
}

function openAddMember(id: string) {
	const username = field(
		copy.username,
		{ name: 'username', autocapitalize: 'none', autocomplete: 'off', spellcheck: false },
		usernameProblem,
	)
	const cancel = h('button', { type: 'button' }, copy.cancel)
	const d = dialog(
		copy.addPeople,
		[
			form(
				[username],
				h('button', { type: 'submit', class: 'primary' }, copy.add),
				async () => {
					await addMember(id, username.value())
					d.close()
				},
				cancel,
			),
		],
		username.input,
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

// Hours and minutes only (3:01 or 15:01) for the narrow gutter beside grouped messages; the group header
// above already shows the date and AM/PM.
const clockTime = (iso: string, clock: string) => {
	const parts = new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		hour12: clock === 'auto' ? undefined : clock === '12',
	}).formatToParts(new Date(iso))
	const from = parts.findIndex((p) => p.type === 'hour')
	const to = parts.findLastIndex((p) => p.type === 'minute')
	return parts
		.slice(from, to + 1)
		.map((p) => p.value)
		.join('')
}

const fullTime = (iso: string, clock: string) => {
	const d = new Date(iso)
	const today = d.toDateString() === new Date().toDateString()
	const clockPart = new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		second: '2-digit',
		hour12: clock === 'auto' ? undefined : clock === '12',
	}).format(d)
	if (today) return `Today at ${clockPart}`
	const datePart = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(d)
	return `${datePart} at ${clockPart}`
}

const emojis = ['👍', '❤️', '😂', '🎉', '😮', '😢']

// When a "Clear after" choice ends, as an ISO time; null for never.
function clearAt(choice: string) {
	const d = new Date()
	if (choice === 'never') return null
	if (choice === 'm30') d.setMinutes(d.getMinutes() + 30)
	else if (choice === 'h1') d.setHours(d.getHours() + 1)
	else if (choice === 'h4') d.setHours(d.getHours() + 4)
	else {
		d.setDate(d.getDate() + (choice === 'today' ? 1 : 7 - ((d.getDay() + 6) % 7)))
		d.setHours(0, 0, 0, 0)
	}
	return d.toISOString()
}

setStatusOpener(openStatus)
function openStatus() {
	const current = shownStatus(state.me?.status)
	let emoji = current?.emoji ?? ''
	const emojiButton: HTMLButtonElement = h(
		'button',
		{
			type: 'button',
			class: 'emoji-choose',
			'aria-label': copy.chooseEmoji,
			title: copy.chooseEmoji,
			onclick: () =>
				pickEmoji(
					emojiButton,
					(e) => (emojiButton.textContent = emoji = e),
					emoji ? () => ((emoji = ''), (emojiButton.textContent = '💬')) : undefined,
				),
		},
		emoji || '💬',
	)
	const text = field(
		copy.status,
		{ name: 'text', value: current?.text ?? '', placeholder: copy.statusPlaceholder, autocomplete: 'off' },
		statusTextProblem,
	)
	const until = h(
		'select',
		{ id: 'status-until' },
		current?.expiresAt && h('option', { value: 'keep' }, copy.keepUntil(time(current.expiresAt, state.clock))),
		Object.entries(copy.clearAfterOptions).map(([k, label]) => h('option', { value: k }, label)),
	)
	const cancel = h('button', { type: 'button', onclick: () => d.close() }, copy.cancel)
	const clear =
		current &&
		h(
			'button',
			{
				type: 'button',
				onclick: () =>
					clearStatus().then(
						() => d.close(),
						(e) => toast(e.message),
					),
			},
			copy.clearStatus,
		)
	text.el.insertBefore(h('div', { class: 'status-row' }, emojiButton, text.input), text.el.lastChild)
	const f = form(
		[text],
		h('button', { type: 'submit', class: 'primary' }, copy.save),
		async () => {
			await setStatus(text.value(), emoji, until.value === 'keep' ? current!.expiresAt : clearAt(until.value))
			d.close()
		},
		...(clear ? [clear] : []),
		cancel,
	)
	f.insertBefore(
		h('div', { class: 'field' }, h('label', { for: 'status-until' }, copy.clearAfter), until),
		f.querySelector('.form-error'),
	)
	const d = dialog(copy.setStatus, [f], text.input)
}

function openRenameChannel(id: string) {
	const name = field(copy.channelName, { name: 'name', value: state.channels[id]?.name ?? '' }, (v) =>
		channelNameProblem(v),
	)
	const cancel = h('button', { type: 'button' }, copy.cancel)
	const d = dialog(
		copy.renameChannelTitle,
		[
			form(
				[name],
				h('button', { type: 'submit', class: 'primary' }, copy.save),
				async () => {
					await renameChannel(id, name.value())
					d.close()
				},
				cancel,
			),
		],
		name.input,
	)
	cancel.addEventListener('click', () => d.close())
}

function openPins(channelId: string) {
	const close = h('button', { type: 'button', onclick: () => d.close() }, copy.close)
	const body = h('div', { class: 'pins-body' }, h('p', { class: 'empty' }, copy.loadingPins))
	const d = dialog(copy.pinnedMessages, [body, h('div', { class: 'dialog-actions' }, close)], close, 'dialog-pins')
	d.addEventListener('click', (e) => {
		if (e.target === d) d.close()
	})
	const canUnpin = () => !!(state.me && state.channels[channelId]?.joined)
	let items: Message[] = []
	const render = () => {
		if (!items.length) return body.replaceChildren(h('p', { class: 'empty' }, copy.noPins))
		body.replaceChildren(
			h(
				'ul',
				{ class: 'pins-list' },
				items.map((m) => {
					const jump = h(
						'button',
						{
							type: 'button',
							class: 'pin-jump',
							onclick: () => {
								d.close()
								if (m.threadId) {
									openThreadRoute(channelId, m.threadId).then(() => showMessage(channelId, m.id, m.threadId))
								} else {
									showMessage(channelId, m.id)
								}
							},
						},
						h(
							'div',
							{ class: 'pin-meta' },
							h('span', { class: 'nick' }, nameOf(m.author)),
							h('time', { datetime: m.createdAt }, time(m.createdAt, state.clock)),
							m.pinned && h('span', {}, `· ${copy.pinnedBy(nameOf(m.pinned.by))}`),
						),
						h('p', { class: 'pin-excerpt' }, summaryOf(m)),
					)
					const unpin = canUnpin()
						? h(
								'button',
								{
									type: 'button',
									class: 'quiet pin-unpin',
									onclick: async (e: MouseEvent) => {
										const btn = e.currentTarget as HTMLButtonElement
										btn.disabled = true
										try {
											await unpinMessage(m.id)
											items = items.filter((x) => x.id !== m.id)
											render()
										} catch (err) {
											toast((err as Error).message)
											btn.disabled = false
										}
									},
								},
								copy.unpin,
							)
						: null
					return h('li', { class: 'pin-item' }, jump, unpin)
				}),
			),
		)
	}
	// Only the latest request may show its answer.
	let request = 0
	const load = (n = ++request) =>
		getPins(channelId).then(
			(list) => {
				if (n !== request) return
				items = list
				if (d.open) render()
			},
			(e) => {
				if (n !== request) return
				toast((e as Error).message)
				d.close()
			},
		)
	void load()
	// A rename rewrites mentions on the server, so reload.
	d.addEventListener(
		'close',
		scope(() =>
			bind(
				() => state.renames,
				(r) => r && load(),
			),
		),
	)
}

function channelView(id: string) {
	const title = h('h1', {})
	const pinsCount = h('span', {})
	const pinsButton = h(
		'button',
		{ type: 'button', class: 'quiet pins-button', hidden: true, onclick: () => openPins(id) },
		pinIcon(),
		pinsCount,
	)
	bind(
		() => state.channels[id]?.pinCount ?? 0,
		(count) => {
			pinsButton.hidden = count === 0
			pinsCount.textContent = String(count)
			const label = copy.pinnedCount(count)
			pinsButton.setAttribute('aria-label', label)
			pinsButton.title = label
		},
	)
	const renameButton = h('button', { type: 'button', class: 'quiet' }, copy.renameChannel)
	renameButton.addEventListener('click', () => openRenameChannel(id))
	const leaveButton = h('button', { type: 'button', class: 'quiet' }, copy.leave)
	leaveButton.addEventListener('click', () => leave(id).catch((e) => toast(e.message)))
	const addButton = h('button', { type: 'button', class: 'quiet', onclick: () => openAddMember(id) }, copy.addPeople)
	const headerActions = h(
		'div',
		{ class: 'header-actions' },
		renameButton,
		addButton,
		leaveButton,
		SearchButton() as HTMLElement,
	)
	bind(
		() => [state.channels[id]?.name ?? '', !!state.channels[id]?.private] as const,
		([name, isPrivate]) => {
			title.replaceChildren(...channelTitle(name, isPrivate))
			addButton.hidden = !isPrivate || !!state.channels[id]?.mirror
		},
	)

	const scroller = h('div', { class: 'timeline' })
	const body = h('div', { class: 'timeline-body' })
	const start = h('div', { class: 'timeline-start' })
	const items = h('div', { role: 'log', 'aria-live': 'polite' })
	const jumpLatest = jumpLatestButton()
	const jumpCount = h('span', { class: 'jump-count' })
	jumpLatest.append(jumpCount)
	// The badge counts the unread messages still below the screen; reading as you go counts it down.
	bind(
		() => (state.me && state.channels[id]?.joined ? (state.channels[id]?.unreadCount ?? 0) : 0),
		(n) => (jumpCount.textContent = n > 0 ? String(n) : ''),
	)
	const updateJumpButton = () =>
		(jumpLatest.hidden =
			!state.timelines[id]?.after && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140)
	jumpLatest.addEventListener('click', async () => {
		top.cancel()
		if (state.timelines[id]?.after) await loadLatest(id).catch((e) => toast(e.message))
		atBottom = seeking = true
		forward()
		scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
	})
	bind(() => !!state.timelines[id]?.after, updateJumpButton)
	body.append(start, items)
	scroller.append(body)
	const timeline = h('div', { class: 'scroll-wrap' }, scroller, jumpLatest)
	let lineTarget: string | null = null
	let lineDock: HTMLElement | null = null
	let entering = false
	let glideUntil = 0
	let pendingOpen = false
	list(
		items,
		() => {
			const t = state.timelines[id]
			const ids = t?.ids ?? []
			const ch = state.channels[id]
			const after = state.channelDividers[id]
			// The line shows only when the read position is inside the loaded messages.
			const active = !!state.me && !!ch?.joined && after != null && !!ids.length
			lineTarget = active && (t!.before === null || ids[0] <= after!) ? firstUnreadId(ids, after) : null
			const keys = [...ids, ...pendingIds(id, null)]
			if (lineTarget) keys.splice(keys.indexOf(lineTarget), 0, 'line:' + lineTarget, 'pill:' + lineTarget)
			return keys
		},
		(key) => {
			if (key.startsWith('line:')) return unreadLine()
			if (key.startsWith('pill:')) return lineDock!
			const el = messageView(key)
			const m = state.messages[key]
			// A message from someone else that arrives live rises in.
			if (
				scroller.isConnected &&
				!pendingOpen &&
				m &&
				m.author.id !== state.me?.id &&
				Date.now() - Date.parse(m.createdAt) < 10_000
			) {
				el.classList.add('enter')
				// Moving or reattaching a node restarts its CSS animations, so the class goes once they end.
				el.addEventListener(
					'animationend',
					(e) => e.target === el && e.animationName === 'glow' && el.classList.remove('enter'),
				)
				entering = true
			}
			return el
		},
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

	// Stay at the bottom while the reader is there; otherwise keep the message they look at in place,
	// even when messages above it are edited, deleted, or gain reactions.
	let atBottom = true
	// Set by the jump button until its smooth scroll reaches the bottom or the reader takes over.
	let seeking = false
	let anchor: { el: Element; next: Element | null; top: number; bottom?: boolean } | null = null
	const distance = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
	// A hidden timeline (detached, or covered by the thread on phones) has no layout: every distance reads 0, as if
	// the reader were at the bottom, so it neither reads, nor records, nor moves the reader's place.
	const laidOut = () => scroller.clientHeight > 0
	const places = () => new Map([...items.children].map((el) => [el.id, el.getBoundingClientRect().bottom]))
	let beforeSlide: Map<string, number> | undefined
	// Slides each visible message from where it was to its new place, so adding or removing the line never jumps.
	const slide = (was: Map<string, number>) => {
		if (stillMotion()) return
		const view = scroller.getBoundingClientRect()
		for (const el of items.children) {
			if (!el.id) continue
			const r = el.getBoundingClientRect()
			const dy = (was.get(el.id) ?? r.bottom) - r.bottom
			if (dy && r.bottom > view.top && r.top < view.bottom)
				el.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 200, easing: EASE_OUT })
		}
	}
	const anchorEdge = (el: HTMLElement, bottom = false) => el.offsetTop + (bottom ? el.offsetHeight : 0)
	const keepAt = (el: Element, bottom = false) => {
		atBottom = false
		anchor = {
			el,
			next: el.nextElementSibling,
			top: anchorEdge(el as HTMLElement, bottom) - scroller.scrollTop,
			bottom,
		}
	}

	// The line and its pill; the pill lives in a zero-height sticky dock right after the line, so the browser
	// moves it with no script.
	function unreadLine() {
		const go = h('button', { type: 'button', class: 'unread-go' }, copy.newMessages)
		const read = h('button', { type: 'button', class: 'unread-read' }, copy.markRead)
		const pill = h('span', { class: 'unread-pill' }, go, read)
		const line = h('div', { class: 'unread-line', role: 'separator' })
		const dock = (lineDock = h('div', { class: 'unread-dock' }, pill))
		go.addEventListener('click', () => {
			top.cancel()
			scroller.scrollTo({ top: lineTop(line) - 64, behavior: 'smooth' })
		})
		line.addEventListener('transitionend', (e) => {
			if (e.propertyName === 'opacity' && line.classList.contains('fading')) clearLocalDivider(id, null)
		})
		read.addEventListener('click', () => markChannelRead(id).catch((e) => toast(e.message)))
		if (drawLineFor === id && scroller.isConnected) {
			drawLineFor = null
			const old = items.querySelector(':scope > .unread-line')
			const target = document.getElementById('m-' + lineTarget)
			const upper =
				old && target && old.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING ? old : target
			// A fresh mark keeps the marked message still; a move keeps the text above both lines still.
			const keep = old ? (upper?.previousElementSibling ?? target) : target
			if (keep && (!atBottom || state.timelines[id]?.after)) keepAt(keep, !old)
			beforeSlide = places()
			line.classList.add('drawn')
			line.addEventListener('animationend', () => line.classList.remove('drawn'), { once: true })
		}
		onCleanup(() => {
			if (!laidOut() || channelOf(state.path) !== id) return
			const view = scroller.getBoundingClientRect()
			const lr = line.getBoundingClientRect()
			const pr = pill.getBoundingClientRect()
			if (!lineTarget) {
				const next = dock.nextElementSibling
				if (!atBottom && next && lr.top >= view.top && lr.bottom <= view.bottom) keepAt(next, true)
				beforeSlide = places()
			}
			if (line.classList.contains('fading')) return
			const ghostLine = line.cloneNode() as HTMLElement
			const ghostDock = dock.cloneNode(true) as HTMLElement
			ghostLine.className = 'unread-line leaving'
			ghostDock.className = 'unread-dock leaving'
			ghostLine.style.cssText += `;top:${lr.top - view.top}px;left:${lr.left - view.left}px;width:${lr.width}px`
			ghostDock.style.cssText = `top:${(pr.top + pr.bottom) / 2 - view.top}px;left:${pr.left - view.left}px;width:${pr.width}px`
			const exit = h('div', { class: 'unread-exit' }, ghostLine, ghostDock)
			exit.inert = true
			timeline.append(exit)
			ghostDock.addEventListener('animationend', () => exit.remove(), { once: true })
		})
		return line
	}
	const lineTop = (line: Element) =>
		line.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
	// The pill rides the line while it is on screen and sticks to the top or bottom edge once the line scrolls away.
	const syncLine = () => {
		const line = items.querySelector<HTMLElement>(':scope > .unread-line')
		const pill = line?.nextElementSibling?.firstElementChild as HTMLElement | undefined
		if (!line || !pill) return
		const y = line.getBoundingClientRect().top + 13 - scroller.getBoundingClientRect().top
		const away = y < 21 || y > scroller.clientHeight - 38
		line.style.setProperty('--gap', pill.offsetWidth / 2 + 'px')
		pill.classList.toggle('stuck', away)
		line.classList.toggle('away', away)
	}

	const read = timelineReader(scroller, id, false)
	readInteractions(items, read)
	let movingForward = false
	let touchY: number | undefined
	let settle: number
	const fullyRead = () => {
		const ch = state.channels[id]
		return !!ch && !ch.unreadCount && !ch.markedUnread
	}
	function stopReading() {
		movingForward = seeking = false
	}
	function progress() {
		if (pendingOpen || !laidOut() || channelOf(state.path) !== id) return
		if (movingForward) read(undefined, true)
		settleLine()
	}
	function settleLine() {
		clearTimeout(settle)
		if (touchY !== undefined || (!movingForward && !lineTarget)) return
		settle = window.setTimeout(() => {
			movingForward = false
			const line = items.querySelector<HTMLElement>(':scope > .unread-line')
			if (!line || !fullyRead() || !laidOut() || !atReadEnd(scroller) || state.timelines[id]?.after) return
			line.classList.add('fading')
		}, 150)
	}
	bind(fullyRead, settleLine)
	function forward() {
		movingForward = true
		progress()
	}
	scroller.addEventListener(
		'wheel',
		(e) => {
			if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
			if (e.deltaY > 0) forward()
			else stopReading()
		},
		{ passive: true },
	)
	scroller.addEventListener(
		'touchstart',
		(e) => {
			stopReading()
			touchY = e.touches[0].clientY
			clearTimeout(settle)
		},
		{ passive: true },
	)
	scroller.addEventListener(
		'touchmove',
		(e) => {
			if (touchY === undefined || e.touches.length !== 1) return
			const dy = touchY - e.touches[0].clientY
			if (dy >= 24) forward()
			else if (dy < 0) stopReading()
		},
		{ passive: true },
	)
	scroller.addEventListener(
		'touchend',
		() => {
			touchY = undefined
			progress()
		},
		{ passive: true },
	)
	scroller.addEventListener('touchcancel', () => {
		touchY = undefined
		stopReading()
		settleLine()
	})

	// On open: the reader's place if they left under 10 minutes ago, else the unread line, else the bottom.
	let jumped = false
	const tryOpen = () => {
		if (!pendingOpen || !laidOut()) return
		const t = state.timelines[id]
		// Wait until the list has rendered the loaded messages.
		if (!t || (t.ids.length && !document.getElementById('m-' + t.ids.at(-1)))) return
		const done = () => {
			pendingOpen = false
			onScroll()
		}
		if (state.highlight && !state.highlight.inThread && state.messages[state.highlight.id]?.channelId === id) {
			document.getElementById('m-' + state.highlight.id)?.scrollIntoView({ block: 'center' })
			return done()
		}
		const place = places_.get(id)
		if (place && Date.now() - place.at < 10 * 60_000 && place.el) {
			const el = document.getElementById(place.el)
			if (el) {
				scroller.scrollTop = el.offsetTop - place.off
				return done()
			}
		}
		const ch = state.channels[id]
		if (ch?.joined && (ch.unreadCount > 0 || ch.markedUnread) && state.channelDividers[id] != null) {
			const line = items.querySelector(':scope > .unread-line')
			if (line) {
				scroller.scrollTop = lineTop(line) - 64
				return done()
			}
			if (!jumped && ch.lastReadId) {
				jumped = true
				loadLatest(id, ch.lastReadId)
					.catch((e) => toast(e.message))
					.finally(() => requestAnimationFrame(tryOpen))
				return
			}
		}
		scroller.scrollTop = scroller.scrollHeight
		atBottom = true
		done()
	}

	const onScroll = () => {
		if (!laidOut()) return
		if (distance() < 1) seeking = false
		atBottom = distance() < 40 || seeking || performance.now() < glideUntil
		const first = [...items.children].find(
			(el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
		)
		anchor = first
			? { el: first, next: first.nextElementSibling, top: (first as HTMLElement).offsetTop - scroller.scrollTop }
			: null
		updateJumpButton()
		syncLine()
		progress()
		if (!top.active() && scroller.scrollTop < 200 && state.timelines[id]?.before) loadOlder(id)
		if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 200 && state.timelines[id]?.after)
			loadNewer(id)
	}
	scroller.addEventListener('scroll', onScroll)
	const top = topJump(scroller, {
		onStart: () => {
			atBottom = seeking = false
			stopReading()
		},
		onLand: () => {
			atBottom = seeking = false
			const first = [...items.children].find(
				(el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
			)
			anchor = first
				? { el: first, next: first.nextElementSibling, top: (first as HTMLElement).offsetTop - scroller.scrollTop }
				: null
			updateJumpButton()
			syncLine()
			if (state.timelines[id]?.before) requestAnimationFrame(() => loadOlder(id))
		},
	})
	const keepPlace = () => {
		if (!laidOut()) return
		if (pendingOpen) return tryOpen()
		// A timeline opened far back has newer messages below that are not loaded yet, so it never sticks.
		if (atBottom && !state.timelines[id]?.after) {
			// A message that arrives while the reader is at the bottom glides into view.
			if ((entering || seeking || performance.now() < glideUntil) && !stillMotion()) {
				if (entering) glideUntil = performance.now() + 400
				scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
			} else scroller.scrollTop = scroller.scrollHeight
		} else if (anchor) {
			const target = anchor.el.isConnected ? anchor.el : anchor.next?.isConnected ? anchor.next : null
			if (target) scroller.scrollTop = anchorEdge(target as HTMLElement, anchor.bottom) - anchor.top
		}
		entering = false
		updateJumpButton()
		syncLine()
	}
	// Remembers the reader's place when the channel goes out of view, and picks where it opens when it comes back.
	const leaveView = () => {
		top.cancel()
		stopReading()
		clearTimeout(settle)
		if (!laidOut()) return
		const first = [...items.children].find(
			(el) => el.id && (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
		) as HTMLElement | undefined
		places_.set(
			id,
			distance() < 40 || !first
				? { at: Date.now(), el: null, off: 0 }
				: { at: Date.now(), el: first.id, off: first.offsetTop - scroller.scrollTop },
		)
	}
	const enterView = () => {
		pendingOpen = true
		jumped = false
		readPause.delete(id)
		requestAnimationFrame(tryOpen)
	}
	// Images, link cards and videos change height when they load, without any DOM mutation; the scroller itself
	// resizes when the browser's toolbars, the composer or the keyboard change the space around it.
	const resized = new ResizeObserver(keepPlace)
	resized.observe(items)
	resized.observe(scroller)
	new MutationObserver(() => {
		keepPlace()
		if (beforeSlide) slide(beforeSlide)
		beforeSlide = undefined
	}).observe(items, {
		childList: true,
		subtree: true,
		characterData: true,
		attributes: true,
		attributeFilter: ['hidden', 'class'],
	})

	if (!state.me) {
		const members = h('span', { class: 'meta' })
		const guestCopy = h('p', {})
		bind(
			() => [state.channels[id]?.name ?? '', state.channels[id]?.memberCount ?? 0] as const,
			([name, count]) => {
				members.textContent = copy.members(count)
				guestCopy.textContent = copy.guestJoinChannel(name)
			},
		)
		const guestBar = h(
			'div',
			{ class: 'join guest-bar' },
			guestCopy,
			h(
				'div',
				{ class: 'join-actions' },
				h(
					'button',
					{
						type: 'button',
						onclick: () => openAuthModal(false, copy.guestLogInReason),
					},
					copy.logIn,
				),
				h(
					'button',
					{
						type: 'button',
						class: 'primary',
						onclick: () => openAuthModal(true, copy.guestJoinChannel(state.channels[id]?.name ?? '')),
					},
					copy.signUp,
				),
			),
		)
		const guestHeader = h(
			'header',
			{},
			h('a', { href: '/', class: 'back', 'aria-label': copy.backToChannels }, chevronLeftIcon()),
			title,
			pinsButton,
			members,
			h(
				'div',
				{ class: 'header-actions' },
				h('span', { class: 'meta guest-tag' }, copy.readingAsGuest),
				SearchButton() as HTMLElement,
			),
		)
		onHeaderTopTap(guestHeader, top)
		return {
			el: h('section', { class: 'channel' }, guestHeader, timeline, guestBar),
			stick: () => {
				if (atBottom && !state.timelines[id]?.after) scroller.scrollTop = scroller.scrollHeight
			},
			leaveView,
			enterView,
		}
	}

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
		() => [!!state.channels[id]?.joined, readOnly(id)] as const,
		([joined, locked]) => {
			const mirror = !!state.channels[id]?.mirror
			joinBar.hidden = joined || mirror
			composer.hidden = !joined || locked
			headerActions.hidden = !joined
			renameButton.hidden = leaveButton.hidden = mirror
		},
	)
	const header = h(
		'header',
		{},
		h('a', { href: '/', class: 'back', 'aria-label': copy.backToChannels }, chevronLeftIcon()),
		title,
		pinsButton,
		headerActions,
	)
	onHeaderTopTap(header, top)
	return {
		el: h('section', { class: 'channel' }, header, timeline, joinBar, composer),
		stick: () => {
			if (atBottom && !state.timelines[id]?.after) scroller.scrollTop = scroller.scrollHeight
		},
		leaveView,
		enterView,
	}
}

// Where the reader was in each channel when they left it, kept in memory only.
const places_ = new Map<string, { at: number; el: string | null; off: number }>()
// Mark as unread names the channel whose new line draws itself in.
let drawLineFor: string | null = null
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
const stillMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function menuIcon(paths: string[]) {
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
	for (const d of paths) {
		const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
		path.setAttribute('d', d)
		svg.append(path)
	}
	return svg
}

const lockIcon = () => {
	const svg = menuIcon([
		'M4.5 7.25h7a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-4.5a1 1 0 0 1 1-1Z',
		'M5.75 7.25V5a2.25 2.25 0 0 1 4.5 0v2.25',
	])
	svg.classList.add('lock')
	svg.setAttribute('role', 'img')
	svg.setAttribute('aria-label', copy.private)
	svg.removeAttribute('aria-hidden')
	return svg
}
const replyIcon = () => menuIcon(['M6.5 4.25 2.75 8 6.5 11.75', 'M3.25 8H9.5A3.75 3.75 0 0 1 13.25 11.75'])
const textIcon = () => menuIcon(['M3.5 3.5h9', 'M8 3.5v9'])
const unreadIcon = () =>
	menuIcon([
		'M2.75 4.25h10.5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1v-6.5a1 1 0 0 1 1-1Z',
		'M2.5 5.25 8 9l5.5-3.75',
	])

function markUnreadFor(m: Message, inThread: boolean) {
	if (!inThread || !m.threadId) drawLineFor = m.channelId
	readPause.set(inThread && m.threadId ? m.threadId : m.channelId, { from: m.id, until: performance.now() + 3000 })
	const p =
		inThread && m.threadId
			? markThreadRead(m.threadId, { unreadFrom: m.id })
			: markChannelRead(m.channelId, { unreadFrom: m.id })
	p.catch((x) => toast(x.message))
}

// Escape outside dialogs and inputs marks the active thread (if unread) or channel read and clears the "New" divider.
document.addEventListener('keydown', (e) => {
	if (e.key !== 'Escape' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
	if (!state.me || document.querySelector('dialog[open]')) return
	const active = document.activeElement as HTMLElement | null
	if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) return
	const tid = threadOf(state.path)
	if (tid) {
		const tr = state.threadReads[tid]
		if (tr && (tr.unreadCount > 0 || tr.markedUnread)) {
			e.preventDefault()
			void markThreadRead(tid)
			return
		}
		if (state.threadDividers[tid] != null) {
			e.preventDefault()
			clearLocalDivider(null, tid)
			return
		}
	}
	const cid = channelOf(state.path)
	if (!cid) return
	const ch = state.channels[cid]
	if (ch?.joined && (ch.unreadCount > 0 || ch.markedUnread)) {
		e.preventDefault()
		void markChannelRead(cid)
	} else if (state.channelDividers[cid] != null) {
		e.preventDefault()
		clearLocalDivider(cid, null)
	}
})
const pinIcon = () =>
	menuIcon([
		'M9.5 2.75 13.25 6.5',
		'M10.25 3.5 6.75 7',
		'M12.5 5.75 9 9.25',
		'M5.5 5.75 10.25 10.5',
		'M7.875 8.125 2.75 13.25',
	])
const editIcon = () => menuIcon(['M11.2 2.8a1.5 1.5 0 0 1 2.1 2.1L6 12.2l-3.2.8.8-3.2 7.6-7Z'])
const deleteIcon = () =>
	menuIcon([
		'M3.25 4.5h9.5',
		'M6.25 4.5V3.25a.75.75 0 0 1 .75-.75h2a.75.75 0 0 1 .75.75V4.5',
		'M4.5 4.5l.6 8.25a1 1 0 0 0 1 .95h3.8a1 1 0 0 0 1-.95l.6-8.25',
	])

const emojiIconPaths = ['M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z', 'M5.5 9.5a3 3 0 0 0 5 0', 'M6 6.5h.01', 'M10 6.5h.01']

function insertEmoji(input: HTMLTextAreaElement, emoji: string) {
	const start = input.selectionStart ?? input.value.length
	const end = input.selectionEnd ?? start
	input.setRangeText(`${emoji} `, start, end, 'end')
	input.dispatchEvent(new Event('input', { bubbles: true }))
	input.focus({ preventScroll: true })
}

function composerEmojiButton(input: HTMLTextAreaElement) {
	const btn: HTMLButtonElement = h(
		'button',
		{
			type: 'button',
			class: 'attach composer-emoji',
			'aria-label': copy.addEmoji,
			title: copy.addEmoji,
			onclick: () => pickEmoji(btn, (emoji) => insertEmoji(input, emoji), { custom: true }),
		},
		menuIcon(emojiIconPaths),
	)
	return btn
}

function toggleMessageReaction(m: Message, emoji: string) {
	if (!state.me) return openAuthModal(true, copy.guestReactReason(state.channels[m.channelId]?.name ?? ''))
	if (!m.reactions.some((r) => r.emoji === emoji && r.mine)) rememberEmoji(emoji)
	toggleReaction(m, emoji).catch((x) => toast(x.message))
}

function reactionPillView(messageId: string, emoji: string) {
	const slot = h('span', { class: 'reaction-slot' })
	let activeNode: HTMLElement | null = null
	const customName = customEmojiNameOf(emoji)
	const readReaction = () => state.messages[messageId]?.reactions.find((r) => r.emoji === emoji)
	const paint = (node: HTMLElement, r: { emoji: string; count: number; mine: boolean }) => {
		const file = customName && Object.hasOwn(state.customEmoji, customName) ? state.customEmoji[customName] : null
		if (file) {
			node.replaceChildren(
				h('img', { class: 'custom-emoji', src: `/files/${file}`, alt: emoji, loading: 'lazy', decoding: 'async' }),
				h('span', {}, String(r.count)),
			)
		} else {
			node.textContent = `${emoji} ${r.count}`
		}
		if (node.tagName === 'BUTTON') node.setAttribute('aria-pressed', String(r.mine))
	}

	bind(
		() => {
			const cid = state.messages[messageId]?.channelId
			return [!!(cid && state.channels[cid]?.joined && !readOnly(cid)), !state.me] as const
		},
		([joined, guest]) => {
			if (joined || guest) {
				const btn = h('button', {
					type: 'button',
					class: 'reaction',
					onclick: () => {
						const raw = state.messages[messageId]
						if (!raw) return
						toggleMessageReaction(snapshot(deep(raw)), emoji)
					},
				})
				bindReactionPreview(btn, readReaction)
				activeNode = btn
				slot.replaceChildren(btn)
			} else {
				const span = h('span', { class: 'reaction reaction-static' })
				bindReactionPreview(span, readReaction)
				activeNode = span
				slot.replaceChildren(span)
			}
			const r = readReaction()
			if (r && activeNode) paint(activeNode, r)
		},
	)
	bind(
		() => {
			const r = readReaction()
			const file = customName && Object.hasOwn(state.customEmoji, customName) ? state.customEmoji[customName] : ''
			return r ? `${r.count}:${r.mine}:${file}` : ''
		},
		() => {
			const r = readReaction()
			if (!r || !activeNode) return
			paint(activeNode, r)
		},
	)
	return slot
}

type PendingFile = {
	name: string
	preview: string | null
	revoke: boolean
	attachment?: Attachment
	done: Promise<Attachment | null>
}

// Attaches pasted files both when the input is focused and when typeToFocus() forwards a global paste.
function bindFilePaste(input: HTMLElement, addFiles: (files: Iterable<File>) => void) {
	input.addEventListener('paste', (e) => {
		const files = pastedFiles(e)
		if (!files.length) return
		e.preventDefault()
		addFiles(files)
	})
	input.addEventListener('paste-files', (e) => {
		const files = (e as CustomEvent<File[]>).detail
		if (!files?.length) return
		e.preventDefault()
		addFiles(files)
	})
}

// Editable attachment strip shared by the composer and inline message editor: upload on pick, remove, and reorder.
function attachmentTray(opts: { initial?: Attachment[]; onError: (msg: string) => void; onFocus?: () => void }) {
	let items: PendingFile[] = (opts.initial ?? []).map((f) => ({
		name: f.name,
		preview: isImage(f) ? `/files/${f.file}` : null,
		revoke: false,
		attachment: f,
		done: Promise.resolve(f),
	}))
	let dragIndex = -1
	const el = h('div', { class: 'pending-files', hidden: !items.length })
	const clearMarks = () => {
		for (const child of el.children) child.classList.remove('drop-before', 'drop-after')
	}
	const clearDrag = () => {
		dragIndex = -1
		for (const child of el.children) child.classList.remove('dragging', 'drop-before', 'drop-after')
	}
	const drop = (p: PendingFile) => {
		items = items.filter((x) => x !== p)
		if (p.revoke && p.preview) URL.revokeObjectURL(p.preview)
		render()
	}
	const move = (from: number, to: number, focusDir?: 'prev' | 'next') => {
		if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return
		const [moved] = items.splice(from, 1)
		items.splice(to, 0, moved)
		render()
		if (focusDir) {
			const card = el.children[to] as HTMLElement | undefined
			const primary = card?.querySelector<HTMLButtonElement>(`button[data-move="${focusDir}"]`)
			const fallback = card?.querySelector<HTMLButtonElement>(
				`button[data-move="${focusDir === 'prev' ? 'next' : 'prev'}"]`,
			)
			;(!primary?.disabled ? primary : fallback)?.focus()
		}
	}
	const render = () => {
		el.hidden = !items.length
		const multi = items.length > 1
		el.replaceChildren(
			...items.map((p, i) => {
				const remove = h(
					'button',
					{
						type: 'button',
						class: 'quiet pending-remove',
						'aria-label': copy.removeFile(p.name),
						onclick: () => drop(p),
					},
					'×',
				)
				const controls = multi
					? h(
							'span',
							{ class: 'pending-move' },
							h(
								'button',
								{
									type: 'button',
									class: 'quiet',
									'data-move': 'prev',
									disabled: i === 0,
									'aria-label': copy.moveFileEarlier(p.name),
									onclick: (e: MouseEvent) => move(i, i - 1, e.detail === 0 ? 'prev' : undefined),
								},
								menuIcon(chevronLeftPaths),
							),
							h(
								'button',
								{
									type: 'button',
									class: 'quiet',
									'data-move': 'next',
									disabled: i === items.length - 1,
									'aria-label': copy.moveFileLater(p.name),
									onclick: (e: MouseEvent) => move(i, i + 1, e.detail === 0 ? 'next' : undefined),
								},
								menuIcon(chevronRightPaths),
							),
						)
					: null
				const node = p.preview
					? h(
							'span',
							{
								class: `pending-image${p.attachment ? '' : ' uploading'}${multi ? ' reorderable' : ''}`,
								title: p.name,
								draggable: multi,
							},
							h('img', { src: p.preview, alt: p.name, draggable: false }),
							remove,
							controls,
						)
					: h(
							'span',
							{ class: `pending-file${multi ? ' reorderable' : ''}`, draggable: multi },
							p.name,
							controls,
							remove,
						)
				if (multi) {
					node.addEventListener('dragstart', (e) => {
						dragIndex = i
						if (e.dataTransfer) {
							e.dataTransfer.effectAllowed = 'move'
							e.dataTransfer.setData('text/plain', String(i))
						}
						requestAnimationFrame(() => node.classList.add('dragging'))
					})
					node.addEventListener('dragend', clearDrag)
					node.addEventListener('dragover', (e) => {
						if (dragIndex === -1 || dragIndex === i) return
						e.preventDefault()
						e.stopPropagation()
						clearMarks()
						const rect = node.getBoundingClientRect()
						const before = e.clientX < rect.left + rect.width / 2
						if ((i === dragIndex + 1 && before) || (i === dragIndex - 1 && !before)) return
						node.classList.toggle('drop-before', before)
						node.classList.toggle('drop-after', !before)
					})
					node.addEventListener('dragleave', (e) => {
						if (!node.contains(e.relatedTarget as Node | null)) node.classList.remove('drop-before', 'drop-after')
					})
					node.addEventListener('drop', (e) => {
						if (dragIndex === -1) return
						e.preventDefault()
						e.stopPropagation()
						const rect = node.getBoundingClientRect()
						const before = e.clientX < rect.left + rect.width / 2
						let to = before ? i : i + 1
						if (dragIndex < to) to--
						const from = dragIndex
						clearDrag()
						move(from, to)
					})
				}
				return node
			}),
		)
	}
	const addFiles = (files: Iterable<File>) => {
		let added = false
		for (const file of files) {
			if (items.length >= 10) {
				opts.onError(copy.tooManyFiles)
				break
			}
			const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : null
			const p: PendingFile = {
				name: file.name || 'file',
				preview,
				revoke: !!preview,
				done: upload(file).then(
					(a) => {
						p.attachment = a
						if (items.includes(p)) render()
						return a
					},
					(e) => {
						opts.onError((e as Error).message)
						drop(p)
						return null
					},
				),
			}
			items.push(p)
			added = true
		}
		if (added) {
			render()
			opts.onFocus?.()
		}
	}
	const picker = h('input', { type: 'file', multiple: true, hidden: true })
	picker.addEventListener('change', () => {
		addFiles(picker.files ?? [])
		picker.value = ''
	})
	const attachButton = () =>
		h(
			'button',
			{ type: 'button', class: 'attach', 'aria-label': copy.attach, title: copy.attach, onclick: () => picker.click() },
			menuIcon(attachIconPaths),
		)
	render()
	return {
		el,
		picker,
		attachButton,
		addFiles,
		count: () => items.length,
		hasUploading: () => items.some((p) => !p.attachment),
		ready: () => items.flatMap((p) => (p.attachment ? [p.attachment] : [])),
		clear: () => {
			for (const p of items) if (p.revoke && p.preview) URL.revokeObjectURL(p.preview)
			items = []
			render()
		},
		resolve: async () => (await Promise.all(items.map((p) => p.done))).filter((f): f is Attachment => f !== null),
		dispose: () => {
			for (const p of items) if (p.revoke && p.preview) URL.revokeObjectURL(p.preview)
		},
	}
}

function messageEditor(
	current: Pick<Message, 'text' | 'files'>,
	persist: (text: string, files: Attachment[]) => void | Promise<void>,
	close: () => void,
	resending = false,
) {
	const input = h('textarea', {
		class: 'edit-input',
		rows: resending ? 3 : 1,
		value: current.text,
		placeholder: copy.messagePlaceholder,
		'aria-label': copy.edit,
	})
	const error = h('div', { class: 'field-error', role: 'alert' })
	const tray = attachmentTray({
		initial: snapshot(deep(current.files)),
		onError: (msg) => (error.textContent = msg),
		onFocus: () => input.focus({ preventScroll: true }),
	})
	const label = resending ? copy.send : copy.save
	const cancel = h('button', { type: 'button', onclick: close }, copy.cancel)
	const save = h('button', { type: 'button', class: 'primary' }, label)
	const submit = async () => {
		const text = input.value
		const problem = messageProblem(text)
		if (problem && !(tray.count() && !text.trim())) return (error.textContent = problem)
		error.textContent = ''
		save.disabled = true
		if (tray.hasUploading()) save.textContent = copy.uploading
		try {
			const files = await tray.resolve()
			const afterProblem = messageProblem(text)
			if (afterProblem && !(files.length && !text.trim())) {
				if (!error.textContent) error.textContent = afterProblem
				return
			}
			await persist(text.trim() ? text : '', files)
		} catch (e) {
			error.textContent = (e as Error).message
		} finally {
			save.disabled = false
			save.textContent = label
		}
	}
	save.addEventListener('click', submit)
	if (!resending) bindFilePaste(input, tray.addFiles)
	const emojiAc = emojiSuggest(input)
	input.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault()
			submit()
		}
	})
	const box = h(
		'div',
		{ class: 'edit-box' },
		emojiAc,
		tray.el,
		input,
		error,
		h(
			'div',
			{ class: 'edit-actions' },
			h('div', { class: 'edit-tools' }, !resending && [tray.attachButton(), tray.picker], composerEmojiButton(input)),
			h('div', { class: 'actions' }, cancel, save),
		),
	)
	box.addEventListener('keydown', (e) => {
		if (e.key === 'Escape') {
			e.preventDefault()
			close()
		}
	})
	if (!resending)
		box.addEventListener('dragover', (e) => {
			if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
		})
	if (!resending)
		box.addEventListener('drop', (e) => {
			if (!e.dataTransfer?.files.length) return
			e.preventDefault()
			e.stopPropagation()
			tray.addFiles(e.dataTransfer.files)
		})
	queueMicrotask(() => {
		input.focus({ preventScroll: true })
		input.setSelectionRange(input.value.length, input.value.length)
	})
	return { el: box, input, dispose: tray.dispose }
}

function pendingMessageView(id: string) {
	const pending = state.pendingSends[id]
	const photo = avatar()
	const author = state.me!
	paintAvatar(photo, author)
	const status = h('span', { class: 'meta', role: 'status' })
	const recovery = h('div')
	bind(
		() => (state.pendingSends[id]?.refusal ? 'refused' : state.pendingSends[id]?.uncertain ? 'uncertain' : ''),
		(kind) => {
			if (!kind) return recovery.replaceChildren()
			const uncertain = kind === 'uncertain'
			const action = uncertain ? () => sendAgain(id) : () => editPendingMessage(id)
			replace(
				recovery,
				uncertain && h('p', { class: 'meta' }, copy.mayHavePosted),
				h(
					'div',
					{ class: 'actions' },
					h('button', { type: 'button', class: 'quiet', onclick: action }, uncertain ? copy.sendAgain : copy.edit),
					h('button', { type: 'button', class: 'quiet', onclick: () => discardSend(id) }, copy.discard),
				),
			)
		},
	)
	bind(
		() => {
			const p = state.pendingSends[id]
			return p?.refusal ?? (p?.uncertain ? copy.notConfirmed : p?.late ? copy.stillWaiting : copy.sending)
		},
		(label) => (status.textContent = label),
	)
	return h(
		'article',
		{ class: 'message pending-message' },
		h(
			'div',
			{ class: 'message-row' },
			h('div', { class: 'gutter' }, photo),
			h(
				'div',
				{ class: 'message-main' },
				h('header', {}, h('span', { class: 'nick' }, nameOf(author)), status),
				h(
					'p',
					{ class: 'text' },
					pending.text.split(/\n\s*\n/).map((p) => h('span', { class: 'para' }, p)),
				),
				pending.files.length
					? h(
							'div',
							{ class: 'files' },
							pending.files.map((f) => fileView(id, f)),
						)
					: null,
				recovery,
			),
		),
	)
}

function editPendingMessage(id: string) {
	const p = snapshot(deep(state.pendingSends[id]))
	const editor = messageEditor(
		p,
		(text, files) => {
			send(p.channelId, text, files, p.threadId, p.alsoSend)
			discardSend(id)
			d.close()
		},
		() => d.close(),
		true,
	)
	const d = dialog(copy.edit, [editor.el], editor.input)
	d.addEventListener('close', editor.dispose)
}

function messageView(id: string, opts: { inThread?: boolean; listIds?: () => string[] } = {}) {
	if (state.pendingSends[id]) return pendingMessageView(id)
	const inThread = !!opts.inThread
	const el = h('article', { class: 'message', id: inThread ? `tm-${id}` : `m-${id}` })
	const currentActionable = () => {
		const raw = state.messages[id]
		if (!raw || raw.deletedAt) return null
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
		if (e.pointerType !== 'touch' || (e.target as Element)?.closest('button, a, textarea')) return
		if (!currentActionable()) return
		pressStart = { x: e.clientX, y: e.clientY }
		pressTimer = setTimeout(() => {
			const m = currentActionable()
			const point = pressStart
			clearPress()
			if (!m || !point) return
			longPressedAt = Date.now()
			openMessageMenu(m, el, point, { inThread })
		}, 450)
	})
	el.addEventListener('pointermove', (e) => {
		if (!pressStart) return
		if (Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 10) clearPress()
	})
	el.addEventListener('pointerup', clearPress)
	el.addEventListener('pointercancel', clearPress)

	el.addEventListener('contextmenu', (e) => {
		if ((e.target as Element)?.closest('textarea')) return
		const m = currentActionable()
		if (!m) return
		e.preventDefault()
		if (Date.now() - longPressedAt < 500) return
		openMessageMenu(m, el, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : undefined, { inThread })
	})

	el.addEventListener('click', (e) => {
		if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
		if ((e.target as Element)?.closest('a, button, input, textarea')) return
		const m = currentActionable()
		if (!m || m.kind || !state.me || !state.channels[m.channelId]?.joined) return
		e.preventDefault()
		markUnreadFor(m, inThread)
	})

	const unreadDivider = h(
		'div',
		{ class: 'unread-divider', role: 'separator', hidden: true },
		h('span', {}, copy.newDivider),
	)
	bind(
		() => inThread && isUnreadDividerTarget(id, opts.listIds, inThread),
		(show) => {
			unreadDivider.hidden = !show
			el.classList.toggle('has-unread-divider', show)
		},
	)

	const hoverBar = hoverBarView(id, {
		inThread,
		onReact: (m, emoji) => toggleMessageReaction(snapshot(deep(m)), emoji),
		onPickReact: (m, btn) => {
			if (!state.me) return openAuthModal(true, copy.guestReactReason(state.channels[m.channelId]?.name ?? ''))
			pickEmoji(
				btn,
				(emoji) => {
					const latest = state.messages[id]
					if (latest) toggleMessageReaction(snapshot(deep(latest)), emoji)
				},
				{ custom: true },
			)
		},
		onReply: (m) => openThreadRoute(m.channelId, m.threadId ?? m.id),
		onMarkUnread: (m) => markUnreadFor(snapshot(deep(m)), inThread),
		onMore: (m, btn) => {
			const r = btn.getBoundingClientRect()
			openMessageMenu(snapshot(deep(m)), el, { x: r.left, y: r.bottom + 4 }, { inThread })
		},
	})
	const pinSlot = h('div', { class: 'pin-slot', hidden: true })
	const broadcastBanner = inThread ? null : broadcastBannerView(id)
	const alsoSentEl = inThread
		? h('button', {
				type: 'button',
				class: 'also-sent-note',
				hidden: true,
				onclick: () => {
					const m = state.messages[id]
					if (m) openInChannel(m.channelId, m.id)
				},
			})
		: null
	if (alsoSentEl) tooltip(alsoSentEl, () => copy.openInChannel)
	const avatarEl = avatar()
	const avatarBtn = h('button', { type: 'button', class: 'avatar-button' }, avatarEl)
	const gutterTime = h('time', { class: 'gutter-time' })
	const nick = h('button', { type: 'button', class: 'nick' })
	bindProfileTrigger(avatarBtn, () => state.messages[id]?.author)
	bindProfileTrigger(nick, () => state.messages[id]?.author)
	const statusEl = h('button', { type: 'button', class: 'status-emoji', hidden: true })
	const timeEl = h('time', {})
	const timeWrap = inThread
		? h(
				'button',
				{
					type: 'button',
					class: 'time-link',
					onclick: () => {
						const m = state.messages[id]
						if (m && (!m.threadId || m.alsoSend)) openInChannel(m.channelId, m.id)
					},
				},
				timeEl,
			)
		: timeEl
	if (inThread) {
		tooltip(timeWrap as HTMLElement, () => {
			const m = state.messages[id]
			if (!m || (m.threadId && !m.alsoSend)) return ''
			return `${copy.openInChannel}\n${fullTime(m.createdAt, state.clock)}`
		})
		bind(
			() => {
				const m = state.messages[id]
				return !!m && (!m.threadId || m.alsoSend)
			},
			(inChannel) => {
				;(timeWrap as HTMLButtonElement).disabled = !inChannel
				timeWrap.classList.toggle('is-link', inChannel)
				if (inChannel) timeWrap.setAttribute('aria-label', copy.openInChannel)
				else timeWrap.removeAttribute('aria-label')
			},
		)
	}
	const editedEl = h('span', { class: 'edited', hidden: true }, copy.edited)
	const bodyEl = h('p', { class: 'text' })
	const editSlot = h('div', { class: 'edit-slot', hidden: true })
	const filesEl = h('div', { class: 'files', hidden: true })
	const previewsEl = h('div', { class: 'previews', hidden: true })
	const reactionPillsEl = h('span', { class: 'reaction-pills' })
	const reactionAddBtn: HTMLButtonElement = h(
		'button',
		{
			type: 'button',
			class: 'reaction-add',
			'aria-label': copy.react,
			title: copy.react,
			onclick: () => {
				const raw = state.messages[id]
				if (!raw) return
				if (!state.me) return openAuthModal(true, copy.guestReactReason(state.channels[raw.channelId]?.name ?? ''))
				pickEmoji(
					reactionAddBtn,
					(emoji) => {
						const latest = state.messages[id]
						if (latest) toggleMessageReaction(snapshot(deep(latest)), emoji)
					},
					{ custom: true },
				)
			},
		},
		'+',
	)
	const reactionsEl = h('div', { class: 'reactions', hidden: true }, reactionPillsEl, reactionAddBtn)
	const threadStrip = inThread ? null : threadStripView(id)

	append(el, [
		unreadDivider,
		hoverBar,
		pinSlot,
		broadcastBanner,
		alsoSentEl,
		h(
			'div',
			{ class: 'message-row' },
			h('div', { class: 'gutter' }, avatarBtn, gutterTime),
			h(
				'div',
				{ class: 'message-main' },
				h('header', {}, nick, statusEl, timeWrap, editedEl),
				bodyEl,
				editSlot,
				filesEl,
				previewsEl,
				reactionsEl,
				threadStrip,
			),
		),
	])

	bind(
		() => {
			const a = state.messages[id]?.author
			return a ? ([a.photo, a.username, a.displayName] as const) : null
		},
		(v) => {
			if (!v) return
			const author = state.messages[id]!.author
			const deleted = author.username.startsWith('deleted-')
			paintAvatar(avatarEl, author)
			avatarBtn.disabled = deleted
			avatarBtn.setAttribute('aria-label', copy.openProfileOf(nameOf(author)))
			nick.disabled = deleted
		},
	)
	bind(
		() => continues(id, opts.listIds, inThread),
		(c) => el.classList.toggle('continued', c),
	)

	bind(
		() => (state.highlight?.id === id && state.highlight.inThread === inThread ? state.highlight : null),
		(highlighted) => {
			const active = !!highlighted
			el.classList.toggle('highlight', active)
			if (active) requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }))
		},
	)
	bind(
		() => !!state.messages[id]?.deletedAt,
		(deleted) => el.classList.toggle('deleted', deleted),
	)
	bind(
		() => {
			const m = state.messages[id]
			if (!m || m.deletedAt || !m.pinned) return null
			return nameOf(m.pinned.by)
		},
		(by) => {
			if (!by) {
				pinSlot.hidden = true
				pinSlot.replaceChildren()
				return
			}
			pinSlot.hidden = false
			pinSlot.replaceChildren(h('div', { class: 'pinned-badge' }, pinIcon(), h('span', {}, copy.pinnedBy(by))))
		},
	)
	if (alsoSentEl) {
		bind(
			() => {
				const m = state.messages[id]
				if (!m || !m.threadId || !m.alsoSend) return null
				return state.channels[m.channelId]?.name ?? null
			},
			(name) => {
				alsoSentEl.hidden = !name
				if (name) alsoSentEl.textContent = copy.alsoSentToChannel(name)
			},
		)
	}
	bind(
		() => {
			const m = state.messages[id]
			return m ? nameOf(m.author) : ''
		},
		(u) => (nick.textContent = u),
	)
	const statusTip = () => {
		const st = shownStatus(state.messages[id]?.author.status)
		if (!st) return ''
		const head = `${st.emoji ?? '💬'} ${st.text}`
		return st.expiresAt ? `${head}\n${copy.statusUntil(time(st.expiresAt, state.clock))}` : head
	}
	tooltip(statusEl, statusTip)
	bind(
		() => shownStatus(state.messages[id]?.author.status),
		(st) => {
			statusEl.hidden = !st
			statusEl.textContent = st ? (st.emoji ?? '💬') : ''
			if (st) statusEl.setAttribute('aria-label', copy.statusLabel(st.text))
		},
	)
	bind(
		() => !!state.messages[id]?.kind,
		(system) => el.classList.toggle('system', system),
	)
	bind(
		() => [state.messages[id]?.createdAt, state.clock] as const,
		([createdAt, clock]) => {
			if (!createdAt) return
			timeEl.setAttribute('datetime', createdAt)
			timeEl.textContent = time(createdAt, clock)
			gutterTime.textContent = clockTime(createdAt, clock)
		},
	)
	bind(
		() => !state.messages[id]?.deletedAt && !!state.messages[id]?.editedAt,
		(edited) => (editedEl.hidden = !edited),
	)
	bind(
		() => {
			const m = state.messages[id]
			if (!m) return ''
			if (m.kind) return systemText(m.kind, m.text)
			if (m.deletedAt) return copy.messageDeleted
			const emojiVer = m.text.includes(':') ? state.customEmojiVersion : 0
			return m.mentions.length || emojiVer
				? ([m.text, snapshot(deep(m.mentions)), state.me?.id, emojiVer] as const)
				: m.text
		},
		(v) => {
			const m = state.messages[id]
			const plain = !m || !!m.kind || !!m.deletedAt
			const [text, mentions, me] = typeof v === 'string' ? [v, [], undefined] : v
			const customEmoji = plain || !text.includes(':') ? {} : snapshot(deep(state.customEmoji))
			bodyEl.replaceChildren(
				...text
					.split(/\n\s*\n/)
					.map((p) => h('span', { class: 'para' }, ...(plain ? [p] : messageNodes(p, mentions, me, customEmoji)))),
			)
		},
	)
	let disposeEdit: (() => void) | null = null
	onCleanup(() => disposeEdit?.())
	const syncFilesHidden = () => {
		filesEl.hidden = state.editing === id || !(state.messages[id]?.files.length ?? 0)
	}
	bind(
		() => state.messages[id]?.files.map((f) => f.file).join() ?? '',
		() => {
			const files = state.messages[id]?.files ?? []
			syncFilesHidden()
			filesEl.replaceChildren(...files.map((f) => fileView(id, f)))
		},
	)
	bind(
		() => JSON.stringify(state.messages[id]?.previews ?? []),
		() => {
			const previews = state.messages[id]?.previews ?? []
			previewsEl.hidden = !previews.length
			previewsEl.replaceChildren(...previews.map(previewView))
		},
	)
	bind(
		() => state.editing === id,
		(editing) => {
			bodyEl.hidden = editing
			editSlot.hidden = !editing
			syncFilesHidden()
			disposeEdit?.()
			disposeEdit = null
			if (editing) {
				const editor = messageEditor(
					state.messages[id],
					(text, files) => editMessage(id, text, files),
					() => setState((s) => void (s.editing = null)),
				)
				disposeEdit = editor.dispose
				editSlot.replaceChildren(editor.el)
			} else {
				editSlot.replaceChildren()
			}
		},
	)
	list(
		reactionPillsEl,
		() => state.messages[id]?.reactions.map((r) => r.emoji) ?? [],
		(emoji) => reactionPillView(id, emoji),
	)
	bind(
		() => {
			const m = state.messages[id]
			const cid = m?.channelId
			const empty = (m?.reactions.length ?? 0) === 0
			const canReact = !!(cid && !readOnly(cid) && (!state.me || state.channels[cid]?.joined))
			return [empty, canReact] as const
		},
		([empty, canReact]) => {
			reactionsEl.hidden = empty
			reactionAddBtn.hidden = !canReact
		},
	)

	return el
}

// Whether a message continues its author's group: the same person posted the message above it within 5
// minutes on the same day. System messages, broadcast replies, pinned messages, and messages after a
// channel thread strip always start a group.
function isUnreadDividerTarget(id: string, listIds?: () => string[], inThread = false) {
	const m = state.messages[id]
	if (!m || !state.me || m.kind || m.deletedAt) return false
	if (inThread) {
		if (!m.threadId) return false
		const ids = listIds ? listIds() : (state.threads[m.threadId]?.ids ?? [])
		return firstUnreadId(ids, state.threadDividers[m.threadId]) === id
	}
	const ids = listIds ? listIds() : (state.timelines[m.channelId]?.ids ?? [])
	return firstUnreadId(ids, state.channelDividers[m.channelId]) === id
}

function continues(id: string, listIds?: () => string[], inThread = false) {
	const m = state.messages[id]
	if (!m || m.kind || m.pinned || (m.threadId && m.alsoSend)) return false
	if (isUnreadDividerTarget(id, listIds, inThread)) return false
	const ids = listIds ? listIds() : (state.timelines[m.channelId]?.ids ?? [])
	const idx = ids.indexOf(id)
	if (idx <= 0) return false
	const p = state.messages[ids[idx - 1] ?? '']
	if (!p || p.kind || p.author.id !== m.author.id) return false
	if (!inThread && p.thread) return false
	const [a, b] = [new Date(p.createdAt), new Date(m.createdAt)]
	return b.getTime() - a.getTime() < 5 * 60_000 && a.toDateString() === b.toDateString()
}

const sizeText = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} kB` : `${(n / 1e6).toFixed(1)} MB`)

// An image or video at its own aspect ratio, so the timeline never shifts while it loads; any other file as a
// download link. A video starts at its first frame (#t), so iOS shows a picture instead of a black box.
function fileView(id: string, f: Attachment) {
	const href = `/files/${f.file}`
	if (isVideo(f))
		return h('video', {
			class: 'file-video',
			src: `${href}#t=0.001`,
			controls: true,
			playsInline: true,
			preload: 'metadata',
			style: f.w && f.h ? `--w: ${f.w}; --h: ${f.h}` : undefined,
		})
	if (f.w && f.h)
		return h(
			'a',
			{
				class: 'file-image',
				href,
				target: '_blank',
				rel: 'noopener',
				onclick: (e: MouseEvent) => {
					if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !state.messages[id]) return
					e.preventDefault()
					openGallery(id, f.file)
				},
			},
			h('img', { src: href, alt: f.name, width: f.w, height: f.h, style: `--w: ${f.w}; --h: ${f.h}`, loading: 'lazy' }),
		)
	return h(
		'a',
		{ class: 'file', href, download: f.name },
		menuIcon(fileIconPaths),
		h('span', { class: 'file-name' }, f.name),
		h('span', { class: 'file-size' }, sizeText(f.size)),
	)
}

// A link's card: site, linked title, a short summary, and its image.
function previewView(p: Preview) {
	const link = { href: p.url, target: '_blank', rel: 'noopener noreferrer' }
	return h(
		'div',
		{ class: 'preview' },
		p.site ? h('div', { class: 'preview-site' }, p.site) : null,
		p.title ? h('a', { class: 'preview-title', ...link }, p.title) : null,
		p.text ? h('p', { class: 'preview-text' }, p.text) : null,
		p.image?.w && p.image.h
			? h(
					'a',
					{ class: 'preview-image', ...link, tabindex: -1 },
					h('img', {
						src: `/files/${p.image.file}`,
						alt: '',
						width: p.image.w,
						height: p.image.h,
						style: `--w: ${p.image.w}; --h: ${p.image.h}`,
						loading: 'lazy',
					}),
				)
			: null,
	)
}

// Opens the viewer on one image, with every loaded image of the channel or open thread to turn through.
function openGallery(id: string, file: string) {
	const msg = state.messages[id]
	if (!msg) return
	const tid = threadOf(state.path)
	const ids =
		tid && (id === tid || msg.threadId === tid)
			? [tid, ...(state.threads[tid]?.ids ?? [])]
			: (state.timelines[msg.channelId]?.ids ?? [])
	const items = ids.flatMap((mid) => {
		const m = state.messages[mid]
		if (!m || m.deletedAt) return []
		return m.files.filter(isImage).map((f) => ({
			key: `${mid}/${f.file}`,
			src: `/files/${f.file}`,
			w: f.w!,
			h: f.h!,
			alt: f.name,
			title: nameOf(m.author),
			subtitle: time(m.createdAt, state.clock),
		}))
	})
	openViewer(
		items,
		Math.max(
			0,
			items.findIndex((it) => it.key === `${id}/${file}`),
		),
		copy,
	)
}

const fileIconPaths = ['M9 2.5H4.75a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h6.5a1 1 0 0 0 1-1V5.75L9 2.5Z', 'M9 2.5v3.25h3.25']
const attachIconPaths = [
	'M13 7.5 8.1 12.4a3 3 0 0 1-4.25-4.25l5.3-5.3a2 2 0 0 1 2.83 2.83L6.7 10.95a1 1 0 0 1-1.41-1.41L10 4.8',
]
const chevronLeftPaths = ['M10 4.5 6.5 8l3.5 3.5']
const chevronRightPaths = ['M6 4.5 9.5 8 6 11.5']

function confirmDeleteMessage(m: Message) {
	const cancel = h('button', { type: 'button', onclick: () => d.close() }, copy.cancel)
	const confirm = h(
		'button',
		{
			type: 'button',
			class: 'danger',
			onclick: async () => {
				confirm.disabled = true
				try {
					await deleteMessage(m.id)
					d.close()
				} catch (e) {
					toast((e as Error).message)
					confirm.disabled = false
				}
			},
		},
		copy.delete,
	)
	const d = dialog(
		copy.deleteMessageTitle,
		[h('p', {}, copy.deleteMessageConfirm), h('div', { class: 'dialog-actions' }, cancel, confirm)],
		cancel,
		'dialog-compact',
	)
}

function openMessageMenu(
	m: Message,
	anchor: HTMLElement,
	point?: { x: number; y: number },
	opts: { inThread?: boolean } = {},
) {
	anchor.dispatchEvent(new Event('message-menu', { bubbles: true }))
	const mine = new Set(m.reactions.filter((r) => r.mine).map((r) => r.emoji))
	const writable = !readOnly(m.channelId) && (!state.me || !!state.channels[m.channelId]?.joined)
	const reactionButtons = [
		...emojis.map((e) =>
			h(
				'button',
				{
					type: 'button',
					class: 'menu-emoji',
					'aria-label': e,
					'aria-pressed': String(mine.has(e)),
					onclick: () => {
						d.close()
						toggleMessageReaction(m, e)
					},
				},
				e,
			),
		),
		h(
			'button',
			{
				type: 'button',
				class: 'menu-emoji menu-emoji-add',
				'aria-label': copy.moreReactions,
				title: copy.moreReactions,
				onclick: (ev: MouseEvent) => {
					const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect()
					d.close()
					if (!state.me) return openAuthModal(true, copy.guestReactReason(state.channels[m.channelId]?.name ?? ''))
					pickEmoji(
						anchor,
						(emoji) => {
							const latest = state.messages[m.id] ?? m
							toggleMessageReaction(latest === m ? m : snapshot(deep(latest)), emoji)
						},
						{ custom: true, anchorRect: rect },
					)
				},
			},
			'+',
		),
	]
	const replyButton =
		m.kind || opts.inThread
			? null
			: h(
					'button',
					{
						type: 'button',
						class: 'menu-item',
						onclick: () => {
							d.close()
							openThreadRoute(m.channelId, m.threadId ?? m.id)
						},
					},
					replyIcon(),
					h('span', {}, copy.replyInThread),
				)
	const openChannelButton =
		!m.kind && opts.inThread && (!m.threadId || m.alsoSend)
			? h(
					'button',
					{
						type: 'button',
						class: 'menu-item',
						onclick: () => {
							d.close()
							openInChannel(m.channelId, m.id)
						},
					},
					replyIcon(),
					h('span', {}, copy.openInChannel),
				)
			: null
	const unreadButton =
		!m.kind && !m.deletedAt && state.me && state.channels[m.channelId]?.joined
			? h(
					'button',
					{
						type: 'button',
						class: 'menu-item',
						onclick: () => {
							d.close()
							markUnreadFor(m, !!opts.inThread)
						},
					},
					unreadIcon(),
					h('span', {}, copy.markAsUnread),
				)
			: null
	const pinButton =
		writable && !state.channels[m.channelId]?.mirror && !m.kind && state.me && state.channels[m.channelId]?.joined
			? h(
					'button',
					{
						type: 'button',
						class: 'menu-item',
						onclick: () => {
							d.close()
							;(m.pinned ? unpinMessage(m.id) : pinMessage(m.id)).catch((x) => toast(x.message))
						},
					},
					pinIcon(),
					h('span', {}, m.pinned ? copy.unpin : copy.pin),
				)
			: null
	const copyButton = m.text
		? h(
				'button',
				{
					type: 'button',
					class: 'menu-item',
					onclick: () => {
						d.close()
						navigator.clipboard.writeText(m.text).then(
							() => toast(copy.textCopied),
							(x) => toast(x.message),
						)
					},
				},
				textIcon(),
				h('span', {}, copy.copyText),
			)
		: null
	const isOwn = writable && !m.kind && m.author.id === state.me?.id
	const editButton = isOwn
		? h(
				'button',
				{
					type: 'button',
					class: 'menu-item',
					onclick: () => {
						d.close()
						setState((s) => void (s.editing = m.id))
					},
				},
				editIcon(),
				h('span', {}, copy.edit),
			)
		: null
	const deleteButton = isOwn
		? h(
				'button',
				{
					type: 'button',
					class: 'menu-item danger',
					onclick: () => {
						d.close()
						confirmDeleteMessage(m)
					},
				},
				deleteIcon(),
				h('span', {}, copy.delete),
			)
		: null
	const d = h(
		'dialog',
		{ class: 'message-menu', tabindex: -1, 'aria-label': `${nameOf(m.author)} message actions` },
		writable && h('div', { class: 'menu-reactions', role: 'group', 'aria-label': copy.react }, reactionButtons),
		writable &&
			(replyButton || openChannelButton || unreadButton || pinButton || copyButton || editButton || deleteButton) &&
			h('div', { class: 'menu-divider', role: 'separator' }),
		replyButton,
		openChannelButton,
		unreadButton,
		pinButton,
		copyButton,
		editButton,
		deleteButton,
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
	else (replyButton ?? reactionButtons[0]).focus()
}

function composerView(channelId: string, threadId: string | null = null) {
	const isThread = !!threadId
	const placeholder = isThread ? copy.replyInThreadPlaceholder : copy.messagePlaceholder
	const input = h('textarea', {
		id: isThread ? `thread-composer-${threadId}` : `composer-${channelId}`,
		rows: 1,
		placeholder,
		'aria-label': placeholder,
	})
	const error = h('div', { class: 'field-error', role: 'alert' })
	const alsoSendInput = isThread ? h('input', { type: 'checkbox' }) : null
	const alsoSendText = isThread ? h('span', {}) : null
	const alsoSendRow =
		isThread && alsoSendInput && alsoSendText
			? h('label', { class: 'checkbox also-send-row' }, alsoSendInput, alsoSendText)
			: null
	if (isThread && alsoSendText) {
		bind(
			() => state.channels[channelId]?.name ?? '',
			(name) => (alsoSendText.textContent = copy.alsoSendToChannel(name)),
		)
	}
	// Files upload as soon as they are picked; Send waits for the ones still on the way.
	const tray = attachmentTray({
		onError: (msg) => (error.textContent = msg),
		onFocus: () => input.focus({ preventScroll: true }),
	})
	onCleanup(() => tray.dispose())
	bindFilePaste(input, tray.addFiles)
	const mentions = mentionSuggest(input, channelId, () => state.me?.id)
	const emojiAc = emojiSuggest(input)
	const submitLabel = isThread ? copy.reply : copy.send
	const submit = () => {
		if (tray.hasUploading()) return (error.textContent = copy.waitForUploads)
		const text = input.value.trim() ? input.value : ''
		const files = tray.ready()
		const problem = messageProblem(text)
		if (problem && !(files.length && !text)) return (error.textContent = problem)
		try {
			send(channelId, text, files, threadId, !!alsoSendInput?.checked)
		} catch (e) {
			return (error.textContent = (e as Error).message)
		}
		error.textContent = ''
		tray.clear()
		input.value = ''
		if (alsoSendInput) alsoSendInput.checked = false
	}
	input.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault()
			submit()
		} else if (
			!input.value &&
			!e.defaultPrevented &&
			!e.isComposing &&
			e.metaKey &&
			!e.ctrlKey &&
			!e.altKey &&
			!e.shiftKey &&
			(e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
			/Mac OS X|iPhone|iPad/.test(navigator.userAgent)
		) {
			e.preventDefault()
			history.go(e.key === 'ArrowLeft' ? -1 : 1)
		}
	})
	const button = h('button', { type: 'button', class: 'primary', onclick: submit }, submitLabel)
	const composer = h(
		'div',
		{ class: isThread ? 'composer thread-composer' : 'composer' },
		mentions,
		emojiAc,
		tray.el,
		h('div', { class: 'composer-row' }, tray.attachButton(), composerEmojiButton(input), tray.picker, input, button),
		alsoSendRow,
		error,
	)
	composer.addEventListener('dragover', (e) => {
		if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
	})
	composer.addEventListener('drop', (e) => {
		if (!e.dataTransfer?.files.length) return
		e.preventDefault()
		tray.addFiles(e.dataTransfer.files)
	})
	return composer
}

// ( Update app | What's new? | X ) when the server runs a newer version than this page.
export function updatePill() {
	const pill = h(
		'div',
		{ class: 'pill update', role: 'status' },
		h('button', { type: 'button', class: 'pill-primary', onclick: () => location.reload() }, copy.updateApp),
		h('button', { type: 'button', onclick: showChangelog }, copy.whatsNew),
		h(
			'button',
			{
				type: 'button',
				class: 'pill-close',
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

const changelogTime = (iso: string) => {
	const t = h('time', { datetime: iso })
	bind(
		() => state.clock,
		(clock) => (t.textContent = time(iso, clock)),
	)
	return t
}

export async function showChangelog() {
	const data = await api<{
		version: string
		current: string | null
		commits: { hash: string; date: string; subject: string; isNew: boolean; isCurrent: boolean }[]
	}>('GET', `/api/changelog?since=${encodeURIComponent(buildVersion)}`)
	const hasUpdate = data.version !== buildVersion
	const newCount = data.commits.filter((c) => c.isNew).length
	const summary = h(
		'p',
		{ class: 'changelog-summary' },
		`${copy.changelogRunning} `,
		h('code', { class: 'version-tag' }, buildVersion),
		hasUpdate
			? [
					` · ${copy.changelogLatest} `,
					h('code', { class: 'version-tag is-new' }, data.version),
					newCount > 0 ? ` · ${copy.changelogSummaryUpdate(newCount)}` : '',
				]
			: ` · ${copy.changelogSummaryUpToDate}`,
	)
	const close = h('button', { type: 'button', onclick: () => d.close() }, copy.close)
	const updateBtn = hasUpdate
		? h('button', { type: 'button', class: 'primary', onclick: () => location.reload() }, copy.updateApp)
		: null
	let items: HTMLElement
	const dispose = scope(
		() =>
			(items = h(
				'ul',
				{ class: 'changelog' },
				data.commits.map((c) =>
					h(
						'li',
						{ class: `changelog-item${c.isNew ? ' is-new' : ''}${c.isCurrent ? ' is-current' : ''}` },
						h(
							'div',
							{ class: 'changelog-meta' },
							h('code', { class: 'changelog-hash' }, c.hash),
							c.date && changelogTime(c.date),
							c.isNew && h('span', { class: 'changelog-badge is-new' }, copy.changelogNew),
							c.isCurrent && h('span', { class: 'changelog-badge is-current' }, copy.changelogCurrent),
						),
						h('p', { class: 'changelog-subject' }, c.subject),
					),
				),
			)),
	)
	const d = dialog(
		copy.changelog,
		[summary, items!, h('div', { class: 'dialog-actions' }, close, updateBtn)],
		updateBtn ?? close,
		'dialog-changelog',
	)
	d.addEventListener('close', dispose)
}
