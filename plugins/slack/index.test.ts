// Unit tests for Slack markup formatting, channel reference fallback, redundant link collapsing, and mirror text repair.
import { describe, expect, test } from 'bun:test'
import { mirror } from '../../server/mirror'
import { collapseRedundantLinks, formatSlackText } from './index'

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
})
