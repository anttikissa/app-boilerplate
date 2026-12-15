// Unit tests for Slack markup formatting, channel reference fallback, redundant link collapsing, and mirror text repair.
import { describe, expect, test } from 'bun:test'
import { db } from '../../server/db'
import { mirror } from '../../server/mirror'
import {
	collapseRedundantLinks,
	formatSlackText,
	localSlackLinks,
	isAllowedSlackEmojiUrl,
	resolveSlackEmoji,
} from './index'

describe('Slack formatting', () => {
	test('resolves channel references with missing, empty, or fallback labels', () => {
		const channels: Record<string, string> = { C11111111: 'design', C22222222: 'general' }
		const fmt = (raw: string) =>
			formatSlackText(raw, {
				user: (id) => (id === 'U111' ? 'alice' : null),
				channel: (id) => channels[id] ?? null,
			})

		expect(fmt('Check <#C11111111> and <#C22222222|>')).toBe('Check #design and #general')
		expect(fmt('Fallback <#C99999999|legacy> and unknown <#C88888888|>')).toBe(
			'Fallback #legacy and unknown #C88888888',
		)
		expect(fmt('Hi <@U111>')).toBe('Hi @alice')
	})

	test('drops redundant Slack auto-labels while keeping real custom labels and mailto', () => {
		const fmt = (raw: string) => formatSlackText(raw, { user: () => null, channel: () => null })

		expect(fmt('<https://example.com/ui-guides/|example.com/ui-guides> neat')).toBe(
			'https://example.com/ui-guides/ neat',
		)
		expect(fmt('<https://www.example.com/a?x=1&amp;y=2|example.com/a?x=1&amp;y=2>')).toBe(
			'https://www.example.com/a?x=1&y=2',
		)
		expect(fmt('<https://example.com/very/long/path|example.com/very/long...>')).toBe(
			'https://example.com/very/long/path',
		)
		expect(fmt('<https://example.com/spec|the spec>')).toBe('the spec (https://example.com/spec)')
		expect(fmt('<https://example.com/empty|>')).toBe('https://example.com/empty')
		expect(fmt('<mailto:hi@example.com|hi@example.com>')).toBe('hi@example.com')
	})

	test('collapses previously imported redundant label (url) pairs without touching custom labels', () => {
		expect(collapseRedundantLinks('example.com/guides (https://example.com/guides/) nice')).toBe(
			'https://example.com/guides/ nice',
		)
		expect(collapseRedundantLinks('Read the guide (https://example.com/guides/)')).toBe(
			'Read the guide (https://example.com/guides/)',
		)
	})

	test('links to mirrored Slack threads and channels point here; others stay', () => {
		const ids: Record<string, string> = { C0FCTGC1H: 'c1', 'C0FCTGC1H/1796893176.016279': 'm1' }
		const local = (id: string) => ids[id] ?? null
		const o = 'https://chat.example.com'
		expect(
			localSlackLinks(
				'(https://acme.slack.com/archives/C0FCTGC1H/p1796904335831779?thread_ts=1796893176.016279&cid=C0FCTGC1H)!',
				local,
				o,
			),
		).toBe('(https://chat.example.com/c/c1/t/m1)!')
		expect(localSlackLinks('https://acme.slack.com/archives/C0FCTGC1H/p1796904335831779.', local, o)).toBe(
			'https://chat.example.com/c/c1.',
		)
		ids['C0FCTGC1H/1796904335.831779'] = 'm2'
		expect(localSlackLinks('https://acme.slack.com/archives/C0FCTGC1H/p1796904335831779', local, o)).toBe(
			'https://chat.example.com/c/c1?m=m2',
		)
		expect(localSlackLinks('https://acme.slack.com/archives/C9/p1796904335831779', local, o)).toBe(
			'https://acme.slack.com/archives/C9/p1796904335831779',
		)
	})
})

describe('mirror message repair', () => {
	test('finds matching messages and updates text in place without setting edited_at', () => {
		const m = mirror('slack-test')
		m.user({ id: 'U1', names: ['alice'], displayName: 'Alice' })
		m.channel({ id: 'C1', name: 'general', createdAt: 1_700_000_000_000 })
		m.message({
			id: 'C1/1700000001.000100',
			channel: 'C1',
			user: 'U1',
			text: 'See #C12345678 and example.com/a (https://example.com/a/)',
			createdAt: 1_700_000_001_000,
		})

		const matches = m.messagesMatching('*#[CG][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z]*')
		expect(matches).toEqual([
			{ id: 'C1/1700000001.000100', text: 'See #C12345678 and example.com/a (https://example.com/a/)' },
		])

		m.setText('C1/1700000001.000100', 'See #design and https://example.com/a/')
		expect(m.messagesMatching('*#[CG][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z]*')).toEqual([])
		expect(m.messagesMatching('*#design*')).toEqual([
			{ id: 'C1/1700000001.000100', text: 'See #design and https://example.com/a/' },
		])
	})

	test('keeps outside names as they are and rewrites mentions on a rename', () => {
		const m = mirror('slack-rename-test')
		m.user({ id: 'U7', names: ['Jääskeläinen'], displayName: 'Jääskeläinen' })
		m.user({ id: 'U8', names: ['Jaana Ö', 'jaana'], displayName: 'Jaana Ö' })
		m.channel({ id: 'C7', name: 'renames', createdAt: 1_700_000_000_000 })
		m.message({ id: 'C7/1', channel: 'C7', user: 'U8', text: 'hi @jääskeläinen.', createdAt: 1_700_000_001_000 })
		expect([m.name('U7'), m.name('U8')]).toEqual(['Jääskeläinen', 'jaana'])
		m.user({ id: 'U7', names: ['ville.j'], displayName: 'Ville' })
		expect(m.name('U7')).toBe('ville.j')
		expect(m.messagesMatching('*')).toContainEqual({ id: 'C7/1', text: 'hi @ville.j.' })
		// One user change, plus a change only for the broadcast reply whose parent excerpt holds the mention.
		m.message({
			id: 'C7/2',
			channel: 'C7',
			user: 'U8',
			text: 'yes',
			thread: 'C7/1',
			alsoSend: true,
			createdAt: 1_700_000_002_000,
		})
		const before = db.query<{ seq: number }, []>('SELECT max(seq) AS seq FROM changes').get()!.seq
		m.message({ id: 'C7/3', channel: 'C7', user: 'U8', text: 'no', thread: 'C7/1', createdAt: 1_700_000_003_000 })
		const seq = db.query<{ seq: number }, []>('SELECT max(seq) AS seq FROM changes').get()!.seq
		// Only the change that adds the reply is marked created, so readers count it as unread once.
		expect(
			db
				.query<{ text: string; created: number }, [number]>(
					'SELECT m.text, c.created FROM changes c JOIN messages m ON m.id = c.item_id WHERE c.seq > ? ORDER BY c.seq',
				)
				.all(before),
		).toEqual([
			{ text: 'no', created: 1 },
			{ text: 'hi @ville.j.', created: 0 },
		])
		m.user({ id: 'U7', names: ['vj'], displayName: 'Ville' })
		const changes = db
			.query<{ type: string; text: string; renamed: number }, [number]>(
				'SELECT c.type, coalesce(m.text, u.username) AS text, c.renamed FROM changes c LEFT JOIN messages m ON m.id = c.item_id LEFT JOIN users u ON u.id = c.item_id WHERE c.seq > ? ORDER BY c.seq',
			)
			.all(seq)
		expect(changes).toEqual([
			{ type: 'message', text: 'yes', renamed: 0 },
			{ type: 'user', text: 'vj', renamed: 1 },
		])
	})

	test('moves read positions back only on live marks, never on catch-up', () => {
		const m = mirror('slack-read-test')
		m.user({ id: 'U1', names: ['bob'], displayName: 'Bob' })
		m.channel({ id: 'C1', name: 'random', createdAt: 1_700_000_000_000 })
		for (const s of [1, 2]) m.message({ id: `C1/${s}`, channel: 'C1', user: 'U1', text: 'hi', createdAt: s * 1000 })
		m.member('C1', 'U1', true)
		const read = () =>
			db
				.query<{ text: string | null }, []>(
					`SELECT (SELECT text FROM messages WHERE id = last_read_id) AS text FROM members
					WHERE channel_id = (SELECT id FROM channels WHERE name = 'random')`,
				)
				.get()!.text
		for (const s of [1, 2]) m.setText(`C1/${s}`, `m${s}`)
		m.setRead('C1', 'U1', 2000)
		m.setRead('C1', 'U1', 1000, true)
		expect(read()).toBe('m2')
		m.setRead('C1', 'U1', 0, true)
		expect(read()).toBe('m2')
		m.setRead('C1', 'U1', 1000)
		expect(read()).toBe('m1')
	})
})

describe('Slack custom emoji', () => {
	test('resolves standard emoji, alias chains, custom URLs, and rejects cycles or unapproved hosts', () => {
		const catalog = new Map<string, string>([
			['torille', 'https://emoji.slack-edge.com/T1/torille/abc.png'],
			['torille2', 'alias:torille'],
			['täämutepäironisesti', 'https://emoji.slack-edge.com/T1/taa/abc.png'],
			['my_thumb', 'alias:+1'],
			['cycle_a', 'alias:cycle_b'],
			['cycle_b', 'alias:cycle_a'],
			['evil', 'https://example.com/evil.png'],
		])

		expect(resolveSlackEmoji('+1::skin-tone-2', catalog)).toEqual({ kind: 'unicode', value: '👍🏻' })
		expect(resolveSlackEmoji('my_thumb', catalog)).toEqual({ kind: 'unicode', value: '👍' })
		expect(resolveSlackEmoji('Torille', catalog)).toEqual({
			kind: 'custom',
			name: 'torille',
			url: 'https://emoji.slack-edge.com/T1/torille/abc.png',
		})
		expect(resolveSlackEmoji('torille2', catalog)).toEqual({
			kind: 'custom',
			name: 'torille2',
			url: 'https://emoji.slack-edge.com/T1/torille/abc.png',
		})
		expect(resolveSlackEmoji('täämutepäironisesti', catalog)).toMatchObject({
			kind: 'custom',
			name: 'täämutepäironisesti',
		})
		expect(resolveSlackEmoji('cycle_a', catalog)).toBeNull()
		expect(resolveSlackEmoji('evil', catalog)).toBeNull()
		expect(isAllowedSlackEmojiUrl('https://emoji.slack-edge.com/T1/x/y.png')).toBe(true)
		expect(isAllowedSlackEmojiUrl('http://emoji.slack-edge.com/T1/x/y.png')).toBe(false)
		expect(isAllowedSlackEmojiUrl('https://user:pass@emoji.slack-edge.com/T1/x/y.png')).toBe(false)
		expect(isAllowedSlackEmojiUrl('https://not-slack-edge.com/x.png')).toBe(false)
	})

	test('caches validated custom emoji once per URL and keeps mirror.ids clean', () => {
		const m = mirror('slack-emoji-test')
		const png = new Uint8Array([
			0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
			0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
		])
		const url = 'https://emoji.slack-edge.com/T1/cat/1.png'
		const file = m.saveEmoji('cat', png, url)
		expect(file).toMatch(/^[0-9a-z]{16}\.png$/)
		expect(m.emojiByUrl(url)).toBe(file)
		expect(m.setEmoji('cat_alias', file!, url)).toBe(true)
		expect(m.setEmoji('cat_alias', file!, url)).toBe(false)
		expect(m.saveEmoji('bad', new TextEncoder().encode('<html>nope</html>'), url)).toBeNull()
		expect(m.ids('c')).not.toContain('cat')
	})
})
