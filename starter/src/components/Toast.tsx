// Let a reversible action offer Undo until the notice expires.
import './Toast.css'
let active: HTMLElement | undefined
export function toast(text: string, undo?: () => void) {
	active?.remove()
	const el = (
		<div class="Toast row" role="status" onClick={() => el.remove()}>
			{text}
			{undo && (
				<button
					type="button"
					onClick={() => {
						el.remove()
						undo()
					}}
				>
					Undo
				</button>
			)}
		</div>
	) as HTMLElement
	document.body.append(el)
	active = el
	setTimeout(() => el.remove(), 5000)
}
