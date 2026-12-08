// The web client's state: one Solid store keyed by id, the actions that change it and the live sync that
// keeps it current. Views only read it and call actions.
import { createStore, reconcile } from 'solid-js'
import type { Attachment, Change, Channel, Message, Session, Status, User } from '../shared/chat'
import { tid } from '../shared/tid'
import { api } from './api'

declare const BUILD_VERSION: string

export type Clock = 'auto' | '12' | '24'
// before: the cursor for older messages, after: for newer ones; null when the ids reach the first or the newest
// message. A timeline opened far back at a message has an after cursor until the reader reaches the newest.
type Timeline = { ids: string[]; before: string | null; after: string | null }
type Page = { messages: Message[]; before: string | null; after: string | null }

export const [state, setState] = createStore({
	me: null as User | null,
	session: null as Session | null,
	channels: {} as Record<string, Channel>,
	messages: {} as Record<string, Message>,
	timelines: {} as Record<string, Timeline>,
	path: location.pathname,
	serverVersion: BUILD_VERSION,
	updateHidden: false,
	connected: true,
	replyTo: null as string | null,
	editing: null as string | null,
	highlight: null as string | null,
	// The text in the search field, kept in the URL as /search?q=; while it has words, results fill the main pane.
	search: searchOf(location),
	clock: (localStorage.getItem('clock') ?? 'auto') as Clock,
	// The time, each half minute, so expired statuses disappear.
	now: Date.now(),
})
setInterval(() => setState((s) => void (s.now = Date.now())), 30_000)
type State = typeof state

export const buildVersion = BUILD_VERSION
export function searchOf(at: Location) {
	return at.pathname === '/search' ? (new URLSearchParams(at.search).get('q') ?? '') : ''
}
export const channelOf = (path: string) => /^\/c\/([0-9a-z]+)$/.exec(path)?.[1] ?? null

// --- Navigation ---

export function navigate(path: string, replace = false) {
	if (path === state.path) return
	history[replace ? 'replaceState' : 'pushState'](null, '', path)
	setState((s) => {
		s.path = path
		s.search = ''
		s.replyTo = null
		s.editing = null
	})
	const id = channelOf(path)
	if (id) openChannel(id)
}
addEventListener('popstate', () => {
	setState((s) => {
		s.path = location.pathname
		s.search = searchOf(location)
		s.editing = null
	})
	const id = channelOf(location.pathname)
	if (id) openChannel(id)
})

// --- Startup and sync ---

// Signs in from the session cookie and loads the first state without a gap: the change cursor first, then
// the lists, then the live stream from that cursor. When signed out on a public server, loads public
// channels for read-only guest browsing instead of blocking behind a login wall.
export async function start(): Promise<'signedIn' | 'guest' | 'auth'> {
	try {
		const me = await api<{ user: User; session: Session }>('GET', '/api/me')
		setState((s) => {
			s.me = me.user
			s.session = me.session
		})
	} catch {
		const info = await api<{ seq: number; version: string; crawlable?: boolean }>('GET', '/api/version').catch(
			() => null,
		)
		if (!info?.crawlable) return 'auth'
		const { channels } = await api<{ channels: Channel[] }>('GET', '/api/channels').catch(() => ({
			channels: [] as Channel[],
		}))
		setState((s) => {
			s.serverVersion = info.version
			for (const c of channels) upsertChannel(s, c)
		})
		if (state.path === '/' && channels.length && !matchMedia('(max-width: 40em)').matches) {
			const first = `/c/${channels[0].id}`
			history.replaceState(null, '', first)
			setState((s) => void (s.path = first))
		}
		const id = channelOf(state.path)
		if (id) await openChannel(id)
		return 'guest'
	}
	const [{ seq, version }, { status }] = await Promise.all([
		api<{ seq: number; version: string }>('GET', '/api/version'),
		api<{ status: Status | null }>('GET', '/api/me/status'),
	])
	setState((s) => void (s.me!.status = status))
	const { channels } = await api<{ channels: Channel[] }>('GET', '/api/channels')
	setState((s) => {
		s.serverVersion = version
		for (const c of channels) upsertChannel(s, c)
	})
	listen(seq)
	const id = channelOf(state.path)
	if (id) await openChannel(id)
	return 'signedIn'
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
				const page = await api<{ changes: Change[]; seq: number; more: boolean }>(
					'GET',
					`/api/changes?since=${lastSeq}`,
				)
				if (page.changes.length) {
					setState((s) => {
						for (const c of page.changes) applyDraft(s, c)
					})
				}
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

function listen(since: number) {
	lastSeq = Math.max(lastSeq, since)
	const events = new EventSource(`/api/events?since=${lastSeq}`)
	events.addEventListener('hello', (e) => {
		const hello = JSON.parse(e.data) as { version: string; seq: number }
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
		setState((s) => void (s.connected = false))
		// EventSource reconnects by itself after a network error; it gives up only on an HTTP error.
		if (events.readyState !== EventSource.CLOSED) return
		await api('GET', '/api/me').catch(() => {})
		setTimeout(() => listen(lastSeq), 2000)
	}
}

document.addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'visible' && state.me) catchUp()
})
addEventListener('online', () => {
	if (state.me) catchUp()
})

// A session revoked or expired while the app runs: start over at the login screen.
addEventListener('loggedout', () => state.me && location.assign('/'))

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
}

function applyDraft(s: State, c: Change) {
	if (c.type === 'message') {
		const m = c.message
		const t = s.timelines[m.channelId]
		if (s.messages[m.id]) {
			reconcile(m, 'emoji')(s.messages[m.id])
			if (m.deletedAt && s.editing === m.id) s.editing = null
			if (m.deletedAt && s.replyTo === m.id) s.replyTo = null
			return
		}
		if (!t) return
		// A timeline opened far back skips newer messages; they load when the reader scrolls down to them.
		if ((t.before === null || !t.ids.length || m.id > t.ids[0]) && (t.after === null || m.id < t.after)) {
			s.messages[m.id] = m
			const i = t.ids.findIndex((id) => id > m.id)
			t.ids.splice(i === -1 ? t.ids.length : i, 0, m.id)
		}
		return
	}
	if (c.type === 'user')
		return (applyStatus(s, c.user.id, c.user.status ?? null), applyPhoto(s, c.user.id, c.user.photo ?? null))
	upsertChannel(s, c.channel)
}

function applyStatus(s: State, userId: string, status: Status | null) {
	if (s.me?.id === userId) s.me.status = status
	for (const m of Object.values(s.messages)) if (m.author.id === userId) m.author.status = status
}

// --- Channels ---

// The channel opens in flight, so a jump to a message waits for its channel's first page.
const opening = new Map<string, Promise<void>>()

export function openChannel(id: string) {
	const p = (async () => {
		const channel = state.channels[id] ?? (await api<Channel>('GET', `/api/channels/${id}`).catch(() => null))
		if (!channel) return
		setState((s) => upsertChannel(s, channel))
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

export async function createChannel(name: string, isPrivate: boolean) {
	const c = await api<Channel>('POST', '/api/channels', { name, private: isPrivate })
	setState((s) => {
		upsertChannel(s, c)
		s.timelines[c.id] = { ids: [], before: null, after: null }
	})
	navigate(`/c/${c.id}`)
}

export async function renameChannel(id: string, name: string) {
	const c = await api<Channel>('PATCH', `/api/channels/${id}`, { name })
	setState((s) => upsertChannel(s, c))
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

export async function leave(id: string) {
	const c = await api<Channel>('DELETE', `/api/channels/${id}/members/me`)
	setState((s) => {
		upsertChannel(s, c)
		if (s.replyTo && s.messages[s.replyTo]?.channelId === id) s.replyTo = null
		if (s.editing && s.messages[s.editing]?.channelId === id) s.editing = null
	})
}

// --- Messages ---

// Sends a message. A retry after a lost answer reuses the nonce, so the server keeps one copy.
export async function send(channelId: string, text: string, files: Attachment[], replyTo: string | null) {
	const nonce = tid('n', 4)
	for (let attempt = 0; ; attempt++) {
		try {
			const m = await api<Message>('POST', `/api/channels/${channelId}/messages`, { text, files, replyTo, nonce })
			// Sending from far back returns to the newest messages, where the new one shows.
			if (state.timelines[channelId]?.after) await loadLatest(channelId)
			setState((s) => applyDraft(s, { seq: 0, type: 'message', message: m }))
			return
		} catch (e) {
			if ((e as { code?: string }).code !== 'offline' || attempt >= 4) throw e
			await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
		}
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
		if (s.replyTo === id) s.replyTo = null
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

// Shows a message in its channel's timeline and highlights it; one far back opens the page around it.
export async function showMessage(channelId: string, id: string) {
	await opening.get(channelId)
	if (!state.timelines[channelId]?.ids.includes(id)) await loadLatest(channelId, id)
	setState((s) => void (s.highlight = id))
	setTimeout(() => setState((s) => void (s.highlight = s.highlight === id ? null : s.highlight)), 2000)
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

// --- Profile photo ---

function applyPhoto(s: State, userId: string, photo: string | null) {
	if (s.me?.id === userId) s.me.photo = photo
	for (const m of Object.values(s.messages)) if (m.author.id === userId) m.author.photo = photo
}

export async function setPhoto(file: string) {
	await api('PUT', '/api/me/photo', { file })
	setState((s) => applyPhoto(s, s.me!.id, file))
}

export async function removePhoto() {
	await api('DELETE', '/api/me/photo')
	setState((s) => applyPhoto(s, s.me!.id, null))
}

export function setClock(clock: Clock) {
	localStorage.setItem('clock', clock)
	setState((s) => void (s.clock = clock))
}
