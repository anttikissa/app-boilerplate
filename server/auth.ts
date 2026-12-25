// Authenticate requests, issue device sessions and pair agents.
import type { Session } from '../shared/session'
import { account, accountFields, userById, type AccountRow, type User } from './accounts'
export * from './accounts'
import { readCode, secretId, tid } from '../shared/tid'
import { config } from './config'
import { db } from './db'
import { fail } from './http'

export type Auth = {
	user: User
	session: { id: string; kind: 'device' | 'agent'; readOnly: boolean; cookie: boolean; expiresAt: number | null }
}

type SessionRow = {
	id: string
	user_id: string
	kind: 'device' | 'agent'
	label: string
	created_at: number
	last_used_at: number
	read_only: number
	expires_at: number | null
	push_endpoint: string | null
	apns_token: string | null
}

export const iso = (ms: number) => new Date(ms).toISOString()
const hash = (token: string) => new Bun.CryptoHasher('sha256').update(token).digest('hex')

export const cookieName = 's'
const legacyCookieName = 'session'
const cookieFlags = (maxAge: number) =>
	`Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.prod && !config.test ? '; Secure' : ''}`
export function sessionCookie(token: string) {
	return `${cookieName}=${token}; ${cookieFlags(34560000)}`
}
export const clearCookie = `${cookieName}=; ${cookieFlags(0)}`
export const clearLegacyCookie = `${legacyCookieName}=; ${cookieFlags(0)}`

export function createSession(
	userId: string,
	kind: 'device' | 'agent',
	label: string,
	readOnly = false,
	expiresAt: number | null = null,
) {
	const id = tid('s')
	const token = secretId(25)
	const now = Date.now()
	db.query(
		`INSERT INTO sessions (id, user_id, token_hash, kind, label, created_at, last_used_at, read_only, expires_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	).run(id, userId, hash(token), kind, label, now, now, readOnly ? 1 : 0, expiresAt)
	return { id, token }
}

// Who sent the request: a bearer token, else the session cookie. Null without either; 401 for a bad one.
export function authenticate(req: Request): Auth | null {
	const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
	const rawCookie = req.headers.get('cookie') ?? ''
	const cookie = bearer
		? undefined
		: (new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`).exec(rawCookie)?.[1] ??
			new RegExp(`(?:^|;\\s*)${legacyCookieName}=([^;]+)`).exec(rawCookie)?.[1])
	const token = bearer ?? cookie
	if (!token) return null
	const row = db
		.query<SessionRow & AccountRow, [string]>(
			`SELECT s.*, ${accountFields} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
		)
		.get(hash(token))
	if (!row)
		fail(
			401,
			'invalid_token',
			bearer
				? 'This token is not valid; it may have been revoked. Stop and ask the account owner for a new pairing code.'
				: 'You are logged out. Log in again.',
		)
	const now = Date.now()
	if (row.expires_at && row.expires_at < now)
		fail(401, 'token_expired', 'This token has expired. Ask the account owner for a new pairing code.')
	if (now - row.last_used_at > 60_000) db.query('UPDATE sessions SET last_used_at = ? WHERE id = ?').run(now, row.id)
	return {
		user: account(row),
		session: { id: row.id, kind: row.kind, readOnly: !!row.read_only, cookie: !bearer, expiresAt: row.expires_at },
	}
}

export function sessions(auth: Auth): Session[] {
	return db
		.query<SessionRow, [string]>('SELECT * FROM sessions WHERE user_id = ? ORDER BY last_used_at DESC')
		.all(auth.user.id)
		.map((s) => ({
			id: s.id,
			kind: s.kind,
			label: s.label,
			createdAt: iso(s.created_at),
			lastUsedAt: iso(s.last_used_at),
			current: s.id === auth.session.id,
			readOnly: !!s.read_only,
			expiresAt: s.expires_at ? iso(s.expires_at) : null,
			push: s.push_endpoint ? 'web' : s.apns_token ? 'apns' : null,
		}))
}

export function sessionOf(auth: Auth, id: string) {
	const s = sessions(auth).find((s) => s.id === id)
	if (!s) fail(404, 'not_found', 'No such device or token on this account.')
	return s
}

export function revoke(userId: string, id: string) {
	db.query('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(id, userId)
}

// Revokes every session of the user but one, and returns the revoked ids.
export function revokeOthers(userId: string, keep: string) {
	return db
		.query<{ id: string }, [string, string]>('DELETE FROM sessions WHERE user_id = ? AND id != ? RETURNING id')
		.all(userId, keep)
		.map((s) => s.id)
}

// 4 Crockford base32 characters (20 bits) that live 10 minutes and work once; exchanges are rate limited.
export function createPairingCode(userId: string, readOnly: boolean, tokenDays: number | null) {
	const now = Date.now()
	db.query('DELETE FROM pairing_codes WHERE expires_at < ?').run(now)
	for (;;) {
		const code = secretId(4)
		const expiresAt = now + 10 * 60_000
		const added = db
			.query(
				'INSERT OR IGNORE INTO pairing_codes (code, user_id, read_only, token_days, expires_at) VALUES (?, ?, ?, ?, ?)',
			)
			.run(code, userId, readOnly ? 1 : 0, tokenDays, expiresAt)
		if (added.changes) return { code, expiresAt: iso(expiresAt) }
	}
}

// Spends a pairing code and returns its new agent token, or null when the code is wrong or expired.
export function redeemPairingCode(code: string, label: string) {
	const row = db
		.query<{ user_id: string; read_only: number; token_days: number | null; expires_at: number }, [string]>(
			'DELETE FROM pairing_codes WHERE code = ? RETURNING user_id, read_only, token_days, expires_at',
		)
		.get(readCode(code))
	if (!row || row.expires_at < Date.now()) return null
	const expiresAt = row.token_days ? Date.now() + row.token_days * 86_400_000 : null
	const session = createSession(row.user_id, 'agent', label, !!row.read_only, expiresAt)
	return { user: userById(row.user_id)!, ...session }
}
