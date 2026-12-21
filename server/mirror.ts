// Lets a plugin copy another chat service into this app: its people as ghost accounts that cannot log in,
// its channels as read-only channels, and its messages, threads and reactions with their original times.
// Each write is idempotent by the outside id and adds to the change log only when something changed, so a
// plugin can sync the same history again after a reconnect.
import { parse, stringify } from '../shared/ason'
import type { Attachment, Preview } from '../shared/chat'
import { customEmojiNamePattern, usernameKey, usernameProblem } from '../shared/rules'
import { tidAt } from '../shared/tid'
import { message, readListeners, relays, renameUser, saveMentions, threadReadListeners, watchReply } from './chat'
import { log } from './log'
import { notify } from './notify'
import { config } from './config'
import { db } from './db'
import { saveEmojiImage, saveFile, savePhoto } from './files'
import { fail, HttpError } from './http'
import { record } from './sync'

export type Mirror = ReturnType<typeof mirror>

export function mirror(source: string) {
	const row = (externalId: string) =>
		db
			.query<{ local_id: string; meta: string | null }, [string, string]>(
				'SELECT local_id, meta FROM mirror_ids WHERE source = ? AND external_id = ?',
			)
			.get(source, externalId)
	const map = (externalId: string, localId: string, meta: string | null = null) =>
		db
			.query(
				`INSERT INTO mirror_ids (source, external_id, local_id, meta) VALUES (?, ?, ?, ?)
				ON CONFLICT (source, external_id) DO UPDATE SET local_id = excluded.local_id, meta = excluded.meta`,
			)
			.run(source, externalId, localId, meta)
	const outside = (localId: string) =>
		db
			.query<{ external_id: string }, [string, string]>(
				'SELECT external_id FROM mirror_ids WHERE source = ? AND local_id = ?',
			)
			.get(source, localId)?.external_id
	const outsideOf = (localId: string) => {
		const id = outside(localId)
		if (!id) fail(409, 'not_mirrored', 'This message is not in the outside service yet.')
		return id
	}
	const upstream = <T>(p: Promise<T>) =>
		p.catch((e) => {
			if (e instanceof HttpError) throw e
			fail(502, 'upstream_failed', `${source}: ${e instanceof Error ? e.message : e}`)
		})
	const need = (externalId: string) => {
		const r = row(externalId)
		if (!r) throw new Error(`${source}: nothing mirrors ${externalId} yet`)
		return r.local_id
	}
	// The name, or the name with the lowest free number at its end; the row with id self counts as free.
	const free = (table: 'users' | 'channels', column: string, name: string, max: number, self = '') => {
		for (let n = 1; ; n++) {
			const candidate = n === 1 ? name : name.slice(0, max - String(n).length) + n
			const key = table === 'users' ? usernameKey(candidate) : candidate
			if (!db.query(`SELECT 1 FROM ${table} WHERE ${column} = ? AND id != ?`).get(key, self)) return candidate
		}
	}
	const latest = (channelId: string) =>
		db
			.query<{ id: string }, [string]>(
				`SELECT coalesce(max(id), '') AS id FROM messages
				WHERE channel_id = ? AND (thread_id IS NULL OR also_send = 1) AND kind IS NULL AND deleted_at IS NULL`,
			)
			.get(channelId)!.id

	return {
		// The local id that mirrors an outside id, and the meta the plugin saved with it.
		find: (externalId: string) => row(externalId) ?? null,

		// The username or channel name that mirrors an outside id, or null.
		name: (externalId: string) => {
			const id = row(externalId)?.local_id
			if (!id) return null
			return (
				db
					.query<{ n: string }, [string]>(
						'SELECT username AS n FROM users WHERE id = ?1 UNION ALL SELECT name FROM channels WHERE id = ?1',
					)
					.get(id)?.n ?? null
			)
		},

		// Saves what the plugin needs to remember about a mirrored item, such as how far it has synced.
		note: (externalId: string, meta: string) =>
			db.query('UPDATE mirror_ids SET meta = ? WHERE source = ? AND external_id = ?').run(meta, source, externalId),

		// The outside ids of every mirrored user (u), channel (c) or message (m).
		ids: (type: 'u' | 'c' | 'm') =>
			db
				.query<{ external_id: string }, [string, string]>(
					'SELECT external_id FROM mirror_ids WHERE source = ? AND substr(local_id, 1, 1) = ?',
				)
				.all(source, type)
				.map((r) => r.external_id),

		// Non-deleted mirrored messages whose text matches a SQLite GLOB pattern.
		messagesMatching: (glob: string) =>
			db
				.query<{ id: string; text: string }, [string, string]>(
					`SELECT mi.external_id AS id, m.text FROM mirror_ids mi
					JOIN messages m ON m.id = mi.local_id
					WHERE mi.source = ? AND substr(mi.local_id, 1, 1) = 'm' AND m.deleted_at IS NULL AND m.text GLOB ?`,
				)
				.all(source, glob),

		// Non-deleted mirrored messages whose stored previews match a SQLite GLOB pattern.
		previewsMatching: (glob: string) =>
			db
				.query<{ id: string; previews: string }, [string, string]>(
					`SELECT mi.external_id AS id, m.previews FROM mirror_ids mi
					JOIN messages m ON m.id = mi.local_id
					WHERE mi.source = ? AND substr(mi.local_id, 1, 1) = 'm' AND m.deleted_at IS NULL AND m.previews GLOB ?`,
				)
				.all(source, glob)
				.map((r) => ({ id: r.id, previews: parse(r.previews) as Preview[] })),

		// Updates a mirrored message's link previews in place; true when they changed.
		setPreviews(externalId: string, previews: Preview[]) {
			const id = row(externalId)?.local_id
			const m =
				id &&
				db
					.query<{ channel_id: string; thread_id: string | null }, [string]>(
						'SELECT channel_id, thread_id FROM messages WHERE id = ? AND deleted_at IS NULL',
					)
					.get(id)
			if (!id || !m) return false
			const value = previews.length ? stringify(previews, 'short') : null
			if (!db.query('UPDATE messages SET previews = ?1 WHERE id = ?2 AND previews IS NOT ?1').run(value, id).changes)
				return false
			record('message', id, m.channel_id)
			if (m.thread_id) record('message', m.thread_id, m.channel_id)
			return true
		},

		// Updates a mirrored message's text in place without changing its edited time or read positions.
		setText(externalId: string, text: string) {
			const id = row(externalId)?.local_id
			if (!id) return
			db.transaction(() => {
				const m = db
					.query<{ channel_id: string; thread_id: string | null }, [string]>(
						'SELECT channel_id, thread_id FROM messages WHERE id = ? AND deleted_at IS NULL',
					)
					.get(id)
				if (!m) return
				const changed = db.query('UPDATE messages SET text = ?1 WHERE id = ?2 AND text IS NOT ?1').run(text, id).changes
				if (!changed) return
				saveMentions(id, text)
				record('message', id, m.channel_id)
				if (m.thread_id) record('message', m.thread_id, m.channel_id)
			})()
		},

		// Calls back with outside ids when a mirrored person reads a mirrored channel here; the message is the
		// newest one they have read.
		onRead(f: (channel: string, user: string, message: string) => void) {
			readListeners.push((channelId, userId, lastReadId) => {
				const [channel, user, message] = [outside(channelId), outside(userId), lastReadId && outside(lastReadId)]
				if (channel && user && message) f(channel, user, message)
			})
		},

		onThreadRead(f: (thread: string, user: string, reply: string, read: boolean) => void) {
			threadReadListeners.push((threadId, userId, replyId, read) => {
				const thread = outside(threadId)
				const user = outside(userId)
				const reply = outside(replyId)
				if (thread && user && reply) f(thread, user, reply, read)
			})
		},

		// The outside id of the mirrored person with this username, or null.
		outsideUser: (username: string) => {
			const id = db
				.query<{ id: string }, [string]>('SELECT id FROM users WHERE username_key = ?')
				.get(usernameKey(username))?.id
			return (id && outside(id)) ?? null
		},

		// Sends a person's writes in a mirrored channel to the outside service, with outside ids. Each call
		// ends once the plugin has mirrored the result; post returns the outside id of the new message.
		// A retry of a post still in progress (same person and nonce) waits for it instead of posting again.
		relay(r: {
			can(channel: string, user: string): boolean
			post(
				channel: string,
				text: string,
				files: { name: string; data: Uint8Array<ArrayBuffer> }[],
				thread: string | null,
				alsoSend: boolean,
				nonce: string,
			): Promise<string>
			edit(message: string, text: string): Promise<void>
			remove(message: string): Promise<void>
			react(message: string, emoji: string, on: boolean): Promise<void>
		}) {
			const posting = new Map<string, Promise<string>>()
			relays.push({
				can: (channelId, userId) => {
					const [channel, user] = [outside(channelId), outside(userId)]
					return !!channel && !!user && r.can(channel, user)
				},
				post: (channelId, userId, text, files, threadId, alsoSend, nonce) => {
					const key = `${userId}/${nonce}`
					const pending = posting.get(key)
					if (pending) return pending
					const p = (async () => {
						const data = await Promise.all(
							files.map(async (f) => ({ name: f.name, data: await Bun.file(`${config.files}/${f.file}`).bytes() })),
						)
						return need(
							await upstream(
								r.post(outsideOf(channelId), text, data, threadId && outsideOf(threadId), alsoSend, nonce),
							),
						)
					})().finally(() => posting.delete(key))
					posting.set(key, p)
					return p
				},
				edit: (messageId, text) => upstream(r.edit(outsideOf(messageId), text)),
				remove: (messageId) => upstream(r.remove(outsideOf(messageId))),
				react: (messageId, emoji, on) => upstream(r.react(outsideOf(messageId), emoji, on)),
			})
		},

		// Sets a person's read position in a channel to its newest message sent at or before a time. With
		// forwardOnly, it never moves the position back (a catch-up must not undo newer reads here).
		setRead(channel: string, user: string, at: number, forwardOnly = false) {
			const channelId = need(channel)
			const userId = need(user)
			const readId = db
				.query<{ id: string }, [string, number]>(
					`SELECT coalesce(max(id), '') AS id FROM messages
					WHERE channel_id = ? AND (thread_id IS NULL OR also_send = 1) AND created_at <= ?`,
				)
				.get(channelId, at)!.id
			const changed = db
				.query(
					`UPDATE members SET last_read_id = ?1, marked_unread = 0 WHERE channel_id = ?2 AND user_id = ?3
					AND (last_read_id IS NOT ?1 OR marked_unread != 0) AND (?4 = 0 OR last_read_id < ?1)`,
				)
				.run(readId, channelId, userId, forwardOnly ? 1 : 0).changes
			if (changed) record('member', channelId, channelId, userId)
		},

		setThreadRead(thread: string, user: string, at: number, forwardOnly = false) {
			const root = row(thread)?.local_id
			if (!root) return
			const viewer = need(user)
			const current = db
				.query<{ channel: string; last: string }, [string, string]>(
					`SELECT m.channel_id AS channel, t.last_read_id AS last FROM thread_reads t
				JOIN messages m ON m.id=t.thread_id WHERE t.thread_id=? AND t.user_id=?`,
				)
				.get(root, viewer)
			if (!current) return
			const next = db
				.query<{ id: string }, [string, number]>(
					"SELECT coalesce(max(id), '') AS id FROM messages WHERE thread_id=? AND created_at<=?",
				)
				.get(root, at)!.id
			if (next === current.last || (forwardOnly && next < current.last)) return
			db.transaction(() => {
				db.query('UPDATE thread_reads SET last_read_id=?, marked_unread=? WHERE thread_id=? AND user_id=?').run(
					next,
					next < current.last ? 1 : 0,
					root,
					viewer,
				)
				record('thread_read', root, current.channel, viewer)
				record('member', current.channel, current.channel, viewer)
			})()
		},

		// The attachment already saved for an outside file id, or null.
		savedFile: (externalId: string) => {
			const meta = row(`file/${externalId}`)?.meta
			return meta ? (parse(meta) as Attachment) : null
		},

		// Saves an outside file once, opened by whoever may see the channel it was sent in.
		file(externalId: string, f: { name: string; data: Uint8Array; user: string; channel: string }) {
			const a = saveFile(f.data, f.name, need(f.user), need(f.channel))
			map(`file/${externalId}`, `f/${a.file}`, stringify(a, 'short'))
			return a
		},

		// Adds or updates a person. The username is the first free name that fits the username rule, kept as it is
		// (else the first with a number at its end), and follows later renames along with the person's @mentions. A new person
		// has no password, so only the CLI command "password" can let it log in. photo, from photoSizes(), replaces
		// the photo when given.
		user(u: {
			id: string
			names: string[]
			displayName: string
			title?: string | null
			timezone?: string | null
			photo?: { small: Uint8Array; large: Uint8Array } | null
			meta?: string | null
		}) {
			return db.transaction(() => {
				const existing = row(u.id)
				let id = existing?.local_id
				const fits = u.names.filter((n) => !usernameProblem(n))
				const pick = () =>
					fits.find(
						(n) => !db.query('SELECT 1 FROM users WHERE username_key = ? AND id != ?').get(usernameKey(n), id ?? ''),
					) ?? free('users', 'username_key', fits[0]!, 21, id)
				if (!id) {
					const username = fits.length ? pick() : free('users', 'username_key', 'user', 21)
					id = tidAt('u', Date.now(), 4)
					db.query(
						'INSERT INTO users (id, username, username_key, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
					).run(id, username, usernameKey(username), '', Date.now())
				} else if (fits.length) renameUser(id, pick())
				const photo = u.photo ? savePhoto(u.photo, id) : null
				const changed = db
					.query(
						`UPDATE users SET display_name = ?1, title = ?2, timezone = ?3, photo = coalesce(?4, photo),
						photo_large = coalesce(?5, photo_large) WHERE id = ?6
						AND (display_name IS NOT ?1 OR title IS NOT ?2 OR timezone IS NOT ?3 OR ?4 IS NOT NULL)`,
					)
					.run(
						u.displayName.slice(0, 60) || null,
						u.title || null,
						u.timezone || null,
						photo?.photo ?? null,
						photo?.photoLarge ?? null,
						id,
					).changes
				map(u.id, id, u.meta ?? existing?.meta ?? null)
				if (changed && existing) record('user', id, null)
				return id
			})()
		},

		// Adds or renames a read-only channel. The name stays as the outside service has it (Slack's rules match ours).
		channel(c: { id: string; name: string; createdAt: number }) {
			const name = c.name
			return db.transaction(() => {
				const id = row(c.id)?.local_id
				if (!id) {
					const created = tidAt('c', c.createdAt, 4)
					db.query('INSERT INTO channels (id, name, private, read_only, created_at) VALUES (?, ?, 0, 1, ?)').run(
						created,
						free('channels', 'name', name, 80),
						c.createdAt,
					)
					map(c.id, created)
					record('channel', created, created)
					return created
				}
				const current = db.query<{ name: string }, [string]>('SELECT name FROM channels WHERE id = ?').get(id)!.name
				if (current !== name && !db.query('SELECT 1 FROM channels WHERE name = ? AND id != ?').get(name, id)) {
					db.query('UPDATE channels SET name = ? WHERE id = ?').run(name, id)
					record('channel', id, id)
				}
				return id
			})()
		},

		// Puts a person in a channel or takes them out. A new member starts with everything read.
		member(channel: string, user: string, on: boolean) {
			const channelId = need(channel)
			const userId = need(user)
			db.transaction(() => {
				const changed = on
					? db
							.query('INSERT OR IGNORE INTO members (channel_id, user_id, joined_at, last_read_id) VALUES (?, ?, ?, ?)')
							.run(channelId, userId, Date.now(), latest(channelId)).changes
					: db.query('DELETE FROM members WHERE channel_id = ? AND user_id = ?').run(channelId, userId).changes
				const watches =
					on &&
					db
						.query(`INSERT OR IGNORE INTO thread_reads (thread_id, user_id, last_read_id)
					WITH watched AS (
						SELECT DISTINCT coalesce(m.thread_id,m.id) AS root FROM messages m
						WHERE m.channel_id=?1 AND (m.thread_id IS NULL OR m.deleted_at IS NULL)
						AND (m.user_id=?2 OR EXISTS (SELECT 1 FROM mentions WHERE message_id=m.id AND user_id=?2))
					)
					SELECT root, ?2, coalesce(max(r.id) FILTER (WHERE r.user_id=?2 OR r.created_at < ?3), '')
					FROM watched JOIN messages r ON r.thread_id=root AND r.deleted_at IS NULL GROUP BY root`)
						.run(channelId, userId, Date.now() - 86400000).changes
				if (!changed && !watches) return
				if (!on)
					db.query(
						'DELETE FROM thread_reads WHERE user_id = ? AND thread_id IN (SELECT id FROM messages WHERE channel_id = ?)',
					).run(userId, channelId)
				record('channel', channelId, channelId)
				record('member', channelId, channelId, userId)
			})()
		},

		// Adds or updates a message. thread is the outside id of its root; reactions list who reacted with each
		// emoji and replace the earlier ones. A message by a member moves their read position past it.
		message(m: {
			id: string
			channel: string
			user: string
			text: string
			createdAt: number
			thread?: string | null
			alsoSend?: boolean
			editedAt?: number | null
			deleted?: boolean
			files?: Attachment[]
			previews?: Preview[]
			reactions?: { emoji: string; users: string[] }[]
			meta?: string | null
			nonce?: string
			live?: boolean
		}) {
			const channelId = need(m.channel)
			const userId = need(m.user)
			const threadId = m.thread ? need(m.thread) : null
			const reactions = (m.reactions ?? []).flatMap((r) =>
				r.users.flatMap((u) => {
					const local = row(u)?.local_id
					return local ? [{ emoji: r.emoji, user: local }] : []
				}),
			)
			const { id, created } = db.transaction(() => {
				const existing = row(m.id)
				const text = m.deleted ? '' : m.text
				const files = !m.deleted && m.files?.length ? stringify(m.files, 'short') : null
				const previews = !m.deleted && m.previews?.length ? stringify(m.previews, 'short') : null
				const deletedAt = m.deleted ? (m.editedAt ?? m.createdAt) : null
				let id = existing?.local_id
				let changed = false
				if (!id) {
					id = tidAt('m', m.createdAt, 4)
					db.query(
						`INSERT INTO messages (id, channel_id, user_id, text, files, previews, thread_id, also_send, nonce, created_at, edited_at, deleted_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					).run(
						id,
						channelId,
						userId,
						text,
						files,
						previews,
						threadId,
						threadId && m.alsoSend ? 1 : 0,
						m.nonce ?? id,
						m.createdAt,
						m.editedAt ?? null,
						deletedAt,
					)
					changed = true
					if (!threadId || m.alsoSend)
						if (
							db
								.query(
									'UPDATE members SET last_read_id = ?1 WHERE channel_id = ?2 AND user_id = ?3 AND last_read_id < ?1',
								)
								.run(id, channelId, userId).changes
						)
							record('member', channelId, channelId, userId)
				} else {
					changed = !!db
						.query(
							`UPDATE messages SET text = ?1, edited_at = ?2, deleted_at = ?3, files = ?5, previews = ?6 WHERE id = ?4
							AND (text IS NOT ?1 OR edited_at IS NOT ?2 OR deleted_at IS NOT ?3 OR files IS NOT ?5 OR previews IS NOT ?6)`,
						)
						.run(text, m.editedAt ?? null, deletedAt, id, files, previews).changes
					if (
						m.nonce &&
						db.query('UPDATE messages SET nonce = ?1 WHERE id = ?2 AND nonce != ?1').run(m.nonce, id).changes
					)
						changed = true
				}
				if (changed) saveMentions(id, text)
				const before = db
					.query<{ emoji: string; user: string }, [string]>(
						'SELECT emoji, user_id AS user FROM reactions WHERE message_id = ?',
					)
					.all(id)
				const key = (r: { emoji: string; user: string }) => `${r.user} ${r.emoji}`
				const pending = new Map((m.deleted ? [] : reactions).map((r) => [key(r), r]))
				for (const r of before) {
					if (pending.delete(key(r))) continue
					db.query('DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(id, r.user, r.emoji)
					changed = true
				}
				for (const r of pending.values()) {
					db.query('INSERT INTO reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)').run(
						id,
						r.user,
						r.emoji,
						m.createdAt + 1,
					)
					changed = true
				}
				map(m.id, id, m.meta ?? existing?.meta ?? null)
				if (changed) {
					record('message', id, channelId, null, { created: !existing })
					if (threadId) record('message', threadId, channelId)
				}
				const created = !existing && !m.deleted
				if (created && threadId && (m.live || m.nonce)) watchReply(channelId, threadId, id, userId)
				return { id, created }
			})()
			if (created && m.live) notify(message(id, userId)).catch((e) => log(`push ${id} failed: ${e.message}`))
			return id
		},

		// Marks a message deleted, keeping its place in its thread.
		deleteMessage(externalId: string) {
			const id = row(externalId)?.local_id
			if (!id) return
			db.transaction(() => {
				const m = db
					.query<{ channel_id: string; thread_id: string | null }, [string]>(
						'SELECT channel_id, thread_id FROM messages WHERE id = ? AND deleted_at IS NULL',
					)
					.get(id)
				if (!m) return
				db.query("UPDATE messages SET text = '', files = NULL, deleted_at = ? WHERE id = ?").run(Date.now(), id)
				db.query('DELETE FROM reactions WHERE message_id = ?').run(id)
				db.query('DELETE FROM mentions WHERE message_id = ?').run(id)
				record('message', id, m.channel_id)
				if (m.thread_id) record('message', m.thread_id, m.channel_id)
			})()
		},

		// Adds or takes away one person's reaction.
		react(message: string, user: string, emoji: string, on: boolean) {
			const id = row(message)?.local_id
			const userId = row(user)?.local_id
			if (!id || !userId) return
			const changed = on
				? db
						.query(
							`INSERT OR IGNORE INTO reactions (message_id, user_id, emoji, created_at)
							SELECT id, ?, ?, ? FROM messages WHERE id = ? AND deleted_at IS NULL`,
						)
						.run(userId, emoji, Date.now(), id).changes
				: db.query('DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(id, userId, emoji)
						.changes
			if (changed)
				record(
					'message',
					id,
					db.query<{ channel_id: string }, [string]>('SELECT channel_id FROM messages WHERE id = ?').get(id)!
						.channel_id,
				)
		},

		// Cached custom emoji rows (lowercase name -> stored file and upstream source URL).
		cachedEmoji() {
			const rows = db
				.query<{ name: string; file: string; source_url: string | null }, []>(
					'SELECT name, file, source_url FROM custom_emoji',
				)
				.all()
			return new Map(rows.map((r) => [r.name.toLowerCase(), { file: r.file, sourceUrl: r.source_url }]))
		},

		// Reuses an already-cached custom emoji file when another alias shares the same upstream URL.
		emojiByUrl(sourceUrl: string) {
			return (
				db
					.query<{ file: string }, [string]>('SELECT file FROM custom_emoji WHERE source_url = ? LIMIT 1')
					.get(sourceUrl)?.file ?? null
			)
		},

		// Adds or updates a custom emoji pointing at an existing file in config.files.
		setEmoji(name: string, file: string, sourceUrl: string | null) {
			const lower = name.toLowerCase()
			if (!customEmojiNamePattern.test(lower)) return false
			const existing = db
				.query<{ file: string; source_url: string | null }, [string]>(
					'SELECT file, source_url FROM custom_emoji WHERE name = ?',
				)
				.get(lower)
			if (existing && existing.file === file && existing.source_url === sourceUrl) return false
			db.query(
				`INSERT INTO custom_emoji (name, file, source_url) VALUES (?, ?, ?)
				ON CONFLICT (name) DO UPDATE SET file = excluded.file, source_url = excluded.source_url`,
			).run(lower, file, sourceUrl)
			if (!existing || existing.file !== file) record('emoji', lower, null)
			return true
		},

		// Validates and saves image bytes for a mirrored custom emoji, recording a live change when updated.
		saveEmoji(name: string, data: Uint8Array, sourceUrl: string) {
			const lower = name.toLowerCase()
			if (!customEmojiNamePattern.test(lower)) return null
			const file = saveEmojiImage(data)
			if (!file) return null
			const existing = db.query<{ file: string }, [string]>('SELECT file FROM custom_emoji WHERE name = ?').get(lower)
			db.query(
				`INSERT INTO custom_emoji (name, file, source_url) VALUES (?, ?, ?)
				ON CONFLICT (name) DO UPDATE SET file = excluded.file, source_url = excluded.source_url`,
			).run(lower, file, sourceUrl)
			if (!existing || existing.file !== file) record('emoji', lower, null)
			return file
		},
	}
}
