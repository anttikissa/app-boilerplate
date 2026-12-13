// Unit tests for shared inline message link and @mention tokenization.
import { describe, expect, test } from 'bun:test'
import { followRename, mentionNames, messageParts, renameMentions } from './chat'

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

	test('matches Slack-style usernames and leaves a final period out', () => {
		expect(mentionNames('thanks @jääskeläinen. and @antti.k-2, but not a@b or @x')).toEqual([
			'jääskeläinen',
			'antti.k-2',
		])
		expect(renameMentions('@Old hi @old. https://example.com/@old @olde', 'old', 'new.name')).toBe(
			'@new.name hi @new.name. https://example.com/@old @olde',
		)
	})

	test('follows a rename in a held message, unless the new name belongs to someone else there', () => {
		const m = {
			text: '@ann and @bob',
			mentions: [
				{ id: 'u1', username: 'ann' },
				{ id: 'u2', username: 'bob' },
			],
		}
		expect(followRename(m, { id: 'u1', username: 'anna' })).toBe(true)
		expect(m.text).toBe('@anna and @bob')
		// Swapped while away: anna is now bob, and bob is not updated yet.
		expect(followRename(m, { id: 'u1', username: 'Bob' })).toBe(false)
		expect(m.text).toBe('@anna and @bob')
	})

	test('ignores unsafe schemes and malformed URLs', () => {
		for (const text of ['javascript:alert(1)', 'data:text/html,hi', 'https://', 'http://.', 'foohttps://example.com']) {
			expect(messageParts(text)).toEqual([{ type: 'text', text }])
		}
	})

	test('tokenizes known custom emoji case-insensitively without splitting URLs or matching unknown names', () => {
		const emoji = { torille: 'a1.png', kek: 'b2.gif' }
		expect(
			messageParts('https://example.com/:torille:/ :Torille::kek: foo:torille: :unknown: :toString:', [], emoji),
		).toEqual([
			{ type: 'link', text: 'https://example.com/:torille:/', href: 'https://example.com/:torille:/' },
			{ type: 'text', text: ' ' },
			{ type: 'emoji', text: ':Torille:', emoji: { name: 'torille', file: 'a1.png' } },
			{ type: 'emoji', text: ':kek:', emoji: { name: 'kek', file: 'b2.gif' } },
			{ type: 'text', text: ' foo' },
			{ type: 'emoji', text: ':torille:', emoji: { name: 'torille', file: 'a1.png' } },
			{ type: 'text', text: ' :unknown: :toString:' },
		])
	})
})
