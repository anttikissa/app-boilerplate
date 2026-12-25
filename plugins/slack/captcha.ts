// Shows the headless Slack page to a person over HTTP so they can solve a CAPTCHA themselves.
import { secretId } from '../../shared/tid'
import type { BrowserHandle } from './browser'

const page = (key: string) => `<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Slack CAPTCHA</title>
<style>
:where(*) { touch-action: manipulation; }
body { margin: 0; font: 15px system-ui; background: #111; color: #eee; }
p { margin: 8px 12px; }
img { display: block; max-width: 100%; cursor: crosshair; touch-action: pinch-zoom; user-select: none; }
form { display: flex; gap: 8px; margin: 8px 12px; }
input { flex: 1; font-size: 16px; }
</style>
<p>Click, drag, and type here to solve the CAPTCHA. This page closes itself when Slack moves on.</p>
<form id="f"><input id="t" placeholder="Text to type" autocomplete="off"><button>Type</button><button type="button" id="enter">Enter</button></form>
<img id="s" alt="Slack page" draggable="false">
<script>
const key = ${JSON.stringify(key)}
const s = document.getElementById('s')
const send = (body) => fetch('/' + key + '/input', { method: 'POST', body: JSON.stringify(body) })
const at = (e) => {
	const r = s.getBoundingClientRect()
	return { x: Math.round((e.clientX - r.left) * s.naturalWidth / r.width), y: Math.round((e.clientY - r.top) * s.naturalHeight / r.height) }
}
let down = false
s.onpointerdown = (e) => { down = true; s.setPointerCapture(e.pointerId); send({ type: 'mousePressed', ...at(e) }) }
s.onpointermove = (e) => { if (down) send({ type: 'mouseMoved', ...at(e) }) }
s.onpointerup = (e) => { down = false; send({ type: 'mouseReleased', ...at(e) }) }
document.getElementById('f').onsubmit = (e) => { e.preventDefault(); const t = document.getElementById('t'); send({ type: 'text', text: t.value }); t.value = '' }
document.getElementById('enter').onclick = () => send({ type: 'enter' })
const load = async () => {
	const r = await fetch('/' + key + '/shot')
	if (r.status === 410) { document.body.innerHTML = '<p>Done. Slack moved on.</p>'; return }
	if (r.ok) s.src = URL.createObjectURL(await r.blob())
	setTimeout(load, 700)
}
load()
</script>`

// Serves screenshots and forwards clicks and typing until isSolved() turns true.
export async function serveCaptcha(
	browser: BrowserHandle,
	port: number,
	isSolved: () => Promise<boolean>,
	log: (message: string) => void,
): Promise<void> {
	const key = secretId()
	await browser.evaluate(
		`document.querySelector('iframe[src*="captcha"], iframe[src*="turnstile"], iframe[src*="arkose"], .g-recaptcha, [data-sitekey]')?.scrollIntoView({ block: 'center' })`,
	)
	let solved = false
	let shot: Promise<Blob> | undefined
	const mouse = (type: string, x: number, y: number) =>
		browser.cdp(
			'Input.dispatchMouseEvent',
			{ type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 },
			browser.sessionId,
		)
	const server = Bun.serve({
		hostname: '127.0.0.1',
		port,
		idleTimeout: 60,
		async fetch(req) {
			const path = new URL(req.url).pathname
			if (path === `/${key}`) return new Response(page(key), { headers: { 'content-type': 'text/html' } })
			if (path === `/${key}/shot`) {
				if (solved) return new Response(null, { status: 410 })
				// Overlapping captures hang Chromium, so requests share the one in flight.
				shot ??= (async () => {
					const { data } = await browser.cdp(
						'Page.captureScreenshot',
						{ format: 'jpeg', quality: 90 },
						browser.sessionId,
					)
					return new Blob([Buffer.from(data, 'base64')], { type: 'image/jpeg' })
				})().finally(() => (shot = undefined))
				return new Response(await shot, {
					headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' },
				})
			}
			if (path === `/${key}/input` && req.method === 'POST') {
				const input = (await req.json()) as { type: string; x?: number; y?: number; text?: string }
				if (input.type === 'text' && input.text) await browser.typeText(input.text, 40)
				else if (input.type === 'enter') {
					for (const type of ['keyDown', 'keyUp']) {
						await browser.cdp(
							'Input.dispatchKeyEvent',
							{
								type,
								key: 'Enter',
								code: 'Enter',
								windowsVirtualKeyCode: 13,
								text: type === 'keyDown' ? '\r' : undefined,
							},
							browser.sessionId,
						)
					}
				} else if (['mousePressed', 'mouseMoved', 'mouseReleased'].includes(input.type)) {
					await mouse(input.type, Number(input.x), Number(input.y))
				}
				return new Response(null, { status: 204 })
			}
			return new Response('Not found', { status: 404 })
		},
	})
	log(`Slack shows a CAPTCHA. Solve it at port ${port}, path /${key}`)
	try {
		while (!(await isSolved())) await Bun.sleep(1000)
		solved = true
		log('CAPTCHA is gone; continuing.')
		await Bun.sleep(1500)
	} finally {
		server.stop(true)
	}
}
