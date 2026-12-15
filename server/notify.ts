// Choose recipients and content for chat notifications.
import { type Message, nameOf, summaryOf } from '../shared/chat'
import { db } from './db'
import { log } from './log'
import { send, targetSql, type Target } from './push'

export async function notify(m: Message) {
	const channel = db.query<{ name: string }, [string]>('SELECT name FROM channels WHERE id = ?').get(m.channelId)!
	const targets = db
		.query<Target, [string, string, string, string | null]>(
			`${targetSql} WHERE user_id != ?1 AND (push_endpoint IS NOT NULL OR apns_token IS NOT NULL)
		AND (user_id IN (SELECT user_id FROM mentions WHERE message_id = ?3)
			AND (NOT (SELECT private FROM channels WHERE id = ?2) OR user_id IN (SELECT user_id FROM members WHERE channel_id = ?2))
			OR user_id IN (SELECT tr.user_id FROM thread_reads tr JOIN members mem ON mem.user_id = tr.user_id AND mem.channel_id = ?2
				WHERE tr.thread_id = ?4 AND tr.last_read_id < ?3))`,
		)
		.all(m.author.id, m.channelId, m.id, m.threadId)
	const mentioned = new Set(m.mentions.map((u) => u.id))
	if (!targets.length) return
	const url = m.threadId ? `/c/${m.channelId}/t/${m.threadId}` : `/c/${m.channelId}`
	const n = {
		title: m.threadId ? `Reply in #${channel.name}` : `#${channel.name}`,
		body: `${nameOf(m.author)}: ${summaryOf(m).slice(0, 300)}`,
		url,
		tag: m.threadId ?? m.channelId,
	}
	const mention = {
		...n,
		title: `${nameOf(m.author)} mentioned you in #${channel.name}`,
		body: summaryOf(m).slice(0, 300),
	}
	const outcomes = await Promise.all(
		targets.map((t) => send(t, mentioned.has(t.user_id) ? mention : n).catch((e) => `error: ${e.message}`)),
	)
	log(`push ${m.id}: ${targets.map((t, i) => `${t.id} ${outcomes[i]}`).join(', ')}`)
}
