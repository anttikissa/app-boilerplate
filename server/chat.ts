// The example app: channels, membership, messages, replies and reactions. Every write adds to the change log.
import {
	type Attachment,
	type Preview,
	type Channel,
	type CustomEmoji,
	type Message,
	type MessageKind,
	type Reaction,
	type ThreadRead,
	mentionNames,
	renameMentions,
	summaryOf,
} from '../shared/chat'
import { parse, stringify } from '../shared/ason'
import { customEmojiNameOf, messageProblem, usernameKey } from '../shared/rules'
import { tid } from '../shared/tid'
import { iso } from './auth'
import { config } from './config'
import { db } from './db'
import { fail } from './http'
import { type StatusRow, statusOf } from './status'
import { record } from './sync'

type ChannelRow = {
	id: string
	name: string
	private: number
	read_only: number
	owner_id: string | null
	replies_only: number
	created_at: number
	member_count: number
	pin_count: number
	joined: number
	last_read_id: string | null
	marked_unread: number
	unread_count: number
	thread_unread_count: number
}

const channelSql = `SELECT c.id, c.name, c.private, c.read_only, c.owner_id, c.replies_only, c.created_at,
	(SELECT count(*) FROM members WHERE channel_id = c.id) AS member_count,
	(SELECT count(*) FROM messages WHERE channel_id = c.id AND pinned_at IS NOT NULL AND deleted_at IS NULL) AS pin_count,
	EXISTS (SELECT 1 FROM members WHERE channel_id = c.id AND user_id = ?1) AS joined,
	(SELECT last_read_id FROM members WHERE channel_id = c.id AND user_id = ?1) AS last_read_id,
	coalesce((SELECT marked_unread FROM members WHERE channel_id = c.id AND user_id = ?1), 0) AS marked_unread,
	coalesce((SELECT count(*) FROM messages m
		JOIN members mem ON mem.channel_id = c.id AND mem.user_id = ?1
		WHERE m.channel_id = c.id
			AND (m.thread_id IS NULL OR m.also_send = 1)
			AND m.kind IS NULL
			AND m.deleted_at IS NULL
			AND m.id > mem.last_read_id), 0) AS unread_count,
	coalesce((SELECT count(*) FROM thread_reads tr
		JOIN members mem ON mem.channel_id = c.id AND mem.user_id = ?1
		JOIN messages root ON root.id = tr.thread_id AND root.channel_id = c.id
		JOIN messages r ON r.thread_id = tr.thread_id
		WHERE tr.user_id = ?1
			AND r.kind IS NULL
			AND r.deleted_at IS NULL
			AND r.id > tr.last_read_id), 0) AS thread_unread_count
	FROM channels c`

// A plugin that lets a person write to a mirrored channel: each write goes to the outside service as them,
// and the promise ends once the mirror shows it. Ids are local.
export type Relay = {
	can(channelId: string, userId: string): boolean
	post(
		channelId: string,
		userId: string,
		text: string,
		files: Attachment[],
		threadId: string | null,
		alsoSend: boolean,
		nonce: string,
	): Promise<string>
	edit(messageId: string, text: string): Promise<void>
	remove(messageId: string): Promise<void>
	react(messageId: string, emoji: string, on: boolean): Promise<void>
}
export const relays: Relay[] = []
export const relayFor = (channelId: string, userId: string) => relays.find((r) => r.can(channelId, userId)) ?? null

const toChannel = (c: ChannelRow, viewer: string): Channel => ({
	id: c.id,
	name: c.name,
	createdAt: iso(c.created_at),
	memberCount: c.member_count,
	pinCount: c.pin_count,
	joined: !!c.joined,
	private: !!c.private,
	mirror: !!c.read_only,
	readOnly: !!c.read_only && !relayFor(c.id, viewer),
	repliesOnly: !!c.replies_only,
	owner: !!viewer && c.owner_id === viewer,
	lastReadId: c.joined ? (c.last_read_id ?? '') : null,
	unreadCount: c.joined ? c.unread_count : 0,
	threadUnreadCount: c.joined ? c.thread_unread_count : 0,
	markedUnread: c.joined ? !!c.marked_unread : false,
})

const latestChannelMessageId = (channelId: string) =>
	db
		.query<{ id: string }, [string]>(
			`SELECT coalesce(max(id), '') AS id FROM messages
			WHERE channel_id = ? AND (thread_id IS NULL OR also_send = 1) AND kind IS NULL AND deleted_at IS NULL`,
		)
		.get(channelId)!.id

const latestThreadReplyId = (threadId: string) =>
	db
		.query<{ id: string }, [string]>(
			`SELECT coalesce(max(id), '') AS id FROM messages
			WHERE thread_id = ? AND kind IS NULL AND deleted_at IS NULL`,
		)
		.get(threadId)!.id

// The SQL condition that user ?1 may see channel c: it is open, or they are a member. Every read of a
// channel, its messages or its files goes through it.
export const visibleSql = '(NOT c.private OR EXISTS (SELECT 1 FROM members WHERE channel_id = c.id AND user_id = ?1))'

export const canSee = (channelId: string, viewer: string | null) =>
	!!db.query(`SELECT 1 FROM channels c WHERE c.id = ?2 AND ${visibleSql}`).get(viewer, channelId)

const notFound = () => fail(404, 'channel_not_found', 'No channel has this id. List channels with GET /api/channels.')

export function channel(id: string, viewer: string) {
	const row = db.query<ChannelRow, [string, string]>(`${channelSql} WHERE c.id = ?2 AND ${visibleSql}`).get(viewer, id)
	return row ? toChannel(row, viewer) : notFound()
}

// A channel even if the viewer may no longer see it, for the answer and change that tell them they left it.
export function channelAfterLeaving(id: string, viewer: string) {
	return toChannel(db.query<ChannelRow, [string, string]>(`${channelSql} WHERE c.id = ?2`).get(viewer, id)!, viewer)
}

// Every channel the viewer may see, by name; q keeps those whose name contains it.
export function channels(viewer: string, q = '') {
	return db
		.query<ChannelRow, [string, string]>(
			`${channelSql} WHERE instr(lower(c.name), lower(?2)) AND ${visibleSql} ORDER BY c.name`,
		)
		.all(viewer, q)
		.map((c) => toChannel(c, viewer))
}

export function createChannel(viewer: string, name: string, isPrivate = false, repliesOnly = false) {
	if (db.query('SELECT 1 FROM channels WHERE name = ?').get(name))
		fail(409, 'taken', 'A channel has this name. Join it, or pick another name.', { field: 'name' })
	const id = tid('c')
	db.transaction(() => {
		db.query(
			'INSERT INTO channels (id, name, private, owner_id, replies_only, created_at) VALUES (?, ?, ?, ?, ?, ?)',
		).run(id, name, isPrivate ? 1 : 0, viewer, repliesOnly ? 1 : 0, Date.now())
		db.query('INSERT INTO members (channel_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, viewer, Date.now())
		record('channel', id, id)
		record('member', id, id, viewer)
		system(id, viewer, 'created')
	})()
	return channel(id, viewer)
}

export function join(id: string, viewer: string) {
	const c = writable(channel(id, viewer))
	db.transaction(() => {
		const latest = latestChannelMessageId(id)
		const added = db
			.query('INSERT OR IGNORE INTO members (channel_id, user_id, joined_at, last_read_id) VALUES (?, ?, ?, ?)')
			.run(id, viewer, Date.now(), latest)
		if (!added.changes) return
		record('channel', id, id)
		record('member', id, id, viewer)
		if (!c.repliesOnly) system(id, viewer, 'joined')
	})()
	return channel(id, viewer)
}

export function leave(id: string, viewer: string) {
	const c = writable(channel(id, viewer))
	db.transaction(() => {
		if (!db.query('DELETE FROM members WHERE channel_id = ? AND user_id = ?').run(id, viewer).changes) return
		db.query(
			'DELETE FROM thread_reads WHERE user_id = ? AND thread_id IN (SELECT id FROM messages WHERE channel_id = ?)',
		).run(viewer, id)
		record('channel', id, id)
		record('member', id, id, viewer)
		if (!c.repliesOnly) system(id, viewer, 'left')
	})()
	return channelAfterLeaving(id, viewer)
}

// A member adds another user; in a private channel, this is the only way in.
export function addMember(id: string, viewer: string, username: string) {
	const c = writable(requireMember(id, viewer))
	if (c.repliesOnly && !c.owner) fail(403, 'forbidden', 'Only the channel owner can add people to this channel.')
	const user = db
		.query<{ id: string; username: string; display_name: string | null }, [string]>(
			'SELECT id, username, display_name FROM users WHERE username_key = ?',
		)
		.get(usernameKey(username))
	if (!user) fail(404, 'user_not_found', 'No user has this username.', { field: 'username' })
	db.transaction(() => {
		const latest = latestChannelMessageId(id)
		const added = db
			.query('INSERT OR IGNORE INTO members (channel_id, user_id, joined_at, last_read_id) VALUES (?, ?, ?, ?)')
			.run(id, user.id, Date.now(), latest)
		if (!added.changes) return
		record('channel', id, id)
		record('member', id, id, user.id)
		if (!c.repliesOnly) system(id, viewer, 'added', user.display_name ?? user.username)
	})()
	return channel(id, viewer)
}

export function updateChannel(id: string, viewer: string, patch: { name?: string; repliesOnly?: boolean }) {
	const current = writable(requireMember(id, viewer))
	const nextName = patch.name ?? current.name
	const nextRepliesOnly = patch.repliesOnly ?? !!current.repliesOnly
	const nameChanged = nextName !== current.name
	const modeChanged = nextRepliesOnly !== !!current.repliesOnly
	if (modeChanged && !current.owner) fail(403, 'forbidden', 'Only the channel owner can change channel settings.')
	if (nameChanged && current.repliesOnly && !current.owner)
		fail(403, 'forbidden', 'Only the channel owner can rename this channel.')
	if (!nameChanged && !modeChanged) return current
	if (nameChanged && db.query('SELECT 1 FROM channels WHERE name = ? AND id != ?').get(nextName, id))
		fail(409, 'taken', 'A channel has this name. Pick another name.', { field: 'name' })
	db.transaction(() => {
		db.query('UPDATE channels SET name = ?, replies_only = ? WHERE id = ?').run(nextName, nextRepliesOnly ? 1 : 0, id)
		record('channel', id, id)
		if (nameChanged && !nextRepliesOnly) system(id, viewer, 'renamed', nextName)
	})()
	return channel(id, viewer)
}

export function renameChannel(id: string, viewer: string, name: string) {
	return updateChannel(id, viewer, { name })
}

// Updates a channel's owner or replies-only setting from the admin CLI and notifies live clients.
export function configureChannel(id: string, patch: { ownerId?: string | null; repliesOnly?: boolean }) {
	const row = db
		.query<{ owner_id: string | null; replies_only: number }, [string]>(
			'SELECT owner_id, replies_only FROM channels WHERE id = ?',
		)
		.get(id)
	if (!row) fail(404, 'not_found', 'Channel not found.')
	const nextOwner = patch.ownerId === undefined ? row.owner_id : patch.ownerId
	const nextRepliesOnly = patch.repliesOnly === undefined ? row.replies_only : patch.repliesOnly ? 1 : 0
	db.transaction(() => {
		db.query('UPDATE channels SET owner_id = ?, replies_only = ? WHERE id = ?').run(nextOwner, nextRepliesOnly, id)
		record('channel', id, id)
	})()
}

export function requireMember(channelId: string, viewer: string) {
	const c = channel(channelId, viewer)
	if (!c.joined) fail(403, 'not_member', 'Join this channel first: PUT /api/channels/<id>/members/me.')
	return c
}

// Only a plugin changes a mirrored channel, so it stays as the outside service has it. Messages in it go
// through the plugin's relay (see relayOf()), never straight into the database.
export function writable(c: Channel) {
	if (c.mirror) fail(403, 'read_only', 'This channel mirrors another service. It is read-only here.')
	return c
}

// The relay that carries this person's message writes in a mirrored channel, or null for a normal channel.
// Message writes check everything first and only then choose the relay or the database.
function relayOf(c: Channel, viewer: string) {
	if (!c.mirror) return null
	return relayFor(c.id, viewer) ?? fail(403, 'read_only', 'This channel mirrors another service. It is read-only here.')
}

// Adds a system message that says what the user did in the channel.
function system(channelId: string, userId: string, kind: MessageKind, text = '') {
	const id = tid('m')
	db.query(
		'INSERT INTO messages (id, channel_id, user_id, kind, text, nonce, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
	).run(id, channelId, userId, kind, text, id, Date.now())
	record('message', id, channelId, null, { created: true })
}

type MessageRow = StatusRow & {
	id: string
	nonce: string
	channel_id: string
	user_id: string
	username: string
	display_name: string | null
	photo: string | null
	kind: MessageKind | null
	text: string
	files: string | null
	previews: string | null
	created_at: number
	edited_at: number | null
	deleted_at: number | null
	pinned_at: number | null
	pinned_by: string | null
	pinned_username: string | null
	pinned_display_name: string | null
	thread_id: string | null
	also_send: number
	parent_user_id: string | null
	parent_username: string | null
	parent_display_name: string | null
	parent_photo: string | null
	parent_text: string | null
	parent_files: string | null
	parent_deleted_at: number | null
}

const messageSql = `SELECT m.id, m.nonce, m.channel_id, m.user_id, u.username, u.display_name, u.photo, u.status_text, u.status_emoji, u.status_expires_at, m.kind, m.text, m.files, m.previews, m.created_at,
	m.edited_at, m.deleted_at, m.pinned_at, m.pinned_by, pu.username AS pinned_username, pu.display_name AS pinned_display_name,
	m.thread_id, m.also_send,
	p.user_id AS parent_user_id, paru.username AS parent_username, paru.display_name AS parent_display_name, paru.photo AS parent_photo,
	p.text AS parent_text, p.files AS parent_files, p.deleted_at AS parent_deleted_at
	FROM messages m JOIN users u ON u.id = m.user_id
	LEFT JOIN users pu ON pu.id = m.pinned_by
	LEFT JOIN messages p ON p.id = m.thread_id LEFT JOIN users paru ON paru.id = p.user_id`

const excerpt = (text: string) => (text.length > 100 ? text.slice(0, 99).trimEnd() + '…' : text)

function toMessages(rows: MessageRow[], viewer: string): Message[] {
	const reactionRows = db.query<{ emoji: string; id: string; username: string; display_name: string | null }, [string]>(
		`SELECT r.emoji, r.user_id AS id, u.username, u.display_name
		FROM reactions r JOIN users u ON u.id = r.user_id
		WHERE r.message_id = ?1
		ORDER BY r.created_at, r.user_id`,
	)
	const reactionsOf = (messageId: string): Reaction[] => {
		const byEmoji = new Map<string, Reaction>()
		for (const row of reactionRows.all(messageId)) {
			let entry = byEmoji.get(row.emoji)
			if (!entry) {
				entry = { emoji: row.emoji, count: 0, mine: false, users: [] }
				byEmoji.set(row.emoji, entry)
			}
			entry.count++
			if (row.id === viewer) entry.mine = true
			entry.users.push({ id: row.id, username: row.username, displayName: row.display_name })
		}
		return [...byEmoji.values()]
	}
	const mentions = db.query<{ id: string; username: string }, [string]>(
		'SELECT u.id, u.username FROM mentions JOIN users u ON u.id = mentions.user_id WHERE message_id = ?',
	)
	const threadStats = db.query<{ count: number; last_at: number | null }, [string]>(
		'SELECT count(*) AS count, max(created_at) AS last_at FROM messages WHERE thread_id = ? AND deleted_at IS NULL',
	)
	const threadParticipants = db.query<
		StatusRow & { id: string; username: string; display_name: string | null; photo: string | null },
		[string]
	>(
		`SELECT u.id, u.username, u.display_name, u.photo, u.status_text, u.status_emoji, u.status_expires_at
		FROM messages r JOIN users u ON u.id = r.user_id
		WHERE r.thread_id = ? AND r.deleted_at IS NULL
		GROUP BY u.id
		ORDER BY max(r.id) DESC`,
	)
	const threadReadRow = db.query<{ last_read_id: string; marked_unread: number }, [string, string]>(
		'SELECT last_read_id, marked_unread FROM thread_reads WHERE thread_id = ? AND user_id = ?',
	)
	const threadUnreadCount = db.query<{ count: number }, [string, string]>(
		'SELECT count(*) AS count FROM messages WHERE thread_id = ? AND kind IS NULL AND deleted_at IS NULL AND id > ?',
	)
	return rows.map((m) => {
		let thread: Message['thread'] = null
		if (!m.thread_id && !m.kind) {
			const stats = threadStats.get(m.id)
			if (stats && stats.count > 0 && stats.last_at !== null) {
				const tr = viewer ? threadReadRow.get(m.id, viewer) : null
				thread = {
					count: stats.count,
					lastReplyAt: iso(stats.last_at),
					participants: threadParticipants.all(m.id).map((u) => ({
						id: u.id,
						username: u.username,
						displayName: u.display_name,
						photo: u.photo,
						status: statusOf(u),
					})),
					unreadCount: tr ? threadUnreadCount.get(m.id, tr.last_read_id)!.count : 0,
					lastReadId: tr ? tr.last_read_id : null,
					markedUnread: tr ? !!tr.marked_unread : false,
				}
			}
		}
		const threadParent: Message['threadParent'] =
			m.thread_id && m.parent_user_id && m.parent_username
				? {
						id: m.thread_id,
						author: {
							id: m.parent_user_id,
							username: m.parent_username,
							displayName: m.parent_display_name,
							photo: m.parent_photo,
						},
						excerpt: m.parent_deleted_at
							? ''
							: excerpt(
									summaryOf({
										text: m.parent_text ?? '',
										files: m.parent_files ? (parse(m.parent_files) as Attachment[]) : [],
									}),
								),
					}
				: null
		return {
			id: m.id,
			...(m.user_id === viewer && { nonce: m.nonce }),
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
			...(!m.deleted_at && m.previews && { previews: parse(m.previews) as Preview[] }),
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
			threadId: m.thread_id,
			alsoSend: !!m.also_send,
			threadParent,
			thread,
			reactions: m.deleted_at ? [] : reactionsOf(m.id),
			mentions: m.deleted_at ? [] : mentions.all(m.id),
		}
	})
}

// A message in a channel the viewer may see.
export function message(id: string, viewer: string) {
	const row = db.query<MessageRow, [string]>(`${messageSql} WHERE m.id = ?`).get(id)
	if (!row || !canSee(row.channel_id, viewer)) fail(404, 'message_not_found', 'No message has this id.')
	return toMessages([row], viewer)[0]
}

// Ties each file to the first channel it is sent in, which decides who may open it.
function sendFiles(files: Attachment[], channelId: string, userId: string) {
	const tie = db.query('UPDATE uploads SET channel_id = ? WHERE file = ? AND channel_id IS NULL AND user_id = ?')
	for (const f of files) tie.run(channelId, f.file, userId)
}

// Who may open an uploaded file: private servers require a signed-in viewer; on public servers anyone may open
// profile photos, custom emoji, files from before uploads were recorded, or files sent in an open channel;
// files in private channels open only for members, and unsent uploads only for their uploader.
export function mayOpen(file: string, viewer: string | null) {
	if (!config.crawlable && !viewer) return false
	const u = db
		.query<{ user_id: string; channel_id: string | null }, [string]>(
			'SELECT user_id, channel_id FROM uploads WHERE file = ?',
		)
		.get(file)
	if (
		!u ||
		db.query('SELECT 1 FROM users WHERE ?1 IN (photo, photo_large)').get(file) ||
		db.query('SELECT 1 FROM custom_emoji WHERE file = ?').get(file)
	)
		return true
	return u.channel_id ? canSee(u.channel_id, viewer) : u.user_id === viewer
}

// All custom emoji cached or uploaded on this server, sorted by name.
export function customEmoji(): CustomEmoji[] {
	return db.query<CustomEmoji, []>('SELECT name, file FROM custom_emoji ORDER BY name').all()
}

// One custom emoji by name, with file = null when absent or removed.
export function customEmojiItem(name: string): { name: string; file: string | null } {
	const lower = name.toLowerCase()
	const row = db.query<{ file: string }, [string]>('SELECT file FROM custom_emoji WHERE name = ?').get(lower)
	return { name: lower, file: row?.file ?? null }
}

// Renames a user and rewrites their @mentions in stored messages, so old mentions keep pointing at them.
export function renameUser(id: string, username: string) {
	db.transaction(() => {
		const old = db.query<{ username: string }, [string]>('SELECT username FROM users WHERE id = ?').get(id)!.username
		if (old === username) return
		db.query('UPDATE users SET username = ?, username_key = ? WHERE id = ?').run(username, usernameKey(username), id)
		// Clients rewrite the mentions they hold on the user change, so only broadcast replies, whose parent excerpt
		// the server cuts from the rewritten text, need their own change.
		const update = db.query('UPDATE messages SET text = ? WHERE id = ?')
		const replies = db.query<{ id: string; channel_id: string }, [string]>(
			'SELECT id, channel_id FROM messages WHERE thread_id = ? AND also_send = 1',
		)
		for (const m of db
			.query<{ id: string; text: string }, [string]>(
				'SELECT m.id, m.text FROM mentions u JOIN messages m ON m.id = u.message_id WHERE u.user_id = ?',
			)
			.all(id)) {
			const text = renameMentions(m.text, old, username)
			if (text === m.text) continue
			update.run(text, m.id)
			for (const r of replies.all(m.id)) record('message', r.id, r.channel_id)
		}
		record('user', id, null, null, { renamed: true })
	})()
}

// Saves which users the text mentions as @username (any case), replacing earlier mentions.
export function saveMentions(messageId: string, text: string) {
	db.query('DELETE FROM mentions WHERE message_id = ?').run(messageId)
	const add = db.query(
		'INSERT OR IGNORE INTO mentions (message_id, user_id) SELECT ?, id FROM users WHERE username_key = ?',
	)
	for (const name of mentionNames(text)) add.run(messageId, usernameKey(name))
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

// A page of channel history (top-level messages and broadcast thread replies), oldest first: the newest
// messages; those before `before` or after `after`; or those around `around`, half before it and half from
// it on. `before` in the answer fetches the next older page and `after` the next newer one; null means the
// page reaches the first or the newest message.
export function history(
	channelId: string,
	viewer: string,
	limit: number,
	at: { before?: string | null; after?: string | null; around?: string | null } = {},
) {
	channel(channelId, viewer)
	const inTimeline = '(m.thread_id IS NULL OR m.also_send = 1)'
	const older = db.query<MessageRow, [string, string, number]>(
		`${messageSql} WHERE m.channel_id = ? AND ${inTimeline} AND m.id < ? ORDER BY m.id DESC LIMIT ?`,
	)
	const newer = db.query<MessageRow, [string, string, number]>(
		`${messageSql} WHERE m.channel_id = ? AND ${inTimeline} AND m.id >= ? ORDER BY m.id LIMIT ?`,
	)
	let page: MessageRow[]
	if (at.around) {
		const half = Math.ceil(limit / 2)
		page = [...older.all(channelId, at.around, limit - half).reverse(), ...newer.all(channelId, at.around, half)]
	} else if (at.after)
		page = db
			.query<MessageRow, [string, string, number]>(
				`${messageSql} WHERE m.channel_id = ? AND ${inTimeline} AND m.id > ? ORDER BY m.id LIMIT ?`,
			)
			.all(channelId, at.after, limit)
	else page = older.all(channelId, at.before ?? '~', limit).reverse()
	const has = (sql: string, id: string) =>
		!!db
			.query(`SELECT 1 FROM messages WHERE channel_id = ? AND (thread_id IS NULL OR also_send = 1) AND id ${sql} ?`)
			.get(channelId, id)
	const first = page[0]?.id
	const last = page.at(-1)?.id
	return {
		messages: toMessages(page, viewer),
		before: first && has('<', first) ? first : null,
		after: last && has('>', last) ? last : null,
	}
}

// A thread's parent message and a page of its replies, oldest first. Passing any reply id resolves to its
// root message so threads stay one level deep.
export function replies(
	messageId: string,
	viewer: string,
	limit: number,
	at: { before?: string | null; after?: string | null; around?: string | null } = {},
) {
	const target = message(messageId, viewer)
	const rootId = target.threadId ?? target.id
	const parent = rootId === target.id ? target : message(rootId, viewer)
	const older = db.query<MessageRow, [string, string, number]>(
		`${messageSql} WHERE m.thread_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT ?`,
	)
	const newer = db.query<MessageRow, [string, string, number]>(
		`${messageSql} WHERE m.thread_id = ? AND m.id >= ? ORDER BY m.id LIMIT ?`,
	)
	let page: MessageRow[]
	if (at.around) {
		const half = Math.ceil(limit / 2)
		page = [...older.all(rootId, at.around, limit - half).reverse(), ...newer.all(rootId, at.around, half)]
	} else if (at.after)
		page = db
			.query<MessageRow, [string, string, number]>(
				`${messageSql} WHERE m.thread_id = ? AND m.id > ? ORDER BY m.id LIMIT ?`,
			)
			.all(rootId, at.after, limit)
	else page = older.all(rootId, at.before ?? '~', limit).reverse()
	const has = (sql: string, id: string) =>
		!!db.query(`SELECT 1 FROM messages WHERE thread_id = ? AND id ${sql} ?`).get(rootId, id)
	const first = page[0]?.id
	const last = page.at(-1)?.id
	return {
		parent,
		messages: toMessages(page, viewer),
		before: first && has('<', first) ? first : null,
		after: last && has('>', last) ? last : null,
		read: threadReadState(rootId, viewer),
	}
}

// Posts a message once per (author, nonce): a retry with the same nonce returns the first message.
export async function post(
	channelId: string,
	viewer: string,
	text: string,
	files: Attachment[],
	threadId: string | null,
	nonce: string,
	alsoSend = false,
) {
	const existing = db
		.query<{ id: string }, [string, string]>('SELECT id FROM messages WHERE user_id = ? AND nonce = ?')
		.get(viewer, nonce)
	if (existing) return { message: message(existing.id, viewer), created: false }
	const c = requireMember(channelId, viewer)
	const relay = relayOf(c, viewer)
	if (c.repliesOnly && !c.owner) {
		if (!threadId)
			fail(403, 'replies_only', 'Only the channel owner can post new messages here. Reply in a thread instead.')
		if (alsoSend) fail(403, 'replies_only', 'Replies in this channel stay in threads.')
	}
	let rootId: string | null = null
	if (threadId) {
		const original = db
			.query<
				{
					id: string
					channel_id: string
					user_id: string
					thread_id: string | null
					kind: string | null
					deleted_at: number | null
				},
				[string]
			>('SELECT id, channel_id, user_id, thread_id, kind, deleted_at FROM messages WHERE id = ?')
			.get(threadId)
		if (original?.channel_id !== channelId)
			fail(422, 'invalid', 'threadId must be the id of a message in the same channel.', { field: 'threadId' })
		if (original.kind) fail(409, 'system_message', 'System messages cannot be replied to.')
		rootId = original.thread_id ?? original.id
		const root =
			rootId === original.id
				? original
				: db
						.query<{ user_id: string; deleted_at: number | null }, [string]>(
							'SELECT user_id, deleted_at FROM messages WHERE id = ?',
						)
						.get(rootId)
		if (root?.deleted_at) {
			const hasReplies = !!db
				.query('SELECT 1 FROM messages WHERE thread_id = ? AND deleted_at IS NULL LIMIT 1')
				.get(rootId)
			if (!hasReplies) fail(409, 'deleted', 'Deleted messages cannot be replied to.')
		}
	}
	if (relay) {
		const id = await relay.post(channelId, viewer, text, files, rootId, alsoSend, nonce)
		return { message: message(id, viewer), created: true }
	}
	const id = tid('m')
	db.transaction(() => {
		db.query(
			'INSERT INTO messages (id, channel_id, user_id, text, files, thread_id, also_send, nonce, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
		).run(
			id,
			channelId,
			viewer,
			text,
			files.length ? stringify(files, 'short') : null,
			rootId,
			rootId && alsoSend ? 1 : 0,
			nonce,
			Date.now(),
		)
		saveMentions(id, text)
		sendFiles(files, channelId, viewer)
		if (!rootId || alsoSend) {
			db.query('UPDATE members SET last_read_id = ?, marked_unread = 0 WHERE channel_id = ? AND user_id = ?').run(
				id,
				channelId,
				viewer,
			)
		}
		record('message', id, channelId, null, { created: true })
		if (rootId) {
			record('message', rootId, channelId)
			watchReply(channelId, rootId, id, viewer)
		} else {
			record('member', channelId, channelId, viewer)
		}
	})()
	return { message: message(id, viewer), created: true }
}

export async function editMessage(messageId: string, viewer: string, text?: string, files?: Attachment[]) {
	const m = message(messageId, viewer)
	const relay = relayOf(requireMember(m.channelId, viewer), viewer)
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
	if (relay) {
		if (prevFilesJson !== nextFilesJson)
			fail(422, 'invalid', 'The files of a message in a mirrored channel cannot change.', { field: 'files' })
		await relay.edit(messageId, nextText)
		return message(messageId, viewer)
	}
	db.transaction(() => {
		db.query('UPDATE messages SET text = ?, files = ?, edited_at = ? WHERE id = ?').run(
			nextText,
			nextFilesJson,
			Date.now(),
			messageId,
		)
		saveMentions(messageId, nextText)
		sendFiles(nextFiles, m.channelId, viewer)
		record('message', messageId, m.channelId)
	})()
	return message(messageId, viewer)
}

export async function deleteMessage(messageId: string, viewer: string) {
	const m = message(messageId, viewer)
	const relay = relayOf(requireMember(m.channelId, viewer), viewer)
	if (m.author.id !== viewer) fail(403, 'forbidden', 'Only the message author can delete it.')
	if (m.kind) fail(409, 'system_message', 'System messages cannot be deleted.')
	if (m.deletedAt) return m
	if (relay) {
		await relay.remove(messageId)
		return message(messageId, viewer)
	}
	db.transaction(() => {
		db.query(
			"UPDATE messages SET text = '', files = NULL, edited_at = NULL, deleted_at = ?, pinned_at = NULL, pinned_by = NULL WHERE id = ?",
		).run(Date.now(), messageId)
		db.query('DELETE FROM reactions WHERE message_id = ?').run(messageId)
		db.query('DELETE FROM mentions WHERE message_id = ?').run(messageId)
		record('message', messageId, m.channelId)
		if (m.threadId) {
			record('message', m.threadId, m.channelId)
			notifyThreadWatchers(m.channelId, m.threadId)
		}
		if (m.pinned) record('channel', m.channelId, m.channelId)
	})()
	return message(messageId, viewer)
}

export function pinMessage(messageId: string, viewer: string, on: boolean) {
	const m = message(messageId, viewer)
	const c = writable(requireMember(m.channelId, viewer))
	if (c.repliesOnly && !c.owner) fail(403, 'forbidden', 'Only the channel owner can pin messages in this channel.')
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
		if (!c.repliesOnly) system(m.channelId, viewer, on ? 'pinned' : 'unpinned')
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

export async function react(messageId: string, viewer: string, emoji: string, on: boolean) {
	const m = message(messageId, viewer)
	const relay = relayOf(requireMember(m.channelId, viewer), viewer)
	if (m.deletedAt) fail(409, 'deleted', 'Deleted messages cannot be reacted to.')
	if (on) {
		const custom = customEmojiNameOf(emoji)
		if (custom && !db.query('SELECT 1 FROM custom_emoji WHERE name = ?').get(custom))
			fail(422, 'invalid', 'Unknown custom emoji.', { field: 'emoji' })
	}
	if (relay) {
		if (m.reactions.some((r) => r.emoji === emoji && r.mine) !== on) await relay.react(messageId, emoji, on)
		return message(messageId, viewer)
	}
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

export function watchReply(channelId: string, root: string, id: string, author: string) {
	const previous = db
		.query<{ id: string }, [string, string]>(
			"SELECT coalesce(max(id), '') AS id FROM messages WHERE thread_id = ? AND id < ? AND deleted_at IS NULL",
		)
		.get(root, id)!.id
	db.query(
		`INSERT OR IGNORE INTO thread_reads (thread_id, user_id, last_read_id)
		SELECT ?1, user_id, ?2 FROM members WHERE channel_id = ?3 AND user_id IN (
			SELECT user_id FROM messages WHERE id = ?1 OR (thread_id = ?1 AND deleted_at IS NULL)
			UNION SELECT u.user_id FROM mentions u JOIN messages m ON m.id = u.message_id
			WHERE m.id = ?1 OR m.thread_id = ?1
		)`,
	).run(root, previous, channelId)
	if (
		db
			.query(
				'UPDATE thread_reads SET last_read_id = ?1, marked_unread = 0 WHERE thread_id = ?2 AND user_id = ?3 AND last_read_id < ?1',
			)
			.run(id, root, author).changes
	)
		record('thread_read', root, channelId, author)
	notifyThreadWatchers(channelId, root)
}

// Notifies every joined member watching a thread so their channel threadUnreadCount stays live across devices.
function notifyThreadWatchers(channelId: string, threadId: string) {
	const watchers = db
		.query<{ user_id: string }, [string, string]>(
			`SELECT tr.user_id FROM thread_reads tr
			JOIN members mem ON mem.channel_id = ?1 AND mem.user_id = tr.user_id
			WHERE tr.thread_id = ?2`,
		)
		.all(channelId, threadId)
	for (const w of watchers) record('member', channelId, channelId, w.user_id)
}

// A viewer's read state for a single thread (null lastReadId and 0 unread when unwatched or guest).
export function threadReadState(threadId: string, viewer: string): ThreadRead {
	const root = db.query<{ channel_id: string }, [string]>('SELECT channel_id FROM messages WHERE id = ?').get(threadId)
	const channelId = root?.channel_id ?? ''
	if (!viewer || !root) return { channelId, threadId, lastReadId: null, unreadCount: 0, markedUnread: false }
	const tr = db
		.query<{ last_read_id: string; marked_unread: number }, [string, string]>(
			'SELECT last_read_id, marked_unread FROM thread_reads WHERE thread_id = ? AND user_id = ?',
		)
		.get(threadId, viewer)
	if (!tr) return { channelId, threadId, lastReadId: null, unreadCount: 0, markedUnread: false }
	const count = db
		.query<{ count: number }, [string, string]>(
			'SELECT count(*) AS count FROM messages WHERE thread_id = ? AND kind IS NULL AND deleted_at IS NULL AND id > ?',
		)
		.get(threadId, tr.last_read_id)!.count
	return { channelId, threadId, lastReadId: tr.last_read_id, unreadCount: count, markedUnread: !!tr.marked_unread }
}

// Updates a member's channel read position: advances up to messageId (or latest), or marks unread starting at unreadFrom.
export function markChannelRead(
	channelId: string,
	viewer: string,
	opts: { messageId?: string; unreadFrom?: string } = {},
) {
	requireMember(channelId, viewer)
	const cur = db
		.query<{ last_read_id: string; marked_unread: number }, [string, string]>(
			'SELECT last_read_id, marked_unread FROM members WHERE channel_id = ? AND user_id = ?',
		)
		.get(channelId, viewer)!
	let nextReadId = cur.last_read_id
	let nextMarked = cur.marked_unread
	if (opts.unreadFrom) {
		const target = db
			.query<{ id: string }, [string, string]>(
				'SELECT id FROM messages WHERE id = ? AND channel_id = ? AND (thread_id IS NULL OR also_send = 1) AND kind IS NULL AND deleted_at IS NULL',
			)
			.get(opts.unreadFrom, channelId)
		if (!target) fail(422, 'invalid', 'unreadFrom must be a message in this channel.', { field: 'unreadFrom' })
		const prev = db
			.query<{ id: string }, [string, string]>(
				`SELECT coalesce(max(id), '') AS id FROM messages
				WHERE channel_id = ? AND (thread_id IS NULL OR also_send = 1) AND id < ?`,
			)
			.get(channelId, opts.unreadFrom)!
		nextReadId = prev.id
		nextMarked = 1
	} else {
		let targetId = latestChannelMessageId(channelId)
		if (opts.messageId) {
			const exists = db
				.query<{ id: string }, [string, string]>(
					'SELECT id FROM messages WHERE id = ? AND channel_id = ? AND (thread_id IS NULL OR also_send = 1)',
				)
				.get(opts.messageId, channelId)
			if (!exists) fail(422, 'invalid', 'messageId must be a message in this channel.', { field: 'messageId' })
			targetId = exists.id
		}
		if (targetId > nextReadId) nextReadId = targetId
		nextMarked = 0
	}
	if (nextReadId !== cur.last_read_id || nextMarked !== cur.marked_unread) {
		db.transaction(() => {
			db.query('UPDATE members SET last_read_id = ?, marked_unread = ? WHERE channel_id = ? AND user_id = ?').run(
				nextReadId,
				nextMarked,
				channelId,
				viewer,
			)
			record('member', channelId, channelId, viewer)
		})()
		for (const f of readListeners) f(channelId, viewer, nextReadId)
	}
	return { channel: channel(channelId, viewer) }
}

// Called after a person moves their read position in a channel, so a mirror can tell the outside service.
export const readListeners: ((channelId: string, userId: string, lastReadId: string) => void)[] = []
export const threadReadListeners: ((thread: string, user: string, reply: string, read: boolean) => void)[] = []

// Updates a member's thread read position: advances a watched thread, or marks unread starting at unreadFrom (watching it).
export function markThreadRead(
	messageId: string,
	viewer: string,
	opts: { messageId?: string; unreadFrom?: string } = {},
) {
	const target = message(messageId, viewer)
	requireMember(target.channelId, viewer)
	const rootId = target.threadId ?? target.id
	const cur = db
		.query<{ last_read_id: string; marked_unread: number }, [string, string]>(
			'SELECT last_read_id, marked_unread FROM thread_reads WHERE thread_id = ? AND user_id = ?',
		)
		.get(rootId, viewer)
	if (opts.unreadFrom) {
		const reply = db
			.query<{ id: string }, [string, string]>(
				'SELECT id FROM messages WHERE id = ? AND thread_id = ? AND kind IS NULL AND deleted_at IS NULL',
			)
			.get(opts.unreadFrom, rootId)
		if (!reply) fail(422, 'invalid', 'unreadFrom must be a reply in this thread.', { field: 'unreadFrom' })
		const prev = db
			.query<{ id: string }, [string, string]>(
				"SELECT coalesce(max(id), '') AS id FROM messages WHERE thread_id = ? AND id < ?",
			)
			.get(rootId, opts.unreadFrom)!
		if (!cur || cur.last_read_id !== prev.id || cur.marked_unread !== 1) {
			db.transaction(() => {
				db.query(
					`INSERT INTO thread_reads (thread_id, user_id, last_read_id, marked_unread) VALUES (?, ?, ?, 1)
					ON CONFLICT (thread_id, user_id) DO UPDATE SET last_read_id = excluded.last_read_id, marked_unread = 1`,
				).run(rootId, viewer, prev.id)
				record('thread_read', rootId, target.channelId, viewer)
				record('member', target.channelId, target.channelId, viewer)
			})()
			for (const f of threadReadListeners) f(rootId, viewer, reply.id, false)
		}
	} else if (cur) {
		let nextId = latestThreadReplyId(rootId)
		if (opts.messageId) {
			const exists = db
				.query<{ id: string }, [string, string]>('SELECT id FROM messages WHERE id = ? AND thread_id = ?')
				.get(opts.messageId, rootId)
			if (!exists) fail(422, 'invalid', 'messageId must be a reply in this thread.', { field: 'messageId' })
			nextId = exists.id
		}
		const finalId = nextId > cur.last_read_id ? nextId : cur.last_read_id
		if (finalId !== cur.last_read_id || cur.marked_unread !== 0) {
			db.transaction(() => {
				db.query('UPDATE thread_reads SET last_read_id = ?, marked_unread = 0 WHERE thread_id = ? AND user_id = ?').run(
					finalId,
					rootId,
					viewer,
				)
				record('thread_read', rootId, target.channelId, viewer)
				record('member', target.channelId, target.channelId, viewer)
			})()
			for (const f of threadReadListeners) f(rootId, viewer, finalId, true)
		}
	}
	return { channel: channel(target.channelId, viewer), read: threadReadState(rootId, viewer) }
}
