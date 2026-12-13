// User status and profile fields (Hello): status text/emoji/expiry plus display name, title, time zone,
// and arbitrary label/value profile fields. Every update adds a user change for all signed-in clients.
import { parse, stringify } from '../shared/ason'
import type { Profile, ProfileField, Status } from '../shared/chat'
import { usernameKey } from '../shared/rules'
import { iso } from './auth'
import { config } from './config'
import { db } from './db'
import { photoSizes, savePhoto } from './files'
import { log } from './log'
import { record } from './sync'

export type StatusRow = { status_text: string | null; status_emoji: string | null; status_expires_at: number | null }

type ProfileRow = StatusRow & {
	id: string
	username: string
	display_name: string | null
	photo: string | null
	photo_large: string | null
	title: string | null
	timezone: string | null
	profile_fields: string | null
}

const profileSql = `SELECT id, username, display_name, photo, photo_large, status_text, status_emoji, status_expires_at,
	title, timezone, profile_fields FROM users`

// The status as clients see it; an expired one is gone.
export const statusOf = (r: StatusRow): Status | null =>
	r.status_text === null || (r.status_expires_at !== null && r.status_expires_at <= Date.now())
		? null
		: {
				text: r.status_text,
				emoji: r.status_emoji,
				expiresAt: r.status_expires_at === null ? null : iso(r.status_expires_at),
			}

function parseFields(raw: string | null): ProfileField[] {
	if (!raw || raw === '[]') return []
	try {
		const list = parse(raw)
		if (!Array.isArray(list)) return []
		return list.filter(
			(f): f is ProfileField =>
				!!f && typeof f === 'object' && typeof (f as any).label === 'string' && typeof (f as any).value === 'string',
		)
	} catch {
		return []
	}
}

const toProfile = (u: ProfileRow): Profile => ({
	id: u.id,
	username: u.username,
	displayName: u.display_name,
	photo: u.photo,
	photoLarge: u.photo_large,
	status: statusOf(u),
	title: u.title,
	timezone: u.timezone,
	fields: parseFields(u.profile_fields),
})

export function user(id: string): Profile {
	return toProfile(db.query<ProfileRow, [string]>(`${profileSql} WHERE id = ?`).get(id)!)
}

export function profileByUsername(username: string): Profile | null {
	const row = db
		.query<ProfileRow, [string]>(`${profileSql} WHERE username_key = ? AND username NOT LIKE 'deleted-%'`)
		.get(usernameKey(username))
	return row ? toProfile(row) : null
}

// Gives every photo saved before photos had two sizes its large file, and a small one made from the same source.
export async function sizeOldPhotos() {
	const old = db
		.query<{ id: string; photo: string }, []>(
			'SELECT id, photo FROM users WHERE photo IS NOT NULL AND photo_large IS NULL',
		)
		.all()
	for (const u of old) {
		const sizes = await Bun.file(`${config.files}/${u.photo}`)
			.bytes()
			.then(photoSizes)
			.catch(() => null)
		if (!sizes) continue
		const p = savePhoto(sizes, u.id)
		db.query('UPDATE users SET photo = ?, photo_large = ? WHERE id = ? AND photo = ?').run(
			p.photo,
			p.photoLarge,
			u.id,
			u.photo,
		)
		record('user', u.id, null)
	}
	if (old.length) log(`photos: sized ${old.length} older profile photos`)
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

// Replaces the user's editable profile fields and broadcasts a user change.
export function setProfile(
	userId: string,
	p: { displayName: string | null; title: string | null; timezone: string | null; fields: ProfileField[] },
) {
	db.query('UPDATE users SET display_name = ?, title = ?, timezone = ?, profile_fields = ? WHERE id = ?').run(
		p.displayName,
		p.title,
		p.timezone,
		stringify(p.fields, 'short'),
		userId,
	)
	record('user', userId, null)
}
