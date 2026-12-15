// A reconnect only needs the latest snapshot, not every intermediate keystroke.
import type { Note } from '../shared/note'
import { db } from './db'
export const note = () => db.query<Note, []>('SELECT text,seq,edited,edit FROM note').get()!
export const lastSeq = () => db.query<{ seq: number }, []>('SELECT seq FROM note').get()!.seq
export function changes(since: number, _viewer: string) {
	const value = note()
	return { seq: value.seq, more: false, changes: since < value.seq ? [value] : [] }
}
