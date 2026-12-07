// The web client's state: one Solid store keyed by id, the actions that change it and the live sync that
// keeps it current. Views only read it and call actions.
import { createStore } from 'solid-js'
import type { Change, Channel, Message, Session, User } from '../shared/chat'
import { tid } from '../shared/tid'
import { api } from './api'

declare const BUILD_VERSION: string

export type Clock = 'auto' | '12' | '24'
type Timeline = { ids: string[]; before: string | null }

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
	highlight: null as string | null,
	clock: (localStorage.getItem('clock') ?? 'auto') as Clock,
})

export const buildVersion = BUILD_VERSION
export const channelOf = (path: string) => /^\/c\/([0-9a-z]+)$/.exec(path)?.[1] ?? null

// --- Navigation ---

export function navigate(path: string, replace = false) {
	if (path === state.path) return
	history[replace ? 'replaceState' : 'pushState'](null, '', path)
	setState((s) => {
		s.path = path
		s.replyTo = null
	})
	const id = channelOf(path)
	if (id) openChannel(id)
}
addEventListener('popstate', () => {
	setState((s) => void (s.path = location.pathname))
	const id = channelOf(location.pathname)
	if (id) openChannel(id)
})

// --- Startup and sync ---

// Signs in from the session cookie and loads the first state without a gap: the change cursor first, then
// the lists, then the live stream from that cursor.
export async function start() {
	try {
		const me = await api<{ user: User; session: Session }>('GET', '/api/me')
		setState((s) => {
			s.me = me.user
			s.session = me.session
		})
	} catch {
		return false
	}
	const { seq } = await api<{ seq: number }>('GET', '/api/version')
	const { channels } = await api<{ channels: Channel[] }>('GET', '/api/channels')
	setState((s) => {
		for (const c of channels) s.channels[c.id] = c
	})
	listen(seq)
	const id = channelOf(state.path)
	if (id) await openChannel(id)
	return true
}

let lastSeq = 0
function listen(since: number) {
	lastSeq = since
	const events = new EventSource(`/api/events?since=${since}`)
	events.addEventListener('hello', (e) => {
		const hello = JSON.parse(e.data) as { version: string }
		setState((s) => {
			s.connected = true
			s.serverVersion = hello.version
		})
	})
	events.onmessage = (e) => {
		const change = JSON.parse(e.data) as Change
		apply(change)
		lastSeq = change.seq
	}
	events.onerror = async () => {
		setState((s) => void (s.connected = false))
		// EventSource reconnects by itself after a network error; it gives up only on an HTTP error.
		if (events.readyState !== EventSource.CLOSED) return
		await api('GET', '/api/me').catch(() => {})
		setTimeout(() => listen(lastSeq), 2000)
	}
}

// A session revoked or expired while the app runs: start over at the login screen.
addEventListener('loggedout', () => state.me && location.assign('/'))

function apply(c: Change) {
	setState((s) => {
		if (c.type === 'message') {
			const m = c.message
			s.messages[m.id] = m
			const t = s.timelines[m.channelId]
			if (t && !t.ids.includes(m.id) && (t.before === null || m.id > t.ids[0])) {
				const i = t.ids.findIndex((id) => id > m.id)
				t.ids.splice(i === -1 ? t.ids.length : i, 0, m.id)
			}
			return
		}
		s.channels[c.channel.id] = c.channel
	})
}

// --- Channels ---

export async function openChannel(id: string) {
	const channel = state.channels[id] ?? (await api<Channel>('GET', `/api/channels/${id}`).catch(() => null))
	if (!channel) return
	setState((s) => void (s.channels[id] = channel))
	if (channel.joined && state.timelines[id]) return
	await loadLatest(id)
}

async function loadLatest(id: string) {
	const page = await api<{ messages: Message[]; before: string | null }>('GET', `/api/channels/${id}/messages`)
	setState((s) => {
		for (const m of page.messages) s.messages[m.id] = m
		s.timelines[id] = { ids: page.messages.map((m) => m.id), before: page.before }
	})
}

// Loads the next older page of a channel's history. False when it reached the first message.
export async function loadOlder(id: string) {
	const t = state.timelines[id]
	if (t && t.before === null) return false
	const q = t ? `?before=${t.before}` : ''
	const page = await api<{ messages: Message[]; before: string | null }>('GET', `/api/channels/${id}/messages${q}`)
	setState((s) => {
		for (const m of page.messages) s.messages[m.id] = m
		const ids = page.messages.map((m) => m.id)
		const old = s.timelines[id]
		s.timelines[id] = { ids: [...ids, ...(old?.ids ?? []).filter((x) => !ids.includes(x))], before: page.before }
	})
	return page.before !== null
}

export async function createChannel(name: string) {
	const c = await api<Channel>('POST', '/api/channels', { name })
	setState((s) => {
		s.channels[c.id] = c
		s.timelines[c.id] = { ids: [], before: null }
	})
	navigate(`/c/${c.id}`)
}

export async function join(id: string) {
	const c = await api<Channel>('PUT', `/api/channels/${id}/members/me`)
	setState((s) => void (s.channels[id] = c))
	await loadLatest(id)
}

export async function leave(id: string) {
	const c = await api<Channel>('DELETE', `/api/channels/${id}/members/me`)
	setState((s) => {
		s.channels[id] = c
		if (s.replyTo && s.messages[s.replyTo]?.channelId === id) s.replyTo = null
	})
}

// --- Messages ---

// Sends a message. A retry after a lost answer reuses the nonce, so the server keeps one copy.
export async function send(channelId: string, text: string, replyTo: string | null) {
	const nonce = tid('n', 4)
	for (let attempt = 0; ; attempt++) {
		try {
			const m = await api<Message>('POST', `/api/channels/${channelId}/messages`, { text, replyTo, nonce })
			apply({ seq: 0, type: 'message', message: m })
			return
		} catch (e) {
			if ((e as { code?: string }).code !== 'offline' || attempt >= 4) throw e
			await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
		}
	}
}

export async function toggleReaction(m: Message, emoji: string) {
	const mine = m.reactions.some((r) => r.emoji === emoji && r.mine)
	const updated = await api<Message>(
		mine ? 'DELETE' : 'PUT',
		`/api/messages/${m.id}/reactions/${encodeURIComponent(emoji)}`,
	)
	setState((s) => void (s.messages[m.id] = updated))
}

// Shows the original of a reply: loads older pages until it is in the timeline, then highlights it.
export async function showOriginal(channelId: string, id: string) {
	while (!state.timelines[channelId]?.ids.includes(id) && (await loadOlder(channelId))) {}
	setState((s) => void (s.highlight = id))
	setTimeout(() => setState((s) => void (s.highlight = s.highlight === id ? null : s.highlight)), 2000)
}

export function setClock(clock: Clock) {
	localStorage.setItem('clock', clock)
	setState((s) => void (s.clock = clock))
}
