// User status (Hello): a short text with an optional emoji and end time that everyone sees beside the
// user's name. Setting or clearing it adds a user change, which reaches every signed-in client.
import type { Status, User } from '../shared/chat'
import { iso } from './auth'
import { db } from './db'
import { record } from './sync'

export type StatusRow = { status_text: string | null; status_emoji: string | null; status_expires_at: number | null }

// The status as clients see it; an expired one is gone.
export const statusOf = (r: StatusRow): Status | null =>
	r.status_text === null || (r.status_expires_at !== null && r.status_expires_at <= Date.now())
		? null
		: {
				text: r.status_text,
				emoji: r.status_emoji,
				expiresAt: r.status_expires_at === null ? null : iso(r.status_expires_at),
			}

export function user(id: string): User {
	const u = db
		.query<StatusRow & { username: string; display_name: string | null; photo: string | null }, [string]>(
			'SELECT username, display_name, photo, status_text, status_emoji, status_expires_at FROM users WHERE id = ?',
		)
		.get(id)!
	return { id, username: u.username, displayName: u.display_name, photo: u.photo, status: statusOf(u) }
}

// Sets the status, or clears it with null.
export function setStatus(userId: string, s: { text: string; emoji: string | null; expiresAt: number | null } | null) {
	db.query('UPDATE users SET status_text = ?, status_emoji = ?, status_expires_at = ? WHERE id = ?').run(
		s?.text ?? null,
		s?.emoji ?? null,
		s?.expiresAt ?? null,
		userId,
	)
	record('user', userId, null)
}
