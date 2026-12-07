// The expensive check: two accounts in headless Chrome, driven over raw CDP, against the built prod client on a
// throwaway server. It covers what unit tests cannot: live sync between browsers, catch-up after a dropped
// connection and reaction counts. Chrome may not reach the network; the server has no secrets or push.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { config } from '../server/config'
import { fetch as handle } from '../server/app'
import { requireBuild } from '../server/static'
import { closeSessions } from '../server/sync'

assert(config.prod && config.test)
await requireBuild()
const chrome = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'google-chrome', 'chromium'].find(
	(c) => existsSync(c) || Bun.which(c),
)
if (!chrome) throw new Error('Chrome not found. Install Google Chrome or Chromium.')

const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: handle })
const origin = `http://localhost:${server.port}`
const profile = mkdtempSync(`${tmpdir()}/browser-check-`)
const browser = Bun.spawn(
	[
		chrome,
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const errors: string[] = []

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
		else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text)
	}
	return (method: string, params = {}, sessionId?: string): Promise<any> =>
		new Promise((resolve, reject) => {
			pending.set(++next, { resolve, reject })
			ws.send(JSON.stringify({ id: next, method, params, sessionId }))
		})
}

const cdp = await connect()

// A page in its own browser context, so each account has its own cookies.
async function page(name: string) {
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
		// Waits until the expression is truthy and returns its value.
		async until(expression: string, what: string, ms = 5000) {
			for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
				const v = await evaluate(expression).catch(() => undefined)
				if (v) return v
			}
			throw new Error(`${name}: timed out waiting for ${what}`)
		},
		go: (path: string) => cdp('Page.navigate', { url: origin + path }, sessionId),
		offline: (offline: boolean) =>
			cdp(
				'Network.emulateNetworkConditions',
				{ offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
				sessionId,
			),
	}
}
type Page = Awaited<ReturnType<typeof page>>

async function signup(p: Page, username: string) {
	await p.go('/')
	await p.until(`document.querySelector('main.auth button.link')`, 'the login form')
	await p.evaluate(`(() => {
		document.querySelector('main.auth button.link').click()
		const set = (name, value) => {
			const input = document.querySelector('[name=' + name + ']')
			input.value = value
			input.dispatchEvent(new Event('input', { bubbles: true }))
		}
		set('username', ${JSON.stringify(username)})
		set('password', 'browser-check-password')
		document.querySelector('main.auth form').requestSubmit()
	})()`)
	await p.until(`document.querySelector('.sidebar .me')?.textContent === ${JSON.stringify(username)}`, 'signup')
}

// The messages in the open timeline as "author: text [reactions]".
const timeline = `[...document.querySelectorAll('.timeline .message')].map((m) =>
	m.querySelector('.nick').textContent + ': ' + m.querySelector('.text').textContent +
	[...m.querySelectorAll('.reactions .reaction')].map((r) => ' [' + r.textContent + (r.ariaPressed === 'true' ? ' mine' : '') + ']').join(''))`
const lines = (p: Page): Promise<string[]> => p.evaluate(timeline)
const shows = (p: Page, list: string[], what: string) =>
	p.until(`JSON.stringify(${timeline}) === ${JSON.stringify(JSON.stringify(list))}`, what).catch(async (e) => {
		throw new Error(`${e.message}\n  want ${JSON.stringify(list)}\n  have ${JSON.stringify(await lines(p))}`)
	})

async function send(p: Page, text: string) {
	await p.evaluate(`(() => {
		const input = document.querySelector('.composer textarea')
		input.value = ${JSON.stringify(text)}
		input.dispatchEvent(new Event('input', { bubbles: true }))
		document.querySelector('.composer button.primary').click()
	})()`)
}

const message = (text: string) =>
	`[...document.querySelectorAll('.timeline .message')].find((m) => m.querySelector('.text').textContent === ${JSON.stringify(text)})`
const clickReaction = (p: Page, text: string) => p.evaluate(`${message(text)}.querySelector('.reaction').click()`)

try {
	const alice = await page('alice')
	const bob = await page('bob')
	await signup(alice, 'alice')
	await signup(bob, 'bob')
	// The login page asks /api/me and gets 401, which the browser logs.
	errors.length = 0
	const channel = await alice.evaluate(`fetch('/api/channels', {
		method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'check' }),
	}).then((r) => r.json()).then((c) => c.id)`)
	assert.equal(
		await bob.evaluate(`fetch('/api/channels/${channel}/members/me', { method: 'PUT' }).then((r) => r.status)`),
		200,
	)
	for (const p of [alice, bob]) {
		await p.go(`/c/${channel}`)
		await p.until(
			`!document.querySelector('.offline')?.checkVisibility() && document.querySelector('.composer textarea')`,
			'the channel',
		)
	}

	await send(alice, 'Live')
	await shows(bob, ['alice: Live'], 'a live message')

	// Bob drops off, misses one message and gets it exactly once when the stream comes back. Offline emulation
	// keeps an open stream alive, so the server also ends it, as a restart would.
	const bobSession = await bob.evaluate(
		`fetch('/api/sessions').then((r) => r.json()).then((b) => b.sessions.find((s) => s.current).id)`,
	)
	await bob.offline(true)
	closeSessions([bobSession])
	await bob.until(`document.querySelector('.offline').checkVisibility()`, 'the reconnecting notice')
	await send(alice, 'Missed')
	await shows(alice, ['alice: Live', 'alice: Missed'], 'the sent message')
	await sleep(500)
	assert.deepEqual(await lines(bob), ['alice: Live'], 'bob is offline')
	await bob.offline(false)
	await shows(bob, ['alice: Live', 'alice: Missed'], 'catch-up')
	await bob.until(`!document.querySelector('.offline').checkVisibility()`, 'reconnection')
	await sleep(500)
	assert.deepEqual(await lines(bob), ['alice: Live', 'alice: Missed'], 'catch-up delivers the message once')

	// Reaction counts move on both clients as each person adds and removes one.
	await bob.evaluate(
		`${message('Missed')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }))`,
	)
	await bob.until(`document.querySelector('dialog.message-menu[open] .menu-reactions')`, 'the message context menu')
	await bob.evaluate(`document.querySelector('dialog.message-menu[open] button[aria-label="👍"]').click()`)
	await shows(bob, ['alice: Live', 'alice: Missed [👍 1 mine]'], 'bob reacting')
	await shows(alice, ['alice: Live', 'alice: Missed [👍 1]'], 'bob reacting, seen by alice')
	await clickReaction(alice, 'Missed')
	await shows(alice, ['alice: Live', 'alice: Missed [👍 2 mine]'], 'alice reacting')
	await shows(bob, ['alice: Live', 'alice: Missed [👍 2 mine]'], 'alice reacting, seen by bob')
	await clickReaction(bob, 'Missed')
	await shows(bob, ['alice: Live', 'alice: Missed [👍 1]'], 'bob removing his')
	await shows(alice, ['alice: Live', 'alice: Missed [👍 1 mine]'], 'bob removing his, seen by alice')
	await clickReaction(alice, 'Missed')
	await shows(alice, ['alice: Live', 'alice: Missed'], 'alice removing hers')
	await shows(bob, ['alice: Live', 'alice: Missed'], 'alice removing hers, seen by bob')

	assert.deepEqual(errors, [], 'browser errors')
	console.log('Browser check passed.')
} finally {
	await cdp('Browser.close').catch(() => {})
	browser.kill()
	await browser.exited
	rmSync(profile, { recursive: true, force: true })
	await server.stop(true)
}
