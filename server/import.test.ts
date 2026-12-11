// History importer checks for pinned messages (  📌 user) and multi-paragraph text.
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as chat from './chat'
import { db } from './db'
import { importHistory } from './import'

function makeHistory(lines: string) {
	const dir = mkdtempSync(join(tmpdir(), 'hello-import-'))
	writeFileSync(
		join(dir, 'users.ason'),
		'[{username: "mikko", name: "Mikko"}, {username: "sanna", name: "Sanna"}, {username: "anna", name: "Anna"}]\n',
	)
	mkdirSync(join(dir, 'chat', 'general'), { recursive: true })
	writeFileSync(join(dir, 'chat', 'general', '01.txt'), lines)
	return dir
}

describe('import pins', () => {
	test('rejects invalid pin lines before touching the database', async () => {
		const dir = makeHistory(`# 2026-09-04
09:00 mikko created
  📌 mikko
09:01 sanna joined
09:02 mikko: double pinned
  📌 sanna
  📌 mikko
09:03 mikko: pinned by non-member
  📌 anna
09:04 mikko (deleted)
  📌 sanna
`)
		try {
			await expect(importHistory(dir)).rejects.toThrow(/an indented line must follow a message/)
			await expect(importHistory(dir)).rejects.toThrow(/a message can only be pinned once/)
			await expect(importHistory(dir)).rejects.toThrow(/anna must join before pinning/)
			await expect(importHistory(dir)).rejects.toThrow(/a deleted message cannot be pinned/)
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	test('imports pinned messages with pin metadata and multi-paragraph text', async () => {
		const dir = makeHistory(`# 2026-09-04
09:00 mikko created
09:01 sanna joined
09:02 mikko: Welcome everyone!
  📌 sanna

09:03 sanna: First paragraph line 1
  First paragraph line 2

  Second paragraph

  - item one
  - item two
  + 👍 mikko
`)
		try {
			await importHistory(dir)
			const ch = db.query<{ id: string }, []>('SELECT id FROM channels LIMIT 1').get()!
			const sanna = db.query<{ id: string }, []>("SELECT id FROM users WHERE username = 'sanna'").get()!
			const c = chat.channel(ch.id, sanna.id)
			expect(c.pinCount).toBe(1)
			const pins = chat.pins(ch.id, sanna.id)
			expect(pins).toHaveLength(1)
			expect(pins[0].text).toBe('Welcome everyone!')
			expect(pins[0].pinned?.by.username).toBe('sanna')
			const { messages } = chat.history(ch.id, sanna.id, 20)
			const pinnedSys = messages.filter((m) => m.kind === 'pinned')
			expect(pinnedSys).toHaveLength(1)
			expect(pinnedSys[0].author.username).toBe('sanna')
			const multi = messages.find((m) => m.author.username === 'sanna' && m.kind === null)
			expect(multi?.text).toBe(
				'First paragraph line 1\nFirst paragraph line 2\n\nSecond paragraph\n\n- item one\n- item two',
			)
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})
