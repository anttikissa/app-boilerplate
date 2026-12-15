// A crop step for a profile photo: the user drags and zooms the picked image inside a circle, and gets a
// square image of the area inside it, up to 1024 px; the server makes the avatar and profile sizes from it.
import './Crop.css'
import { createSignal, Show } from 'solid-js'
import { copy } from '../copy'
import Dialog from './Dialog'

const VIEW = 280
const OUT = 1024

type Job = { bitmap: ImageBitmap; done: (file: File | null) => void }
const [job, setJob] = createSignal<Job>()

// Resolves to the cropped photo, or null when the user cancels.
export async function cropPhoto(file: File): Promise<File | null> {
	const bitmap = await createImageBitmap(file)
	job()?.done(null)
	return new Promise((resolve) =>
		setJob({
			bitmap,
			done: (file) => {
				setJob()
				bitmap.close()
				resolve(file)
			},
		}),
	)
}

// The crop step while a photo waits for it; the app shell renders this once.
export default function CropDialog() {
	return (
		<Show when={job()} keyed>
			{(j) => <Crop job={j} />}
		</Show>
	)
}

function Crop(props: { job: Job }) {
	const { bitmap, done } = props.job
	const base = VIEW / Math.min(bitmap.width, bitmap.height)
	let zoom = 1
	let x = (VIEW - bitmap.width * base) / 2
	let y = (VIEW - bitmap.height * base) / 2
	let result: File | null = null
	let canvas!: HTMLCanvasElement
	let slider!: HTMLInputElement
	let dialog!: HTMLDialogElement
	// Keeps the image covering the whole circle, then draws it.
	const draw = () => {
		const s = base * zoom
		x = Math.min(0, Math.max(VIEW - bitmap.width * s, x))
		y = Math.min(0, Math.max(VIEW - bitmap.height * s, y))
		const ctx = canvas.getContext('2d')!
		ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
		ctx.clearRect(0, 0, VIEW, VIEW)
		ctx.drawImage(bitmap, x, y, bitmap.width * s, bitmap.height * s)
	}
	const zoomTo = (z: number) => {
		const old = base * zoom
		zoom = Math.min(4, Math.max(1, z))
		const s = base * zoom
		x = VIEW / 2 - ((VIEW / 2 - x) / old) * s
		y = VIEW / 2 - ((VIEW / 2 - y) / old) * s
		slider.value = String(zoom)
		draw()
	}
	const save = async () => {
		const s = base * zoom
		const px = Math.min(OUT, Math.round(VIEW / s))
		const out = Object.assign(document.createElement('canvas'), { width: px, height: px })
		out.getContext('2d')!.drawImage(bitmap, -x / s, -y / s, VIEW / s, VIEW / s, 0, 0, px, px)
		const encode = (type: string) => new Promise<Blob | null>((ok) => out.toBlob(ok, type, 0.85))
		let blob = await encode('image/webp')
		if (blob?.type !== 'image/webp') blob = await encode('image/jpeg')
		if (blob) result = new File([blob], blob.type === 'image/webp' ? 'photo.webp' : 'photo.jpg', { type: blob.type })
		dialog.close()
	}
	return (
		<Dialog
			onClose={() => done(result)}
			class="Crop crop"
			onOpen={(el) => {
				dialog = el
				draw()
			}}
		>
			<h2>{copy.cropTitle}</h2>
			<div
				class="crop-area"
				tabindex={0}
				role="img"
				aria-label={copy.cropArea}
				onPointerDown={(e) => {
					const area = e.currentTarget
					area.setPointerCapture(e.pointerId)
					let last = { x: e.clientX, y: e.clientY }
					const move = (m: PointerEvent) => {
						x += m.clientX - last.x
						y += m.clientY - last.y
						last = { x: m.clientX, y: m.clientY }
						draw()
					}
					area.addEventListener('pointermove', move)
					area.addEventListener('pointerup', () => area.removeEventListener('pointermove', move), { once: true })
				}}
				onWheel={(e) => {
					e.preventDefault()
					zoomTo(zoom * Math.exp(-e.deltaY / 300))
				}}
				onKeyDown={(e) => {
					const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key]
					if (!step) return
					e.preventDefault()
					x += step[0]!
					y += step[1]!
					draw()
				}}
			>
				<canvas ref={canvas} width={VIEW * devicePixelRatio} height={VIEW * devicePixelRatio} />
			</div>
			<input
				ref={slider}
				type="range"
				min={1}
				max={4}
				step={0.01}
				value={1}
				aria-label={copy.zoom}
				onInput={() => zoomTo(+slider.value)}
			/>
			<div class="actions">
				<button type="button" onClick={() => dialog.close()}>
					{copy.cancel}
				</button>
				<button type="button" class="primary" autofocus={true} onClick={save}>
					{copy.save}
				</button>
			</div>
		</Dialog>
	)
}
