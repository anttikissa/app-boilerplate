// The web client's state: one Solid store keyed by id, the actions that change it and the live sync that
// keeps it current. Views only read it and call actions.
import { createStore, flush, reconcile, snapshot } from 'solid-js'
import type {
	Attachment,
	Change,
	Channel,
	CustomEmoji,
	Message,
	Profile,
	ProfileField,
	Session,
	Status,
	ThreadRead,
} from '../shared/chat'
import { followRename } from '../shared/chat'
import { defaults, type Preferences } from '../shared/preferences'
import { tid, tidTime } from '../shared/tid'
import { parse, stringify } from '../shared/ason'
import { api, ApiError } from './api'
import { toast } from './components/Toast'

declare const BUILD_VERSION: string
export const welcomeChannel = 'this-is-hello'

export type Clock = Preferences['clock']
// before: the cursor for older messages, after: for newer ones; null when the ids reach the first or the newest
// message. A timeline opened far back at a message has an after cursor until the reader reaches the newest.
type Timeline = { ids: string[]; before: string | null; after: string | null }
type Page = { messages: Message[]; before: string | null; after: string | null }
type ThreadPage = {
	parent: Message
	messages: Message[]
	before: string | null
	after: string | null
	read?: ThreadRead
}

type PendingSend = {
	nonce: string
	channelId: string
	threadId: string | null
	alsoSend: boolean
	text: string
	files: Attachment[]
	mirror: boolean
	late: boolean
	uncertain?: boolean
	refusal?: string
}

export const [state, setState] = createStore({
	me: null as Profile | null,
	session: null as Session | null,
	channels: {} as Record<string, Channel>,
	messages: {} as Record<string, Message>,
	pendingSends: {} as Record<string, PendingSend>,
	timelines: {} as Record<string, Timeline>,
	// Thread reply timelines keyed by root message id.
	threads: {} as Record<string, Timeline>,
	// Per-viewer read state for watched threads keyed by root message id.
	threadReads: {} as Record<string, ThreadRead>,
	// Pinned lastReadId for the in-session "New" divider in each channel and thread.
	channelDividers: {} as Record<string, string | null>,
	threadDividers: {} as Record<string, string | null>,
	// Custom emoji image files keyed by lowercase shortcode name; version bumps when updated so text re-renders.
	customEmoji: {} as Record<string, string>,
	customEmojiVersion: 0,
	// Full user profiles keyed by lowercase username; loaded on demand and updated live from user changes.
	profiles: {} as Record<string, Profile>,
	profileErrors: {} as Record<string, string>,
	// Lowercase username of the open profile panel, kept in the URL as ?profile=.
	profile: profileOf(location),
	path: location.pathname,
	activityVersion: 0,
	// Counts username renames, so open pins, search results and Activity reload; they hold old names as text.
	renames: 0,
	badge: 0,
	serverVersion: BUILD_VERSION,
	// False on a closed server, which hides sign-up.
	signup: true,
	updateHidden: false,
	connected: true,
	editing: null as string | null,
	highlight: null as { id: string; inThread: boolean } | null,
	// The text in the search field, kept in the URL as /search?q=; while it has words, results fill the main pane.
	search: searchOf(location),
	clock: 'auto' as Clock,
	chatStyle: { ...defaults },
	// The time, each half minute, so expired statuses disappear.
	now: Date.now(),
})
setInterval(() => setState((s) => void (s.now = Date.now())), 30_000)
type State = typeof state

export const buildVersion = BUILD_VERSION
export function searchOf(at: Location) {
	return at.pathname === '/search' ? (new URLSearchParams(at.search).get('q') ?? '') : ''
}
export function profileOf(at: Location) {
	return new URLSearchParams(at.search).get('profile')?.trim().toLowerCase() || null
}
// A mirrored channel: members only read it.
export const readOnly = (channelId: string) => !!state.channels[channelId]?.readOnly
// Whether the viewer can post new top-level messages (or broadcast thread replies) in this channel.
export const canPostChannel = (channelId: string) => {
	const c = state.channels[channelId]
	return !!c && !c.readOnly && (!c.repliesOnly || !!c.owner)
}
// Whether the viewer can rename, add people, or pin messages in this channel.
export const canManageChannel = (channelId: string) => {
	const c = state.channels[channelId]
	return !!c && !c.mirror && (!c.repliesOnly || !!c.owner)
}
export const channelOf = (path: string) => /^\/c\/([0-9a-z]+)(?:\/t\/[0-9a-z]+)?$/.exec(path)?.[1] ?? null
export const threadOf = (path: string) => /^\/c\/[0-9a-z]+\/t\/([0-9a-z]+)$/.exec(path)?.[1] ?? null

function urlWithProfile(username: string | null) {
	const params = new URLSearchParams(location.search)
	if (username) params.set('profile', username)
	else params.delete('profile')
	const q = params.toString()
	return q ? `${location.pathname}?${q}` : location.pathname
}

// --- Navigation ---

function syncDividersOnNav(s: State, prevPath: string, nextPath: string) {
	const prevCh = channelOf(prevPath)
	const nextCh = channelOf(nextPath)
	if (prevCh && prevCh !== nextCh && !s.channels[prevCh]?.markedUnread && !(s.channels[prevCh]?.unreadCount > 0)) {
		s.channelDividers[prevCh] = null
	}
	if (nextCh && nextCh !== prevCh) {
		const c = s.channels[nextCh]
		if (c?.joined && (c.unreadCount > 0 || c.markedUnread) && c.lastReadId !== null)
			s.channelDividers[nextCh] = c.lastReadId
		else s.channelDividers[nextCh] = null
	}
	const prevTh = threadOf(prevPath)
	const nextTh = threadOf(nextPath)
	if (
		prevTh &&
		prevTh !== nextTh &&
		!s.threadReads[prevTh]?.markedUnread &&
		!(s.threadReads[prevTh]?.unreadCount > 0)
	) {
		s.threadDividers[prevTh] = null
	}
	if (nextTh && nextTh !== prevTh) {
		const tr = s.threadReads[nextTh] ?? s.messages[nextTh]?.thread
		if (tr && (tr.unreadCount > 0 || tr.markedUnread) && tr.lastReadId !== null)
			s.threadDividers[nextTh] = tr.lastReadId
		else s.threadDividers[nextTh] = null
	}
}

// On phones, a view change slides like a native app: a deeper view comes in from the right, and going back
// moves the view out to the right. The browser's own swipe Back already animates, so it gets no second slide.
const depth = () =>
	state.profile ? 3 : threadOf(state.path) || state.path === '/settings/chat-style' ? 2 : state.path === '/' ? 0 : 1
// The view changes one frame later inside a slide, so code that acts on the new view awaits the result.
export async function slide(change: () => void, native = false) {
	if (native || !document.startViewTransition || !matchMedia('(max-width: 40em)').matches) return change()
	const from = depth()
	await document.startViewTransition(() => {
		change()
		flush()
		const to = depth()
		document.documentElement.dataset.slide = to > from ? 'in' : to < from ? 'out' : ''
	}).updateCallbackDone
}

export const navigate = (path: string, replace = false) => slide(() => go(path, replace))
function go(path: string, replace: boolean, prepared = false) {
	if (path === state.path && !state.profile) return
	const prevPath = state.path
	const fromActivity = prepared && prevPath === '/activity'
	history[replace ? 'replaceState' : 'pushState'](fromActivity ? { fromActivity } : null, '', path)
	setState((s) => {
		syncDividersOnNav(s, prevPath, path)
		s.path = path
		s.search = ''
		s.profile = null
		s.editing = null
	})
	const id = channelOf(path)
	const tid = threadOf(path)
	if (id && (!prepared || tid)) openChannel(id)
	if (tid && !prepared) openThread(tid)
}
export async function navigateToMessage(channelId: string, id: string, threadId: string | null) {
	const from = state.path
	const path = threadId ? `/c/${channelId}/t/${threadId}` : `/c/${channelId}`
	try {
		await loadMessage(channelId, id, threadId)
	} catch (e) {
		return toast((e as Error).message)
	}
	if (state.path !== from) return
	await slide(() => {
		go(path, false, true)
		highlightMessage(id, !!threadId)
	})
}
export function openThreadRoute(channelId: string, threadId: string) {
	return navigate(`/c/${channelId}/t/${threadId}`)
}
export function closeThread() {
	const cid = channelOf(state.path)
	if (cid && threadOf(state.path)) navigate(`/c/${cid}`)
}
addEventListener('popstate', (e) => slide(() => popped(), 'hasUAVisualTransition' in e && !!e.hasUAVisualTransition))
function popped() {
	const prevPath = state.path
	const profile = profileOf(location)
	setState((s) => {
		syncDividersOnNav(s, prevPath, location.pathname)
		s.path = location.pathname
		s.search = searchOf(location)
		s.profile = profile
		s.editing = null
	})
	const id = channelOf(location.pathname)
	if (id) openChannel(id)
	const tid = threadOf(location.pathname)
	if (tid) openThread(tid)
	if (profile) loadProfile(profile)
}

// --- Startup and sync ---

// Signs in from the session cookie and loads the first state without a gap: the change cursor first, then
// the lists, then the live stream from that cursor. When signed out on a public server, loads public
// channels for read-only guest browsing instead of blocking behind a login wall.
export async function start(): Promise<'signedIn' | 'guest' | 'auth'> {
	let me: { user: Profile; session: Session; seq: number; version: string; preferences: Preferences | null }
	try {
		me = await api('GET', '/api/me')
		setState((s) => {
			s.me = structuredClone(me.user)
			s.profiles[me.user.username.toLowerCase()] = structuredClone(me.user)
			s.session = me.session
		})
	} catch {
		const info = await api<{ seq: number; version: string; crawlable?: boolean; signup?: boolean }>(
			'GET',
			'/api/version',
		).catch(() => null)
		setState((s) => void (s.signup = info?.signup !== false))
		if (!info?.crawlable) return 'auth'
		const [{ channels }, { emoji }] = await Promise.all([
			api<{ channels: Channel[] }>('GET', '/api/channels').catch(() => ({ channels: [] as Channel[] })),
			api<{ emoji: CustomEmoji[] }>('GET', '/api/emoji').catch(() => ({ emoji: [] as CustomEmoji[] })),
		])
		setState((s) => {
			s.serverVersion = info.version
			for (const c of channels) upsertChannel(s, c)
			for (const e of emoji) s.customEmoji[e.name] = e.file
			if (emoji.length) s.customEmojiVersion++
		})
		const welcome = channels.find((c) => c.name === welcomeChannel)
		if (state.path === '/' && channels.length && (welcome || !matchMedia('(max-width: 40em)').matches)) {
			const first = `/c/${(welcome ?? channels[0]).id}`
			const url = state.profile ? `${first}?profile=${encodeURIComponent(state.profile)}` : first
			history.replaceState(null, '', url)
			setState((s) => void (s.path = first))
		}
		await openPath()
		if (state.profile) loadProfile(state.profile)
		return 'guest'
	}
	const { seq, version } = me
	if (me.preferences) setState((s) => receivePreferences(s, seq, me.preferences!))
	const [{ channels }, { emoji }] = await Promise.all([
		api<{ channels: Channel[] }>('GET', '/api/channels'),
		api<{ emoji: CustomEmoji[] }>('GET', '/api/emoji').catch(() => ({ emoji: [] as CustomEmoji[] })),
	])
	setState((s) => {
		s.serverVersion = version
		for (const c of channels) upsertChannel(s, c)
		for (const e of emoji) s.customEmoji[e.name] = e.file
		if (emoji.length) s.customEmojiVersion++
		const cid = channelOf(s.path)
		if (cid) {
			const c = s.channels[cid]
			if (c?.joined && (c.unreadCount > 0 || c.markedUnread) && c.lastReadId !== null)
				s.channelDividers[cid] = c.lastReadId
		}
	})
	restoreSends()
	listen(seq)
	await openPath()
	if (state.profile) loadProfile(state.profile)
	for (const p of Object.values(state.pendingSends)) if (!p.mirror && !p.refusal) void deliver(p)
	return 'signedIn'
}

// Opens the channel and thread in the starting URL. A linked message (?m=) loads its own page first, never
// the newest one, which would mark unseen messages read.
async function openPath() {
	const id = channelOf(location.pathname)
	const tid = threadOf(location.pathname)
	const linked = new URLSearchParams(location.search).get('m')
	if (!id) return
	if (!linked || tid || !state.channels[id]) await openChannel(id)
	if (linked) await showMessage(id, linked, tid)
	else if (tid) await openThread(tid)
}

function updateBadge(count: number) {
	setState((s) => void (s.badge = count))
	navigator.setAppBadge?.(count).catch(() => {})
}

let lastSeq = 0
let catchingUp: Promise<void> | null = null

// Fetches every visible change after `lastSeq` and applies each page in one SolidJS store batch so the UI
// updates only the affected fields without re-rendering untouched messages or channels.
export function catchUp() {
	if (!state.me) return Promise.resolve()
	if (catchingUp) return catchingUp
	catchingUp = (async () => {
		try {
			for (;;) {
				const page = await api<{ changes: Change[]; seq: number; more: boolean; badge: number }>(
					'GET',
					`/api/changes?since=${lastSeq}`,
				)
				if (page.changes.length) {
					setState((s) => {
						for (const c of page.changes) applyDraft(s, c)
					})
				}
				if (!page.more && page.seq >= lastSeq) updateBadge(page.badge)
				if (page.seq > lastSeq) lastSeq = page.seq
				if (!page.more) break
			}
		} catch {
			// Ignore transient offline failures; reconnect or the next wake will retry from lastSeq.
		} finally {
			catchingUp = null
		}
	})()
	return catchingUp
}

let activeEvents: EventSource | null = null

function listen(since: number) {
	activeEvents?.close()
	lastSeq = Math.max(lastSeq, since)
	const events = (activeEvents = new EventSource(`/api/events?since=${lastSeq}`))
	events.addEventListener('badge', (e) => updateBadge(Number(e.data)))
	events.addEventListener('hello', (e) => {
		const hello = JSON.parse(e.data) as { version: string; seq: number; badge: number }
		updateBadge(hello.badge)
		setState((s) => {
			s.connected = true
			s.serverVersion = hello.version
		})
		if (hello.seq > lastSeq) catchUp()
	})
	events.onmessage = (e) => {
		const change = JSON.parse(e.data) as Change
		setState((s) => applyDraft(s, change))
		if (change.seq > lastSeq) lastSeq = change.seq
	}
	events.onerror = async () => {
		if (events !== activeEvents) return
		setState((s) => void (s.connected = false))
		// EventSource reconnects by itself after a network error; it gives up only on an HTTP error.
		if (events.readyState !== EventSource.CLOSED) return
		await api('GET', '/api/me').catch(() => {})
		if (events === activeEvents) setTimeout(() => events === activeEvents && listen(lastSeq), 2000)
	}
}

window.addEventListener('pagehide', () => {
	activeEvents?.close()
	activeEvents = null
})
window.addEventListener('pageshow', (e) => {
	if (e.persisted && state.me && !activeEvents) listen(lastSeq)
})

document.addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'visible' && state.me) catchUp()
})
addEventListener('online', () => {
	if (state.me) catchUp()
})

// A session revoked or expired while the app runs: start over at the login screen.
addEventListener('loggedout', () => {
	updateBadge(0)
	if (state.me) location.assign('/')
})

function upsertChannel(s: State, c: Channel) {
	// A private channel the viewer left is gone for them.
	if (c.private && !c.joined) {
		delete s.channels[c.id]
		delete s.timelines[c.id]
		if (channelOf(s.path) === c.id) {
			history.replaceState(null, '', '/')
			s.path = '/'
		}
		return
	}
	if (s.channels[c.id]) reconcile(c)(s.channels[c.id])
	else s.channels[c.id] = c
}

function upsertMessage(s: State, m: Message) {
	if (s.messages[m.id]) reconcile(m, 'emoji')(s.messages[m.id])
	else s.messages[m.id] = m
	if (m.nonce && m.author.id === s.me?.id && s.pendingSends[m.nonce]) confirmSend(s, m, m.nonce)
}

function insertSorted(t: Timeline, id: string) {
	if (t.ids.includes(id)) return
	if ((t.before === null || !t.ids.length || id > t.ids[0]) && (t.after === null || id < t.after)) {
		const i = t.ids.findIndex((x) => x > id)
		t.ids.splice(i === -1 ? t.ids.length : i, 0, id)
	}
}

function applyThreadRead(s: State, tr: ThreadRead) {
	s.threadReads[tr.threadId] = structuredClone(tr)
	const root = s.messages[tr.threadId]
	if (root?.thread) {
		root.thread.unreadCount = tr.unreadCount
		root.thread.lastReadId = tr.lastReadId
		root.thread.markedUnread = tr.markedUnread
	}
	if (tr.markedUnread && tr.lastReadId !== null) s.threadDividers[tr.threadId] = tr.lastReadId
	else if (tr.unreadCount === 0 && threadOf(s.path) !== tr.threadId) s.threadDividers[tr.threadId] = null
}

function applyDraft(s: State, c: Change) {
	if (c.type === 'preferences') return receivePreferences(s, c.seq, c.preferences)
	if (c.type === 'message') {
		const m = c.message
		refetching.delete(m.id)
		if (m.author.id === s.me?.id) s.activityVersion++
		const prev = s.messages[m.id]
		const existed = !!prev
		const wasDeleted = !!prev?.deletedAt
		upsertMessage(s, m)
		if (m.thread) {
			s.threadReads[m.id] = {
				channelId: m.channelId,
				threadId: m.id,
				lastReadId: m.thread.lastReadId,
				unreadCount: m.thread.unreadCount,
				markedUnread: m.thread.markedUnread,
			}
		}
		if (m.deletedAt && s.editing === m.id) s.editing = null
		if ((!m.threadId || m.alsoSend) && !m.kind) {
			const ch = s.channels[m.channelId]
			if (ch?.joined && ch.lastReadId !== null && m.id > ch.lastReadId) {
				if (c.created && !existed && !m.deletedAt && m.author.id !== s.me?.id) {
					ch.unreadCount++
					if (channelOf(s.path) === m.channelId && s.channelDividers[m.channelId] == null) {
						s.channelDividers[m.channelId] = ch.lastReadId
					}
				} else if (existed && !wasDeleted && m.deletedAt) {
					ch.unreadCount = Math.max(0, ch.unreadCount - 1)
				}
			}
		}
		if (!existed || m.alsoSend) {
			const t = s.timelines[m.channelId]
			if (t && (!m.threadId || m.alsoSend)) insertSorted(t, m.id)
		}
		if (m.threadId) {
			const th = s.threads[m.threadId]
			if (th) insertSorted(th, m.id)
		}
		return
	}
	if (c.type === 'thread_read') return applyThreadRead(s, c.read)
	if (c.type === 'user') return applyUser(s, c.user, c.renamed)
	if (c.type === 'emoji') {
		if (c.file) s.customEmoji[c.name] = c.file
		else delete s.customEmoji[c.name]
		s.customEmojiVersion++
		return
	}
	upsertChannel(s, c.channel)
	if (c.type === 'member') {
		if (c.channel.markedUnread && c.channel.lastReadId !== null) s.channelDividers[c.channel.id] = c.channel.lastReadId
		else if (c.channel.unreadCount === 0 && channelOf(s.path) !== c.channel.id) s.channelDividers[c.channel.id] = null
	}
}

// renamed: the server says the change renames u, so views that hold names as text reload.
function applyUser(s: State, u: Profile, renamed = false) {
	const key = u.username.toLowerCase()
	for (const [k, p] of Object.entries(s.profiles)) if (p?.id === u.id && k !== key) delete s.profiles[k]
	const copy = structuredClone(u)
	if (s.profiles[key]) reconcile(copy)(s.profiles[key])
	else s.profiles[key] = copy
	delete s.profileErrors[key]
	if (s.me?.id === u.id) reconcile(structuredClone(u))(s.me)
	for (const m of Object.values(s.messages)) {
		if (m.mentions.some((x) => x.id === u.id && x.username !== u.username)) {
			// A refetch in flight may predate this rename, so fetch again.
			if (!followRename(m, u) || refetching.has(m.id)) refetchMessage(m.id)
		}
		if (m.author.id === u.id) {
			m.author.displayName = u.displayName
			m.author.username = u.username
			m.author.photo = u.photo
			m.author.status = u.status
		}
		if (m.threadParent?.author.id === u.id) {
			m.threadParent.author.displayName = u.displayName
			m.threadParent.author.username = u.username
			m.threadParent.author.photo = u.photo
			m.threadParent.author.status = u.status
		}
		if (m.thread) {
			for (const p of m.thread.participants) {
				if (p.id === u.id) {
					p.displayName = u.displayName
					p.username = u.username
					p.photo = u.photo
					p.status = u.status
				}
			}
		}
		if (m.pinned?.by.id === u.id) {
			m.pinned.by.displayName = u.displayName
			m.pinned.by.username = u.username
			m.pinned.by.photo = u.photo
			m.pinned.by.status = u.status
		}
		for (const r of m.reactions) {
			for (const reactor of r.users) {
				if (reactor.id === u.id) {
					reactor.displayName = u.displayName
					reactor.username = u.username
				}
			}
		}
	}
	if (renamed) s.renames++
}

// Held messages a rename could not patch safely, each with its latest request. A message change for one
// brings the server's current copy, so it drops the request; only the latest request may write.
const refetching = new Map<string, number>()
let refetches = 0

function refetchMessage(id: string) {
	const n = ++refetches
	refetching.set(id, n)
	queueMicrotask(async () => {
		const m = await api<Message>('GET', `/api/messages/${id}`).catch(() => null)
		if (refetching.get(id) !== n) return
		refetching.delete(id)
		if (m) setState((s) => void (s.messages[id] && upsertMessage(s, m)))
	})
}

function applyStatus(s: State, userId: string, status: Status | null) {
	if (s.me?.id === userId) s.me.status = status
	for (const p of Object.values(s.profiles)) if (p.id === userId) p.status = status
	for (const m of Object.values(s.messages)) {
		if (m.author.id === userId) m.author.status = status
		if (m.thread) for (const p of m.thread.participants) if (p.id === userId) p.status = status
	}
}

// --- Channels ---

// The channel opens in flight, so a jump to a message waits for its channel's first page.
const opening = new Map<string, Promise<void>>()

export function openChannel(id: string) {
	const p = (async () => {
		// Only a fetched channel goes through upsertChannel: reconciling the store's own object onto itself
		// clears its fields, such as the unread count.
		let channel = state.channels[id]
		if (!channel) {
			const fetched = await api<Channel>('GET', `/api/channels/${id}`).catch(() => null)
			if (!fetched) return
			setState((s) => upsertChannel(s, fetched))
			channel = fetched
		}
		if (channel.joined && state.timelines[id]) return
		await loadLatest(id)
	})().finally(() => opening.get(id) === p && opening.delete(id))
	opening.set(id, p)
	return p
}

// Replaces the timeline with the newest page, or with the page around message `around`.
export async function loadLatest(id: string, around?: string) {
	const page = await api<Page>('GET', `/api/channels/${id}/messages${around ? `?around=${around}` : ''}`)
	setState((s) => {
		for (const m of page.messages) upsertMessage(s, m)
		const ids = page.messages.map((m) => m.id)
		const existing = s.timelines[id]
		if (existing) {
			reconcile(ids)(existing.ids)
			existing.before = page.before
			existing.after = page.after
		} else {
			s.timelines[id] = { ids, before: page.before, after: page.after }
		}
	})
}

const loadingOlder = new Set<string>()

// Loads the next older page of a channel's history. False when it reached the first message.
export async function loadOlder(id: string) {
	const t = state.timelines[id]
	if ((t && t.before === null) || loadingOlder.has(id)) return false
	loadingOlder.add(id)
	try {
		const q = t ? `?before=${t.before}` : ''
		const page = await api<Page>('GET', `/api/channels/${id}/messages${q}`)
		setState((s) => {
			for (const m of page.messages) upsertMessage(s, m)
			const old = s.timelines[id]
			if (!old) {
				s.timelines[id] = { ids: page.messages.map((m) => m.id), before: page.before, after: page.after }
				return
			}
			const have = new Set(old.ids)
			const prepend = page.messages.map((m) => m.id).filter((x) => !have.has(x))
			if (prepend.length) old.ids.splice(0, 0, ...prepend)
			old.before = page.before
		})
		return page.before !== null
	} finally {
		loadingOlder.delete(id)
	}
}

const loadingNewer = new Set<string>()

// Loads the next newer page of a timeline opened far back. False when it reached the newest message.
export async function loadNewer(id: string) {
	const after = state.timelines[id]?.after
	if (!after || loadingNewer.has(id)) return false
	loadingNewer.add(id)
	try {
		const page = await api<Page>('GET', `/api/channels/${id}/messages?after=${after}`)
		setState((s) => {
			const t = s.timelines[id]
			if (t?.after !== after) return
			for (const m of page.messages) upsertMessage(s, m)
			const have = new Set(t.ids)
			t.ids.push(...page.messages.map((m) => m.id).filter((x) => !have.has(x)))
			t.after = page.after
		})
		return page.after !== null
	} finally {
		loadingNewer.delete(id)
	}
}

export async function createChannel(name: string, isPrivate: boolean, repliesOnly = false) {
	const c = await api<Channel>('POST', '/api/channels', { name, private: isPrivate, repliesOnly })
	setState((s) => {
		upsertChannel(s, c)
		s.timelines[c.id] = { ids: [], before: null, after: null }
	})
	navigate(`/c/${c.id}`)
}

export async function updateChannel(id: string, patch: { name?: string; repliesOnly?: boolean }) {
	const c = await api<Channel>('PATCH', `/api/channels/${id}`, patch)
	setState((s) => upsertChannel(s, c))
}

export async function renameChannel(id: string, name: string) {
	await updateChannel(id, { name })
}

export async function addMember(id: string, username: string) {
	const c = await api<Channel>('POST', `/api/channels/${id}/members`, { username })
	setState((s) => upsertChannel(s, c))
}

export async function join(id: string) {
	const c = await api<Channel>('PUT', `/api/channels/${id}/members/me`)
	setState((s) => upsertChannel(s, c))
	await loadLatest(id)
}

// --- Threads ---

const openingThread = new Map<string, Promise<void>>()

// Loads a thread's parent message and newest replies (or a window around `around`).
export function openThread(id: string, around?: string) {
	const p = (async () => {
		const page = await api<ThreadPage>('GET', `/api/messages/${id}/replies${around ? `?around=${around}` : ''}`).catch(
			() => null,
		)
		if (!page) return
		const rootId = page.parent.id
		setState((s) => {
			upsertMessage(s, page.parent)
			for (const m of page.messages) upsertMessage(s, m)
			const ids = page.messages.map((m) => m.id)
			const existing = s.threads[rootId]
			if (existing) {
				reconcile(ids)(existing.ids)
				existing.before = page.before
				existing.after = page.after
			} else {
				s.threads[rootId] = { ids, before: page.before, after: page.after }
			}
			const tr =
				page.read ??
				(page.parent.thread
					? {
							channelId: page.parent.channelId,
							threadId: rootId,
							lastReadId: page.parent.thread.lastReadId,
							unreadCount: page.parent.thread.unreadCount,
							markedUnread: page.parent.thread.markedUnread,
						}
					: null)
			if (tr) {
				s.threadReads[rootId] = structuredClone(tr)
				if ((tr.unreadCount > 0 || tr.markedUnread) && tr.lastReadId !== null) s.threadDividers[rootId] = tr.lastReadId
				else if (!tr.markedUnread && s.threadDividers[rootId] === undefined) s.threadDividers[rootId] = null
			}
		})
	})().finally(() => openingThread.get(id) === p && openingThread.delete(id))
	openingThread.set(id, p)
	return p
}

const loadingOlderThread = new Set<string>()

export async function loadOlderThread(rootId: string) {
	const t = state.threads[rootId]
	if ((t && t.before === null) || loadingOlderThread.has(rootId)) return false
	loadingOlderThread.add(rootId)
	try {
		const q = t ? `?before=${t.before}` : ''
		const page = await api<ThreadPage>('GET', `/api/messages/${rootId}/replies${q}`)
		setState((s) => {
			upsertMessage(s, page.parent)
			for (const m of page.messages) upsertMessage(s, m)
			const old = s.threads[rootId]
			if (!old) {
				s.threads[rootId] = { ids: page.messages.map((m) => m.id), before: page.before, after: page.after }
				return
			}
			const have = new Set(old.ids)
			const prepend = page.messages.map((m) => m.id).filter((x) => !have.has(x))
			if (prepend.length) old.ids.splice(0, 0, ...prepend)
			old.before = page.before
		})
		return page.before !== null
	} finally {
		loadingOlderThread.delete(rootId)
	}
}

const loadingNewerThread = new Set<string>()

export async function loadNewerThread(rootId: string) {
	const after = state.threads[rootId]?.after
	if (!after || loadingNewerThread.has(rootId)) return false
	loadingNewerThread.add(rootId)
	try {
		const page = await api<ThreadPage>('GET', `/api/messages/${rootId}/replies?after=${after}`)
		setState((s) => {
			const t = s.threads[rootId]
			if (t?.after !== after) return
			upsertMessage(s, page.parent)
			for (const m of page.messages) upsertMessage(s, m)
			const have = new Set(t.ids)
			t.ids.push(...page.messages.map((m) => m.id).filter((x) => !have.has(x)))
			t.after = page.after
		})
		return page.after !== null
	} finally {
		loadingNewerThread.delete(rootId)
	}
}

export async function leave(id: string) {
	const c = await api<Channel>('DELETE', `/api/channels/${id}/members/me`)
	setState((s) => {
		upsertChannel(s, c)
		if (s.editing && s.messages[s.editing]?.channelId === id) s.editing = null
	})
}

// --- Messages ---

const outboxPrefix = () => `outbox/${state.me!.id}/`

function restoreSends() {
	const prefix = outboxPrefix()
	setState((s) => {
		for (const key of Object.keys(localStorage)) {
			if (!key.startsWith(prefix)) continue
			const raw = localStorage.getItem(key)
			if (raw === null) continue
			const p = parse(raw) as PendingSend
			s.pendingSends[p.nonce] = { ...p, late: true, uncertain: p.mirror && !p.refusal }
		}
	})
}

function forgetSend(s: State, nonce: string) {
	delete s.pendingSends[nonce]
	localStorage.removeItem(outboxPrefix() + nonce)
}

function confirmSend(s: State, m: Message, nonce: string) {
	forgetSend(s, nonce)
	if (!m.threadId || m.alsoSend) {
		const ch = s.channels[m.channelId]
		if (ch?.joined && (!ch.lastReadId || ch.lastReadId < m.id)) {
			ch.lastReadId = m.id
			ch.unreadCount = 0
			ch.markedUnread = false
		}
	}
	if (m.threadId) s.threadDividers[m.threadId] = null
}

// Sends a pending message again with the same nonce, so the server returns the first post if it has one.
export function sendAgain(nonce: string) {
	if (localStorage.getItem(outboxPrefix() + nonce) === null) return discardSend(nonce)
	setState((s) => {
		s.pendingSends[nonce].late = false
		s.pendingSends[nonce].uncertain = false
	})
	void deliver(snapshot(state.pendingSends[nonce]), Date.now())
}

export function discardSend(nonce: string) {
	setState((s) => forgetSend(s, nonce))
}

export function pendingIds(channelId: string, threadId: string | null) {
	return Object.values(state.pendingSends)
		.filter((p) => p.channelId === channelId && (p.threadId === threadId || (!threadId && p.alsoSend)))
		.map((p) => p.nonce)
		.sort()
}

export function send(
	channelId: string,
	text: string,
	files: Attachment[],
	threadId: string | null,
	alsoSend: boolean,
	nonce = tid('n', 4),
) {
	const p = {
		nonce,
		channelId,
		text,
		files,
		threadId,
		alsoSend,
		mirror: !!state.channels[channelId]?.mirror,
		late: false,
	}
	localStorage.setItem(outboxPrefix() + nonce, stringify(p, 'short'))
	setState((s) => void (s.pendingSends[nonce] = p))
	void deliver(p)
}

async function deliver(p: PendingSend, start = tidTime(p.nonce)) {
	const { channelId, text, files, threadId, alsoSend, nonce } = p
	const late = setTimeout(
		() =>
			setState((s) => {
				if (s.pendingSends[nonce]) s.pendingSends[nonce].late = true
			}),
		Math.max(0, 5000 - (Date.now() - start)),
	)
	const key = outboxPrefix() + nonce
	try {
		for (let delay = 1000; localStorage.getItem(key) !== null; delay = Math.min(delay * 2, 15_000)) {
			let m: Message
			try {
				m = await api<Message>(
					'POST',
					`/api/channels/${channelId}/messages`,
					{
						text,
						files,
						nonce,
						...(threadId && { threadId, alsoSend }),
					},
					!p.mirror,
				)
			} catch (e) {
				if (!state.pendingSends[nonce]) return
				if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) {
					setState((s) => void (s.pendingSends[nonce].refusal = e.message))
					localStorage.setItem(outboxPrefix() + nonce, stringify({ ...p, refusal: e.message }, 'short'))
					return
				}
				if (p.mirror) {
					setState((s) => {
						s.pendingSends[nonce].late = true
						s.pendingSends[nonce].uncertain = true
					})
					return
				}
				await new Promise((r) => setTimeout(r, delay))
				continue
			}
			setState((s) => {
				if (!s.messages[m.id]) applyDraft(s, { seq: 0, type: 'message', message: m })
				if (s.pendingSends[nonce]) confirmSend(s, m, nonce)
			})
			return
		}
	} finally {
		clearTimeout(late)
	}
}

export async function editMessage(id: string, text: string, files: Attachment[]) {
	const updated = await api<Message>('PATCH', `/api/messages/${id}`, { text, files })
	setState((s) => {
		upsertMessage(s, updated)
		if (s.editing === id) s.editing = null
	})
}

export async function deleteMessage(id: string) {
	const updated = await api<Message>('DELETE', `/api/messages/${id}`)
	setState((s) => {
		const wasPinned = !!s.messages[id]?.pinned
		upsertMessage(s, updated)
		const c = s.channels[updated.channelId]
		if (c && wasPinned && !updated.pinned) c.pinCount = Math.max(0, c.pinCount - 1)
		if (s.editing === id) s.editing = null
	})
}

export async function pinMessage(id: string) {
	const updated = await api<Message>('PUT', `/api/messages/${id}/pin`)
	setState((s) => {
		const wasPinned = !!s.messages[id]?.pinned
		upsertMessage(s, updated)
		const c = s.channels[updated.channelId]
		if (c && !wasPinned && updated.pinned) c.pinCount++
	})
	return updated
}

export async function unpinMessage(id: string) {
	const updated = await api<Message>('DELETE', `/api/messages/${id}/pin`)
	setState((s) => {
		const wasPinned = !!s.messages[id]?.pinned
		upsertMessage(s, updated)
		const c = s.channels[updated.channelId]
		if (c && wasPinned && !updated.pinned) c.pinCount = Math.max(0, c.pinCount - 1)
	})
	return updated
}

export async function getPins(channelId: string) {
	const { messages } = await api<{ messages: Message[] }>('GET', `/api/channels/${channelId}/pins`)
	return messages
}

export async function toggleReaction(m: Message, emoji: string) {
	const mine = m.reactions.some((r) => r.emoji === emoji && r.mine)
	const updated = await api<Message>(
		mine ? 'DELETE' : 'PUT',
		`/api/messages/${m.id}/reactions/${encodeURIComponent(emoji)}`,
	)
	setState((s) => upsertMessage(s, updated))
}

async function loadMessage(channelId: string, id: string, threadId?: string | null) {
	if (threadId) {
		await openingThread.get(threadId)
		if (!state.threads[threadId]?.ids.includes(id)) await openThread(threadId, id)
	} else {
		await opening.get(channelId)
		if (!state.timelines[channelId]?.ids.includes(id)) await loadLatest(channelId, id)
	}
}

export async function showMessage(channelId: string, id: string, threadId?: string | null) {
	await loadMessage(channelId, id, threadId)
	highlightMessage(id, !!threadId)
}

let highlightFrame: number
let highlightTimer: ReturnType<typeof setTimeout>
function highlightMessage(id: string, inThread: boolean) {
	setState((s) => void (s.highlight = { id, inThread }))
	clearTimeout(highlightTimer)
	cancelAnimationFrame(highlightFrame)
	highlightFrame = requestAnimationFrame(() => {
		highlightTimer = setTimeout(() => setState((s) => void (s.highlight = null)), 2000)
	})
}

// Jumps the channel timeline to a message from a thread (root or broadcast reply); closes the thread on narrow screens.
export function openInChannel(channelId: string, id: string) {
	if (matchMedia('(max-width: 48em)').matches && threadOf(state.path)) closeThread()
	void showMessage(channelId, id)
}

// --- Read positions ---

// First non-deleted, non-system message after dividerAfterId in a timeline; null when there is no divider.
export function firstUnreadId(ids: string[], dividerAfterId: string | null | undefined) {
	if (dividerAfterId === null || dividerAfterId === undefined) return null
	for (const id of ids) {
		if (id <= dividerAfterId) continue
		const m = state.messages[id]
		if (m && !m.kind && !m.deletedAt) return id
	}
	return null
}

// Marks a channel read (optionally keeping the in-session "New" divider visible), or marks it unread from a message.
export async function markChannelRead(
	channelId: string,
	opts: { messageId?: string; unreadFrom?: string; keepDivider?: boolean } = {},
) {
	if (!state.me || !state.channels[channelId]?.joined) return
	const body: Record<string, string> = {}
	if (opts.messageId) body.messageId = opts.messageId
	if (opts.unreadFrom) body.unreadFrom = opts.unreadFrom
	const { channel } = await api<{ channel: Channel }>('PUT', `/api/channels/${channelId}/read`, body)
	setState((s) => {
		upsertChannel(s, channel)
		if (opts.unreadFrom) s.channelDividers[channelId] = channel.lastReadId
		else if (!opts.keepDivider) s.channelDividers[channelId] = null
	})
}

// Marks a watched thread read (optionally keeping the in-session "New" divider), or marks it unread from a reply.
export async function markThreadRead(
	threadId: string,
	opts: { messageId?: string; unreadFrom?: string; keepDivider?: boolean } = {},
) {
	if (!state.me) return
	const body: Record<string, string> = {}
	if (opts.messageId) body.messageId = opts.messageId
	if (opts.unreadFrom) body.unreadFrom = opts.unreadFrom
	const { channel, read } = await api<{ channel: Channel; read: ThreadRead }>(
		'PUT',
		`/api/messages/${threadId}/read`,
		body,
	)
	setState((s) => {
		upsertChannel(s, channel)
		applyThreadRead(s, read)
		if (opts.unreadFrom) s.threadDividers[read.threadId] = read.lastReadId
		else if (!opts.keepDivider) s.threadDividers[read.threadId] = null
	})
}

export function clearLocalDivider(channelId: string | null, threadId: string | null) {
	setState((s) => {
		if (threadId) s.threadDividers[threadId] = null
		else if (channelId) s.channelDividers[channelId] = null
	})
}

// --- Status ---

// A status as shown now: null once it has expired.
export const shownStatus = (st: Status | null | undefined) =>
	st && (!st.expiresAt || Date.parse(st.expiresAt) > state.now) ? st : null

export async function setStatus(text: string, emoji: string, expiresAt: string | null) {
	const { status } = await api<{ status: Status }>('PUT', '/api/me/status', {
		text,
		emoji: emoji || undefined,
		expiresAt: expiresAt ?? undefined,
	})
	setState((s) => applyStatus(s, s.me!.id, status))
}

export async function clearStatus() {
	await api('DELETE', '/api/me/status')
	setState((s) => applyStatus(s, s.me!.id, null))
}

// --- Profile photo & profile ---

export async function setPhoto(file: string) {
	const { user } = await api<{ user: Profile }>('PUT', '/api/me/photo', { file })
	setState((s) => applyUser(s, user))
}

export async function removePhoto() {
	await api('DELETE', '/api/me/photo')
	setState((s) => applyUser(s, { ...structuredClone(snapshot(s.me!)), photo: null, photoLarge: null }))
}

const loadingProfiles = new Map<string, Promise<Profile | null>>()

export function loadProfile(username: string, force = false): Promise<Profile | null> {
	const key = username.trim().toLowerCase()
	if (!key) return Promise.resolve(null)
	if (!force && state.profiles[key]) return Promise.resolve(state.profiles[key]!)
	const existing = loadingProfiles.get(key)
	if (existing) return existing
	const p = api<{ user: Profile }>('GET', `/api/users/${encodeURIComponent(key)}`)
		.then(({ user }) => {
			setState((s) => applyUser(s, user))
			return user
		})
		.catch((e) => {
			setState((s) => void (s.profileErrors[key] = (e as Error).message || 'Profile not found.'))
			return null
		})
		.finally(() => loadingProfiles.get(key) === p && loadingProfiles.delete(key))
	loadingProfiles.set(key, p)
	return p
}

export function openProfile(username: string) {
	const key = username.trim().toLowerCase()
	if (!key || key.startsWith('deleted-')) return
	if (state.profile === key) {
		loadProfile(key)
		return
	}
	const url = urlWithProfile(key)
	slide(() => {
		if (state.profile) history.replaceState(history.state, '', url)
		else history.pushState({ profile: true }, '', url)
		setState((s) => void (s.profile = key))
	})
	loadProfile(key)
}

export function closeProfile() {
	if (!state.profile) return
	if (history.state?.profile) {
		history.back()
		return
	}
	slide(() => {
		history.replaceState(null, '', urlWithProfile(null))
		setState((s) => void (s.profile = null))
	})
}

export async function updateProfile(data: {
	displayName: string
	title: string
	timezone: string
	fields: ProfileField[]
}) {
	const { user } = await api<{ user: Profile }>('PUT', '/api/me/profile', data)
	setState((s) => applyUser(s, user))
	return user
}

let confirmed: Preferences = { clock: 'auto', chatStyle: defaults }
let preferenceSeq = 0
let saving = false
let queued: Partial<Preferences> | undefined
function receivePreferences(s: State, seq: number, value: Preferences) {
	if (seq < preferenceSeq) return
	preferenceSeq = seq
	confirmed = value
	if (!saving) Object.assign(s, value)
}
export async function savePreferences(change: Partial<Preferences>) {
	setState((s) => {
		Object.assign(s, change)
	})
	queued = { ...queued, ...change }
	if (saving) return
	saving = true
	while (queued) {
		const update = queued
		queued = undefined
		try {
			const { seq, preferences } = await api<{ seq: number; preferences: Preferences }>(
				'PATCH',
				'/api/me/preferences',
				update,
			)
			setState((s) => receivePreferences(s, seq, preferences))
		} catch (e) {
			toast((e as Error).message)
		}
	}
	saving = false
	setState((s) => {
		Object.assign(s, confirmed)
	})
}
