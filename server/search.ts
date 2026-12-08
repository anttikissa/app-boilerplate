// Hello's message search: full-text matches in the channels the viewer may see, with marked excerpts.
// The index and its triggers are in db/migrations/0006_search.sql.
import type { SearchResult } from '../shared/chat'
import { messagesById, visibleSql } from './chat'
import { db } from './db'

export const pageSize = 20

// Each word matches the start of a word; all must match. Messages with the words in the typed order, side by
// side, come first; within each group, newest first.
export function search(viewer: string, q: string, offset: number) {
	const words = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
	if (!words.length) return { results: [], total: 0, next: null }
	const terms = words.map((w) => `"${w}"*`)
	const all = terms.join(' ')
	const phrase = terms.join(' + ')
	const from = `FROM message_search s JOIN messages m ON m.rowid = s.rowid JOIN channels c ON c.id = m.channel_id
		WHERE message_search MATCH ?2 AND ${visibleSql}`
	const total = db.query<{ n: number }, [string, string]>(`SELECT count(*) AS n ${from}`).get(viewer, all)!.n
	const rows = db
		.query<{ id: string; excerpt: string }, [string, string, string, number, number]>(
			`SELECT m.id, snippet(message_search, 0, char(1), char(2), '…', 24) AS excerpt ${from}
			ORDER BY m.rowid IN (SELECT rowid FROM message_search WHERE message_search MATCH ?3) DESC, m.id DESC
			LIMIT ?4 OFFSET ?5`,
		)
		.all(viewer, all, phrase, pageSize, offset)
	const messages = messagesById(
		rows.map((r) => r.id),
		viewer,
	)
	const results: SearchResult[] = rows.map((r, i) => ({ message: messages[i], excerpt: r.excerpt.split(/[\x01\x02]/) }))
	return { results, total, next: offset + rows.length < total ? offset + rows.length : null }
}
