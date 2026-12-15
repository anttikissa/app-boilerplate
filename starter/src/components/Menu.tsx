// Keep long presses separate from scrolling and suppress the tap after a hold.
import './Menu.css'
import { createSignal, For, onCleanup, Show } from 'solid-js'
import Dialog from './Dialog'
export default function Menu(props: { label: string; actions: Record<string, () => void> }) {
	let timer: ReturnType<typeof setTimeout>, point: PointerEvent | undefined
	const [at, setAt] = createSignal<{ x: number; y: number }>()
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
		setAt({ x, y })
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
			<Show when={at()}>
				{(p) => (
					<Dialog
						class="menu"
						onClose={() => setAt()}
						onOpen={(box) => {
							box.style.left = Math.max(8, Math.min(p().x, innerWidth - box.offsetWidth - 8)) + 'px'
							box.style.top = Math.max(8, Math.min(p().y, innerHeight - box.offsetHeight - 8)) + 'px'
						}}
					>
						<h2>Actions</h2>
						<For each={Object.entries(props.actions)}>
							{([label, run]) => (
								<button
									type="button"
									onClick={() => {
										setAt()
										run()
									}}
								>
									{label}
								</button>
							)}
						</For>
					</Dialog>
				)}
			</Show>
		</div>
	)
}
