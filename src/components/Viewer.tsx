// A full-screen image viewer, as in Photos: side swipes, arrow keys or buttons turn to the previous or
// next image, and the close button, Escape, a click beside the image or a vertical swipe closes it.
import './Viewer.css'

export type ViewerItem = { src: string; w: number; h: number; alt: string; title: string; subtitle: string }

const icon = (d: string) => {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.setAttribute('viewBox', '0 0 16 16')
	svg.setAttribute('width', '18')
	svg.setAttribute('height', '18')
	svg.setAttribute('fill', 'none')
	svg.setAttribute('stroke', 'currentColor')
	svg.setAttribute('stroke-width', '1.75')
	svg.setAttribute('stroke-linecap', 'round')
	svg.setAttribute('stroke-linejoin', 'round')
	svg.setAttribute('aria-hidden', 'true')
	const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
	path.setAttribute('d', d)
	svg.append(path)
	return svg
}

export function openViewer(
	items: ViewerItem[],
	start: number,
	labels: { close: string; previous: string; next: string },
) {
	let index = start
	const strip = (
		<div class="viewer-strip">
			{items.map((it) => (
				<div class="viewer-page">
					<img
						src={it.src}
						alt={it.alt}
						width={it.w}
						height={it.h}
						style={`--w: ${it.w}; --h: ${it.h}`}
						loading="lazy"
					/>
				</div>
			))}
		</div>
	) as HTMLDivElement
	const title = (<b />) as HTMLElement
	const subtitle = (<span />) as HTMLSpanElement
	const close = (
		<button type="button" class="viewer-close" aria-label={labels.close} onClick={() => leave()}>
			{icon('M4 4l8 8M12 4l-8 8')}
		</button>
	) as HTMLButtonElement
	const prev = (
		<button type="button" class="viewer-turn prev" aria-label={labels.previous} onClick={() => turn(-1)}>
			{icon('M10 3.5 5.5 8l4.5 4.5')}
		</button>
	) as HTMLButtonElement
	const next = (
		<button type="button" class="viewer-turn next" aria-label={labels.next} onClick={() => turn(1)}>
			{icon('M6 3.5 10.5 8 6 12.5')}
		</button>
	) as HTMLButtonElement
	const el = (
		<dialog class="Viewer viewer" aria-label={items[start]?.alt ?? ''}>
			{strip}
			<div class="viewer-bar">
				<div class="viewer-title">
					{title}
					{subtitle}
				</div>
				{close}
			</div>
			{prev}
			{next}
		</dialog>
	) as HTMLDialogElement

	const show = () => {
		const it = items[index]!
		title.textContent = it.title
		subtitle.textContent = it.subtitle
		el.setAttribute('aria-label', it.alt)
		prev.hidden = index === 0
		next.hidden = index === items.length - 1
	}
	// Turns in 150 ms, faster than the browser's smooth scroll; snapping stays off while it moves.
	let target = -1
	let frame = 0
	const turn = (step: number) => {
		const to = Math.min(Math.max((frame ? target : index) + step, 0), items.length - 1)
		if (to === (frame ? target : index)) return
		target = to
		cancelAnimationFrame(frame)
		const from = strip.scrollLeft
		const t0 = performance.now()
		strip.style.scrollSnapType = 'none'
		const tick = (now: number) => {
			const p = Math.min((now - t0) / 150, 1)
			strip.scrollLeft = from + (to * strip.clientWidth - from) * (1 - (1 - p) ** 3)
			if (p < 1) frame = requestAnimationFrame(tick)
			else ((frame = 0), (strip.style.scrollSnapType = ''))
		}
		frame = requestAnimationFrame(tick)
	}
	const leave = () => {
		el.classList.add('leaving')
		setTimeout(() => el.close(), 150)
	}
	strip.addEventListener('scroll', () => {
		const i = Math.round(strip.scrollLeft / strip.clientWidth)
		if (i !== index && items[i]) ((index = i), show())
	})
	el.addEventListener('keydown', (e) => {
		if (e.key === 'ArrowLeft') turn(-1)
		else if (e.key === 'ArrowRight') turn(1)
		else return
		e.preventDefault()
	})
	// A click on the dark area beside the image closes the viewer.
	strip.addEventListener('click', (e) => {
		if (!(e.target instanceof HTMLImageElement)) leave()
	})

	// A vertical swipe carries the image with the finger; a long or fast swipe closes the viewer.
	let from: { x: number; y: number; t: number; id: number; dy: number; vertical: boolean } | null = null
	const drag = (dy: number) => {
		strip.style.transform = dy ? `translateY(${dy}px)` : ''
		el.style.setProperty('--fade', String(1 - Math.min(Math.abs(dy) / 500, 1)))
	}
	strip.addEventListener('pointerdown', (e) => {
		if (e.pointerType !== 'mouse')
			from = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, dy: 0, vertical: false }
	})
	strip.addEventListener('pointermove', (e) => {
		if (!from || e.pointerId !== from.id) return
		const dy = e.clientY - from.y
		if (!from.vertical) {
			if (Math.abs(dy) < 10) return
			if (Math.abs(e.clientX - from.x) > Math.abs(dy)) return void (from = null)
			from.vertical = true
			el.classList.add('held')
		}
		from.dy = dy
		drag(dy)
	})
	const up = (e: PointerEvent) => {
		if (!from || e.pointerId !== from.id) return
		const { dy, t, vertical } = from
		from = null
		if (!vertical) return
		el.classList.remove('held')
		if (Math.abs(dy) > 100 || (Math.abs(dy) > 30 && Math.abs(dy) / (e.timeStamp - t) > 0.5)) {
			drag(dy < 0 ? -innerHeight : innerHeight)
			setTimeout(() => el.close(), 200)
		} else drag(0)
	}
	strip.addEventListener('pointerup', up)
	strip.addEventListener('pointercancel', up)

	el.addEventListener('close', () => el.remove())
	document.body.append(el)
	if (matchMedia('(pointer: coarse)').matches) document.querySelector<HTMLElement>('.Composer textarea:focus')?.blur()
	el.showModal()
	strip.scrollLeft = start * strip.clientWidth
	show()
	close.focus({ preventScroll: true })
}
