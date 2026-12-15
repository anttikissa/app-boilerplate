// Show content as a modal in the top layer while the caller's <Show> keeps it in the page.
import { createRoot, onSettled } from 'solid-js'
import type { JSX } from '@solidjs/web'
import './Dialog.css'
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

// Esc and a tap outside call onClose; Safari lacks closedby, so a click on the backdrop closes it in code. The first heading names the dialog. Focus goes to an autofocus field,
// else the first control.
export default function Dialog(props: {
	onClose: () => void
	class?: string
	onOpen?: (el: HTMLDialogElement) => void
	children: JSX.Element
}) {
	let el!: HTMLDialogElement,
		removed = false
	onSettled(() => {
		el.ariaLabelledByElements = [...el.querySelectorAll('h1, h2')].slice(0, 1)
		el.showModal()
		props.onOpen?.(el)
		// Closing before removal lets the browser return focus to the control that opened the dialog.
		return () => {
			removed = true
			el.close()
		}
	})
	return (
		<dialog
			ref={el}
			class={['Dialog', props.class]}
			closedby="any"
			onClose={() => removed || props.onClose()}
			onClick={(e) => {
				const r = el.getBoundingClientRect()
				const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
				if (e.target === el && !inside) el.close()
			}}
		>
			{props.children}
		</dialog>
	)
}

// A modal dialog. Focus goes to `focus` (the first input, or the least destructive button), else the first
// control. The dialog removes itself when closed.
export function dialog(
	title: string,
	content: (HTMLElement | string | null | false | undefined)[],
	focus?: HTMLElement,
	className?: string,
) {
	// Dialogs open from event handlers, which have no owner; the root owns the dialog until it closes.
	const [el, dispose] = createRoot(
		(dispose) =>
			[
				(
					<dialog class={['Dialog', className]} aria-labelledby="dialog-title">
						<h2 id="dialog-title" class="dialog-title">
							{title}
						</h2>
						{content}
					</dialog>
				) as HTMLDialogElement,
				dispose,
			] as const,
	)
	el.addEventListener('close', () => {
		el.remove()
		dispose()
	})
	document.body.append(el)
	el.showModal()
	;(focus ?? focusables(el)[0])?.focus()
	return el
}
