// Keep long presses separate from scrolling and suppress the tap after a hold.
import './Menu.css'
import { dialog } from './Dialog'
import { onCleanup } from 'solid-js'
export default function Menu(props: { label: string; actions: Record<string, () => void> }) {
	let timer: ReturnType<typeof setTimeout>, point: PointerEvent | undefined
	function cancel() {
		clearTimeout(timer)
		point = undefined
	}
	onCleanup(cancel)
	function open(x: number, y: number) {
		if (point) {
			const end = (e: TouchEvent) => {
				if (e.cancelable) e.preventDefault()
				clear()
			}
			function clear() {
				removeEventListener('touchend', end, true)
				removeEventListener('touchcancel', clear, true)
			}
			addEventListener('touchend', end, { capture: true, passive: false })
			addEventListener('touchcancel', clear, true)
		}
		cancel()
		if (document.querySelector('dialog.menu:modal')) return
		const box = dialog(
			'Actions',
			Object.entries(props.actions).map(
				([label, run]) =>
					(
						<button
							type="button"
							onClick={() => {
								box.close()
								run()
							}}
						>
							{label}
						</button>
					) as HTMLElement,
			),
			undefined,
			'menu',
		)
		box.closedBy = 'any'
		box.style.left = Math.max(8, Math.min(x, innerWidth - box.offsetWidth - 8)) + 'px'
		box.style.top = Math.max(8, Math.min(y, innerHeight - box.offsetHeight - 8)) + 'px'
	}
	return (
		<div
			class="Menu row"
			onContextMenu={(e) => {
				e.preventDefault()
				open(e.clientX, e.clientY)
			}}
			onPointerDown={(e) => {
				cancel()
				if (e.pointerType === 'touch' && !(e.target instanceof HTMLButtonElement)) {
					point = e
					timer = setTimeout(() => open(e.clientX, e.clientY), 500)
				}
			}}
			onPointerMove={(e) => {
				if (point && Math.hypot(point.clientX - e.clientX, point.clientY - e.clientY) > 9) cancel()
			}}
			onPointerUp={cancel}
			onPointerCancel={cancel}
		>
			<span>{props.label}</span>
			<button
				type="button"
				onClick={(e) => {
					const r = e.currentTarget.getBoundingClientRect()
					open(r.left, r.bottom)
				}}
			>
				Open menu
			</button>
		</div>
	)
}
