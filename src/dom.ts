// Plain DOM building and the reactive glue to the Solid store: elements, bindings, keyed lists, dialogs.
import { createEffect, createRoot, getOwner, onCleanup, type Owner, runWithOwner } from 'solid-js'

type Child = Node | string | number | null | undefined | false | Child[]
type Props = Record<string, unknown>

// An element with attributes, properties, `on*` listeners and children.
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]) {
	const el = document.createElement(tag)
	for (const [k, v] of Object.entries(props)) {
		if (v === undefined || v === null || v === false) continue
		if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener)
		else if (k in el && !k.includes('-') && k !== 'list' && k !== 'form') (el as any)[k] = v
		else el.setAttribute(k, v === true ? '' : String(v))
	}
	append(el, children)
	return el
}

export function append(el: Node, children: Child[]) {
	for (const c of children.flat(Infinity as 1) as Child[]) {
		if (c === null || c === undefined || c === false) continue
		el.appendChild(typeof c === 'object' ? (c as Node) : document.createTextNode(String(c)))
	}
}

export function replace(el: Element, ...children: Child[]) {
	el.replaceChildren()
	append(el, children)
}

// A reactive scope under owner (detached by default); call the returned function to dispose it. Every effect
// lives in one. Effect callbacks have no owner, so views made there pass the owner of the code that bound them.
export function scope(fn: () => void, owner: Owner | null = null) {
	let dispose = () => {}
	runWithOwner(owner, () =>
		createRoot((d) => {
			dispose = d
			fn()
		}),
	)
	return dispose
}

// Runs apply with the value of compute whenever it changes. compute reads the store; apply touches the DOM.
export function bind<T>(compute: () => T, apply: (value: T) => void) {
	createEffect(compute, (v) => void apply(v))
}

// Keeps parent's children in step with a list of keys, making each child once and disposing removed ones.
export function list(parent: Element, keys: () => string[], render: (key: string) => Node) {
	let items = new Map<string, { node: Node; dispose(): void }>()
	const owner = getOwner()
	bind(
		() => [...keys()],
		(ks) => {
			const next = new Map<string, { node: Node; dispose(): void }>()
			for (const k of ks) {
				let item = items.get(k)
				if (!item) {
					let node!: Node
					const dispose = scope(() => (node = render(k)), owner)
					item = { node, dispose }
				}
				next.set(k, item)
			}
			for (const [k, item] of items)
				if (!next.has(k)) {
					item.dispose()
					parent.removeChild(item.node)
				}
			let prev: Node | null = null
			for (const { node } of next.values()) {
				const want: Node | null = prev ? prev.nextSibling : parent.firstChild
				if (want !== node) parent.insertBefore(node, want)
				prev = node
			}
			items = next
		},
	)
}

// The focusable controls a Tab can reach inside el, in order.
function focusables(el: Element) {
	return [
		...el.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'),
	].filter((e) => !(e as HTMLButtonElement).disabled && e.offsetParent !== null)
}

// Tab and Shift-Tab wrap inside the topmost modal dialog, so focus never escapes to the page behind it or
// lands on the dialog itself (WebKit and Safari let it).
document.addEventListener('keydown', (e) => {
	if (e.key !== 'Tab') return
	const open = [...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].at(-1)
	if (!open) return
	const items = focusables(open)
	if (!items.length) return e.preventDefault()
	const i = items.indexOf(document.activeElement as HTMLElement)
	const next = e.shiftKey
		? i <= 0
			? items.at(-1)
			: items[i - 1]
		: i === -1 || i === items.length - 1
			? items[0]
			: items[i + 1]
	e.preventDefault()
	next!.focus()
})

// A modal dialog. Focus goes to `focus` (the first input, or the least destructive button), else the first
// control. The dialog removes itself when closed.
export function dialog(title: string, content: Child[], focus?: HTMLElement, className?: string) {
	const el = h(
		'dialog',
		{ class: className, 'aria-labelledby': 'dialog-title' },
		h('h2', { id: 'dialog-title', class: 'dialog-title' }, title),
		content,
	)
	el.addEventListener('close', () => el.remove())
	document.body.append(el)
	el.showModal()
	;(focus ?? focusables(el)[0])?.focus()
	return el
}

// A short message at the bottom of the screen.
export function toast(text: string) {
	const el = h('div', { class: 'toast', role: 'status' }, text)
	document.body.append(el)
	setTimeout(() => el.remove(), 4000)
}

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
				quietUntil = performance.now() + 600
				schedulePark(450)
			}
		}
		if (kb && (!was || h < lastH - 10)) {
			const pin = opts.onGrow?.()
			if (was && pin) scrollTo(0, Math.max(0, doc.scrollHeight - h))
		}
		lastH = h
		lastWinY = scrollY
	}
	const settle = () => {
		sync()
		if (!doc.classList.contains('kb')) {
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
