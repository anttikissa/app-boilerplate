// The change log and live updates: every write records a change; catch-up (GET /api/changes) and
// server-sent event streams (GET /api/events) read it with the reader's permissions.
import { parse } from '../shared/ason'
import type { Preferences } from '../shared/preferences'
import type { Change } from '../shared/chat'
import { channel, channelAfterLeaving, customEmojiItem, message, threadReadState, visibleSql } from './chat'
import { db } from './db'
import { badge } from './activity'
import { user } from './status'

type Row = {
	seq: number
	type: Change['type']
	item_id: string
	channel_id: string | null
	user_id: string | null
	created: number
	renamed: number
}

// created marks the message change that adds the message; renamed, the user change that renames the user.
export function record(
	type: Change['type'],
	itemId: string,
	channelId: string | null,
	userId: string | null = null,
	{ created = false, renamed = false } = {},
) {
	db.query('INSERT INTO changes (type, item_id, channel_id, user_id, created, renamed) VALUES (?, ?, ?, ?, ?, ?)').run(
		type,
		itemId,
		channelId,
		userId,
		created ? 1 : 0,
		renamed ? 1 : 0,
	)
	queueMicrotask(wake)
}

export function preferences(id: string) {
	const raw = db
		.query<{ preferences: string | null }, [string]>('SELECT preferences FROM users WHERE id = ?')
		.get(id)!.preferences
	return raw ? (parse(raw) as Preferences) : null
}
export const lastSeq = () =>
	db.query<{ seq: number }, []>('SELECT coalesce(max(seq), 0) AS seq FROM changes').get()!.seq

// User and custom emoji changes reach everyone, channel changes those who may see the channel, member changes
// only the member, message changes the channel's members. Built on first use: chat.ts imports this module.
const visible = () =>
	db.query<Row, [string, number, number]>(
		`SELECT seq, type, item_id, channel_id, user_id, created, renamed FROM changes WHERE seq > ?2 AND (type = 'user'
	OR type = 'emoji'
	OR (type = 'channel' AND channel_id IN (SELECT c.id FROM channels c WHERE ${visibleSql}))
	OR (type IN ('member','thread_read','preferences') AND user_id = ?1)
	OR (type = 'message' AND channel_id IN (SELECT channel_id FROM members WHERE user_id = ?1)))
	ORDER BY seq LIMIT ?3`,
	)

// The changes after `since` that the viewer may see, each with the item as it is now. `seq` is the
// cursor for the next call; `more` says another call has more.
export function changes(since: number, viewer: string, limit = 500) {
	return db.transaction(() => {
		const end = lastSeq()
		const rows = visible().all(viewer, since, limit)
		const more = rows.length === limit
		const out: Change[] = []
		for (const r of rows) {
			if (r.type === 'message')
				out.push({
					seq: r.seq,
					type: 'message',
					message: message(r.item_id, viewer),
					...(r.created ? { created: true } : {}),
				})
			else if (r.type === 'member')
				out.push({ seq: r.seq, type: 'member', channel: channelAfterLeaving(r.item_id, viewer), userId: r.user_id! })
			else if (r.type === 'preferences')
				out.push({ seq: r.seq, type: 'preferences', preferences: preferences(viewer)! })
			else if (r.type === 'thread_read')
				out.push({ seq: r.seq, type: 'thread_read', read: threadReadState(r.item_id, viewer) })
			else if (r.type === 'user')
				out.push({ seq: r.seq, type: 'user', user: user(r.item_id), ...(r.renamed ? { renamed: true } : {}) })
			else if (r.type === 'emoji') out.push({ seq: r.seq, type: 'emoji', ...customEmojiItem(r.item_id) })
			else out.push({ seq: r.seq, type: 'channel', channel: channel(r.item_id, viewer) })
		}
		return { changes: out, seq: more ? rows.at(-1)!.seq : end, more }
	})()
}

type Stream = {
	user: string
	session: string
	cursor: number
	expiresAt: number | null
	encode(v: unknown): string
	send(text: string): void
	close(): void
}
const streams = new Set<Stream>()

export const openStreams = () => streams.size

function wake() {
	for (const s of streams) pump(s)
}

function pump(s: Stream) {
	if (s.expiresAt && s.expiresAt <= Date.now()) return s.close()
	let changed = false
	for (;;) {
		const page = changes(s.cursor, s.user)
		for (const c of page.changes) s.send(`id: ${c.seq}\ndata: ${s.encode(c)}\n\n`)
		s.cursor = page.seq
		if (page.changes.length) changed = true
		if (!page.more) break
	}
	if (changed) s.send(`event: badge\ndata: ${badge(s.user)}\n\n`)
}

// An event stream: first a hello with the server version and the newest seq, then every visible change
// after `since` (or after now), each with its seq as the event id. It ends when its session expires or is
// revoked, or when the client leaves; then it calls `ended`.
export function stream(
	user: string,
	session: string,
	expiresAt: number | null,
	since: number | null,
	version: string,
	encode: (v: unknown) => string,
	ended: () => void,
) {
	let s: Stream
	return new ReadableStream<string>({
		start(controller) {
			s = {
				user,
				session,
				cursor: since ?? lastSeq(),
				expiresAt,
				encode,
				send: (text) => controller.enqueue(text),
				close: () => {
					streams.delete(s)
					controller.close()
					ended()
				},
			}
			controller.enqueue(
				`retry: 2000\nevent: hello\ndata: ${encode({ version, seq: lastSeq(), badge: badge(user) })}\n\n`,
			)
			streams.add(s)
			pump(s)
			if (expiresAt) setTimeout(() => streams.has(s) && s.close(), Math.max(0, expiresAt - Date.now()))
		},
		cancel() {
			streams.delete(s)
			ended()
		},
	})
}

// Ends the streams of some sessions, after they are revoked.
export function closeSessions(ids: string[]) {
	for (const s of streams) if (ids.includes(s.session)) s.close()
}

export function closeAll() {
	for (const s of streams) s.close()
}

// Proxies drop a silent connection; a comment line every 20 s keeps it open.
setInterval(() => {
	for (const s of streams) s.send(': ping\n\n')
}, 20_000).unref()
