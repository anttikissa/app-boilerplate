// Show the current thread beside its channel or full screen on phones.
import { createEffect, For, onCleanup, Show, untrack } from 'solid-js'
import { onHeaderTopTap, topJump } from '../lib/dom'
import { readInteractions, readPause, timelineReader } from '../lib/timelineReader'
import { drawUnreadLine, lineTop, retractUnreadLine, syncUnreadLine, unreadAnimation } from '../lib/unread'
import UnreadLine from '../components/UnreadLine'
import { MessageRow } from '../components/MessageRow'
import { Composer } from '../components/Composer'
import BackIcon from '../components/BackIcon'
import JumpLatest from '../components/JumpLatest'

import { copy } from '../copy'
import {
	channelOf,
	closeThread,
	firstUnreadId,
	loadNewerThread,
	loadOlderThread,
	markThreadRead,
	openThread,
	pendingIds,
	state,
	threadOf,
} from '../state'
import './Thread.css'
type ThreadPaneDeps = {
	channelTitle: (name: string, isPrivate: boolean) => (string | SVGSVGElement)[]
	onGuestJoin: (channelName: string) => void
	onGuestLogIn: () => void
	onJoin: (channelId: string) => void
}
export default function Thread(props: ThreadPaneDeps & { onStick: (stick: () => void) => void }) {
	const savedWidth = Number(localStorage.getItem('threadWidth'))
	let paneWidth = Number.isFinite(savedWidth) && savedWidth >= 300 && savedWidth <= 760 ? savedWidth : 400
	const activeThreadId = () => threadOf(state.path)
	const activeChannelId = () => channelOf(state.path)
	const channel = () => state.channels[activeChannelId() ?? '']
	const visible = () => !!(activeThreadId() && activeChannelId())
	const thread = () => state.threads[activeThreadId() ?? '']
	const count = () => Math.max(state.messages[activeThreadId() ?? '']?.thread?.count ?? 0, thread()?.ids.length ?? 0)
	const read = () => (state.me ? state.threadReads[activeThreadId() ?? ''] : undefined)
	const unread = () => !!read() && (read()!.unreadCount > 0 || read()!.markedUnread)
	function lineTarget() {
		const t = thread()
		const after = state.threadDividers[activeThreadId() ?? '']
		// The line shows only when the read position is inside the loaded replies.
		if (!state.me || after == null || !t?.ids.length || (t.before !== null && t.ids[0] > after)) return null
		return firstUnreadId(t.ids, after)
	}
	function keys() {
		if (!visible()) return []
		const keys = [...(thread()?.ids ?? []), ...pendingIds(activeChannelId()!, activeThreadId()!)]
		const target = lineTarget()
		if (target) keys.splice(keys.indexOf(target), 0, 'line:' + target)
		return keys
	}
	const back = () => (history.state?.fromActivity ? history.back() : closeThread())
	let resizer!: HTMLDivElement, head!: HTMLElement, wrap!: HTMLDivElement, scroller!: HTMLDivElement
	let repliesEl!: HTMLDivElement
	const jumpLatest = JumpLatest({ count: () => read()?.unreadCount ?? 0 }) as HTMLButtonElement
	function unreadLine(tid: string) {
		const { line, dock } = UnreadLine({
			onGo: () => {
				top.cancel()
				scroller.scrollTo({ top: lineTop(line, scroller) - 64, behavior: 'smooth' })
			},
			onRead: () => void markThreadRead(tid),
		})
		if (unreadAnimation.id === tid && scroller.isConnected) {
			unreadAnimation.id = null
			drawUnreadLine(line)
		}
		onCleanup(() => {
			if (scroller.clientHeight && activeThreadId() === tid) retractUnreadLine(line, dock, scroller, wrap)
		})
		return [line, dock]
	}
	const pane = (
		<aside class="Thread" aria-label={copy.thread} hidden={!visible()} style={{ '--thread-w': paneWidth + 'px' }}>
			<div
				ref={resizer}
				class="resizer"
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize thread panel"
			/>
			<header ref={head}>
				<button
					type="button"
					class="quiet thread-back"
					aria-label={channel() ? copy.backToChannel(channel()!.name) : copy.back}
					onClick={back}
				>
					<BackIcon />
				</button>
				<div class="thread-title-wrap">
					<h2 class="heading">{copy.thread}</h2>
					<span class="thread-channel">{channel() && props.channelTitle(channel()!.name, channel()!.private)}</span>
				</div>
				<button
					type="button"
					class="quiet thread-close"
					aria-label={copy.closeThread}
					title={copy.closeThread}
					onClick={back}
				>
					×
				</button>
			</header>
			<div class="scroll-wrap" ref={wrap}>
				<div class="thread-timeline" ref={scroller}>
					<div class="thread-timeline-inner">
						<div>
							<Show when={activeThreadId()} keyed>
								{(tid) => <MessageRow id={tid} inThread listIds={() => []} />}
							</Show>
						</div>
						<div>
							{count() ? (
								<div class="thread-divider">
									<span>{copy.replies(count())}</span>
								</div>
							) : (
								<p class="thread-empty">{copy.startThreadHint}</p>
							)}
						</div>
						<div class="thread-older-slot">
							{thread()?.before && (
								<button type="button" class="quiet" onClick={() => void loadOlderThread(activeThreadId()!)}>
									{copy.loadEarlierReplies}
								</button>
							)}
						</div>
						<div ref={repliesEl} class="thread-replies" role="log" aria-live="polite">
							<For each={keys()}>
								{(key) =>
									untrack(() =>
										key.startsWith('line:') ? (
											unreadLine(activeThreadId()!)
										) : (
											<MessageRow id={key} inThread listIds={() => thread()?.ids ?? []} />
										),
									)
								}
							</For>
						</div>
					</div>
				</div>
				{jumpLatest}
			</div>
			<div class="thread-composer-wrap">
				<Show when={activeThreadId()} keyed>
					{(tid) =>
						!state.me ? (
							<div class="join thread-guest-bar">
								<p>{copy.guestReplyReason(channel()?.name ?? '')}</p>
								<div class="join-actions">
									<button type="button" onClick={props.onGuestLogIn}>
										{copy.logIn}
									</button>
									<button type="button" class="primary" onClick={() => props.onGuestJoin(channel()?.name ?? '')}>
										{copy.signUp}
									</button>
								</div>
							</div>
						) : channel()?.readOnly ? null : !channel()?.joined ? (
							<div class="join thread-join-bar">
								<p>{copy.joinToParticipate}</p>
								<button type="button" class="primary" onClick={() => props.onJoin(activeChannelId()!)}>
									{copy.join}
								</button>
							</div>
						) : (
							<Composer channelId={activeChannelId()!} threadId={tid} />
						)
					}
				</Show>
			</div>
		</aside>
	) as HTMLElement
	let dragging = false
	resizer.addEventListener('pointerdown', (e) => {
		if (matchMedia('(max-width: 48em)').matches) return
		dragging = true
		resizer.classList.add('dragging')
		resizer.setPointerCapture(e.pointerId)
		document.body.style.cursor = 'col-resize'
		document.body.style.userSelect = 'none'
	})
	resizer.addEventListener('pointermove', (e) => {
		if (!dragging) return
		const parentRect = pane.parentElement?.getBoundingClientRect()
		if (!parentRect) return
		const maxW = Math.min(760, Math.max(320, parentRect.width - 300))
		paneWidth = Math.round(Math.max(300, Math.min(maxW, parentRect.right - e.clientX)))
		pane.style.setProperty('--thread-w', `${paneWidth}px`)
	})
	const stopDrag = () => {
		if (!dragging) return
		dragging = false
		resizer.classList.remove('dragging')
		document.body.style.cursor = ''
		document.body.style.userSelect = ''
		localStorage.setItem('threadWidth', String(paneWidth))
	}
	resizer.addEventListener('pointerup', stopDrag)
	resizer.addEventListener('pointercancel', stopDrag)
	let atBottom = false
	let pendingOpen = false
	let anchor: { el: Element; next: Element | null; top: number } | null = null
	let readReplies: ReturnType<typeof timelineReader> | undefined
	readInteractions(repliesEl, (message, deliberate) => readReplies?.(message, deliberate))
	const readSeen = () => readReplies?.()
	createEffect(activeThreadId, (tid) => {
		readReplies = tid ? timelineReader(scroller, tid, true) : undefined
		if (tid) readPause.delete(tid)
	})
	document.addEventListener('visibilitychange', readSeen)
	onCleanup(() => document.removeEventListener('visibilitychange', readSeen))
	createEffect(unread, (on) => {
		if (on) requestAnimationFrame(readSeen)
	})
	const updateJumpButton = () => {
		const tid = activeThreadId()
		if (!tid) return (jumpLatest.hidden = true)
		const dist = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
		const hasAfter = !!state.threads[tid]?.after
		jumpLatest.hidden = !hasAfter && dist < 140
	}

	const top = topJump(scroller, {
		onStart: () => {
			atBottom = false
		},
		onLand: () => {
			atBottom = false
			const first = [...repliesEl.children].find(
				(el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
			)
			anchor = first
				? { el: first, next: first.nextElementSibling, top: (first as HTMLElement).offsetTop - scroller.scrollTop }
				: null
			updateJumpButton()
			const tid = activeThreadId()
			if (tid && state.threads[tid]?.before) requestAnimationFrame(() => loadOlderThread(tid))
		},
	})
	onHeaderTopTap(head, top)

	jumpLatest.addEventListener('click', async () => {
		top.cancel()
		const tid = activeThreadId()
		if (!tid) return
		if (state.threads[tid]?.after) await openThread(tid)
		atBottom = true
		scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
	})

	scroller.addEventListener('scroll', () => {
		const tid = activeThreadId()
		// Before its replies load, a thread has nothing to scroll and would read as "at the bottom".
		if (!tid || !state.threads[tid]) return
		atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40
		const first = [...repliesEl.children].find(
			(el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
		)
		anchor = first
			? { el: first, next: first.nextElementSibling, top: (first as HTMLElement).offsetTop - scroller.scrollTop }
			: null
		updateJumpButton()
		syncUnreadLine(repliesEl, scroller)
		readSeen()
		if (!top.active() && scroller.scrollTop < 160 && state.threads[tid]?.before) loadOlderThread(tid)
		if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160 && state.threads[tid]?.after)
			loadNewerThread(tid)
	})

	// On open: the unread line when a reply is unread, else the root at the top.
	const placeOpen = () => {
		const t = thread()
		if (!t || !scroller.clientHeight || (t.ids.length && !document.getElementById('tm-' + t.ids.at(-1)))) return
		pendingOpen = false
		const line = repliesEl.querySelector<HTMLElement>(':scope > .unread-line')
		if (unread() && line) scroller.scrollTop = lineTop(line, scroller) - 64
	}
	const keepPlace = () => {
		const tid = activeThreadId()
		if (!tid) return
		if (pendingOpen) placeOpen()
		else if (atBottom && !state.threads[tid]?.after) scroller.scrollTop = scroller.scrollHeight
		else if (anchor) {
			const target = anchor.el.isConnected ? anchor.el : anchor.next?.isConnected ? anchor.next : null
			if (target) scroller.scrollTop = (target as HTMLElement).offsetTop - anchor.top
		}
		updateJumpButton()
		syncUnreadLine(repliesEl, scroller)
		readSeen()
	}
	// Images, link cards and videos change height when they load, without any DOM mutation; the scroller itself
	// resizes when the browser's toolbars, the composer or the keyboard change the space around it.
	const resized = new ResizeObserver(keepPlace)
	resized.observe(repliesEl)
	resized.observe(scroller)
	const mutations = new MutationObserver(keepPlace)
	mutations.observe(repliesEl, {
		childList: true,
		subtree: true,
		characterData: true,
		attributes: true,
		attributeFilter: ['hidden', 'class'],
	})

	onCleanup(() => {
		resized.disconnect()
		mutations.disconnect()
	})
	createEffect(
		() => {
			const tid = activeThreadId()
			const cid = activeChannelId()
			const joined = !!(cid && state.channels[cid]?.joined)
			const signedIn = !!state.me
			const readOnly = !!(cid && state.channels[cid]?.readOnly)
			return [tid, cid, joined, signedIn, readOnly] as const
		},
		([tid, cid, joined, signedIn, readOnly]) => {
			top.cancel()
			const show = !!(tid && cid)
			if (!show) return
			anchor = null
			atBottom = false
			scroller.scrollTop = 0
			pendingOpen = true
			placeOpen()
			if (!matchMedia('(pointer: coarse)').matches && signedIn && joined && !readOnly) {
				queueMicrotask(() => {
					if (document.querySelector('dialog[open]') || state.highlight) return
					pane.querySelector<HTMLTextAreaElement>(`#thread-composer-${tid}`)?.focus({ preventScroll: true })
				})
			}
			requestAnimationFrame(updateJumpButton)
		},
	)
	props.onStick(() => {
		const tid = activeThreadId()
		if (tid && atBottom && !state.threads[tid]?.after) scroller.scrollTop = scroller.scrollHeight
	})
	return pane
}
