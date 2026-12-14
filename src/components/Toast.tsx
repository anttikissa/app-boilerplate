// Show temporary feedback without moving the open screen.
import './Toast.css'
export function toast(text: string) {
	const el = (
		<div class="Toast" role="status">
			{text}
		</div>
	) as HTMLDivElement
	document.body.append(el)
	setTimeout(() => el.remove(), 4000)
}
