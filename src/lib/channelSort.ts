// Channel list ordering and device-local persistence for the signed-in sidebar.
import type { Channel } from '../../shared/chat'

export const channelSorts = ['unread-first', 'mine', 'all'] as const
export type ChannelSort = (typeof channelSorts)[number]

export const CHANNEL_DIVIDER = '__divider__'
const STORAGE_KEY = 'channelSort'

export function isChannelUnread(c: Pick<Channel, 'joined' | 'unreadCount' | 'threadUnreadCount'>): boolean {
	return c.joined && (c.unreadCount > 0 || c.threadUnreadCount > 0)
}

export function nextChannelSort(current: ChannelSort): ChannelSort {
	return channelSorts[(channelSorts.indexOf(current) + 1) % channelSorts.length]!
}

export function readChannelSort(storage?: Pick<Storage, 'getItem'> | null): ChannelSort {
	try {
		const raw = (storage ?? (typeof localStorage !== 'undefined' ? localStorage : null))?.getItem(STORAGE_KEY)
		if (raw && (channelSorts as readonly string[]).includes(raw)) return raw as ChannelSort
	} catch {}
	return 'unread-first'
}

export function saveChannelSort(sort: ChannelSort, storage?: Pick<Storage, 'setItem'> | null): void {
	try {
		;(storage ?? (typeof localStorage !== 'undefined' ? localStorage : null))?.setItem(STORAGE_KEY, sort)
	} catch {}
}

const byName = (a: Channel, b: Channel) => a.name.localeCompare(b.name)

export function sidebarChannelKeys(channels: readonly Channel[], sort: ChannelSort): string[] {
	if (sort === 'mine') {
		return channels
			.filter((c) => c.joined)
			.sort(byName)
			.map((c) => c.id)
	}
	const unread = channels
		.filter(isChannelUnread)
		.sort(byName)
		.map((c) => c.id)
	const rest = channels
		.filter((c) => (sort === 'all' ? !isChannelUnread(c) : c.joined && !isChannelUnread(c)))
		.sort(byName)
		.map((c) => c.id)
	return unread.length > 0 && rest.length > 0 ? [...unread, CHANNEL_DIVIDER, ...rest] : [...unread, ...rest]
}
