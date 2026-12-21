// Activity and the app badge use the same messages and reading positions.
import { parse } from '../shared/ason'
import { type ActivityItem, type Attachment, summaryOf } from '../shared/chat'
import { iso } from './auth'
import { db } from './db'

function events(unread: boolean) {
	return `SELECT m.id, m.thread_id, mem.last_read_id FROM mentions u JOIN messages m ON m.id = u.message_id
		JOIN members mem ON mem.channel_id = m.channel_id AND mem.user_id = ?1
		WHERE u.user_id = ?1 AND m.thread_id IS NULL AND m.user_id != ?1 AND m.deleted_at IS NULL
		${unread ? 'AND m.id > mem.last_read_id' : ''}
		UNION ALL
		SELECT r.id, r.thread_id, tr.last_read_id FROM thread_reads tr JOIN messages r ON r.thread_id = tr.thread_id
		${unread ? 'AND r.id > tr.last_read_id' : ''}
		JOIN members mem ON mem.channel_id = r.channel_id AND mem.user_id = ?1
		WHERE tr.user_id = ?1 AND r.user_id != ?1 AND r.deleted_at IS NULL`
}

export function badge(user: string) {
	return db.query<{ count: number }, [string]>(`SELECT count(*) AS count FROM (${events(true)})`).get(user)!.count
}

export function activity(user: string, filter: string | null, unread: boolean) {
	const mentions = filter === 'mentions'
	const where = mentions
		? 'WHERE EXISTS (SELECT 1 FROM mentions WHERE message_id = e.id AND user_id = ?1)'
		: filter === 'threads'
			? 'WHERE e.thread_id IS NOT NULL'
			: ''
	const reactions =
		!unread && !filter
			? `UNION ALL
		SELECT m.id, NULL, 0, r.user_id, r.emoji, r.created_at FROM messages m
		JOIN reactions r ON r.message_id=m.id JOIN members mem ON mem.channel_id=m.channel_id AND mem.user_id=?1
		WHERE m.user_id=?1 AND m.deleted_at IS NULL AND r.user_id != ?1`
			: ''
	const rows = db
		.query<
			{
				id: string
				threadId: string | null
				firstUnread: string | null
				unreadCount: number
				channelId: string
				createdAt: number | null
				reaction: string | null
				text: string
				files: string | null
				userId: string
				username: string
				displayName: string | null
				photo: string | null
			},
			[string]
		>(`WITH grouped AS (
		SELECT max(e.id) AS latest, min(CASE WHEN e.id > e.last_read_id THEN e.id END) AS firstUnread,
			count(*) FILTER (WHERE e.id > e.last_read_id) AS unreadCount
		FROM (${events(unread)}) e ${where} GROUP BY ${mentions ? 'e.id' : 'coalesce(e.thread_id, e.id)'}
	), items AS (
		SELECT m.id, g.firstUnread, g.unreadCount, m.user_id AS actor, NULL AS reaction, m.created_at AS at
		FROM grouped g JOIN messages m ON m.id=g.latest
		${reactions}
	)
	SELECT m.id, m.channel_id AS channelId, m.thread_id AS threadId, i.firstUnread, i.unreadCount, i.reaction,
		CASE WHEN i.reaction IS NULL OR i.at != m.created_at + 1 THEN i.at END AS createdAt,
		substr(m.text,1,300) AS text, m.files, u.id AS userId, u.username, u.display_name AS displayName, u.photo
	FROM items i JOIN messages m ON m.id=i.id JOIN users u ON u.id=i.actor
	ORDER BY i.firstUnread IS NULL, i.at DESC, m.id DESC, i.actor, i.reaction`)
		.all(user)
	const participants = db.query<{ name: string }, [string, string]>(`SELECT coalesce(u.display_name,u.username) AS name
		FROM messages m JOIN users u ON u.id=m.user_id WHERE m.thread_id=? AND m.user_id != ? AND m.deleted_at IS NULL
		GROUP BY u.id ORDER BY max(m.id) DESC LIMIT 3`)
	return rows.map((r): ActivityItem => ({
		id: r.id,
		channelId: r.channelId,
		threadId: r.threadId,
		firstUnread: r.firstUnread,
		unreadCount: r.unreadCount,
		author: { id: r.userId, username: r.username, displayName: r.displayName, photo: r.photo },
		reaction: r.reaction,
		names: r.threadId && !mentions && !r.reaction ? participants.all(r.threadId, user).map((p) => p.name) : [],
		preview: summaryOf({ text: r.text, files: r.files ? (parse(r.files) as Attachment[]) : [] }),
		createdAt: r.createdAt === null ? null : iso(r.createdAt),
	}))
}
