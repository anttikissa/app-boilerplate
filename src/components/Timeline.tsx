// Keep the reader anchored while messages, unread dividers and pane sizes change.
import './Timeline.css'
import { createEffect, For, onCleanup, Show, untrack } from 'solid-js'
import { copy } from '../copy'
import { toast } from './Toast'
import { topJump } from '../lib/dom'
import {
	channelOf,
	clearLocalDivider,
	firstUnreadId,
	loadLatest,
	loadNewer,
	loadOlder,
	markChannelRead,
	pendingIds,
	state,
} from '../state'
import JumpLatest from './JumpLatest'
import { atReadEnd, readInteractions, readPause, timelineReader } from '../lib/timelineReader'
import { unreadAnimation } from '../lib/unread'
import { MessageRow } from './MessageRow'
export function Timeline(props: { id: string }) {
	const id = props.id
	const scroller = (<div class="timeline" />) as HTMLDivElement
	const body = (<div class="timeline-body" />) as HTMLDivElement
	const jumpLatest = JumpLatest({ channel: id }) as HTMLButtonElement
	const updateJumpButton = () =>
		(jumpLatest.hidden =
			!state.timelines[id]?.after && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140)
	jumpLatest.addEventListener('click', async () => {
		top.cancel()
		if (state.timelines[id]?.after) await loadLatest(id).catch((e) => toast(e.message))
		atBottom = seeking = true
		forward()
		scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
	})
	createEffect(
		() => !!state.timelines[id]?.after,
		() => void untrack(updateJumpButton),
	)

	let entering = false
	let glideUntil = 0
	let pendingOpen = false
	const timeline = (
		<div class="Timeline scroll-wrap">
			{scroller}
			{jumpLatest}
		</div>
	) as HTMLDivElement
	function lineTarget() {
		const t = state.timelines[id]
		const ids = t?.ids ?? []
		const ch = state.channels[id]
		const after = state.channelDividers[id]
		// The line shows only when the read position is inside the loaded messages.
		const active = !!state.me && !!ch?.joined && after != null && !!ids.length
		return active && (t!.before === null || ids[0] <= after!) ? firstUnreadId(ids, after) : null
	}
	function keys() {
		const target = lineTarget()
		const keys = [...(state.timelines[id]?.ids ?? []), ...pendingIds(id, null)]
		if (target) keys.splice(keys.indexOf(target), 0, 'line:' + target)
		return keys
	}
	// A row reads the store once when built; its own effects keep it current.
	const row = (key: string) => untrack(() => buildRow(key))
	function buildRow(key: string) {
		if (key.startsWith('line:')) return unreadLine()
		const el = MessageRow({ id: key })
		const m = state.messages[key]
		// A message from someone else that arrives live rises in.
		if (
			scroller.isConnected &&
			!pendingOpen &&
			m &&
			m.author.id !== state.me?.id &&
			Date.now() - Date.parse(m.createdAt) < 10_000
		) {
			el.classList.add('enter')
			// Moving or reattaching a node restarts its CSS animations, so the class goes once they end.
			el.addEventListener(
				'animationend',
				(e) => e.target === el && e.animationName === 'glow' && el.classList.remove('enter'),
			)
			entering = true
		}
		return el
	}
	const items = (
		<div role="log" aria-live="polite">
			<For each={keys()}>{row}</For>
		</div>
	) as HTMLDivElement
	const start = (
		<div class="timeline-start">
			<Show
				when={state.timelines[id]?.before === null}
				fallback={
					<button type="button" class="quiet" onClick={() => loadOlder(id)}>
						{copy.loadOlder}
					</button>
				}
			>
				<p class="empty">{state.timelines[id]?.ids.length ? copy.firstMessage : copy.noMessages}</p>
			</Show>
		</div>
	) as HTMLDivElement
	body.append(start, items)
	scroller.append(body)

	// Stay at the bottom while the reader is there; otherwise keep the message they look at in place,
	// even when messages above it are edited, deleted, or gain reactions.
	let atBottom = true
	// Set by the jump button until its smooth scroll reaches the bottom or the reader takes over.
	let seeking = false
	let anchor: { el: Element; next: Element | null; top: number; bottom?: boolean } | null = null
	const distance = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
	// A hidden timeline (detached, or covered by the thread on phones) has no layout: every distance reads 0, as if
	// the reader were at the bottom, so it neither reads, nor records, nor moves the reader's place.
	const laidOut = () => scroller.clientHeight > 0
	const places = () => new Map([...items.children].map((el) => [el.id, el.getBoundingClientRect().bottom]))
	let beforeSlide: Map<string, number> | undefined
	// Slides each visible message from where it was to its new place, so adding or removing the line never jumps.
	const slide = (was: Map<string, number>) => {
		if (stillMotion()) return
		const view = scroller.getBoundingClientRect()
		for (const el of items.children) {
			if (!el.id) continue
			const r = el.getBoundingClientRect()
			const dy = (was.get(el.id) ?? r.bottom) - r.bottom
			if (dy && r.bottom > view.top && r.top < view.bottom)
				el.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 200, easing: EASE_OUT })
		}
	}
	const anchorEdge = (el: HTMLElement, bottom = false) => el.offsetTop + (bottom ? el.offsetHeight : 0)
	const keepAt = (el: Element, bottom = false) => {
		atBottom = false
		anchor = {
			el,
			next: el.nextElementSibling,
			top: anchorEdge(el as HTMLElement, bottom) - scroller.scrollTop,
			bottom,
		}
	}

	// The line and its pill; the pill lives in a zero-height sticky dock right after the line, so the browser
	// moves it with no script.
	function unreadLine() {
		const go = (
			<button type="button" class="unread-go">
				{copy.newMessages}
			</button>
		) as HTMLButtonElement
		const read = (
			<button type="button" class="unread-read">
				{copy.markRead}
			</button>
		) as HTMLButtonElement
		const pill = (
			<span class="unread-pill">
				{go}
				{read}
			</span>
		) as HTMLSpanElement
		const line = (<div class="unread-line" role="separator" />) as HTMLDivElement
		const dock = (<div class="unread-dock">{pill}</div>) as HTMLDivElement
		go.addEventListener('click', () => {
			top.cancel()
			scroller.scrollTo({ top: lineTop(line) - 64, behavior: 'smooth' })
		})
		line.addEventListener('transitionend', (e) => {
			if (e.propertyName === 'opacity' && line.classList.contains('fading')) clearLocalDivider(id, null)
		})
		read.addEventListener('click', () => markChannelRead(id).catch((e) => toast(e.message)))
		if (unreadAnimation.channel === id && scroller.isConnected) {
			unreadAnimation.channel = null
			const old = items.querySelector(':scope > .unread-line')
			const target = document.getElementById('m-' + lineTarget())
			const upper =
				old && target && old.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING ? old : target
			// A fresh mark keeps the marked message still; a move keeps the text above both lines still.
			const keep = old ? (upper?.previousElementSibling ?? target) : target
			if (keep && (!atBottom || state.timelines[id]?.after)) keepAt(keep, !old)
			beforeSlide = places()
			line.classList.add('drawn')
			line.addEventListener('animationend', () => line.classList.remove('drawn'), { once: true })
		}
		onCleanup(() => {
			if (!laidOut() || channelOf(state.path) !== id) return
			const view = scroller.getBoundingClientRect()
			const lr = line.getBoundingClientRect()
			const pr = pill.getBoundingClientRect()
			if (!lineTarget()) {
				const next = dock.nextElementSibling
				if (!atBottom && next && lr.top >= view.top && lr.bottom <= view.bottom) keepAt(next, true)
				beforeSlide = places()
			}
			if (line.classList.contains('fading')) return
			const ghostLine = line.cloneNode() as HTMLElement
			const ghostDock = dock.cloneNode(true) as HTMLElement
			ghostLine.className = 'unread-line leaving'
			ghostDock.className = 'unread-dock leaving'
			ghostLine.style.cssText += `;top:${lr.top - view.top}px;left:${lr.left - view.left}px;width:${lr.width}px`
			ghostDock.style.cssText = `top:${(pr.top + pr.bottom) / 2 - view.top}px;left:${pr.left - view.left}px;width:${pr.width}px`
			const exit = (
				<div class="unread-exit">
					{ghostLine}
					{ghostDock}
				</div>
			) as HTMLDivElement
			exit.inert = true
			timeline.append(exit)
			ghostDock.addEventListener('animationend', () => exit.remove(), { once: true })
		})
		return [line, dock]
	}
	const lineTop = (line: Element) =>
		line.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
	// The pill rides the line while it is on screen and sticks to the top or bottom edge once the line scrolls away.
	const syncLine = () => {
		const line = items.querySelector<HTMLElement>(':scope > .unread-line')
		const pill = line?.nextElementSibling?.firstElementChild as HTMLElement | undefined
		if (!line || !pill) return
		const y = line.getBoundingClientRect().top + 13 - scroller.getBoundingClientRect().top
		const away = y < 21 || y > scroller.clientHeight - 38
		line.style.setProperty('--gap', pill.offsetWidth / 2 + 'px')
		pill.classList.toggle('stuck', away)
		line.classList.toggle('away', away)
	}

	const read = timelineReader(scroller, id, false)
	readInteractions(items, read)
	let movingForward = false
	let touchY: number | undefined
	let settle: number
	const fullyRead = () => {
		const ch = state.channels[id]
		return !!ch && !ch.unreadCount && !ch.markedUnread
	}
	function stopReading() {
		movingForward = seeking = false
	}
	function progress() {
		if (pendingOpen || !laidOut() || channelOf(state.path) !== id) return
		if (movingForward) read(undefined, true)
		settleLine()
	}
	function settleLine() {
		clearTimeout(settle)
		if (touchY !== undefined || (!movingForward && !lineTarget())) return
		settle = window.setTimeout(() => {
			movingForward = false
			const line = items.querySelector<HTMLElement>(':scope > .unread-line')
			if (!line || !fullyRead() || !laidOut() || !atReadEnd(scroller) || state.timelines[id]?.after) return
			line.classList.add('fading')
		}, 150)
	}
	createEffect(fullyRead, () => untrack(settleLine))
	function forward() {
		movingForward = true
		progress()
	}
	scroller.addEventListener(
		'wheel',
		(e) => {
			if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
			if (e.deltaY > 0) forward()
			else stopReading()
		},
		{ passive: true },
	)
	scroller.addEventListener(
		'touchstart',
		(e) => {
			stopReading()
			touchY = e.touches[0].clientY
			clearTimeout(settle)
		},
		{ passive: true },
	)
	scroller.addEventListener(
		'touchmove',
		(e) => {
			if (touchY === undefined || e.touches.length !== 1) return
			const dy = touchY - e.touches[0].clientY
			if (dy >= 24) forward()
			else if (dy < 0) stopReading()
		},
		{ passive: true },
	)
	scroller.addEventListener(
		'touchend',
		() => {
			touchY = undefined
			progress()
		},
		{ passive: true },
	)
	scroller.addEventListener('touchcancel', () => {
		touchY = undefined
		stopReading()
		settleLine()
	})

	// On open: the reader's place if they left under 10 minutes ago, else the unread line, else the bottom.
	let jumped = false
	const tryOpen = () => {
		if (!pendingOpen || !laidOut()) return
		const t = state.timelines[id]
		// Wait until the list has rendered the loaded messages.
		if (!t || (t.ids.length && !document.getElementById('m-' + t.ids.at(-1)))) return
		const done = () => {
			pendingOpen = false
			onScroll()
		}
		if (state.highlight && !state.highlight.inThread && state.messages[state.highlight.id]?.channelId === id) {
			document.getElementById('m-' + state.highlight.id)?.scrollIntoView({ block: 'center' })
			return done()
		}
		const place = places_.get(id)
		if (place && Date.now() - place.at < 10 * 60_000 && place.el) {
			const el = document.getElementById(place.el)
			if (el) {
				scroller.scrollTop = el.offsetTop - place.off
				return done()
			}
		}
		const ch = state.channels[id]
		if (ch?.joined && (ch.unreadCount > 0 || ch.markedUnread) && state.channelDividers[id] != null) {
			const line = items.querySelector(':scope > .unread-line')
			if (line) {
				scroller.scrollTop = lineTop(line) - 64
				return done()
			}
			if (!jumped && ch.lastReadId) {
				jumped = true
				loadLatest(id, ch.lastReadId)
					.catch((e) => toast(e.message))
					.finally(() => requestAnimationFrame(tryOpen))
				return
			}
		}
		scroller.scrollTop = scroller.scrollHeight
		atBottom = true
		done()
	}

	const onScroll = () => {
		if (!laidOut()) return
		if (distance() < 1) seeking = false
		atBottom = distance() < 40 || seeking || performance.now() < glideUntil
		const first = [...items.children].find(
			(el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
		)
		anchor = first
			? { el: first, next: first.nextElementSibling, top: (first as HTMLElement).offsetTop - scroller.scrollTop }
			: null
		updateJumpButton()
		syncLine()
		progress()
		if (!top.active() && scroller.scrollTop < 200 && state.timelines[id]?.before) loadOlder(id)
		if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 200 && state.timelines[id]?.after)
			loadNewer(id)
	}
	scroller.addEventListener('scroll', onScroll)
	const top = topJump(scroller, {
		onStart: () => {
			atBottom = seeking = false
			stopReading()
		},
		onLand: () => {
			atBottom = seeking = false
			const first = [...items.children].find(
				(el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
			)
			anchor = first
				? { el: first, next: first.nextElementSibling, top: (first as HTMLElement).offsetTop - scroller.scrollTop }
				: null
			updateJumpButton()
			syncLine()
			if (state.timelines[id]?.before) requestAnimationFrame(() => loadOlder(id))
		},
	})
	const keepPlace = () => {
		if (!laidOut()) return
		if (pendingOpen) return tryOpen()
		// A timeline opened far back has newer messages below that are not loaded yet, so it never sticks.
		if (atBottom && !state.timelines[id]?.after) {
			// A message that arrives while the reader is at the bottom glides into view.
			if ((entering || seeking || performance.now() < glideUntil) && !stillMotion()) {
				if (entering) glideUntil = performance.now() + 400
				scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
			} else scroller.scrollTop = scroller.scrollHeight
		} else if (anchor) {
			const target = anchor.el.isConnected ? anchor.el : anchor.next?.isConnected ? anchor.next : null
			if (target) scroller.scrollTop = anchorEdge(target as HTMLElement, anchor.bottom) - anchor.top
		}
		entering = false
		updateJumpButton()
		syncLine()
	}
	// Remembers the reader's place when the channel goes out of view, and picks where it opens when it comes back.
	const leaveView = () => {
		top.cancel()
		stopReading()
		clearTimeout(settle)
		if (!laidOut()) return
		const first = [...items.children].find(
			(el) => el.id && (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > scroller.scrollTop,
		) as HTMLElement | undefined
		places_.set(
			id,
			distance() < 40 || !first
				? { at: Date.now(), el: null, off: 0 }
				: { at: Date.now(), el: first.id, off: first.offsetTop - scroller.scrollTop },
		)
	}
	const enterView = () => {
		pendingOpen = true
		jumped = false
		readPause.delete(id)
		requestAnimationFrame(tryOpen)
	}
	// Images, link cards and videos change height when they load, without any DOM mutation; the scroller itself
	// resizes when the browser's toolbars, the composer or the keyboard change the space around it.
	const resized = new ResizeObserver(keepPlace)
	resized.observe(items)
	resized.observe(scroller)
	new MutationObserver(() => {
		keepPlace()
		if (beforeSlide) slide(beforeSlide)
		beforeSlide = undefined
	}).observe(items, {
		childList: true,
		subtree: true,
		characterData: true,
		attributes: true,
		attributeFilter: ['hidden', 'class'],
	})

	return {
		timeline,
		top,
		stick: () => {
			if (atBottom && !state.timelines[id]?.after) scroller.scrollTop = scroller.scrollHeight
		},
		leaveView,
		enterView,
	}
}

// Where the reader was in each channel when they left it, kept in memory only.
const places_ = new Map<string, { at: number; el: string | null; off: number }>()
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
const stillMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
