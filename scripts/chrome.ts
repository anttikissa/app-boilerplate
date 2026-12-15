// Run browser scenarios in isolated Chrome contexts.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
const chrome = [
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	'google-chrome',
	'chromium',
	'chromium-browser',
].find((c) => existsSync(c) || Bun.which(c))
if (!chrome) throw new Error('Chrome not found. Install Google Chrome or Chromium.')

const profile = mkdtempSync(`${tmpdir()}/browser-check-`)
const browser = Bun.spawn(
	[
		chrome,
		...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
		'--headless=new',
		'--remote-debugging-port=0',
		`--user-data-dir=${profile}`,
		'--no-first-run',
		'--no-default-browser-check',
		'--disable-background-networking',
		'--disable-component-update',
		'--disable-sync',
		'--disable-default-apps',
		'--disable-features=Translate,OptimizationHints,MediaRouter',
		// Every host name but localhost fails to resolve, so nothing leaves this machine.
		'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
		'about:blank',
	],
	{ stdout: 'ignore', stderr: 'ignore' },
)

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const errors: string[] = []

// One CDP connection to the browser; page commands go through their flat session ids.
async function connect() {
	const file = `${profile}/DevToolsActivePort`
	for (let i = 0; !existsSync(file) || !readFileSync(file, 'utf8').includes('\n'); i++) {
		if (i > 100) throw new Error('Chrome did not open its debugging port.')
		await sleep(100)
	}
	const [port, path] = readFileSync(file, 'utf8').trim().split('\n')
	const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`)
	await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)))
	let next = 0
	const pending = new Map<number, { resolve(v: any): void; reject(e: Error): void }>()
	ws.onmessage = (e) => {
		const m = JSON.parse(String(e.data))
		if (m.id !== undefined) {
			const p = pending.get(m.id)!
			pending.delete(m.id)
			if (m.error) p.reject(new Error(`${m.error.message} ${m.error.data ?? ''}`))
			else p.resolve(m.result)
		} else if (m.method === 'Runtime.exceptionThrown')
			errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
		else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
			errors.push(m.params.args.map((a: any) => a.value ?? a.description).join(' '))
		else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
			const { text, url } = m.params.entry
			errors.push(`${text} ${url ?? ''}`.trim())
		}
	}
	return (method: string, params = {}, sessionId?: string): Promise<any> =>
		new Promise((resolve, reject) => {
			pending.set(++next, { resolve, reject })
			ws.send(JSON.stringify({ id: next, method, params, sessionId }))
		})
}

const cdp = await connect()

// A page in its own browser context, so each account has its own cookies.
export async function page(name: string, origin: string) {
	const { browserContextId } = await cdp('Target.createBrowserContext')
	const { targetId } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId })
	const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true })
	for (const domain of ['Runtime', 'Log', 'Page', 'Network']) await cdp(`${domain}.enable`, {}, sessionId)
	const evaluate = async (expression: string) => {
		const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)
		if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception?.description}`)
		return r.result.value
	}
	return {
		evaluate,
		command: (method: string, params: object) => cdp(method, params, sessionId),
		// Waits until the expression is truthy and returns its value.
		async until(expression: string, what: string, ms = 5000) {
			for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
				const v = await evaluate(expression).catch(() => undefined)
				if (v) return v
			}
			throw new Error(`${name}: timed out waiting for ${what}`)
		},
		go: (path: string) => cdp('Page.navigate', { url: origin + path }, sessionId),
		async press(key: string, text?: string) {
			const code =
				key === 'Backspace'
					? 'Backspace'
					: key === 'ArrowUp'
						? 'ArrowUp'
						: key === 'Escape'
							? 'Escape'
							: key === ' '
								? 'Space'
								: `Key${key.toUpperCase()}`
			const vk =
				key === 'Backspace'
					? 8
					: key === 'ArrowUp'
						? 38
						: key === 'Escape'
							? 27
							: key === ' '
								? 32
								: key.toUpperCase().charCodeAt(0)
			await cdp(
				'Input.dispatchKeyEvent',
				{
					type: text ? 'keyDown' : 'rawKeyDown',
					key,
					code,
					windowsVirtualKeyCode: vk,
					nativeVirtualKeyCode: vk,
					...(text ? { text, unmodifiedText: text } : {}),
				},
				sessionId,
			)
			await cdp(
				'Input.dispatchKeyEvent',
				{ type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk },
				sessionId,
			)
		},
		offline: (offline: boolean) =>
			cdp(
				'Network.emulateNetworkConditions',
				{ offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
				sessionId,
			),
	}
}
export type Page = Awaited<ReturnType<typeof page>>

export async function closeBrowser() {
	await cdp('Browser.close').catch(() => {})
	browser.kill()
	await browser.exited
	rmSync(profile, { recursive: true, force: true })
}
