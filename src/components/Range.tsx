// A range slider that keeps the native keyboard and accessibility controls while allowing vertical swipes on
// the track.
import './Range.css'

export default function Range(props: {
	label: string
	min: number
	max: number
	value: number
	onChange: (value: number) => void
}) {
	let el!: HTMLDivElement
	let input!: HTMLInputElement
	let thumb!: HTMLSpanElement
	const fill = () => `${(100 * (props.value - props.min)) / (props.max - props.min)}%`
	function pick(x: number) {
		const { left, width } = el.getBoundingClientRect()
		const size = thumb.offsetWidth
		const before = input.value
		input.valueAsNumber = +input.min + ((x - left - size / 2) / (width - size)) * (+input.max - +input.min)
		if (input.value !== before) input.dispatchEvent(new Event('input', { bubbles: true }))
	}
	let offset = 0
	return (
		<div
			class="Range"
			ref={el}
			style={{ '--fill': fill() }}
			onClick={(e) => {
				if (e.target === el) pick(e.clientX)
			}}
		>
			<input
				ref={input}
				type="range"
				aria-label={props.label}
				min={props.min}
				max={props.max}
				value={props.value}
				onInput={() => props.onChange(input.valueAsNumber)}
			/>
			<span
				ref={thumb}
				onPointerDown={(e) => {
					if (!e.isPrimary || e.button !== 0) return
					offset = e.clientX - thumb.getBoundingClientRect().left - thumb.offsetWidth / 2
					thumb.setPointerCapture(e.pointerId)
				}}
				onPointerMove={(e) => {
					if (e.isPrimary && thumb.hasPointerCapture(e.pointerId)) pick(e.clientX - offset)
				}}
			/>
		</div>
	)
}
