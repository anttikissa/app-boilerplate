// Exercise the app's scroll action and return the visible result through Hal's authenticated upload.
import { stringify } from '../../shared/ason.ts'
import { secretId } from '../../shared/tid.ts'
import { topJump } from '../../src/lib/dom.ts'

const pane = document.querySelector('main')!
const rows = document.querySelector('section')!
const button = document.querySelector('button')!
const verdict = document.querySelector('output')!
const delivery = document.querySelector('[role=status]')!
const jump = topJump(pane)
for (let i = 1; i <= 60; i++) {
	const row = document.createElement('article')
	row.textContent = `Message ${i}`
	rows.append(row)
}
pane.scrollTop = pane.scrollHeight

async function check() {
	pane.scrollTop = pane.scrollHeight
	const start = pane.scrollTop
	if (location.hash !== '#verify-fail') jump.go()
	const deadline = performance.now() + 1500
	do {
		await new Promise(requestAnimationFrame)
	} while (jump.active() && performance.now() < deadline)
	const first = rows.firstElementChild!.getBoundingClientRect()
	const bounds = pane.getBoundingClientRect()
	const view = visualViewport!
	const top = Math.max(bounds.top + pane.clientTop, view.offsetTop)
	const bottom = Math.min(bounds.bottom, view.offsetTop + view.height)
	const pass =
		start > 0 &&
		first.top >= top - 1 &&
		first.bottom <= bottom + 1 &&
		document.elementFromPoint(first.x + 8, first.y + 8) === rows.firstElementChild
	return { pass, start, firstTop: first.top, firstBottom: first.bottom, top, bottom }
}

// A rendering of the sample page, excluding browser controls and the software keyboard.
async function renderPage() {
	const copy = document.documentElement.cloneNode(true) as HTMLElement
	copy.querySelector('script')!.remove()
	copy.style.height = '100%'
	copy.querySelector('section')!.style.transform = `translateY(${-pane.scrollTop}px)`
	const content = new XMLSerializer().serializeToString(copy)
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${innerWidth}" height="${innerHeight}"><foreignObject width="100%" height="100%">${content}</foreignObject></svg>`
	const image = new Image()
	image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
	try {
		await image.decode()
		const canvas = document.createElement('canvas')
		canvas.width = innerWidth
		canvas.height = innerHeight
		canvas.getContext('2d')!.drawImage(image, 0, 0)
		return canvas.toDataURL()
	} catch {
		return image.src
	}
}

button.disabled = false
button.onclick = async (event) => {
	button.disabled = true
	delivery.textContent = ''
	verdict.textContent = 'Testing...'
	const details = await check().catch((error) => ({ pass: false, error: String(error) }))
	const result = details.pass ? 'PASS' : 'FAIL'
	verdict.textContent = result
	const verification = location.hash.startsWith('#verify') || !event.isTrusted || navigator.webdriver
	const report = { result, verification, browser: navigator.userAgent, details }
	try {
		const run = location.pathname.split('/').pop()!.split('.')[0]
		const name = `${secretId(6)}.${run}`
		const body = stringify(details.pass ? report : { ...report, rendering: await renderPage() })
		const response = await fetch('/upload?name=' + name, { method: 'POST', body })
		if (!response.ok || (await response.json()).blob !== name.slice(0, 6))
			throw Error(`Upload failed (${response.status})`)
		delivery.textContent = 'Report sent.'
	} catch (error) {
		delivery.textContent = `Report not sent: ${error}`
	}
	button.disabled = false
}
