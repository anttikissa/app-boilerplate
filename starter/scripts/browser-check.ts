// Check sign-in, live editing, conflict resolution and sign-out in isolated Chrome contexts.
import assert from 'node:assert/strict'
import { page, closeBrowser, errors } from './chrome'
import { config } from '../server/config'
import { fetch as handle } from '../server/app'
import { requireBuild } from '../server/static'
assert(config.prod && config.test)
await requireBuild()
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: handle })
const origin = 'http://localhost:' + server.port
const field = "document.querySelector('.Note textarea')"
try {
	const [a, b] = await Promise.all([page('writer', origin), page('reader', origin)])
	for (const p of [a, b]) {
		await p.go('/')
		await p.until("document.querySelector('button.primary')", 'Get started')
		await p.until("document.querySelector('body > .status-strip')", 'iOS status strip')
		await p.evaluate("document.querySelector('button.primary').click()")
		await p.until(field + '?.disabled===false', 'live editor')
	}
	await a.evaluate(field + '.focus()')
	await a.command('Input.insertText', { text: 'Lunch at noon' })
	await b.until(field + ".value==='Lunch at noon'", 'live edit')
	await b.offline(true)
	await b.evaluate(field + '.focus()')
	await b.command('Input.insertText', { text: 'Later' })
	await b.until("document.body.innerText.includes('on this device only')", 'offline draft')
	await a.command('Input.insertText', { text: '!' })
	await a.until("document.querySelector('[role=status]').innerText.includes('Saved')", 'save')
	await b.offline(false)
	await b.evaluate("document.querySelector('.Note button').click()")
	await a.until(field + ".value==='Lunch at noon!Later'", 'merged on the writer')
	await b.until(field + ".value==='Lunch at noon!Later'", 'merged on the reader')
	await a.evaluate(`{
		const request = window.fetch
		window.fetch = (url, options) => {
			if (options?.method !== 'PATCH') return request(url, options)
			window.fetch = request
			return new Promise(resolve => {
				window.sendFirst = () => { const response = request(url, options); window.finishFirst = () => resolve(response) }
			})
		}
	}`)
	for (const [at, text] of [
		[999, '?'],
		[0, 'L'],
		[999, 'R'],
	] as const) {
		await a.evaluate(`${field}.focus(); ${field}.setSelectionRange(${at}, ${at})`)
		await a.command('Input.insertText', { text })
	}
	await b.evaluate(`${field}.focus(); ${field}.setSelectionRange(1, 1)`)
	await b.command('Input.insertText', { text: 'X' })
	const merged = field + ".value==='LLXunch at noon!Later?R'"
	await a.until(merged, 'middle insertion between queued edits')
	await a.evaluate('window.sendFirst()')
	await b.until(merged, 'all queued edits before the first HTTP response')
	await a.evaluate('window.finishFirst()')
	await a.evaluate("document.querySelector('main .stack > button').click()")
	await a.until("document.querySelector('dialog[open]')", 'devices')
	await a.evaluate(
		"[...document.querySelectorAll('dialog button')].find(x=>x.textContent==='Sign out on this device').click()",
	)
	await a.until("document.body.innerText.includes('permanently lose access')", 'last device warning')
	await a.evaluate("document.querySelector('dialog button.primary').click()")
	await a.until("document.body.innerText.includes('Get started')", 'signed out')
	await a.evaluate("location.hash='controls'")
	await a.until("document.querySelector('.Controls select')", 'gallery')
	const autoTouch = await a.evaluate(
		`[...document.querySelectorAll('button, a, input, select, textarea, dialog, main')].filter((el) => getComputedStyle(el).touchAction === 'auto').map((el) => el.tagName + '.' + el.className)`,
	)
	assert.deepEqual(autoTouch, [], 'no control allows browser double-tap zoom')
	await a.evaluate("document.querySelector('.Password button').click()")
	await a.until("document.querySelector('.Password input').type==='text'", 'password reveal')
	await a.evaluate("document.querySelector('.Menu').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))")
	await a.until("document.querySelector('.menu:modal')", 'context menu')
	await a.press('Escape')
	await a.until("!document.querySelector('dialog:modal')", 'dismissal')
	assert.deepEqual(errors, ['Failed to load resource: net::ERR_INTERNET_DISCONNECTED ' + origin + '/api/note'])
} catch (e) {
	console.error(errors)
	throw e
} finally {
	await closeBrowser()
	await server.stop(true)
}
