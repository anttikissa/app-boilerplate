// Coordinate a manual unread mark with the divider animation.
import type { Message } from '../../shared/chat'

import { toast } from '../components/Toast'
import { markChannelRead, markThreadRead } from '../state'
import { readPause } from './timelineReader'
// Mark as unread names the channel whose new line draws itself in.
export const unreadAnimation = { channel: null as string | null }
export function markUnreadFor(m: Message, inThread: boolean) {
	if (!inThread || !m.threadId) unreadAnimation.channel = m.channelId
	readPause.set(inThread && m.threadId ? m.threadId : m.channelId, { from: m.id, until: performance.now() + 3000 })
	const p =
		inThread && m.threadId
			? markThreadRead(m.threadId, { unreadFrom: m.id })
			: markChannelRead(m.channelId, { unreadFrom: m.id })
	p.catch((x) => toast(x.message))
}
