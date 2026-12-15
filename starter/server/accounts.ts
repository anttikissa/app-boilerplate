// Only an explicit sign-up creates a user. A visit never does.
import { tid } from '../shared/tid'
import { db } from './db'
export type User = { id: string }
export type AccountRow = { user_id: string }
export const accountFields = 'u.id AS user_id'
export const account = (row: AccountRow): User => ({ id: row.user_id })
export const userById = (id: string) => db.query<User, [string]>('SELECT id FROM users WHERE id=?').get(id)
export function signup() {
	const id = tid('u')
	db.query('INSERT INTO users VALUES(?,?)').run(id, Date.now())
	return { id }
}
