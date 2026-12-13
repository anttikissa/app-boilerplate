// Slack-compatible thread UI for the web client: dynamic-width participant reply strips, broadcast banners,
// desktop hover action bar, and the resizable right-hand (full-screen on mobile) thread pane.
import { type Message, type User, nameOf } from '../shared/chat'
import { avatar, paintAvatar } from './avatar'
import { copy } from './copy'
import { getOwner, onCleanup } from 'solid-js'
import { append, bind, h, list, onHeaderTopTap, scope, toast, topJump } from './dom'
import {
	channelOf,
	clearLocalDivider,
	closeThread,
	markChannelRead,
	loadNewerThread,
	loadOlderThread,
	markThreadRead,
	openThread,
	openThreadRoute,
	pendingIds,
	showMessage,
	state,
	threadOf,
} from './state'

export const readPause = new Map<string, { from: string; until: number; top?: number }>()

export function readInteractions(container: HTMLElement, read: (message: string, deliberate: boolean) => void) {
	function interact(e: Event) {
		const target = e.target as Element
		const row = target.closest<HTMLElement>('article.message')
		if (!row || target.closest('.hover-unread') || (e instanceof MouseEvent && e.altKey)) return
		if (e.type === 'click' && !target.closest('button, a')) return
		const message = row.id.slice(row.id.indexOf('-') + 1)
		if (state.messages[message]) read(message, e.type !== 'pointerdown')
	}
	container.addEventListener('pointerdown', interact, true)
	container.addEventListener('click', interact, true)
	container.addEventListener('message-menu', interact)
}

export function atReadEnd(scroller: HTMLElement) {
	return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40
}

export function timelineReader(scroller: HTMLElement, id: string, thread: boolean) {
	const position = () => (thread ? state.threadReads[id] : state.channels[id])
	const mark = thread ? markThreadRead : markChannelRead
	let reading: string | null = null
	let wantRead: string | null = null
	let touchedAt: number | undefined
	return (message?: string, deliberate = false) => {
		if (!state.me || document.hidden || !scroller.clientHeight) return
		const ch = position()
		const t = thread ? state.threads[id] : state.timelines[id]
		if (!ch || (!thread && !state.channels[id]?.joined) || !t || (ch.unreadCount <= 0 && !ch.markedUnread)) return
		if (message && ch.lastReadId && message <= ch.lastReadId) return
		const pause = readPause.get(id)
		if (pause) {
			if (message && message < pause.from) return
			if (!message && thread) pause.top ??= scroller.scrollTop
			if (!deliberate && (!message || message === pause.from) && performance.now() < pause.until) return
			if (!message && pause.top !== undefined && scroller.scrollTop <= pause.top + 40) return
			readPause.delete(id)
		}
		if (thread && !message && touchedAt !== undefined && scroller.scrollTop <= touchedAt) return
		touchedAt = message ? scroller.scrollTop : undefined
		let seen = message
		if (!seen && atReadEnd(scroller) && !t.after) seen = t.ids.at(-1)
		else if (!seen) {
			const limit = scroller.getBoundingClientRect().bottom + 2
			for (let i = t.ids.length - 1; i >= 0 && !seen; i--) {
				const el = document.getElementById((thread ? 'tm-' : 'm-') + t.ids[i])
				if (el && el.getBoundingClientRect().bottom <= limit) seen = t.ids[i]
			}
		}
		if (!seen || (ch.lastReadId !== null && seen <= ch.lastReadId && !ch.markedUnread)) return
		const pending = wantRead ?? reading
		if (pending && seen <= pending) return
		wantRead = seen
		if (reading) return
		void (async () => {
			try {
				while (wantRead && !readPause.has(id)) {
					reading = wantRead
					wantRead = null
					await mark(id, { messageId: reading, keepDivider: true })
				}
			} catch (e) {
				toast((e as Error).message)
			} finally {
				reading = wantRead = null
			}
			const now = position()
			if ((thread || touchedAt !== undefined) && now && now.unreadCount === 0 && !now.markedUnread)
				clearLocalDivider(thread ? null : id, thread ? id : null)
		})()
	}
}

const quickEmojis = ['👍', '🔥', '👀']

function svgIcon(paths: string[], size = 16) {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.setAttribute('viewBox', '0 0 16 16')
	svg.setAttribute('width', String(size))
	svg.setAttribute('height', String(size))
	svg.setAttribute('fill', 'none')
	svg.setAttribute('stroke', 'currentColor')
	svg.setAttribute('stroke-width', '1.6')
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

const chevronRightIcon = () => svgIcon(['M6 4.25 9.75 8 6 11.75'], 14)
export const chevronLeftIcon = () => svgIcon(['M10 3.75 5.75 8 10 12.25'], 18)
// The round button over a timeline that scrolls to the latest message.
export const jumpLatestButton = () =>
	h(
		'button',
		{ type: 'button', class: 'jump-latest', 'aria-label': copy.jumpToLatest, title: copy.jumpToLatest, hidden: true },
		svgIcon(['M8 3.25v9.5', 'M4.25 9 8 12.75 11.75 9'], 20),
	)
const broadcastIcon = () => svgIcon(['M6.25 4.25 3 7.5l3.25 3.25', 'M3.5 7.5H9.5a3.5 3.5 0 0 1 3.5 3.5v1'], 13)
const addReactionIcon = () =>
	svgIcon(
		[
			'M13.5 8.2A5.5 5.5 0 1 1 7.8 2.5',
			'M5.75 9.5a2.75 2.75 0 0 0 4.5 0',
			'M6.1 6.6h.01',
			'M9.9 6.6h.01',
			'M12.25 2v3.5',
			'M10.5 3.75H14',
		],
		15,
	)
const threadReplyIcon = () =>
	svgIcon(
		['M3 4.25A1.25 1.25 0 0 1 4.25 3h7.5A1.25 1.25 0 0 1 13 4.25v5.5A1.25 1.25 0 0 1 11.75 10H6.5L3 13V4.25Z'],
		15,
	)
const unreadMarkIcon = () =>
	svgIcon(
		[
			'M2.75 4.25h10.5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1v-6.5a1 1 0 0 1 1-1Z',
			'M2.5 5.25 8 9l5.5-3.75',
		],
		15,
	)
const moreIcon = () => {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.setAttribute('viewBox', '0 0 16 16')
	svg.setAttribute('width', '15')
	svg.setAttribute('height', '15')
	svg.setAttribute('fill', 'currentColor')
	svg.setAttribute('aria-hidden', 'true')
	for (const cx of [3.5, 8, 12.5]) {
		const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
		c.setAttribute('cx', String(cx))
		c.setAttribute('cy', '8')
		c.setAttribute('r', '1.25')
		svg.append(c)
	}
	return svg
}

function relativeTime(iso: string, nowMs: number) {
	const diff = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000))
	if (diff < 60) return 'just now'
	const mins = Math.floor(diff / 60)
	if (mins < 60) return `${mins}m ago`
	const hrs = Math.floor(mins / 60)
	if (hrs < 24) return `${hrs}h ago`
	const days = Math.floor(hrs / 24)
	if (days < 7) return `${days}d ago`
	return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(iso))
}

// Single-line reply strip below a root message in the channel timeline: fills available width with unique
// participant avatars (newest first) and only collapses overflow into +N when space runs out.
export function threadStripView(messageId: string) {
	const avBox = h('span', { class: 'strip-avatars' })
	const countEl = h('span', { class: 'strip-count' })
	const unreadEl = h('span', { class: 'strip-unread', hidden: true })
	const lastEl = h('span', { class: 'strip-last' })
	const chevEl = chevronRightIcon()
	chevEl.classList.add('strip-chev')
	const btn = h(
		'button',
		{
			type: 'button',
			class: 'thread-strip',
			hidden: true,
			onclick: () => {
				const m = state.messages[messageId]
				if (m) openThreadRoute(m.channelId, m.id)
			},
		},
		avBox,
		countEl,
		unreadEl,
		lastEl,
		chevEl,
	)

	let latestParticipants: User[] = []

	const paintAvatars = () => {
		if (!latestParticipants.length) {
			avBox.replaceChildren()
			return
		}
		const narrow = matchMedia('(max-width: 48em)').matches
		const totalW = btn.clientWidth
		const countW = countEl.offsetWidth || 66
		const reserve = countW + (narrow ? 40 : 140)
		const avail = totalW > 0 ? Math.max(0, totalW - reserve) : 140
		const slot = 26
		const maxSlots = Math.max(1, Math.floor((avail + 4) / slot))
		const overflow = latestParticipants.length > maxSlots
		const showCount = overflow ? Math.max(1, maxSlots - 1) : latestParticipants.length
		const nodes: Node[] = []
		for (let i = 0; i < showCount; i++) {
			const u = latestParticipants[i]
			const a = avatar('strip-av')
			paintAvatar(a, u)
			a.title = nameOf(u)
			nodes.push(a)
		}
		if (overflow) {
			const rest = latestParticipants.length - showCount
			nodes.push(h('span', { class: 'strip-more', title: `${rest} more` }, `+${rest}`))
		}
		avBox.replaceChildren(...nodes)
	}

	const ro = new ResizeObserver(() => {
		if (!btn.hidden) paintAvatars()
	})
	ro.observe(btn)
	onCleanup(() => ro.disconnect())

	bind(
		() => {
			const m = state.messages[messageId]
			const th = m?.thread
			if (!m || !th || th.count <= 0) return null
			const tr = state.threadReads[messageId]
			return {
				count: th.count,
				unreadCount: tr ? tr.unreadCount : th.unreadCount,
				lastReplyAt: th.lastReplyAt,
				now: state.now,
				active: threadOf(state.path) === messageId,
				participantsKey: th.participants.map((u) => `${u.id}:${u.photo ?? ''}:${nameOf(u)}`).join('|'),
			}
		},
		(v) => {
			if (!v) {
				btn.hidden = true
				latestParticipants = []
				avBox.replaceChildren()
				return
			}
			const th = state.messages[messageId]?.thread
			latestParticipants = th ? [...th.participants] : []
			btn.hidden = false
			btn.classList.toggle('is-open', v.active)
			btn.classList.toggle('has-unread', v.unreadCount > 0)
			countEl.textContent = copy.replies(v.count)
			unreadEl.hidden = v.unreadCount <= 0
			if (v.unreadCount > 0) unreadEl.textContent = copy.unreadNew(v.unreadCount)
			lastEl.textContent = copy.lastReply(relativeTime(v.lastReplyAt, v.now))
			paintAvatars()
		},
	)

	return btn
}

// Single-line "replied to a thread: <excerpt>" banner above broadcast replies in the channel timeline.
export function broadcastBannerView(messageId: string) {
	const textEl = h('span', { class: 'broadcast-excerpt' })
	const btn = h(
		'button',
		{
			type: 'button',
			class: 'broadcast-banner',
			hidden: true,
			onclick: () => {
				const m = state.messages[messageId]
				if (!m?.threadId) return
				openThreadRoute(m.channelId, m.threadId).then(() => showMessage(m.channelId, m.id, m.threadId))
			},
		},
		broadcastIcon(),
		h('span', { class: 'broadcast-prefix' }, copy.repliedToThread),
		textEl,
	)

	bind(
		() => {
			const m = state.messages[messageId]
			if (!m || !m.threadId || !m.alsoSend || !m.threadParent) return null
			return m.threadParent.excerpt || copy.messageDeleted
		},
		(excerpt) => {
			btn.hidden = excerpt === null
			if (excerpt !== null) textEl.textContent = excerpt
		},
	)

	return btn
}

// Compact desktop hover action pill on messages: quick reactions, 1-click Reply in thread, and More menu.
export function hoverBarView(
	messageId: string,
	opts: {
		inThread: boolean
		onReact: (m: Message, emoji: string) => void
		onPickReact: (m: Message, btn: HTMLElement) => void
		onReply: (m: Message) => void
		onMarkUnread: (m: Message) => void
		onMore: (m: Message, btn: HTMLElement) => void
	},
) {
	const bar = h('div', { class: 'hover-bar', role: 'toolbar', 'aria-label': copy.moreActions, hidden: true })
	const reactButtons = [
		...quickEmojis.map((emoji) =>
			h(
				'button',
				{
					type: 'button',
					class: 'hover-btn',
					title: emoji,
					'aria-label': `${copy.react} ${emoji}`,
					onclick: (e: MouseEvent) => {
						e.stopPropagation()
						const m = state.messages[messageId]
						if (m) opts.onReact(m, emoji)
					},
				},
				emoji,
			),
		),
		h(
			'button',
			{
				type: 'button',
				class: 'hover-btn',
				title: copy.moreReactions,
				'aria-label': copy.moreReactions,
				onclick: (e: MouseEvent) => {
					e.stopPropagation()
					const m = state.messages[messageId]
					if (m) opts.onPickReact(m, e.currentTarget as HTMLElement)
				},
			},
			addReactionIcon(),
		),
	]
	const replyBtn = opts.inThread
		? null
		: h(
				'button',
				{
					type: 'button',
					class: 'hover-btn hover-reply',
					title: copy.replyInThread,
					onclick: (e: MouseEvent) => {
						e.stopPropagation()
						const m = state.messages[messageId]
						if (m) opts.onReply(m)
					},
				},
				threadReplyIcon(),
				h('span', {}, copy.reply),
			)
	const unreadBtn = state.me
		? h(
				'button',
				{
					type: 'button',
					class: 'hover-btn hover-unread',
					title: copy.markAsUnread,
					'aria-label': copy.markAsUnread,
					onclick: (e: MouseEvent) => {
						e.stopPropagation()
						const m = state.messages[messageId]
						if (m) opts.onMarkUnread(m)
					},
				},
				unreadMarkIcon(),
			)
		: null
	const moreBtn = h(
		'button',
		{
			type: 'button',
			class: 'hover-btn',
			title: copy.moreActions,
			'aria-label': copy.moreActions,
			onclick: (e: MouseEvent) => {
				e.stopPropagation()
				const m = state.messages[messageId]
				if (m) opts.onMore(m, e.currentTarget as HTMLElement)
			},
		},
		moreIcon(),
	)
	append(bar, [
		...reactButtons,
		replyBtn && h('span', { class: 'hover-sep', 'aria-hidden': 'true' }),
		replyBtn,
		h('span', { class: 'hover-sep', 'aria-hidden': 'true' }),
		unreadBtn,
		moreBtn,
	])

	bind(
		() => {
			const m = state.messages[messageId]
			if (!m || m.deletedAt || m.kind || state.editing === messageId) return false
			if (state.me && !state.channels[m.channelId]?.joined) return false
			return true
		},
		(show) => (bar.hidden = !show),
	)
	bind(
		() => !!state.channels[state.messages[messageId]?.channelId ?? '']?.readOnly,
		(readOnly) => {
			for (const b of reactButtons) b.hidden = readOnly
			if (replyBtn?.previousElementSibling) (replyBtn.previousElementSibling as HTMLElement).hidden = readOnly
		},
	)

	return bar
}

export type ThreadPaneDeps = {
	renderMessage: (id: string, opts: { inThread: boolean; listIds: () => string[] }) => HTMLElement
	renderComposer: (channelId: string, threadId: string) => HTMLElement
	channelTitle: (name: string, isPrivate: boolean) => (string | Node)[]
	onGuestJoin: (channelName: string) => void
	onGuestLogIn: () => void
	onJoin: (channelId: string) => void
}

// Resizable desktop right-hand split pane (and full-screen view on narrow screens) for the open thread.
export function threadPaneView(deps: ThreadPaneDeps) {
	const owner = getOwner()
	const savedWidth = Number(localStorage.getItem('threadWidth'))
	let paneWidth = Number.isFinite(savedWidth) && savedWidth >= 300 && savedWidth <= 760 ? savedWidth : 400

	const resizer = h('div', {
		class: 'thread-resizer',
		role: 'separator',
		'aria-orientation': 'vertical',
		'aria-label': 'Resize thread panel',
		hidden: true,
	})
	const pane = h('aside', { class: 'thread-pane', 'aria-label': copy.thread, hidden: true })
	pane.style.setProperty('--thread-w', `${paneWidth}px`)

	let dragging = false
	resizer.addEventListener('pointerdown', (e) => {
		if (matchMedia('(max-width: 48em)').matches) return
		dragging = true
		resizer.classList.add('dragging')
		resizer.setPointerCapture(e.pointerId)
		document.body.style.cursor = 'col-resize'
		document.body.style.userSelect = 'none'
	})
	resizer.addEventListener('pointermove', (e) => {
		if (!dragging) return
		const parentRect = pane.parentElement?.getBoundingClientRect()
		if (!parentRect) return
		const maxW = Math.min(760, Math.max(320, parentRect.width - 300))
		paneWidth = Math.round(Math.max(300, Math.min(maxW, parentRect.right - e.clientX)))
		pane.style.setProperty('--thread-w', `${paneWidth}px`)
	})
	const stopDrag = () => {
		if (!dragging) return
		dragging = false
		resizer.classList.remove('dragging')
		document.body.style.cursor = ''
		document.body.style.userSelect = ''
		localStorage.setItem('threadWidth', String(paneWidth))
	}
	resizer.addEventListener('pointerup', stopDrag)
	resizer.addEventListener('pointercancel', stopDrag)

	const back = () => (history.state?.fromActivity ? history.back() : closeThread())
	const backBtn = h(
		'button',
		{ type: 'button', class: 'quiet thread-back', 'aria-label': copy.back, onclick: back },
		chevronLeftIcon(),
	)
	const channelLabel = h('span', { class: 'thread-channel' })
	const closeBtn = h(
		'button',
		{
			type: 'button',
			class: 'quiet thread-close',
			'aria-label': copy.closeThread,
			title: copy.closeThread,
			onclick: back,
		},
		'×',
	)
	const head = h(
		'header',
		{ class: 'thread-head' },
		backBtn,
		h('div', { class: 'thread-title-wrap' }, h('h2', {}, copy.thread), channelLabel),
		closeBtn,
	)

	const scroller = h('div', { class: 'thread-timeline' })
	const inner = h('div', { class: 'thread-timeline-inner' })
	const parentSlot = h('div', { class: 'thread-parent-slot' })
	const dividerSlot = h('div', { class: 'thread-divider-slot' })
	const olderSlot = h('div', { class: 'thread-older-slot' })
	const repliesEl = h('div', { class: 'thread-replies', role: 'log', 'aria-live': 'polite' })
	const composerSlot = h('div', { class: 'thread-composer-wrap' })
	const jumpLatest = jumpLatestButton()
	const unreadBarText = h('span', { class: 'unread-bar-text' })
	const unreadBarBtn = h(
		'button',
		{
			type: 'button',
			class: 'quiet unread-bar-btn',
			onclick: () => {
				const tid = activeThreadId()
				if (tid) void markThreadRead(tid)
			},
		},
		copy.markAsRead,
	)
	const unreadBar = h('div', { class: 'unread-bar', hidden: true }, unreadBarText, unreadBarBtn)
	inner.append(parentSlot, dividerSlot, olderSlot, repliesEl)
	scroller.append(inner)
	pane.append(head, unreadBar, h('div', { class: 'scroll-wrap' }, scroller, jumpLatest), composerSlot)

	const activeThreadId = () => threadOf(state.path)
	const activeChannelId = () => channelOf(state.path)

	let atBottom = false
	let anchor: { el: Element; next: Element | null; top: number } | null = null
	let readReplies: ReturnType<typeof timelineReader> | undefined
	readInteractions(repliesEl, (message, deliberate) => readReplies?.(message, deliberate))
	const readSeen = () => readReplies?.()
	bind(activeThreadId, (tid) => {
		readReplies = tid ? timelineReader(scroller, tid, true) : undefined
		if (tid) readPause.delete(tid)
	})
	document.addEventListener('visibilitychange', readSeen)
	onCleanup(() => document.removeEventListener('visibilitychange', readSeen))

	bind(
		() => {
			const tid = activeThreadId()
			if (!tid || !state.me) return null
			const tr = state.threadReads[tid]
			if (!tr || (tr.unreadCount <= 0 && !tr.markedUnread)) return null
			return [tr.unreadCount, tr.markedUnread] as const
		},
		(v) => {
			unreadBar.hidden = !v
			if (!v) return
			unreadBarText.textContent = v[0] > 0 ? copy.unreadReplies(v[0]) : copy.markedAsUnread
			requestAnimationFrame(readSeen)
		},
	)

	const updateJumpButton = () => {
		const tid = activeThreadId()
		if (!tid) return (jumpLatest.hidden = true)
		const dist = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
		const hasAfter = !!state.threads[tid]?.after
		jumpLatest.hidden = !hasAfter && dist < 140
	}

	const top = topJump(scroller, {
		onStart: () => {
			atBottom = false
		},
		onLand: () => {
			atBottom = false
			const first = [...repliesEl.children].find(
				(el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
			)
			anchor = first
				? { el: first, next: first.nextElementSibling, top: (first as HTMLElement).offsetTop - scroller.scrollTop }
				: null
			updateJumpButton()
			const tid = activeThreadId()
			if (tid && state.threads[tid]?.before) requestAnimationFrame(() => loadOlderThread(tid))
		},
	})
	onHeaderTopTap(head, top)

	jumpLatest.addEventListener('click', async () => {
		top.cancel()
		const tid = activeThreadId()
		if (!tid) return
		if (state.threads[tid]?.after) await openThread(tid)
		atBottom = true
		scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
	})

	scroller.addEventListener('scroll', () => {
		const tid = activeThreadId()
		// Before its replies load, a thread has nothing to scroll and would read as "at the bottom".
		if (!tid || !state.threads[tid]) return
		atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40
		const first = [...repliesEl.children].find(
			(el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
		)
		anchor = first
			? { el: first, next: first.nextElementSibling, top: (first as HTMLElement).offsetTop - scroller.scrollTop }
			: null
		updateJumpButton()
		readSeen()
		if (!top.active() && scroller.scrollTop < 160 && state.threads[tid]?.before) loadOlderThread(tid)
		if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160 && state.threads[tid]?.after)
			loadNewerThread(tid)
	})

	const keepPlace = () => {
		const tid = activeThreadId()
		if (!tid) return
		if (atBottom && !state.threads[tid]?.after) scroller.scrollTop = scroller.scrollHeight
		else if (anchor) {
			const target = anchor.el.isConnected ? anchor.el : anchor.next?.isConnected ? anchor.next : null
			if (target) scroller.scrollTop = (target as HTMLElement).offsetTop - anchor.top
		}
		updateJumpButton()
		readSeen()
	}
	// Images, link cards and videos change height when they load, without any DOM mutation; the scroller itself
	// resizes when the browser's toolbars, the composer or the keyboard change the space around it.
	const resized = new ResizeObserver(keepPlace)
	resized.observe(repliesEl)
	resized.observe(scroller)
	new MutationObserver(keepPlace).observe(repliesEl, {
		childList: true,
		subtree: true,
		characterData: true,
		attributes: true,
		attributeFilter: ['hidden', 'class'],
	})

	bind(
		() => {
			const cid = activeChannelId()
			const c = cid ? state.channels[cid] : null
			return c ? ([c.name, c.private] as const) : null
		},
		(v) => {
			if (!v) return
			channelLabel.replaceChildren(...deps.channelTitle(v[0], v[1]))
			backBtn.setAttribute('aria-label', copy.backToChannel(v[0]))
		},
	)

	let disposeParent: (() => void) | null = null
	let disposeComposer: (() => void) | null = null
	onCleanup(() => {
		disposeParent?.()
		disposeComposer?.()
	})

	const olderBtn = h(
		'button',
		{
			type: 'button',
			class: 'quiet thread-older-btn',
			onclick: () => {
				const tid = activeThreadId()
				if (tid) loadOlderThread(tid)
			},
		},
		copy.loadEarlierReplies,
	)

	bind(
		() => {
			const tid = activeThreadId()
			const cid = activeChannelId()
			const joined = !!(cid && state.channels[cid]?.joined)
			const signedIn = !!state.me
			const readOnly = !!(cid && state.channels[cid]?.readOnly)
			return [tid, cid, joined, signedIn, readOnly] as const
		},
		([tid, cid, joined, signedIn, readOnly]) => {
			top.cancel()
			const show = !!(tid && cid)
			pane.hidden = !show
			resizer.hidden = !show
			disposeParent?.()
			disposeParent = null
			disposeComposer?.()
			disposeComposer = null
			parentSlot.replaceChildren()
			composerSlot.replaceChildren()
			if (!show) return
			anchor = null
			atBottom = false
			scroller.scrollTop = 0

			disposeParent = scope(() => {
				parentSlot.append(deps.renderMessage(tid, { inThread: true, listIds: () => [] }))
			}, owner)

			disposeComposer = scope(() => {
				if (!signedIn) {
					const name = state.channels[cid]?.name ?? ''
					composerSlot.append(
						h(
							'div',
							{ class: 'join thread-guest-bar' },
							h('p', {}, copy.guestReplyReason(name)),
							h(
								'div',
								{ class: 'join-actions' },
								h('button', { type: 'button', onclick: deps.onGuestLogIn }, copy.logIn),
								h('button', { type: 'button', class: 'primary', onclick: () => deps.onGuestJoin(name) }, copy.signUp),
							),
						),
					)
				} else if (readOnly) {
				} else if (!joined) {
					composerSlot.append(
						h(
							'div',
							{ class: 'join thread-join-bar' },
							h('p', {}, copy.joinToParticipate),
							h('button', { type: 'button', class: 'primary', onclick: () => deps.onJoin(cid) }, copy.join),
						),
					)
				} else {
					composerSlot.append(deps.renderComposer(cid, tid))
				}
			}, owner)

			if (!matchMedia('(pointer: coarse)').matches && signedIn && joined && !readOnly) {
				queueMicrotask(() => {
					if (document.querySelector('dialog[open]') || state.highlight) return
					pane.querySelector<HTMLTextAreaElement>(`#thread-composer-${tid}`)?.focus({ preventScroll: true })
				})
			}
			requestAnimationFrame(updateJumpButton)
		},
	)

	bind(
		() => {
			const tid = activeThreadId()
			if (!tid) return null
			const parentCount = state.messages[tid]?.thread?.count ?? 0
			const loadedCount = state.threads[tid]?.ids.length ?? 0
			return Math.max(parentCount, loadedCount)
		},
		(count) => {
			if (count === null) return dividerSlot.replaceChildren()
			if (count === 0) {
				dividerSlot.replaceChildren(h('p', { class: 'thread-empty' }, copy.startThreadHint))
				return
			}
			dividerSlot.replaceChildren(h('div', { class: 'thread-divider' }, h('span', {}, copy.replies(count))))
		},
	)

	bind(
		() => {
			const tid = activeThreadId()
			return tid ? (state.threads[tid]?.before ?? null) : null
		},
		(before) => {
			olderSlot.replaceChildren(before ? olderBtn : '')
		},
	)

	list(
		repliesEl,
		() => {
			const tid = activeThreadId()
			const cid = activeChannelId()
			return tid && cid ? [...(state.threads[tid]?.ids ?? []), ...pendingIds(cid, tid)] : []
		},
		(rid) =>
			deps.renderMessage(rid, {
				inThread: true,
				listIds: () => {
					const tid = activeThreadId()
					return tid ? (state.threads[tid]?.ids ?? []) : []
				},
			}),
	)

	return {
		resizer,
		pane,
		stick: () => {
			const tid = activeThreadId()
			if (tid && atBottom && !state.threads[tid]?.after) scroller.scrollTop = scroller.scrollHeight
		},
	}
}
