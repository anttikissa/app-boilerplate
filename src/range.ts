// Keep the native keyboard and accessibility controls while allowing vertical swipes on the track.
import { h } from './dom'

export function rangeControl(label: string, min: number, max: number, value: number, change: (value: number) => void) {
	const input = h('input', { type: 'range', 'aria-label': label })
	const thumb = h('span')
	const el = h('div', { class: 'range-control' }, input, thumb)
	function set(low: number, high: number, current: number) {
		input.min = String(low)
		input.max = String(high)
		input.value = String(current)
		el.style.setProperty('--fill', `${(100 * (input.valueAsNumber - low)) / (high - low)}%`)
	}
	set(min, max, value)
	input.oninput = () => {
		set(+input.min, +input.max, input.valueAsNumber)
		change(input.valueAsNumber)
	}
	function pick(x: number) {
		const { left, width } = el.getBoundingClientRect()
		const size = thumb.offsetWidth
		const before = input.value
		input.valueAsNumber = +input.min + ((x - left - size / 2) / (width - size)) * (+input.max - +input.min)
		if (input.value !== before) input.dispatchEvent(new Event('input', { bubbles: true }))
	}
	el.onclick = (e) => {
		if (e.target === el) pick(e.clientX)
	}
	let offset = 0
	thumb.onpointerdown = (e) => {
		if (!e.isPrimary || e.button !== 0) return
		offset = e.clientX - thumb.getBoundingClientRect().left - thumb.offsetWidth / 2
		thumb.setPointerCapture(e.pointerId)
	}
	thumb.onpointermove = (e) => {
		if (e.isPrimary && thumb.hasPointerCapture(e.pointerId)) pick(e.clientX - offset)
	}
	return { el, set }
}
