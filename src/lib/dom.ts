// Keep keyboard and scroll behavior consistent across screens.
import { getOwner, onCleanup } from 'solid-js'
type Editable = HTMLInputElement | HTMLTextAreaElement

function isEditable(el: Element | null) {
	return !!el?.closest('input, textarea, select, [contenteditable]')
}

// Extracts pasted files (such as screenshots or copied images) from a ClipboardEvent across browsers.
export function pastedFiles(e: ClipboardEvent): File[] {
	const dt = e.clipboardData
	if (!dt) return []
	if (dt.files.length) return [...dt.files]
	const out: File[] = []
	for (const item of dt.items ?? []) {
		if (item.kind !== 'file') continue
		const f = item.getAsFile()
		if (f) out.push(f)
	}
	return out
}

// While the current reactive scope lives, a printable key or Backspace typed outside any field
// focuses target(), so the key lands directly in it. Paste outside fields forwards clipboard
// files via a cancelable 'paste-files' event on target() (falling back to plain text at the
// caret), and optional onUp runs on plain ArrowUp when target() is empty.
export function typeToFocus(target: () => Editable | null | undefined, onUp?: () => boolean | void) {
	const visible = () => {
		const el = target()
		return el && el.isConnected && !el.disabled && el.offsetParent !== null ? el : null
	}
	const onKey = (e: KeyboardEvent) => {
		if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
		if (document.querySelector('dialog[open]')) return
		const el = visible()
		if (!el) return
		const t = e.target instanceof Element ? e.target : null
		if (t !== el && isEditable(t)) return
		if (e.key === 'ArrowUp' && !e.shiftKey && !el.value && onUp?.()) {
			e.preventDefault()
			return
		}
		if (t === el) return
		if (e.key === ' ' && t?.closest('button, a[href], summary')) return
		if ([...e.key].length !== 1 && e.key !== 'Backspace') return
		el.focus({ preventScroll: true })
	}
	const onPaste = (e: ClipboardEvent) => {
		if (e.defaultPrevented || document.querySelector('dialog[open]')) return
		const el = visible()
		if (!el) return
		const t = e.target instanceof Element ? e.target : null
		if (t === el || isEditable(t)) return
		const files = pastedFiles(e)
		if (files.length) {
			const ev = new CustomEvent('paste-files', { detail: files, cancelable: true })
			el.dispatchEvent(ev)
			if (ev.defaultPrevented) {
				e.preventDefault()
				el.focus({ preventScroll: true })
				return
			}
		}
		const text = e.clipboardData?.getData('text/plain')
		if (!text) return
		e.preventDefault()
		el.focus({ preventScroll: true })
		const start = el.selectionStart ?? el.value.length
		const end = el.selectionEnd ?? el.value.length
		el.setRangeText(text, start, end, 'end')
		el.dispatchEvent(new Event('input', { bubbles: true }))
	}
	document.addEventListener('keydown', onKey)
	document.addEventListener('paste', onPaste)
	onCleanup(() => {
		document.removeEventListener('keydown', onKey)
		document.removeEventListener('paste', onPaste)
	})
}

const isField = () => !!document.activeElement?.matches('textarea, input:not([type="file"])')
const hasModal = () => !!document.querySelector('dialog:modal')
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export type TopJumpOptions = {
	hasEarlier?: () => boolean
	loadTop?: () => Promise<void>
	onStart?: () => void
	onLand?: () => void
}

export type TopJumpHandle = {
	go: (blurKb?: boolean) => void
	cancel: () => void
	active: () => boolean
}

const topTargets = new WeakMap<HTMLElement, TopJumpHandle>()
let activeSyncKb: (() => void) | null = null

export const topTargetFor = (el: HTMLElement | null | undefined) => (el ? topTargets.get(el) : undefined)

// Scrolls a pane to its top: smoothly when within two screens, or via a 180 ms fade-out, instant
// jump (with optional first-page load and parallel keyboard blur), and fade-in when further down.
export function topJump(scroller: HTMLElement, opts: TopJumpOptions = {}): TopJumpHandle {
	scroller.classList.add('top-scroll')
	let jumping = false
	let gen = 0
	let dimTimer: ReturnType<typeof setTimeout> | undefined
	let landTimer: ReturnType<typeof setTimeout> | undefined
	let smoothTimer: ReturnType<typeof setTimeout> | undefined
	let raf1 = 0
	let raf2 = 0
	let onScrollEnd: (() => void) | null = null

	const clearSmooth = () => {
		clearTimeout(smoothTimer)
		if (onScrollEnd) {
			scroller.removeEventListener('scrollend', onScrollEnd)
			onScrollEnd = null
		}
	}
	const cancel = () => {
		if (!jumping && !raf1 && !raf2 && !scroller.style.overflow && !scroller.classList.contains('top-fade')) return
		clearTimeout(dimTimer)
		clearTimeout(landTimer)
		clearSmooth()
		cancelAnimationFrame(raf1)
		cancelAnimationFrame(raf2)
		raf1 = raf2 = 0
		jumping = false
		gen++
		scroller.style.overflow = ''
		scroller.classList.remove('top-fade')
		activeSyncKb?.()
	}
	const go = (blurKb = false) => {
		if (!scroller.isConnected || scroller.clientHeight <= 0) return
		cancel()
		opts.onStart?.()
		const needLoad = !!opts.loadTop && !!opts.hasEarlier?.()
		const near = !needLoad && scroller.scrollTop < 2 * scroller.clientHeight
		if (near) {
			if (blurKb && isField()) {
				;(document.activeElement as HTMLElement).blur()
				activeSyncKb?.()
			}
			if (scroller.scrollTop <= 2) {
				opts.onLand?.()
				return
			}
			if (reducedMotion()) {
				scroller.scrollTop = 0
				opts.onLand?.()
				return
			}
			jumping = true
			const g = ++gen
			const finish = () => {
				if (!jumping || g !== gen) return
				clearSmooth()
				jumping = false
				opts.onLand?.()
			}
			onScrollEnd = finish
			scroller.addEventListener('scrollend', finish, { once: true })
			smoothTimer = setTimeout(finish, 650)
			scroller.scrollTo({ top: 0, behavior: 'smooth' })
			return
		}
		jumping = true
		const g = ++gen
		const hadKb = blurKb && (isField() || document.documentElement.classList.contains('kb'))
		if (reducedMotion()) {
			if (hadKb && isField()) {
				;(document.activeElement as HTMLElement).blur()
				activeSyncKb?.()
			}
			const finish = () => {
				if (!jumping || g !== gen) return
				jumping = false
				scroller.scrollTop = 0
				opts.onLand?.()
			}
			if (needLoad) opts.loadTop!().then(finish, cancel)
			else finish()
			return
		}
		let fadeDone = false
		let dataDone = !needLoad
		const landDeadline = performance.now() + 300
		const tryLand = () => {
			if (!jumping || g !== gen || !fadeDone || !dataDone) return
			if (hadKb && scrollY > 4 && performance.now() < landDeadline) {
				landTimer = setTimeout(tryLand, 32)
				return
			}
			scroller.style.overflow = 'hidden'
			if (hadKb) activeSyncKb?.()
			scroller.scrollTop = 0
			opts.onLand?.()
			raf1 = requestAnimationFrame(() => {
				raf1 = 0
				scroller.style.overflow = ''
				jumping = false
				raf2 = requestAnimationFrame(() => {
					raf2 = 0
					scroller.classList.remove('top-fade')
				})
			})
		}
		scroller.classList.add('top-fade')
		if (hadKb && isField()) (document.activeElement as HTMLElement).blur()
		dimTimer = setTimeout(() => {
			fadeDone = true
			tryLand()
		}, 190)
		if (needLoad) {
			opts.loadTop!().then(() => {
				dataDone = true
				tryLand()
			}, cancel)
		}
	}
	const onTakeover = () => cancel()
	scroller.addEventListener('touchstart', onTakeover, { passive: true })
	scroller.addEventListener('wheel', onTakeover, { passive: true })
	const handle: TopJumpHandle = { go, cancel, active: () => jumping }
	topTargets.set(scroller, handle)
	if (getOwner()) {
		onCleanup(() => {
			cancel()
			scroller.removeEventListener('touchstart', onTakeover)
			scroller.removeEventListener('wheel', onTakeover)
			topTargets.delete(scroller)
		})
	}
	return handle
}

// Wires tapping non-interactive space or titles in a pane header to scroll its view to the top.
export function onHeaderTopTap(header: HTMLElement, target: TopJumpHandle | (() => void)) {
	header.classList.add('top-tap')
	header.addEventListener('click', (e) => {
		if ((e.target as Element | null)?.closest('button, a, input, select, textarea, label, [role="button"]')) return
		if (typeof target === 'function') target()
		else target.go(isField())
	})
}

export type KeyboardOptions = {
	onGrow?: () => boolean | void
	onTopTap?: (blurKb: boolean) => void
	isTopJumping?: () => boolean
}

// Tracks an on-screen keyboard that pans the document instead of resizing it (iOS Safari and iOS
// Home Screen web apps, which ignore interactive-widget=resizes-content) and bridges iOS status-bar
// taps to inner scrollers. Sets html.kb and --kb to the panned height so scroll containers pad their
// top and composers drop the bottom safe-area inset. When the body has 1 px overflow (iOS WebKit),
// parks window.scrollY at 1 while idle so a status-bar tap drops scrollY to 0 (or drops scrollY on
// frame 1 while the keyboard is open) and triggers onTopTap().
export function trackKeyboard(arg?: (() => boolean | void) | KeyboardOptions) {
	const opts: KeyboardOptions = typeof arg === 'function' ? { onGrow: arg } : (arg ?? {})
	const doc = document.documentElement
	const vv = window.visualViewport
	const readVvH = () => (vv && Number.isFinite(vv.height) && vv.height >= 100 ? vv.height : innerHeight)
	let lastH = readVvH()
	let lastWinY = scrollY
	let touching = false
	let dragUntil = 0
	let quietUntil = performance.now() + 200
	let parkTimer: ReturnType<typeof setTimeout> | undefined
	let blur1: ReturnType<typeof setTimeout> | undefined
	let blur2: ReturnType<typeof setTimeout> | undefined
	let settleTimer: ReturnType<typeof setTimeout> | undefined

	if (opts.onTopTap && 'scrollRestoration' in history) history.scrollRestoration = 'manual'
	const canPark = () => !!opts.onTopTap && doc.scrollHeight > doc.clientHeight
	const schedulePark = (ms = 450) => {
		if (!opts.onTopTap) return
		clearTimeout(parkTimer)
		parkTimer = setTimeout(park, ms)
	}
	const park = () => {
		if (!canPark()) return
		if (touching) return schedulePark(250)
		if (!isField() && !doc.classList.contains('kb') && !hasModal() && !document.hidden && scrollY !== 1) scrollTo(0, 1)
	}
	const sync = () => {
		if (opts.isTopJumping?.()) return
		const h = readVvH()
		const pan = Math.max(0, Math.round(doc.offsetHeight - h))
		const kb = isField() && !hasModal() && pan > 120
		if (kb) {
			clearTimeout(parkTimer)
			quietUntil = performance.now() + 600
			doc.style.setProperty('--kb', `${pan}px`)
		} else doc.style.removeProperty('--kb')
		const was = doc.classList.contains('kb')
		if (kb !== was) {
			doc.classList.toggle('kb', kb)
			if (!kb) {
				clearTimeout(settleTimer)
				quietUntil = performance.now() + 600
				schedulePark(450)
			}
		}
		// Measure the app shell and active composer/field in document space rather than doc.scrollHeight,
		// because Safari browser mode adds 200 px body::after headroom while html.kb is set.
		const appBottom = () => {
			const app = document.querySelector('.app')
			return app ? Math.round(app.getBoundingClientRect().bottom + scrollY) : doc.offsetHeight
		}
		const fieldBox = () => document.activeElement?.closest('.Composer') ?? document.activeElement
		const targetPan = (vh: number) => {
			const box = fieldBox()
			if (!box) return Math.max(0, appBottom() - vh)
			const bottom = Math.round(box.getBoundingClientRect().bottom + scrollY)
			return Math.max(0, Math.min(appBottom(), bottom) - vh)
		}
		const grew = kb && was && h < lastH - 10
		const shrunk = kb && was && h > lastH + 10
		if (kb && !was) opts.onGrow?.()
		if (grew) {
			opts.onGrow?.()
			clearTimeout(settleTimer)
			settleTimer = setTimeout(() => {
				if (!isField() || hasModal() || opts.isTopJumping?.()) return
				const sh = readVvH()
				const box = fieldBox()
				if (box && box.getBoundingClientRect().bottom > sh + 1) scrollTo(0, targetPan(sh))
			}, 320)
		} else if (shrunk) {
			clearTimeout(settleTimer)
			const maxY = Math.max(0, appBottom() - h)
			if (scrollY > maxY + 1) scrollTo(0, maxY)
			settleTimer = setTimeout(() => {
				if (!isField() || hasModal() || opts.isTopJumping?.()) return
				const sh = readVvH()
				const mY = Math.max(0, appBottom() - sh)
				const box = fieldBox()
				if (scrollY > mY + 2) scrollTo(0, mY)
				else if (box && box.getBoundingClientRect().bottom > sh + 1) scrollTo(0, targetPan(sh))
			}, 320)
		}
		// iOS sometimes raises the keyboard without panning the page (e.g. a field that kept focus while
		// the app was in the background), hiding the composer. Pan immediately only when truly unpanned.
		const box = fieldBox()
		const buried = !!box && box.getBoundingClientRect().bottom > h
		if (kb && buried && scrollY < 50 && scrollY + h < appBottom() - 2) {
			opts.onGrow?.()
			scrollTo(0, targetPan(h))
		}
		lastH = h
		lastWinY = scrollY
	}
	const settle = () => {
		sync()
		if (!doc.classList.contains('kb')) {
			clearTimeout(settleTimer)
			quietUntil = performance.now() + 600
			schedulePark(450)
		}
	}
	const onFocusIn = () => {
		if (isField()) {
			clearTimeout(parkTimer)
			quietUntil = performance.now() + 600
		}
		sync()
	}
	const onFocusOut = () => {
		quietUntil = performance.now() + 600
		clearTimeout(blur1)
		clearTimeout(blur2)
		blur1 = setTimeout(sync, 0)
		blur2 = setTimeout(sync, 350)
		schedulePark(500)
	}
	const onWinScroll = () => {
		const y = scrollY
		const prevY = lastWinY
		lastWinY = y
		if (!opts.onTopTap) return
		const now = performance.now()
		const h = readVvH()
		// Detect status-bar tap on frame 1 while keyboard is open: scrollY drops with no touch or resize.
		if (
			y > 0 &&
			doc.classList.contains('kb') &&
			isField() &&
			!hasModal() &&
			!opts.isTopJumping?.() &&
			!touching &&
			now >= dragUntil &&
			now >= quietUntil &&
			y < prevY - 2 &&
			Math.abs(h - lastH) <= 2
		) {
			quietUntil = now + 700
			opts.onTopTap(true)
			return
		}
		if (y > 0) return
		if (touching || now < dragUntil) {
			if (!doc.classList.contains('kb')) schedulePark(Math.max(450, Math.round(dragUntil - now) + 100))
			return
		}
		if (y === 0 && prevY > 0 && now >= quietUntil && !hasModal() && canPark()) {
			quietUntil = now + 700
			opts.onTopTap(isField())
		}
		// Wait for iOS's ~300 ms status-bar scroll-to-top animation to finish before re-parking at 1.
		if (!doc.classList.contains('kb')) schedulePark(450)
	}
	const onTouchStart = () => {
		touching = true
	}
	const onTouchEnd = (e: TouchEvent) => {
		touching = e.touches.length > 0
		if (!touching) {
			dragUntil = performance.now() + (e.type === 'touchcancel' ? 700 : 400)
			if (scrollY !== 1 && !doc.classList.contains('kb')) schedulePark(450)
		}
	}
	const onWheel = () => {
		dragUntil = performance.now() + 400
	}
	const onVis = () => {
		if (!document.hidden) settle()
	}

	activeSyncKb = sync
	vv?.addEventListener('resize', settle)
	window.addEventListener('resize', sync)
	window.addEventListener('pageshow', settle)
	window.addEventListener('scroll', onWinScroll, { passive: true })
	window.addEventListener('wheel', onWheel, { passive: true })
	document.addEventListener('focusin', onFocusIn)
	document.addEventListener('focusout', onFocusOut)
	document.addEventListener('touchstart', onTouchStart, { passive: true })
	document.addEventListener('touchend', onTouchEnd, { passive: true })
	document.addEventListener('touchcancel', onTouchEnd, { passive: true })
	document.addEventListener('visibilitychange', onVis)
	sync()
	if (opts.onTopTap) requestAnimationFrame(park)
	onCleanup(() => {
		clearTimeout(parkTimer)
		clearTimeout(blur1)
		clearTimeout(blur2)
		clearTimeout(settleTimer)
		if (activeSyncKb === sync) activeSyncKb = null
		vv?.removeEventListener('resize', settle)
		window.removeEventListener('resize', sync)
		window.removeEventListener('pageshow', settle)
		window.removeEventListener('scroll', onWinScroll)
		window.removeEventListener('wheel', onWheel)
		document.removeEventListener('focusin', onFocusIn)
		document.removeEventListener('focusout', onFocusOut)
		document.removeEventListener('touchstart', onTouchStart)
		document.removeEventListener('touchend', onTouchEnd)
		document.removeEventListener('touchcancel', onTouchEnd)
		document.removeEventListener('visibilitychange', onVis)
		doc.classList.remove('kb')
		doc.style.removeProperty('--kb')
		if (opts.onTopTap && scrollY <= 2) scrollTo(0, 0)
	})
	return { sync }
}

const nonTextInputTypes = new Set([
	'button',
	'checkbox',
	'color',
	'file',
	'hidden',
	'image',
	'radio',
	'range',
	'reset',
	'submit',
])

const isIOS = () =>
	typeof navigator !== 'undefined' &&
	(/iPad|iPhone|iPod/.test(navigator.userAgent) ||
		(navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1))

const isTextField = (el: Element | null | undefined) => {
	if (!el) return false
	if (el.tagName === 'TEXTAREA') return true
	if (el.tagName === 'INPUT') return !nonTextInputTypes.has(((el as HTMLInputElement).type || 'text').toLowerCase())
	return (el as HTMLElement).isContentEditable === true
}

let undoTimers: ReturnType<typeof setTimeout>[] = []
let undoInstalled = false

function clearUndoTimers() {
	for (const t of undoTimers) clearTimeout(t)
	undoTimers = []
}

function detachUndoFrame() {
	if (typeof document === 'undefined' || !document.body || !isIOS() || isTextField(document.activeElement)) return
	const frame = document.createElement('iframe')
	frame.src = 'about:blank'
	frame.hidden = true
	frame.setAttribute('aria-hidden', 'true')
	frame.tabIndex = -1
	document.body.append(frame)
	void frame.contentDocument
	frame.remove()
}

// Clears iOS WebKit's page-wide NSUndoManager outside active text editing so Shake to Undo never pops up on return.
export function clearNativeUndo() {
	clearUndoTimers()
	detachUndoFrame()
}

export function installIosUndoReset() {
	if (undoInstalled || typeof document === 'undefined' || !isIOS()) return
	undoInstalled = true
	const schedule = (followUp = false) => {
		clearUndoTimers()
		undoTimers.push(setTimeout(detachUndoFrame, 0))
		if (followUp) undoTimers.push(setTimeout(detachUndoFrame, 350))
	}
	document.addEventListener(
		'focusout',
		(e) => {
			if (e.target instanceof Element && isTextField(e.target)) schedule(true)
		},
		true,
	)
	document.addEventListener(
		'close',
		(e) => {
			if ((e.target as Element | null)?.tagName === 'DIALOG') schedule(false)
		},
		true,
	)
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) {
			const active = document.activeElement
			if (
				active instanceof HTMLElement &&
				isTextField(active) &&
				'value' in active &&
				!(active as HTMLInputElement).value
			)
				active.blur()
		}
		clearNativeUndo()
	})
	window.addEventListener('pageshow', clearNativeUndo)
	window.addEventListener('popstate', () => schedule(false))
}

installIosUndoReset()
