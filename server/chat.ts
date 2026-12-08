// The example app: channels, membership, messages, replies and reactions. Every write adds to the change log.
import {
	type Attachment,
	type Channel,
	type Message,
	type MessageKind,
	mentionPattern,
	summaryOf,
} from '../shared/chat'
import { parse, stringify } from '../shared/ason'
import { messageProblem } from '../shared/rules'
import { tid } from '../shared/tid'
import { iso } from './auth'
import { db } from './db'
import { fail } from './http'
import { type StatusRow, statusOf } from './status'
import { record } from './sync'

type ChannelRow = {
	id: string
	name: string
	private: number
	created_at: number
	member_count: number
	pin_count: number
	joined: number
}

const channelSql = `SELECT c.id, c.name, c.private, c.created_at,
	(SELECT count(*) FROM members WHERE channel_id = c.id) AS member_count,
	(SELECT count(*) FROM messages WHERE channel_id = c.id AND pinned_at IS NOT NULL AND deleted_at IS NULL) AS pin_count,
	EXISTS (SELECT 1 FROM members WHERE channel_id = c.id AND user_id = ?1) AS joined
	FROM channels c`

const toChannel = (c: ChannelRow): Channel => ({
	id: c.id,
	name: c.name,
	createdAt: iso(c.created_at),
	memberCount: c.member_count,
	pinCount: c.pin_count,
	joined: !!c.joined,
	private: !!c.private,
})

// The SQL condition that user ?1 may see channel c: it is open, or they are a member. Every read of a
// channel, its messages or its files goes through it.
export const visibleSql = '(NOT c.private OR EXISTS (SELECT 1 FROM members WHERE channel_id = c.id AND user_id = ?1))'

const canSee = (channelId: string, viewer: string | null) =>
	!!db.query(`SELECT 1 FROM channels c WHERE c.id = ?2 AND ${visibleSql}`).get(viewer, channelId)

const notFound = () => fail(404, 'channel_not_found', 'No channel has this id. List channels with GET /api/channels.')

export function channel(id: string, viewer: string) {
	const row = db.query<ChannelRow, [string, string]>(`${channelSql} WHERE c.id = ?2 AND ${visibleSql}`).get(viewer, id)
	return row ? toChannel(row) : notFound()
}

// A channel even if the viewer may no longer see it, for the answer and change that tell them they left it.
export function channelAfterLeaving(id: string, viewer: string) {
	return toChannel(db.query<ChannelRow, [string, string]>(`${channelSql} WHERE c.id = ?2`).get(viewer, id)!)
}

// Every channel the viewer may see, by name; q keeps those whose name contains it.
export function channels(viewer: string, q = '') {
	return db
		.query<ChannelRow, [string, string]>(
			`${channelSql} WHERE instr(lower(c.name), lower(?2)) AND ${visibleSql} ORDER BY c.name`,
		)
		.all(viewer, q)
		.map(toChannel)
}

export function createChannel(viewer: string, name: string, isPrivate = false) {
	if (db.query('SELECT 1 FROM channels WHERE name = ?').get(name))
		fail(409, 'taken', 'A channel has this name. Join it, or pick another name.', { field: 'name' })
	const id = tid('c')
	db.transaction(() => {
		db.query('INSERT INTO channels (id, name, private, created_at) VALUES (?, ?, ?, ?)').run(
			id,
			name,
			isPrivate ? 1 : 0,
			Date.now(),
		)
		db.query('INSERT INTO members (channel_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, viewer, Date.now())
		record('channel', id, id)
		record('member', id, id, viewer)
		system(id, viewer, 'created')
	})()
	return channel(id, viewer)
}

export function join(id: string, viewer: string) {
	channel(id, viewer)
	db.transaction(() => {
		const added = db
			.query('INSERT OR IGNORE INTO members (channel_id, user_id, joined_at) VALUES (?, ?, ?)')
			.run(id, viewer, Date.now())
		if (!added.changes) return
		record('channel', id, id)
		record('member', id, id, viewer)
		system(id, viewer, 'joined')
	})()
	return channel(id, viewer)
}

export function leave(id: string, viewer: string) {
	channel(id, viewer)
	db.transaction(() => {
		if (!db.query('DELETE FROM members WHERE channel_id = ? AND user_id = ?').run(id, viewer).changes) return
		record('channel', id, id)
		record('member', id, id, viewer)
		system(id, viewer, 'left')
	})()
	return channelAfterLeaving(id, viewer)
}

// A member adds another user; in a private channel, this is the only way in.
export function addMember(id: string, viewer: string, username: string) {
	requireMember(id, viewer)
	const user = db
		.query<{ id: string; username: string; display_name: string | null }, [string]>(
			'SELECT id, username, display_name FROM users WHERE username = ?',
		)
		.get(username)
	if (!user) fail(404, 'user_not_found', 'No user has this username.', { field: 'username' })
	db.transaction(() => {
		const added = db
			.query('INSERT OR IGNORE INTO members (channel_id, user_id, joined_at) VALUES (?, ?, ?)')
			.run(id, user.id, Date.now())
		if (!added.changes) return
		record('channel', id, id)
		record('member', id, id, user.id)
		system(id, viewer, 'added', user.display_name ?? user.username)
	})()
	return channel(id, viewer)
}

export function renameChannel(id: string, viewer: string, name: string) {
	const current = requireMember(id, viewer)
	if (current.name === name) return current
	if (db.query('SELECT 1 FROM channels WHERE name = ? AND id != ?').get(name, id))
		fail(409, 'taken', 'A channel has this name. Pick another name.', { field: 'name' })
	db.transaction(() => {
		db.query('UPDATE channels SET name = ? WHERE id = ?').run(name, id)
		record('channel', id, id)
		system(id, viewer, 'renamed', name)
	})()
	return channel(id, viewer)
}

export function requireMember(channelId: string, viewer: string) {
	const c = channel(channelId, viewer)
	if (!c.joined) fail(403, 'not_member', 'Join this channel first: PUT /api/channels/<id>/members/me.')
	return c
}

// Adds a system message that says what the user did in the channel.
function system(channelId: string, userId: string, kind: MessageKind, text = '') {
	const id = tid('m')
	db.query(
		'INSERT INTO messages (id, channel_id, user_id, kind, text, nonce, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
	).run(id, channelId, userId, kind, text, id, Date.now())
	record('message', id, channelId)
}

type MessageRow = StatusRow & {
	id: string
	channel_id: string
	user_id: string
	username: string
	display_name: string | null
	photo: string | null
	kind: MessageKind | null
	text: string
	files: string | null
	created_at: number
	edited_at: number | null
	deleted_at: number | null
	pinned_at: number | null
	pinned_by: string | null
	pinned_username: string | null
	pinned_display_name: string | null
	reply_id: string | null
	reply_user_id: string | null
	reply_username: string | null
	reply_display_name: string | null
	reply_text: string | null
}

const messageSql = `SELECT m.id, m.channel_id, m.user_id, u.username, u.display_name, u.photo, u.status_text, u.status_emoji, u.status_expires_at, m.kind, m.text, m.files, m.created_at,
	m.edited_at, m.deleted_at, m.pinned_at, m.pinned_by, pu.username AS pinned_username, pu.display_name AS pinned_display_name,
	r.id AS reply_id, r.user_id AS reply_user_id, ru.username AS reply_username,
	ru.display_name AS reply_display_name,
	coalesce(m.reply_excerpt, r.text) AS reply_text
	FROM messages m JOIN users u ON u.id = m.user_id
	LEFT JOIN users pu ON pu.id = m.pinned_by
	LEFT JOIN messages r ON r.id = m.reply_to LEFT JOIN users ru ON ru.id = r.user_id`

const excerpt = (text: string) => (text.length > 100 ? text.slice(0, 99).trimEnd() + '…' : text)

function toMessages(rows: MessageRow[], viewer: string): Message[] {
	const reactions = db.query<{ emoji: string; count: number; mine: number }, [string, string]>(
		`SELECT emoji, count(*) AS count, max(user_id = ?2) AS mine FROM reactions WHERE message_id = ?1
		GROUP BY emoji ORDER BY min(created_at)`,
	)
	const mentions = db.query<{ id: string; username: string }, [string]>(
		'SELECT u.id, u.username FROM mentions JOIN users u ON u.id = mentions.user_id WHERE message_id = ?',
	)
	return rows.map((m) => ({
		id: m.id,
		channelId: m.channel_id,
		author: {
			id: m.user_id,
			username: m.username,
			displayName: m.display_name,
			photo: m.photo,
			status: statusOf(m),
		},
		kind: m.kind,
		text: m.deleted_at ? '' : m.text,
		files: m.deleted_at || !m.files ? [] : (parse(m.files) as Attachment[]),
		createdAt: iso(m.created_at),
		editedAt: m.edited_at ? iso(m.edited_at) : null,
		deletedAt: m.deleted_at ? iso(m.deleted_at) : null,
		pinned:
			!m.deleted_at && m.pinned_at && m.pinned_by
				? {
						by: { id: m.pinned_by, username: m.pinned_username!, displayName: m.pinned_display_name },
						at: iso(m.pinned_at),
					}
				: null,
		replyTo: m.reply_id
			? {
					id: m.reply_id,
					author: { id: m.reply_user_id!, username: m.reply_username!, displayName: m.reply_display_name },
					excerpt: excerpt(m.reply_text ?? ''),
				}
			: null,
		reactions: m.deleted_at
			? []
			: reactions.all(m.id, viewer).map((r) => ({ emoji: r.emoji, count: r.count, mine: !!r.mine })),
		mentions: m.deleted_at ? [] : mentions.all(m.id),
	}))
}

// A message in a channel the viewer may see.
export function message(id: string, viewer: string) {
	const row = db.query<MessageRow, [string]>(`${messageSql} WHERE m.id = ?`).get(id)
	if (!row || !canSee(row.channel_id, viewer)) fail(404, 'message_not_found', 'No message has this id.')
	return toMessages([row], viewer)[0]
}

// Ties each file to the first channel it is sent in, which decides who may open it.
function sendFiles(files: Attachment[], channelId: string) {
	const tie = db.query('UPDATE uploads SET channel_id = ? WHERE file = ? AND channel_id IS NULL')
	for (const f of files) tie.run(channelId, f.file)
}

// Who may open an uploaded file: anyone for a profile photo, a file from before uploads were recorded, or one
// sent in an open channel; only members for one sent in a private channel; only its uploader before it is sent.
export function mayOpen(file: string, viewer: string | null) {
	const u = db
		.query<{ user_id: string; channel_id: string | null }, [string]>(
			'SELECT user_id, channel_id FROM uploads WHERE file = ?',
		)
		.get(file)
	if (!u || db.query('SELECT 1 FROM users WHERE photo = ?').get(file)) return true
	return u.channel_id ? canSee(u.channel_id, viewer) : u.user_id === viewer
}

// Saves which users the text mentions as @username (any case), replacing earlier mentions.
export function saveMentions(messageId: string, text: string) {
	db.query('DELETE FROM mentions WHERE message_id = ?').run(messageId)
	const add = db.query(
		'INSERT OR IGNORE INTO mentions (message_id, user_id) SELECT ?, id FROM users WHERE username = ?',
	)
	for (const [, name] of text.matchAll(mentionPattern)) add.run(messageId, name)
}

// The channel's members, for @mention suggestions.
export function members(channelId: string, viewer: string) {
	channel(channelId, viewer)
	return db
		.query<StatusRow & { id: string; username: string; display_name: string | null; photo: string | null }, [string]>(
			`SELECT u.id, u.username, u.display_name, u.photo, u.status_text, u.status_emoji, u.status_expires_at
			FROM members m JOIN users u ON u.id = m.user_id WHERE m.channel_id = ? ORDER BY lower(u.username)`,
		)
		.all(channelId)
		.map((u) => ({
			id: u.id,
			username: u.username,
			displayName: u.display_name,
			photo: u.photo,
			status: statusOf(u),
		}))
}

// Messages by id, in the given order, for search results. Ids the viewer may not see must be left out first.
export function messagesById(ids: string[], viewer: string) {
	const get = db.query<MessageRow, [string]>(`${messageSql} WHERE m.id = ?`)
	return toMessages(
		ids.map((id) => get.get(id)!),
		viewer,
	)
}

// A page of history, oldest first: the newest messages; those before `before` or after `after`; or those
// around `around`, half before it and half from it on. `before` in the answer fetches the next older page and
// `after` the next newer one; null means the page reaches the first or the newest message.
export function history(
	channelId: string,
	viewer: string,
	limit: number,
	at: { before?: string | null; after?: string | null; around?: string | null } = {},
) {
	channel(channelId, viewer)
	const older = db.query<MessageRow, [string, string, number]>(
		`${messageSql} WHERE m.channel_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT ?`,
	)
	const newer = db.query<MessageRow, [string, string, number]>(
		`${messageSql} WHERE m.channel_id = ? AND m.id >= ? ORDER BY m.id LIMIT ?`,
	)
	let page: MessageRow[]
	if (at.around) {
		const half = Math.ceil(limit / 2)
		page = [...older.all(channelId, at.around, limit - half).reverse(), ...newer.all(channelId, at.around, half)]
	} else if (at.after)
		page = db
			.query<MessageRow, [string, string, number]>(
				`${messageSql} WHERE m.channel_id = ? AND m.id > ? ORDER BY m.id LIMIT ?`,
			)
			.all(channelId, at.after, limit)
	else page = older.all(channelId, at.before ?? '~', limit).reverse()
	const has = (sql: string, id: string) =>
		!!db.query(`SELECT 1 FROM messages WHERE channel_id = ? AND id ${sql} ?`).get(channelId, id)
	const first = page[0]?.id
	const last = page.at(-1)?.id
	return {
		messages: toMessages(page, viewer),
		before: first && has('<', first) ? first : null,
		after: last && has('>', last) ? last : null,
	}
}

// Posts a message once per (author, nonce): a retry with the same nonce returns the first message.
export function post(
	channelId: string,
	viewer: string,
	text: string,
	files: Attachment[],
	replyTo: string | null,
	nonce: string,
) {
	const existing = db
		.query<{ id: string }, [string, string]>('SELECT id FROM messages WHERE user_id = ? AND nonce = ?')
		.get(viewer, nonce)
	if (existing) return { message: message(existing.id, viewer), created: false }
	requireMember(channelId, viewer)
	let replyExcerpt: string | null = null
	if (replyTo) {
		const original = db
			.query<
				{ channel_id: string; kind: string | null; text: string; files: string | null; deleted_at: number | null },
				[string]
			>('SELECT channel_id, kind, text, files, deleted_at FROM messages WHERE id = ?')
			.get(replyTo)
		if (original?.channel_id !== channelId)
			fail(422, 'invalid', 'replyTo must be the id of a message in the same channel.', { field: 'replyTo' })
		if (original.kind) fail(409, 'system_message', 'System messages cannot be replied to.')
		if (original.deleted_at) fail(409, 'deleted', 'Deleted messages cannot be replied to.')
		replyExcerpt = excerpt(
			summaryOf({ text: original.text, files: original.files ? (parse(original.files) as Attachment[]) : [] }),
		)
	}
	const id = tid('m')
	db.transaction(() => {
		db.query(
			'INSERT INTO messages (id, channel_id, user_id, text, files, reply_to, reply_excerpt, nonce, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
		).run(
			id,
			channelId,
			viewer,
			text,
			files.length ? stringify(files, 'short') : null,
			replyTo,
			replyExcerpt,
			nonce,
			Date.now(),
		)
		saveMentions(id, text)
		sendFiles(files, channelId)
		record('message', id, channelId)
	})()
	return { message: message(id, viewer), created: true }
}

export function editMessage(messageId: string, viewer: string, text?: string, files?: Attachment[]) {
	const m = message(messageId, viewer)
	requireMember(m.channelId, viewer)
	if (m.author.id !== viewer) fail(403, 'forbidden', 'Only the message author can edit it.')
	if (m.kind) fail(409, 'system_message', 'System messages cannot be edited.')
	if (m.deletedAt) fail(409, 'deleted', 'Deleted messages cannot be edited.')
	const rawText = text ?? m.text
	const nextFiles = files ?? m.files
	const problem = messageProblem(rawText)
	if (problem && (!nextFiles.length || rawText.trim())) fail(422, 'invalid', problem, { field: 'text' })
	const nextText = rawText.trim() ? rawText : ''
	const nextFilesJson = nextFiles.length ? stringify(nextFiles, 'short') : null
	const prevFilesJson = m.files.length ? stringify(m.files, 'short') : null
	if (m.text === nextText && prevFilesJson === nextFilesJson) return m
	db.transaction(() => {
		db.query('UPDATE messages SET text = ?, files = ?, edited_at = ? WHERE id = ?').run(
			nextText,
			nextFilesJson,
			Date.now(),
			messageId,
		)
		saveMentions(messageId, nextText)
		sendFiles(nextFiles, m.channelId)
		record('message', messageId, m.channelId)
	})()
	return message(messageId, viewer)
}

export function deleteMessage(messageId: string, viewer: string) {
	const m = message(messageId, viewer)
	requireMember(m.channelId, viewer)
	if (m.author.id !== viewer) fail(403, 'forbidden', 'Only the message author can delete it.')
	if (m.kind) fail(409, 'system_message', 'System messages cannot be deleted.')
	if (m.deletedAt) return m
	db.transaction(() => {
		db.query(
			"UPDATE messages SET text = '', files = NULL, edited_at = NULL, deleted_at = ?, pinned_at = NULL, pinned_by = NULL WHERE id = ?",
		).run(Date.now(), messageId)
		db.query('DELETE FROM reactions WHERE message_id = ?').run(messageId)
		db.query('DELETE FROM mentions WHERE message_id = ?').run(messageId)
		record('message', messageId, m.channelId)
		if (m.pinned) record('channel', m.channelId, m.channelId)
	})()
	return message(messageId, viewer)
}

export function pinMessage(messageId: string, viewer: string, on: boolean) {
	const m = message(messageId, viewer)
	requireMember(m.channelId, viewer)
	if (on) {
		if (m.kind) fail(409, 'system_message', 'System messages cannot be pinned.')
		if (m.deletedAt) fail(409, 'deleted', 'Deleted messages cannot be pinned.')
	}
	db.transaction(() => {
		const changed = on
			? db
					.query('UPDATE messages SET pinned_at = ?, pinned_by = ? WHERE id = ? AND pinned_at IS NULL')
					.run(Date.now(), viewer, messageId)
			: db
					.query('UPDATE messages SET pinned_at = NULL, pinned_by = NULL WHERE id = ? AND pinned_at IS NOT NULL')
					.run(messageId)
		if (!changed.changes) return
		record('message', messageId, m.channelId)
		record('channel', m.channelId, m.channelId)
		system(m.channelId, viewer, on ? 'pinned' : 'unpinned')
	})()
	return message(messageId, viewer)
}

// A channel's pinned messages, newest pin first.
export function pins(channelId: string, viewer: string) {
	channel(channelId, viewer)
	const rows = db
		.query<MessageRow, [string]>(
			`${messageSql} WHERE m.channel_id = ? AND m.pinned_at IS NOT NULL AND m.deleted_at IS NULL ORDER BY m.pinned_at DESC, m.id DESC`,
		)
		.all(channelId)
	return toMessages(rows, viewer)
}

export function react(messageId: string, viewer: string, emoji: string, on: boolean) {
	const m = message(messageId, viewer)
	requireMember(m.channelId, viewer)
	if (m.deletedAt) fail(409, 'deleted', 'Deleted messages cannot be reacted to.')
	db.transaction(() => {
		const changed = on
			? db
					.query('INSERT OR IGNORE INTO reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)')
					.run(messageId, viewer, emoji, Date.now())
			: db
					.query('DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
					.run(messageId, viewer, emoji)
		if (changed.changes) record('message', messageId, m.channelId)
	})()
	return message(messageId, viewer)
}
