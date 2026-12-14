// The app tooltip: it shows at once on hover and keyboard focus, and on tap for touch, which has no hover.
import './Tooltip.css'

const tip = (<div class="Tooltip tooltip" role="tooltip" popover="manual" />) as HTMLDivElement
let owner: HTMLElement | null = null

function show(anchor: HTMLElement, text: string) {
	if (!text.trim()) return hide()
	owner = anchor
	tip.textContent = text
	if (!tip.isConnected) document.body.append(tip)
	tip.showPopover()
	const a = anchor.getBoundingClientRect()
	const t = tip.getBoundingClientRect()
	const left = Math.min(Math.max(8, a.left + a.width / 2 - t.width / 2), innerWidth - t.width - 8)
	const top = a.top - t.height - 6 >= 8 ? a.top - t.height - 6 : a.bottom + 6
	tip.style.left = `${left}px`
	tip.style.top = `${top}px`
}

function hide() {
	if (owner && tip.matches(':popover-open')) tip.hidePopover()
	owner = null
}

addEventListener('scroll', hide, true)
addEventListener('pointerdown', (e) => owner && !owner.contains(e.target as Node) && hide(), true)

export function tooltip(anchor: HTMLElement, text: () => string) {
	let pointer = ''
	anchor.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && show(anchor, text()))
	anchor.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hide())
	anchor.addEventListener('pointerdown', (e) => (pointer = e.pointerType))
	anchor.addEventListener('focus', () => anchor.matches(':focus-visible') && show(anchor, text()))
	anchor.addEventListener('blur', hide)
	anchor.addEventListener('click', () => {
		if (pointer === 'mouse') return
		if (owner === anchor) hide()
		else show(anchor, text())
	})
}
