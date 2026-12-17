// Coordinate a manual unread mark with the divider animation.
import type { Message } from '../../shared/chat'

import { toast } from '../components/Toast'
import { markChannelRead, markThreadRead } from '../state'
import { readPause } from './timelineReader'
// Mark as unread names the channel or thread whose new line draws itself in.
export const unreadAnimation = { id: null as string | null }
export function markUnreadFor(m: Message, inThread: boolean) {
	const id = inThread && m.threadId ? m.threadId : m.channelId
	unreadAnimation.id = id
	readPause.set(id, { from: m.id, until: performance.now() + 3000 })
	const p =
		inThread && m.threadId
			? markThreadRead(m.threadId, { unreadFrom: m.id })
			: markChannelRead(m.channelId, { unreadFrom: m.id })
	p.catch((x) => toast(x.message))
}

export const lineTop = (line: Element, scroller: HTMLElement) =>
	line.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop

// The pill rides the line while it is on screen and sticks to the top or bottom edge once the line scrolls away.
export function syncUnreadLine(items: Element, scroller: HTMLElement) {
	const line = items.querySelector<HTMLElement>(':scope > .unread-line')
	const pill = line?.nextElementSibling?.firstElementChild as HTMLElement | undefined
	if (!line || !pill) return
	const y = line.getBoundingClientRect().top + 13 - scroller.getBoundingClientRect().top
	const away = y < 21 || y > scroller.clientHeight - 38
	line.style.setProperty('--gap', pill.offsetWidth / 2 + 'px')
	pill.classList.toggle('stuck', away)
	line.classList.toggle('away', away)
}

// Read: copies held where the line was retract it into the fading pill while the messages close the gap.
export function retractUnreadLine(line: HTMLElement, dock: HTMLElement, scroller: HTMLElement, host: HTMLElement) {
	if (line.classList.contains('fading')) return
	const view = scroller.getBoundingClientRect()
	const lr = line.getBoundingClientRect()
	const pr = dock.firstElementChild!.getBoundingClientRect()
	const ghostLine = line.cloneNode() as HTMLElement
	const ghostDock = dock.cloneNode(true) as HTMLElement
	ghostLine.className = 'unread-line leaving'
	ghostDock.className = 'unread-dock leaving'
	ghostLine.style.cssText += `;top:${lr.top - view.top}px;left:${lr.left - view.left}px;width:${lr.width}px`
	ghostDock.style.cssText = `top:${(pr.top + pr.bottom) / 2 - view.top}px;left:${pr.left - view.left}px;width:${pr.width}px`
	const exit = document.createElement('div')
	exit.className = 'unread-exit'
	exit.inert = true
	exit.append(ghostLine, ghostDock)
	host.append(exit)
	ghostDock.addEventListener('animationend', () => exit.remove(), { once: true })
}

// Mark as unread: the line draws outward from the pill.
export function drawUnreadLine(line: HTMLElement) {
	line.classList.add('drawn')
	line.addEventListener('animationend', () => line.classList.remove('drawn'), { once: true })
}
