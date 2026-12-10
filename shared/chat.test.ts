// Unit tests for shared inline message link and @mention tokenization.
import { describe, expect, test } from 'bun:test'
import { mentionNames, messageParts } from './chat'

const alice = { id: 'u1', username: 'alice' }

describe('messageParts', () => {
	test('links bare http and https URLs while trimming trailing punctuation and unmatched brackets', () => {
		expect(messageParts('See (https://example.com/guide/), and http://example.org/a.')).toEqual([
			{ type: 'text', text: 'See (' },
			{ type: 'link', text: 'https://example.com/guide/', href: 'https://example.com/guide/' },
			{ type: 'text', text: '), and ' },
			{ type: 'link', text: 'http://example.org/a', href: 'http://example.org/a' },
			{ type: 'text', text: '.' },
		])
	})

	test('keeps balanced parentheses inside URLs', () => {
		expect(messageParts('(https://en.wikipedia.org/wiki/Rust_(programming_language))!')).toEqual([
			{ type: 'text', text: '(' },
			{
				type: 'link',
				text: 'https://en.wikipedia.org/wiki/Rust_(programming_language)',
				href: 'https://en.wikipedia.org/wiki/Rust_(programming_language)',
			},
			{ type: 'text', text: ')!' },
		])
	})

	test('does not let @mentions split URLs and excludes them from mentionNames', () => {
		const text = '@alice check https://mastodon.social/@alice/123'
		expect(mentionNames(text)).toEqual(['alice'])
		expect(messageParts(text, [alice])).toEqual([
			{ type: 'mention', text: '@alice', user: alice },
			{ type: 'text', text: ' check ' },
			{
				type: 'link',
				text: 'https://mastodon.social/@alice/123',
				href: 'https://mastodon.social/@alice/123',
			},
		])
	})

	test('ignores unsafe schemes and malformed URLs', () => {
		for (const text of ['javascript:alert(1)', 'data:text/html,hi', 'https://', 'http://.', 'foohttps://example.com']) {
			expect(messageParts(text)).toEqual([{ type: 'text', text }])
		}
	})
})
