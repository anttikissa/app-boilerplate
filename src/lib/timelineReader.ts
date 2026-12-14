// Keep read progress and manual unread protection consistent across channels and threads.
import { toast } from '../components/Toast'
import { state, clearLocalDivider, markChannelRead, markThreadRead } from '../state'
export const readPause = new Map<string, { from: string; until: number; top?: number }>()

export function readInteractions(container: HTMLElement, read: (message: string, deliberate: boolean) => void) {
	function interact(e: Event) {
		const target = e.target as Element
		const row = target.closest<HTMLElement>('article.message')
		if (!row || target.closest('.HoverBar .mark-unread') || (e instanceof MouseEvent && e.altKey)) return
		if (e.type === 'click' && !target.closest('button, a')) return
		const message = row.id.slice(row.id.indexOf('-') + 1)
		if (state.messages[message]) read(message, e.type !== 'pointerdown')
	}
	container.addEventListener('pointerdown', interact, true)
	container.addEventListener('click', interact, true)
	container.addEventListener('message-menu', interact)
}

export function atReadEnd(scroller: HTMLElement) {
	return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40
}

export function timelineReader(scroller: HTMLElement, id: string, thread: boolean) {
	const position = () => (thread ? state.threadReads[id] : state.channels[id])
	const mark = thread ? markThreadRead : markChannelRead
	let reading: string | null = null
	let wantRead: string | null = null
	let touchedAt: number | undefined
	return (message?: string, deliberate = false) => {
		if (!state.me || document.hidden || !scroller.clientHeight) return
		const ch = position()
		const t = thread ? state.threads[id] : state.timelines[id]
		if (!ch || (!thread && !state.channels[id]?.joined) || !t || (ch.unreadCount <= 0 && !ch.markedUnread)) return
		if (message && ch.lastReadId && message <= ch.lastReadId) return
		const pause = readPause.get(id)
		if (pause) {
			if (message && message < pause.from) return
			if (!message && thread) pause.top ??= scroller.scrollTop
			if (!deliberate && (!message || message === pause.from) && performance.now() < pause.until) return
			if (!message && pause.top !== undefined && scroller.scrollTop <= pause.top + 40) return
			readPause.delete(id)
		}
		if (thread && !message && touchedAt !== undefined && scroller.scrollTop <= touchedAt) return
		touchedAt = message ? scroller.scrollTop : undefined
		let seen = message
		if (!seen && atReadEnd(scroller) && !t.after) seen = t.ids.at(-1)
		else if (!seen) {
			const limit = scroller.getBoundingClientRect().bottom + 2
			for (let i = t.ids.length - 1; i >= 0 && !seen; i--) {
				const el = document.getElementById((thread ? 'tm-' : 'm-') + t.ids[i])
				if (el && el.getBoundingClientRect().bottom <= limit) seen = t.ids[i]
			}
		}
		if (!seen || (ch.lastReadId !== null && seen <= ch.lastReadId && !ch.markedUnread)) return
		const pending = wantRead ?? reading
		if (pending && seen <= pending) return
		wantRead = seen
		if (reading) return
		void (async () => {
			try {
				while (wantRead && !readPause.has(id)) {
					reading = wantRead
					wantRead = null
					await mark(id, { messageId: reading, keepDivider: true })
				}
			} catch (e) {
				toast((e as Error).message)
			} finally {
				reading = wantRead = null
			}
			const now = position()
			if ((thread || touchedAt !== undefined) && now && now.unreadCount === 0 && !now.markedUnread)
				clearLocalDivider(thread ? null : id, thread ? id : null)
		})()
	}
}
