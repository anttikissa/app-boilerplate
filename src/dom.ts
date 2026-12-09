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

// Tracks an on-screen keyboard that pans the document instead of resizing it (iOS Safari and iOS
// Home Screen web apps, which ignore interactive-widget=resizes-content). Sets html.kb and --kb
// to the panned height so scroll containers can pad their top and composers can drop the bottom
// safe-area inset. Calls onGrow when the keyboard opens or grows (such as QWERTY -> Emoji); if
// onGrow returns true on a growth resize, scrolls the document once to true bottom so a bottom-
// pinned composer lands flush above the taller keyboard without frame-by-frame viewport chasing.
export function trackKeyboard(onGrow?: () => boolean | void) {
	const doc = document.documentElement
	const vv = window.visualViewport
	let lastH = vv?.height ?? innerHeight
	let blur1: ReturnType<typeof setTimeout> | undefined
	let blur2: ReturnType<typeof setTimeout> | undefined
	const isField = () => !!document.activeElement?.matches('textarea, input:not([type="file"])')
	const sync = () => {
		const h = vv && Number.isFinite(vv.height) && vv.height >= 100 ? vv.height : innerHeight
		const pan = Math.max(0, Math.round(doc.offsetHeight - h))
		const kb = isField() && !document.querySelector('dialog:modal') && pan > 120
		if (kb) doc.style.setProperty('--kb', `${pan}px`)
		else doc.style.removeProperty('--kb')
		const was = doc.classList.contains('kb')
		if (kb !== was) doc.classList.toggle('kb', kb)
		if (kb && (!was || h < lastH - 10)) {
			const pin = onGrow?.()
			if (was && pin) scrollTo(0, Math.max(0, doc.scrollHeight - h))
		}
		lastH = h
	}
	const onFocusOut = () => {
		clearTimeout(blur1)
		clearTimeout(blur2)
		blur1 = setTimeout(sync, 0)
		blur2 = setTimeout(sync, 350)
	}
	vv?.addEventListener('resize', sync)
	window.addEventListener('resize', sync)
	document.addEventListener('focusin', sync)
	document.addEventListener('focusout', onFocusOut)
	sync()
	onCleanup(() => {
		clearTimeout(blur1)
		clearTimeout(blur2)
		vv?.removeEventListener('resize', sync)
		window.removeEventListener('resize', sync)
		document.removeEventListener('focusin', sync)
		document.removeEventListener('focusout', onFocusOut)
		doc.classList.remove('kb')
		doc.style.removeProperty('--kb')
	})
}
