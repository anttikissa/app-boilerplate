// Recent edits stay in memory so a writer on an older version can merge; anyone further behind gets the whole note.
import type { Note } from '../shared/note'
import type { Edit } from '../shared/edit'
import { db } from './db'
export type Entry = Edit & { seq: number; edit: string; edited: number }
export const log: Entry[] = []
export const note = () => db.query<Note, []>('SELECT text,seq,edited,edit FROM note').get()!
export const lastSeq = () => db.query<{ seq: number }, []>('SELECT seq FROM note').get()!.seq
export function changes(since: number, _viewer: string) {
	const value = note()
	const after = log.filter((e) => e.seq > since)
	const reaches = since >= value.seq || after[0]?.seq === since + 1
	return { seq: value.seq, more: false, changes: reaches ? after : [value] }
}
