// Hello accounts have usernames, passwords and public profiles.
import type { User } from '../shared/chat'
import { usernameKey } from '../shared/rules'
import { tid } from '../shared/tid'
import { db } from './db'
import { fail } from './http'

export type { User }
export const accountFields = 'u.username, u.display_name, u.photo'
export type AccountRow = { username: string; display_name: string | null; photo: string | null }
export const account = (row: AccountRow & { user_id: string }): User => ({
	id: row.user_id,
	username: row.username,
	displayName: row.display_name,
	photo: row.photo,
})

const userSql = 'SELECT id, username, display_name AS displayName, photo FROM users'

export function userById(id: string) {
	return db.query<User, [string]>(`${userSql} WHERE id = ?`).get(id)
}

export function userByName(username: string) {
	return db.query<User, [string]>(`${userSql} WHERE username_key = ?`).get(usernameKey(username))
}

export async function signup(username: string, password: string) {
	if (userByName(username)) fail(409, 'taken', 'This username is taken. Pick another one.', { field: 'username' })
	const user: User = { id: tid('u'), username, displayName: null, photo: null }
	db.query('INSERT INTO users (id, username, username_key, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
		user.id,
		username,
		usernameKey(username),
		await Bun.password.hash(password),
		Date.now(),
	)
	return user
}

// The user when the password matches, else null.
export async function checkPassword(username: string, password: string) {
	const row = db
		.query<User & { password_hash: string }, [string]>(
			`SELECT id, username, display_name AS displayName, photo, password_hash FROM users WHERE username_key = ?`,
		)
		.get(usernameKey(username))
	if (!row?.password_hash || !(await Bun.password.verify(password, row.password_hash))) return null
	return { id: row.id, username: row.username, displayName: row.displayName, photo: row.photo }
}

export async function setPassword(userId: string, password: string) {
	db.query('UPDATE users SET password_hash = ? WHERE id = ?').run(await Bun.password.hash(password), userId)
}
