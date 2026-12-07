// The SQLite database and its numbered migrations (db/migrations/NNNN_name.sql), applied at startup.
// A migration whose first line is `-- breaking` needs every old server stopped first.
import { Database } from 'bun:sqlite'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { config } from './config'
import { log } from './log'

if (!config.test) mkdirSync(config.data, { recursive: true })
export const db = new Database(config.db, { create: true, strict: true })
db.exec(`
PRAGMA busy_timeout = 5000;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS migrations (filename TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);
`)

const dir = new URL('../db/migrations', import.meta.url).pathname

export function pending() {
	const applied = new Set(
		db
			.query<{ filename: string }, []>('SELECT filename FROM migrations')
			.all()
			.map((m) => m.filename),
	)
	return readdirSync(dir)
		.filter((f) => f.endsWith('.sql') && !applied.has(f))
		.sort()
}

export function migrate() {
	for (const filename of pending()) {
		db.transaction(() => {
			if (db.query('SELECT 1 FROM migrations WHERE filename = ?').get(filename)) return
			db.exec(readFileSync(`${dir}/${filename}`, 'utf8'))
			db.query('INSERT INTO migrations (filename, applied_at) VALUES (?, ?)').run(filename, Date.now())
			log(`migrated ${filename}`)
		}).immediate()
	}
}

migrate()
