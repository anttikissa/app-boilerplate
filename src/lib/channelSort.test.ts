// Tests for sidebar channel ordering and device-local sort persistence.
import { describe, expect, test } from 'bun:test'
import type { Channel } from '../../shared/chat'
import { CHANNEL_DIVIDER, nextChannelSort, readChannelSort, saveChannelSort, sidebarChannelKeys } from './channelSort'

function ch(id: string, name: string, opts: Partial<Channel> = {}): Channel {
	return {
		id,
		name,
		createdAt: '2026-12-16 10:00:00',
		private: false,
		joined: true,
		readOnly: false,
		memberCount: 2,
		unreadCount: 0,
		threadUnreadCount: 0,
		lastReadId: null,
		markedUnread: false,
		pinCount: 0,
		...opts,
	}
}

describe('channel sort', () => {
	const list = [
		ch('c1', 'alpha'),
		ch('c2', 'duunit', { unreadCount: 3 }),
		ch('c3', 'ops', { threadUnreadCount: 2 }),
		ch('c4', 'random', { unreadCount: 1 }),
		ch('c5', 'sauna', { joined: false }),
		ch('c6', 'beer', { joined: false, unreadCount: 5 }),
	]

	test('unread-first floats unread messages and unread threads above joined channels', () => {
		expect(sidebarChannelKeys(list, 'unread-first')).toEqual(['c2', 'c3', 'c4', CHANNEL_DIVIDER, 'c1'])
	})

	test('unread-first omits divider when no channels are unread or all joined are unread', () => {
		expect(sidebarChannelKeys([ch('a', 'alpha'), ch('b', 'beta')], 'unread-first')).toEqual(['a', 'b'])
		expect(sidebarChannelKeys([ch('a', 'alpha', { unreadCount: 1 })], 'unread-first')).toEqual(['a'])
	})

	test('mine lists joined channels alphabetically', () => {
		expect(sidebarChannelKeys(list, 'mine')).toEqual(['c1', 'c2', 'c3', 'c4'])
	})

	test('all merges joined and unjoined channels with unread joined channels first', () => {
		expect(sidebarChannelKeys(list, 'all')).toEqual(['c2', 'c3', 'c4', CHANNEL_DIVIDER, 'c1', 'c6', 'c5'])
	})

	test('cycles unread-first -> mine -> all -> unread-first', () => {
		expect(nextChannelSort('unread-first')).toBe('mine')
		expect(nextChannelSort('mine')).toBe('all')
		expect(nextChannelSort('all')).toBe('unread-first')
	})

	test('reads and saves sort locally with unread-first fallback', () => {
		const store = new Map<string, string>()
		const storage = {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => void store.set(k, v),
		}
		expect(readChannelSort(storage)).toBe('unread-first')
		saveChannelSort('all', storage)
		expect(readChannelSort(storage)).toBe('all')
		store.set('channelSort', 'bogus')
		expect(readChannelSort(storage)).toBe('unread-first')
	})
})
