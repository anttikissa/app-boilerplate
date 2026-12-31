// The expensive check: two accounts in headless Chrome, driven over raw CDP, against the built prod client on a
// throwaway server. It covers what unit tests cannot: live sync between browsers, catch-up after a dropped
// connection and reaction counts. Chrome may not reach the network; the server has no secrets or push.
import assert from 'node:assert/strict'
import { page as newPage, closeBrowser, errors, sleep, type Page } from './chrome'
import { config } from '../server/config'
import { fetch as handle } from '../server/app'
import { db } from '../server/db'
import { mirror } from '../server/mirror'
import { requireBuild } from '../server/static'
import { closeSessions } from '../server/sync'
import { tid } from '../shared/tid'

assert(config.prod && config.test)
await requireBuild()
const requested = Promise.withResolvers<void>()
const answered = Promise.withResolvers<void>()
let holdPost = false
const server = Bun.serve({
	hostname: '127.0.0.1',
	port: 0,
	async fetch(req, server) {
		if (!holdPost || req.method !== 'POST' || !new URL(req.url).pathname.endsWith('/messages'))
			return handle(req, server)
		holdPost = false
		await requested.promise
		const response = await handle(req, server)
		await answered.promise
		return response
	},
})
const origin = `http://localhost:${server.port}`
const page = (name: string) => newPage(name, origin)

async function signup(p: Page, username: string) {
	await p.go('/')
	await p.until(`document.querySelector('.sidebar-foot.guest-foot button.primary')`, 'the guest signup button')
	await p.until(`document.querySelector('body > .status-strip')`, 'the iOS status strip')
	await p.evaluate(`document.querySelector('.sidebar-foot.guest-foot button.primary').click()`)
	await p.until(`document.querySelector('dialog.auth-dialog[open] form')`, 'the signup dialog')
	await p.evaluate(`(() => {
		const dlg = document.querySelector('dialog.auth-dialog[open]')
		const set = (name, value) => {
			const input = dlg.querySelector('[name=' + name + ']')
			input.value = value
			input.dispatchEvent(new Event('input', { bubbles: true }))
		}
		set('username', ${JSON.stringify(username)})
		set('password', 'browser-check-password')
		dlg.querySelector('form').requestSubmit()
	})()`)
	await p.until(`document.querySelector('.Sidebar .me')?.textContent === ${JSON.stringify(username)}`, 'signup')
}

// The people's messages in the open timeline as "author: text [reactions]"; system lines are left out.
const timeline = `[...document.querySelectorAll('.timeline .message:not(.system)')].map((m) =>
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

	holdPost = true
	await send(alice, 'Live')
	await alice.until(
		`${message('Live')}?.querySelector('[role=status]')?.textContent === 'Sending'`,
		'inline status before the request starts',
	)
	assert.equal(await alice.evaluate(`document.querySelector('.composer textarea').value`), '')
	assert.equal(await alice.evaluate(`document.querySelector('.composer button.primary').disabled`), false)
	assert.equal(await alice.evaluate(`Object.keys(localStorage).some((key) => key.startsWith('outbox/'))`), true)
	requested.resolve()
	await shows(bob, ['alice: Live'], 'a live message')
	await alice.until(`${message('Live')}?.id.startsWith('m-')`, 'live confirmation ahead of the POST response')
	answered.resolve()
	assert.deepEqual(await lines(alice), ['alice: Live'], 'confirmation keeps only one row')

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

	// A signed-out guest can read the public channel and clicking a reaction opens the Create account modal.
	const guest = await page('guest')
	const welcome = await alice.evaluate(`(async () => {
		const post = (url, body) => fetch(url, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}).then(r => r.json())
		const c = await post('/api/channels', {name: 'this-is-hello'})
		await post('/api/channels/' + c.id + '/messages', {text: 'Hello!\\n\\n'.repeat(60), nonce: '${tid('n')}'})
		return c.id
	})()`)
	for (const width of [1280, 390]) {
		await guest.command('Emulation.setDeviceMetricsOverride', {
			width,
			height: 800,
			mobile: width === 390,
			deviceScaleFactor: 1,
		})
		await guest.go('/')
		await guest.until(
			`location.pathname === '/c/${welcome}' && document.querySelector('.timeline .message:not(.system) .text')?.getBoundingClientRect().top < 300 && document.querySelector('.timeline').scrollHeight > 800 && document.querySelector('.timeline').scrollTop === 0`,
			'the first paragraph of the guest introduction',
		)
	}
	await guest.command('Emulation.clearDeviceMetricsOverride', {})
	await guest.go(`/c/${channel}`)
	await shows(guest, ['alice: Live', 'alice: Missed [👍 1]'], 'guest reading public channel')
	await guest.command('Emulation.setDeviceMetricsOverride', {
		width: 390,
		height: 844,
		mobile: true,
		deviceScaleFactor: 1,
	})
	await guest.command('Emulation.setTouchEmulationEnabled', { enabled: true })
	const point = await guest.evaluate(
		"(() => { const r = document.querySelector('.header-actions .search-button').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()",
	)
	await guest.command('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
	await guest.command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
	await guest.until("document.activeElement?.type === 'search'", 'guest search focus')
	await guest.press('m', 'm')
	await guest.until(
		"document.querySelector('dialog.QuickSearch .list')?.textContent.includes('Missed')",
		'guest quick-search messages',
	)
	await guest.evaluate(
		"document.querySelector('dialog.QuickSearch input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))",
	)
	await guest.until(
		"location.search === '?q=m' && document.querySelector('.Search .results')?.textContent.includes('Missed')",
		'shareable guest search results',
	)
	await guest.evaluate("document.querySelector('.Search input').focus()")
	await guest.press('Escape')
	await shows(guest, ['alice: Live', 'alice: Missed [👍 1]'], 'return from search')
	const modifiers = await alice.evaluate('/Mac OS X|iPhone|iPad/.test(navigator.userAgent) ? 4 : 2')
	await alice.command('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'f', code: 'KeyF', modifiers })
	await alice.until("document.activeElement?.type === 'search'", 'member search shortcut')
	await alice.press('Escape')
	await alice.until("!document.querySelector('dialog.QuickSearch')", 'member closes quick search')
	await shows(alice, ['alice: Live', 'alice: Missed [👍 1]'], 'member returns from search')
	await clickReaction(guest, 'Missed')
	await guest.until(
		`document.querySelector('dialog.auth-dialog[open] h2')?.textContent === 'Create account'`,
		'guest reaction CTA',
	)
	errors.length = 0
	await clickReaction(alice, 'Missed')
	await shows(alice, ['alice: Live', 'alice: Missed [👍 2 mine]'], 'alice reacting')
	await shows(bob, ['alice: Live', 'alice: Missed [👍 2 mine]'], 'alice reacting, seen by bob')
	await alice.evaluate(`document.querySelector('a[href="/activity"]').click()`)
	await alice.until(
		`document.querySelectorAll('.Activity .item').length === 1 && document.querySelector('.Activity .item')?.textContent.includes('Reacted 👍: Missed')`,
		'only the other person’s reaction in Activity',
	)
	await clickReaction(bob, 'Missed')
	await shows(bob, ['alice: Live', 'alice: Missed [👍 1]'], 'bob removing his')
	await alice.until(
		`document.querySelector('.Activity .empty')?.textContent === 'No activity yet.'`,
		'live reaction removal in Activity',
	)
	await alice.evaluate('history.back()')
	await shows(alice, ['alice: Live', 'alice: Missed [👍 1 mine]'], 'bob removing his, seen by alice')
	await clickReaction(alice, 'Missed')
	await shows(alice, ['alice: Live', 'alice: Missed'], 'alice removing hers')
	await shows(bob, ['alice: Live', 'alice: Missed'], 'alice removing hers, seen by bob')

	// Alt+click marks "Live" unread: the line and its pill sit above it, reading pauses, and Escape marks it read.
	const lineAboveLive = `${message('Live')}.previousElementSibling?.classList.contains('unread-dock') && !!document.querySelector('.timeline .unread-line')`
	await bob.evaluate(
		`${message('Live')}.querySelector('.text').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }))`,
	)
	await bob.until(lineAboveLive, 'the unread line above "Live" after Mark as unread')
	await sleep(1000)
	assert.equal(await bob.evaluate(lineAboveLive), true, 'a channel marked unread stays unread at the bottom')
	await bob.evaluate(`document.activeElement?.blur()`)
	await bob.press('Escape')
	await bob.until(`!document.querySelector('.timeline [role=log] > .unread-line')`, 'Escape marks the channel read')

	// Threads: Bob opens a thread on "Live", sends a thread-only reply, then a broadcast reply; Alice sees both live.
	await alice.evaluate(`navigator.setAppBadge = async count => { window.badgeCount = count }`)
	await bob.evaluate(`${message('Live')}.querySelector('.HoverBar button.reply').click()`)
	await bob.until(
		`!document.querySelector('.Thread').hidden && document.querySelector('.Thread .composer textarea')`,
		'thread pane opens',
	)
	assert.ok((await bob.evaluate('location.pathname')).includes('/t/'), 'thread URL includes /t/')
	await bob.evaluate(`(() => {
		const input = document.querySelector('.Thread .composer textarea');
		input.value = 'Thread note';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		document.querySelector('.Thread .composer button.primary').click();
	})()`)
	await bob.until(
		`[...document.querySelectorAll('.Thread .thread-replies .message .text')].some((el) => el.textContent === 'Thread note')`,
		'bob sees thread reply',
	)
	await alice.until(
		`${message('Live')}.querySelector('.ThreadStrip .count')?.textContent === '1 reply'`,
		'alice sees live thread strip',
	)
	await alice.until('window.badgeCount === 1', 'a reply badges the thread author')
	assert.deepEqual(await lines(alice), ['alice: Live', 'alice: Missed'], 'regular thread reply stays out of channel')
	await bob.evaluate(`(() => {
		const cb = document.querySelector('.Thread .also-send-row input[type="checkbox"]');
		cb.checked = true;
		cb.dispatchEvent(new Event('change', { bubbles: true }));
		const input = document.querySelector('.Thread .composer textarea');
		input.value = 'Thread broadcast';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		document.querySelector('.Thread .composer button.primary').click();
	})()`)
	await shows(alice, ['alice: Live', 'alice: Missed', 'bob: Thread broadcast'], 'alice sees broadcast reply in channel')
	await alice.until(
		`${message('Live')}.querySelector('.ThreadStrip .count')?.textContent === '2 replies'`,
		'alice sees updated thread count',
	)
	await alice.until('window.badgeCount === 2', 'a broadcast reply counts once')
	await alice.evaluate(`document.querySelector('a[href="/activity"]').click()`)
	await alice.until(
		`document.querySelector('.Activity .item.unread')?.textContent.includes('Thread broadcast')`,
		'activity previews the latest reply',
	)
	await alice.until(
		`document.querySelector('.Activity .item.unread .unread-badge')?.textContent === '2'`,
		'activity shows the unread replies in the thread',
	)
	await alice.evaluate(`document.querySelector('.Activity .filters button:last-child').click()`)
	await alice.until(
		`location.search === '?unread=1' && document.querySelectorAll('.Activity .item').length === 1`,
		'unread activity groups replies',
	)
	await alice.evaluate(`document.querySelector('.Activity .item').click()`)
	await alice.until(
		`document.querySelector('.thread-replies .highlight .text')?.textContent === 'Thread note'`,
		'activity highlights the first unread reply',
	)
	await alice.until('window.badgeCount === 0', 'reading the visible replies clears the badge')
	await alice.evaluate(
		`document.querySelector('.thread-replies .message .text').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }))`,
	)
	await alice.until('window.badgeCount === 2', 'marking a reply unread pauses thread reading')
	await alice.until(
		`document.querySelector('.thread-replies > .unread-line + .unread-dock + .message')`,
		'the thread shows the unread line above the marked reply',
	)
	await alice.evaluate(`document.querySelector('.thread-back').click()`)
	await alice.until(`document.querySelector('.Activity .item.unread') !== null`, 'the thread stays unread in Activity')
	await alice.evaluate(`document.querySelector('.Activity .item.unread').click()`)
	await alice.until('window.badgeCount === 0', 'reopening the thread resumes reading')
	await alice.evaluate(`document.querySelector('.thread-back').click()`)
	await alice.until(
		`location.search === '?unread=1' && document.querySelector('.Activity') !== null`,
		'Back restores activity filters',
	)
	await alice.evaluate('history.back()')
	await alice.until(`document.querySelector('.channel') !== null`, 'back to channel')
	await alice.evaluate("document.querySelector('.message button.nick').click()")
	await alice.until("document.querySelector('.Profile:not([hidden]) h3')?.textContent === 'alice'", 'author profile')
	await alice.evaluate("document.querySelector('.Profile .close').click()")
	await alice.until("document.querySelector('.Profile').hidden", 'profile closes')
	// Clicking a broadcast reply's timestamp inside the thread highlights that message in the channel timeline.
	await bob.evaluate(`document.querySelector('.Thread .thread-replies .message .time-link.is-link').click()`)
	await bob.until(
		`${message('Thread broadcast')}.classList.contains('highlight')`,
		'open in channel highlights broadcast reply in main timeline',
	)
	await bob.evaluate(`document.querySelector('.Thread .thread-close').click()`)
	await bob.until(`document.querySelector('.Thread').hidden`, 'thread pane closes')

	// Fine-grained SolidJS rendering, 1,000-message scroll pinning, and sleep-wake catch-up across edit/delete/rename.
	const longChannel = await alice.evaluate(`fetch('/api/channels', {
		method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'long' }),
	}).then((r) => r.json()).then((c) => c.id)`)
	const fooChannel = await alice.evaluate(`fetch('/api/channels', {
		method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'foo' }),
	}).then((r) => r.json()).then((c) => c.id)`)
	assert.equal(
		await bob.evaluate(`fetch('/api/channels/${longChannel}/members/me', { method: 'PUT' }).then((r) => r.status)`),
		200,
	)
	assert.equal(
		await bob.evaluate(`fetch('/api/channels/${fooChannel}/members/me', { method: 'PUT' }).then((r) => r.status)`),
		200,
	)

	const aliceUser = db.query<{ id: string }, []>("SELECT id FROM users WHERE username = 'alice'").get()!
	const seededIds: string[] = []
	const insertMsg = db.query(
		'INSERT INTO messages (id, channel_id, user_id, text, reply_to, reply_excerpt, nonce, created_at) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)',
	)
	const baseTime = Date.now() - 2_000_000
	db.transaction(() => {
		for (let i = 1; i <= 1000; i++) {
			const id = tid('m', 2, baseTime + i * 1000)
			seededIds.push(id)
			insertMsg.run(id, longChannel, aliceUser.id, `Message ${i}`, `seed${i}`, baseTime + i * 1000)
		}
		db.run("UPDATE messages SET user_id = (SELECT id FROM users WHERE username = 'bob') WHERE id = ?", [seededIds[995]])
		for (let i = 0; i < 19; i++) {
			const user = tid('u')
			const name = `reader${i}`
			db.run('INSERT INTO users (id, username, username_key, password_hash, created_at) VALUES (?, ?, ?, ?, ?)', [
				user,
				name,
				name,
				'',
				baseTime,
			])
			db.run(
				'INSERT INTO messages (id, channel_id, user_id, text, nonce, created_at, thread_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
				[tid('m'), longChannel, user, 'Reply', 'reply', baseTime + 1000001 + i, seededIds[995]],
			)
		}
		db.run(`INSERT INTO thread_reads (thread_id, user_id) SELECT ?, id FROM users WHERE username = 'bob'`, [
			seededIds[995],
		])
	})()
	const m10 = seededIds[9]
	const m11 = seededIds[10]
	const m400 = seededIds[399]

	await bob.go(`/c/${longChannel}`)
	await bob.until(`document.querySelectorAll('.timeline .message').length === 50`, 'initial page of long channel')
	// Load all 1,000 messages into Bob's timeline.
	while ((await bob.evaluate(`document.querySelectorAll('.timeline .message').length`)) < 1000) {
		await bob.evaluate(`document.querySelector('.timeline-start button')?.click()`)
		await sleep(30)
	}
	assert.equal(await bob.evaluate(`document.querySelectorAll('.timeline .message').length`), 1000)
	const newest = `document.getElementById('m-${seededIds.at(-1)}')`
	await bob.evaluate(`document.querySelector('.timeline').scrollTop = document.querySelector('.timeline').scrollHeight`)
	await bob.until(
		`(() => { const t = document.querySelector('.timeline'); return t.scrollTop + t.clientHeight === t.scrollHeight })()`,
		'bottom of long channel',
	)
	const bottomPixel = `Math.round(${newest}.getBoundingClientRect().bottom * devicePixelRatio)`
	const bottom = await bob.evaluate(bottomPixel)
	await bob.evaluate(
		`${newest}.querySelector('.text').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }))`,
	)
	await bob.until(`${newest}.previousElementSibling?.classList.contains('unread-dock')`, 'line above newest message')
	await bob.evaluate(
		`Promise.all(document.querySelector('.timeline').getAnimations({subtree:true}).map(a=>a.finished)).then(()=>true)`,
	)
	assert.equal(await bob.evaluate(bottomPixel), bottom, 'marking unread keeps the last message in view')
	await bob.evaluate(`document.querySelector('.channel .back').click()`)
	await bob.until(`location.pathname === '/'`, 'channel list')
	const channelLink = `document.querySelector('.Sidebar a[href="/c/${longChannel}"]')`
	await bob.evaluate(`${channelLink}.click()`)
	await bob.until(
		`${newest} && ${channelLink}.querySelector('.unread-badge:not(.thread-unread-badge)')`,
		'reopened channel stays unread',
	)
	assert.ok(
		await bob.evaluate(`${newest}.previousElementSibling.classList.contains('unread-dock')`),
		'the line stays above the last message',
	)
	assert.equal(await bob.evaluate(bottomPixel), bottom, 'reopening keeps the last message in view')
	await bob.evaluate(`document.querySelector('.timeline').dispatchEvent(new WheelEvent('wheel', {deltaY: 40}))`)
	await bob.until(
		`${channelLink}.querySelector('.thread-unread-badge') !== null`,
		'scrolling at the bottom reads the channel',
	)
	await bob.evaluate(`{
		const t = document.querySelector('.timeline')
		t.dispatchEvent(Object.assign(new Event('touchstart'), { touches: [{ clientY: 300 }] }))
		t.dispatchEvent(new Event('touchend'))
	}`)
	await bob.until(`document.querySelector('.timeline .unread-line.fading')`, 'the line fades after scrolling')
	await bob.until(`!document.querySelector('.timeline .unread-line')`, 'dismiss the line')
	assert.equal(await bob.evaluate(bottomPixel), bottom, 'the last message stays in place after the fade')

	// Scroll Bob to message #400, stamp every DOM node, and watch mutations across all 1,000 rows.
	const topBefore = await bob.evaluate(`(async () => {
		const target = document.getElementById('m-${m400}');
		target.scrollIntoView({ block: 'start' });
		await new Promise((r) => setTimeout(r, 80));
		const rows = [...document.querySelectorAll('.timeline .message')];
		for (const el of rows) el.__orig = el.id;
		const fooLi = document.querySelector('.Sidebar a[href="/c/${fooChannel}"]').closest('li');
		fooLi.__origChannel = '${fooChannel}';
		window.__mutated = new Set();
		const obs = new MutationObserver((list) => {
			for (const rec of list) {
				const node = rec.target.nodeType === 1 ? rec.target : rec.target.parentElement;
				const msg = node?.closest?.('.message');
				if (msg) window.__mutated.add(msg.id);
			}
		});
		obs.observe(document.querySelector('.timeline [role="log"]'), { childList: true, subtree: true, characterData: true, attributes: true });
		return target.getBoundingClientRect().top;
	})()`)

	// Bob's laptop sleeps; Alice edits message #10 (growing it 6 lines), renames #foo -> #bar, and deletes message #11.
	const bobSession2 = await bob.evaluate(
		`fetch('/api/sessions').then((r) => r.json()).then((b) => b.sessions.find((s) => s.current).id)`,
	)
	await bob.offline(true)
	closeSessions([bobSession2])
	await bob.until(`document.querySelector('.offline').checkVisibility()`, 'bob asleep notice')

	assert.equal(
		await alice.evaluate(
			`fetch('/api/messages/${m10}', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Edited line 1\\nLine 2\\nLine 3\\nLine 4\\nLine 5\\nLine 6' }) }).then((r) => r.status)`,
		),
		200,
	)
	assert.equal(
		await alice.evaluate(
			`fetch('/api/channels/${fooChannel}', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'bar' }) }).then((r) => r.status)`,
		),
		200,
	)
	assert.equal(await alice.evaluate(`fetch('/api/messages/${m11}', { method: 'DELETE' }).then((r) => r.status)`), 200)

	// Bob wakes up and catches up from his cursor without re-rendering untouched rows or moving message #400.
	await bob.offline(false)
	await bob.until(
		`document.getElementById('m-${m10}')?.querySelector('.text')?.textContent?.startsWith('Edited line 1') &&
		 document.getElementById('m-${m11}')?.querySelector('.text')?.textContent === 'Message deleted' &&
		 document.querySelector('.Sidebar a[href="/c/${fooChannel}"]')?.textContent === '#bar'`,
		'sleep-wake catch-up for edit, delete, and channel rename',
	)
	await sleep(100)
	const syncResult = await bob.evaluate(`(() => {
		const rows = [...document.querySelectorAll('.timeline .message')];
		const allPreserved = rows.length === 1000 && rows.every((el) => el.__orig === el.id);
		const fooLi = document.querySelector('.Sidebar a[href="/c/${fooChannel}"]').closest('li');
		return {
			allPreserved,
			mutated: [...window.__mutated].sort(),
			m10Edited: !document.getElementById('m-${m10}').querySelector('.edited').hidden,
			m11Deleted: document.getElementById('m-${m11}').classList.contains('deleted'),
			fooPreserved: fooLi.__origChannel === '${fooChannel}',
			topAfter: document.getElementById('m-${m400}').getBoundingClientRect().top,
		};
	})()`)
	assert.equal(syncResult.allPreserved, true, 'all 1,000 message DOM nodes stay mounted')
	assert.deepEqual(syncResult.mutated, [`m-${m10}`, `m-${m11}`].sort(), 'only edited and deleted rows mutated')
	assert.equal(syncResult.m10Edited, true, 'edited badge shown')
	assert.equal(syncResult.m11Deleted, true, 'deleted tombstone class shown')
	assert.equal(syncResult.fooPreserved, true, 'renamed channel sidebar item updated in place')
	assert.ok(
		Math.abs(syncResult.topAfter - topBefore) <= 1,
		`message #400 scroll stayed pinned (before=${topBefore}, after=${syncResult.topAfter})`,
	)

	// On a phone the thread covers the channel; Back returns to the same place.
	await bob.command('Emulation.setDeviceMetricsOverride', {
		width: 390,
		height: 844,
		mobile: true,
		deviceScaleFactor: 1,
	})
	await sleep(200)
	const stripSize = await bob.evaluate(`(() => {
		const strip = document.querySelector('.timeline .ThreadStrip.has-unread');
		const list = strip.closest('.timeline');
		return [strip.clientWidth, strip.scrollWidth, list.clientWidth, list.scrollWidth];
	})()`)
	assert.equal(stripSize[1], stripSize[0], 'all thread controls fit: ' + stripSize)
	assert.equal(stripSize[3], stripSize[2], 'channel stays within phone width')
	const phoneTop = await bob.evaluate(`document.getElementById('m-${m400}').getBoundingClientRect().top`)
	await bob.evaluate(`document.getElementById('m-${m400}').querySelector('.HoverBar button.reply').click()`)
	await bob.until(
		`!document.querySelector('.Thread').hidden && !document.documentElement.matches(':active-view-transition')`,
		'phone thread finishes opening',
	)
	await bob.command('Emulation.setTouchEmulationEnabled', { enabled: true })
	const y = await bob.evaluate(`(() => {
		const spacer = document.createElement('div');
		spacer.id = 'keyboard-space';
		spacer.style.height = '350px';
		document.body.append(spacer);
		window.scrollTo(0, 350);
		document.querySelector('.Thread .Composer').addEventListener('touchstart', () => window.replyTouched = true, {once:true, passive:true});
		return document.querySelector('.Thread .Composer').getBoundingClientRect().bottom - 8;
	})()`)
	assert.equal(y, 486, 'the native pan moves the whole shell up')
	const drag = async (top: number, direction: number) => {
		await bob.command('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: top }] })
		for (const dy of [40, 100, 160])
			await bob.command('Input.dispatchTouchEvent', {
				type: 'touchMove',
				touchPoints: [{ x: 150, y: top + direction * dy }],
			})
		await bob.command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
		await bob.evaluate(
			`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`,
		)
	}
	await drag(y, 1)
	assert.ok(await bob.evaluate('window.replyTouched'), 'drag starts on the reply box')
	assert.equal(await bob.evaluate('scrollY'), 350, 'dragging the reply box cannot undo the keyboard pan')
	await bob.evaluate(`document.querySelector('.thread-timeline-inner').style.minHeight = '2000px'`)
	await drag(280, -1)
	assert.ok(await bob.evaluate(`document.querySelector('.thread-timeline').scrollTop > 0`), 'the thread still scrolls')
	await bob.evaluate(`document.querySelector('.thread-timeline-inner').style.minHeight = ''`)
	await bob.evaluate(`document.getElementById('keyboard-space').remove()`)
	await bob.command('Emulation.setTouchEmulationEnabled', { enabled: false })
	await bob.evaluate(`document.querySelector('.thread-back').click()`)
	await bob.until(`document.querySelector('.Thread').hidden`, 'phone thread closes')
	const autoTouch = await bob.evaluate(
		`[...document.querySelectorAll('button, a, input, textarea, dialog, .timeline, .thread-timeline')].filter((el) => getComputedStyle(el).touchAction === 'auto').map((el) => el.tagName + '.' + el.className)`,
	)
	assert.deepEqual(autoTouch, [], 'no control or scroller allows browser double-tap zoom')
	await sleep(200)
	const backTop = await bob.evaluate(`document.getElementById('m-${m400}').getBoundingClientRect().top`)
	assert.ok(
		Math.abs(backTop - phoneTop) <= 1,
		`Back from a thread keeps the place (before=${phoneTop}, after=${backTop})`,
	)
	await bob.command('Emulation.clearDeviceMetricsOverride', {})

	// Type-to-focus: desktop auto-focus, printable typing, Backspace, paste, Up-to-edit, and dialog/button guards.
	await alice.go(`/c/${longChannel}`)
	await alice.until(`document.activeElement?.matches('.composer textarea')`, 'desktop auto-focus on channel open')
	await alice.evaluate(`document.activeElement.blur()`)
	assert.equal(await alice.evaluate(`document.activeElement?.matches('.composer textarea')`), false)
	await alice.press('h', 'h')
	await alice.press('i', 'i')
	assert.equal(
		await alice.evaluate(`document.activeElement?.matches('.composer textarea')`),
		true,
		'typing focuses composer',
	)
	assert.equal(await alice.evaluate(`document.querySelector('.composer textarea').value`), 'hi')
	await alice.evaluate(`document.activeElement.blur()`)
	await alice.press('Backspace')
	assert.equal(
		await alice.evaluate(`document.activeElement?.matches('.composer textarea')`),
		true,
		'Backspace focuses composer',
	)
	assert.equal(await alice.evaluate(`document.querySelector('.composer textarea').value`), 'h')
	await alice.evaluate(`(() => {
		document.activeElement.blur();
		const dt = new DataTransfer();
		dt.setData('text/plain', 'ello');
		document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
	})()`)
	assert.equal(
		await alice.evaluate(`document.activeElement?.matches('.composer textarea')`),
		true,
		'paste focuses composer',
	)
	assert.equal(await alice.evaluate(`document.querySelector('.composer textarea').value`), 'hello')
	// Space on a focused button stays on the button instead of typing into the composer.
	await alice.evaluate(`document.querySelector('.header-actions button').focus()`)
	await alice.press(' ', ' ')
	assert.equal(
		await alice.evaluate(`document.querySelector('dialog[open]') !== null`),
		true,
		'Space activates focused Rename button',
	)
	assert.equal(
		await alice.evaluate(`document.querySelector('.composer textarea').value`),
		'hello',
		'Space on button not stolen',
	)
	// Typing while a modal dialog is open never leaks into the composer.
	await alice.press('x', 'x')
	assert.equal(
		await alice.evaluate(`document.querySelector('.composer textarea').value`),
		'hello',
		'dialog blocks type-to-focus',
	)
	await alice.evaluate(`document.querySelector('dialog[open]')?.close()`)
	// ArrowUp when composer is empty edits Alice's newest own message; Escape cancels.
	await alice.evaluate(
		`(() => { const ta = document.querySelector('.composer textarea'); ta.value = ''; ta.blur(); })()`,
	)
	await alice.press('ArrowUp')
	await alice.until(`document.querySelector('.edit-input') !== null`, 'ArrowUp opens inline edit on newest own message')
	assert.equal(await alice.evaluate(`document.querySelector('.edit-input').value`), 'Message 1000')
	await alice.press('Escape')
	await alice.until(`document.querySelector('.edit-input') === null`, 'Escape cancels inline edit')

	// Global Cmd+V image paste works even when focus is outside the composer.
	await alice.evaluate(`(() => {
		document.activeElement?.blur();
		const c = document.createElement('canvas');
		c.width = 24; c.height = 24;
		c.getContext('2d').fillStyle = '#0ea5e9';
		c.getContext('2d').fillRect(0, 0, 24, 24);
		const bin = atob(c.toDataURL('image/png').split(',')[1]);
		const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
		const dt = new DataTransfer();
		dt.items.add(new File([bytes], 'pasted.png', { type: 'image/png' }));
		document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
	})()`)
	await alice.until(
		`document.querySelectorAll('.composer .pending-image:not(.uploading)').length === 1`,
		'global paste attaches image without composer focus',
	)
	assert.equal(
		await alice.evaluate(`document.activeElement?.matches('.composer textarea')`),
		true,
		'global image paste focuses composer',
	)
	await alice.evaluate(`document.querySelector('.composer .pending-remove').click()`)
	await alice.until(`document.querySelectorAll('.composer .pending-image').length === 0`, 'removed pasted preview')

	// Attachment editing: image-only -> text-only, text-only -> image-only with reorder, and rounded image focus link.
	const attachPngs = `((input, names) => {
		const dt = new DataTransfer();
		const makePng = (w, h) => {
			const c = document.createElement('canvas');
			c.width = w; c.height = h;
			const ctx = c.getContext('2d');
			ctx.fillStyle = w === 40 ? '#2563eb' : '#16a34a';
			ctx.fillRect(0, 0, w, h);
			const bin = atob(c.toDataURL('image/png').split(',')[1]);
			const bytes = new Uint8Array(bin.length);
			for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
			return bytes;
		};
		for (const [name, w, h] of names) dt.items.add(new File([makePng(w, h)], name, { type: 'image/png' }));
		input.files = dt.files;
		input.dispatchEvent(new Event('change'));
	})`
	await alice.evaluate(`(${attachPngs})(document.querySelector('.composer input[type="file"]'), [['one.png', 40, 30]])`)
	await alice.until(
		`document.querySelector('.composer .pending-image:not(.uploading)') !== null`,
		'composer image uploaded',
	)
	await alice.evaluate(`document.querySelector('.composer button.primary').click()`)
	const imgPostId = await alice.until(
		`document.querySelector('.timeline .message[id] img[alt="one.png"]')?.closest('.message').id`,
		'image-only message posted',
	)
	const imgPostCheck = await alice.evaluate(`(() => {
		const m = document.getElementById('${imgPostId}');
		const a = m.querySelector('a.file-image');
		const cs = getComputedStyle(a);
		return {
			text: m.querySelector('.text').textContent,
			imgs: [...m.querySelectorAll('.files img')].map((i) => i.alt),
			display: cs.display,
			radius: cs.borderRadius,
		};
	})()`)
	assert.equal(imgPostCheck.text, '', 'image-only post has empty text')
	assert.deepEqual(imgPostCheck.imgs, ['one.png'])
	assert.equal(imgPostCheck.display, 'block', 'file-image anchor is block so focus halo wraps cleanly')
	assert.equal(imgPostCheck.radius, '8px', 'file-image anchor matches image border-radius')

	// 1. Image-only -> edit -> remove image + add text -> text-only with (edited).
	await alice.evaluate(
		`(() => { const ta = document.querySelector('.composer textarea'); ta.value = ''; ta.blur(); })()`,
	)
	await alice.press('ArrowUp')
	await alice.until(
		`document.querySelector('#${imgPostId} .edit-box') !== null`,
		'inline edit opens on image-only post',
	)
	assert.equal(
		await alice.evaluate(`document.querySelector('#${imgPostId} .files').hidden`),
		true,
		'static files hidden while editing',
	)
	await alice.evaluate(`document.querySelector('#${imgPostId} .edit-box button[aria-label="Remove one.png"]').click()`)
	await alice.evaluate(`(() => {
		const ta = document.querySelector('#${imgPostId} .edit-input');
		ta.value = 'Now text only';
		document.querySelector('#${imgPostId} .edit-box button.primary').click();
	})()`)
	await alice.until(`document.querySelector('#${imgPostId} .edit-box') === null`, 'image-only -> text-only edit saved')
	const asText = await alice.evaluate(`(() => {
		const m = document.getElementById('${imgPostId}');
		return {
			text: m.querySelector('.text').textContent,
			filesHidden: m.querySelector('.files').hidden,
			imgCount: m.querySelectorAll('.files img').length,
			edited: !m.querySelector('.edited').hidden,
		};
	})()`)
	assert.deepEqual(asText, { text: 'Now text only', filesHidden: true, imgCount: 0, edited: true })

	// 2. Text-only -> edit -> delete text + add two images + reorder -> image-only with (edited) in new order.
	await alice.evaluate(
		`(() => { const ta = document.querySelector('.composer textarea'); ta.value = ''; ta.blur(); })()`,
	)
	await alice.press('ArrowUp')
	await alice.until(
		`document.querySelector('#${imgPostId} .edit-box') !== null`,
		'inline edit reopens on text-only post',
	)
	await alice.evaluate(
		`(${attachPngs})(document.querySelector('#${imgPostId} .edit-box input[type="file"]'), [['one.png', 40, 30], ['two.png', 50, 30]])`,
	)
	await alice.until(
		`document.querySelectorAll('#${imgPostId} .edit-box .pending-image:not(.uploading)').length === 2`,
		'two edit images uploaded',
	)
	await alice.evaluate(
		`document.querySelector('#${imgPostId} .edit-box button[aria-label="Move two.png earlier"]').click()`,
	)
	await alice.evaluate(`(() => {
		const ta = document.querySelector('#${imgPostId} .edit-input');
		ta.value = '';
		document.querySelector('#${imgPostId} .edit-box button.primary').click();
	})()`)
	await alice.until(`document.querySelector('#${imgPostId} .edit-box') === null`, 'text-only -> image-only edit saved')
	const asImages = await alice.evaluate(`(() => {
		const m = document.getElementById('${imgPostId}');
		return {
			text: m.querySelector('.text').textContent,
			filesHidden: m.querySelector('.files').hidden,
			imgs: [...m.querySelectorAll('.files img')].map((i) => i.alt),
			edited: !m.querySelector('.edited').hidden,
		};
	})()`)
	assert.deepEqual(asImages, { text: '', filesHidden: false, imgs: ['two.png', 'one.png'], edited: true })

	// Pinned messages: pin via context menu, live pin badge + timeline notice + header count on both tabs,
	// open pins dialog, jump to a pinned message, and unpin.
	const pinTargetId = await alice.evaluate(
		`[...document.querySelectorAll('.timeline .message')].find((m) => m.querySelector('.text')?.textContent === 'Message 990')?.id`,
	)
	assert.ok(pinTargetId, 'found Message 990 to pin')
	await alice.evaluate(
		`document.getElementById('${pinTargetId}').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }))`,
	)
	await alice.until(`document.querySelector('dialog.message-menu[open]') !== null`, 'message menu opens for pin')
	await alice.evaluate(
		`[...document.querySelectorAll('dialog.message-menu button.menu-item')].find((b) => b.textContent === 'Pin').click()`,
	)
	await alice.until(`!document.querySelector('.pins-button').hidden`, 'header pin count appears on Alice')
	assert.equal(await alice.evaluate(`document.querySelector('.pins-button').textContent.trim()`), '1')
	await alice.until(
		`document.querySelector('#${pinTargetId} .pinned-badge')?.textContent?.includes('Pinned by')`,
		'pinned badge appears on message',
	)
	await alice.until(
		`[...document.querySelectorAll('.timeline .message.system .text')].some((el) => el.textContent === 'pinned a message')`,
		'pinned system message appears in timeline',
	)
	await bob.until(
		`!document.querySelector('.pins-button').hidden && document.querySelector('.pins-button').textContent.trim() === '1'`,
		'Bob receives live pin count update',
	)
	// Open pins list and tap the pinned message to jump and highlight it.
	await alice.evaluate(`document.querySelector('.pins-button').click()`)
	await alice.until(`document.querySelector('dialog.dialog-pins[open] .pin-jump') !== null`, 'pins dialog lists pin')
	assert.equal(
		await alice.evaluate(`document.querySelector('dialog.dialog-pins .pin-excerpt').textContent`),
		'Message 990',
	)
	await alice.evaluate(`document.querySelector('dialog.dialog-pins .pin-jump').click()`)
	await alice.until(
		`document.getElementById('${pinTargetId}').classList.contains('highlight')`,
		'jumped pin highlights',
	)
	// Unpin via the pins dialog and confirm count clears and unpinned notice appears.
	await alice.evaluate(`document.querySelector('.pins-button').click()`)
	await alice.until(`document.querySelector('dialog.dialog-pins[open] .pin-unpin') !== null`, 'pins dialog shows unpin')
	await alice.evaluate(`document.querySelector('dialog.dialog-pins .pin-unpin').click()`)
	await alice.until(`document.querySelector('dialog.dialog-pins .empty') !== null`, 'pins dialog empties after unpin')
	await alice.evaluate(`document.querySelector('dialog.dialog-pins[open]')?.close()`)
	await alice.until(`document.querySelector('.pins-button').hidden`, 'header pin count hides after unpin')
	await alice.until(
		`[...document.querySelectorAll('.timeline .message.system .text')].some((el) => el.textContent === 'unpinned a message')`,
		'unpinned system message appears in timeline',
	)
	await bob.until(`document.querySelector('.pins-button').hidden`, 'Bob sees pin count clear live')

	// Inline HTTP(S) URLs render as external links without breaking surrounding punctuation or @mentions inside URLs.
	await send(alice, 'See (https://example.com/guide/) and https://mastodon.social/@bob/1.')
	await bob.until(
		`document.querySelectorAll('.timeline .message .text a.msg-link').length === 2`,
		'Bob renders both inline links',
	)
	const linkAttrs =
		await bob.evaluate(`([...document.querySelectorAll('.timeline .message .text a.msg-link')].map((a) => ({
		href: a.getAttribute('href'),
		text: a.textContent,
		target: a.getAttribute('target'),
		rel: a.getAttribute('rel'),
	})))`)
	assert.deepEqual(linkAttrs, [
		{
			href: 'https://example.com/guide/',
			text: 'https://example.com/guide/',
			target: '_blank',
			rel: 'noopener noreferrer',
		},
		{
			href: 'https://mastodon.social/@bob/1',
			text: 'https://mastodon.social/@bob/1',
			target: '_blank',
			rel: 'noopener noreferrer',
		},
	])

	// Tap-top-to-scroll-up: on a multi-page channel, a far header tap fades out, lands on the top loaded
	// message, fades back in, and preloads the next older page anchored in place above it.
	const topCheck = await bob.evaluate(`(() => {
		const t = document.querySelector('.timeline');
		t.scrollTop = t.scrollHeight;
		const msgs = document.querySelectorAll('.timeline .message');
		return { firstId: msgs[0].id, count: msgs.length };
	})()`)
	await bob.until(
		`(() => { const t = document.querySelector('.timeline'); return t.scrollTop > 2 * t.clientHeight })()`,
		'Bob scrolled far down long channel',
	)
	const sawFade = await bob.evaluate(`(() => {
		document.querySelector('.channel > header h1').click();
		return document.querySelector('.timeline').classList.contains('top-fade');
	})()`)
	assert.equal(sawFade, true, 'far header tap starts fade-out immediately')
	await bob.until(
		`(() => {
			const t = document.querySelector('.timeline');
			return !t.classList.contains('top-fade') && document.querySelectorAll('.timeline .message').length > ${topCheck.count};
		})()`,
		'far header tap fades back in and preloads older page above',
	)
	const landedOffset = await bob.evaluate(`(() => {
		const t = document.querySelector('.timeline');
		const el = document.getElementById('${topCheck.firstId}');
		return Math.round(el.getBoundingClientRect().top - t.getBoundingClientRect().top);
	})()`)
	assert.ok(
		landedOffset >= -20 && landedOffset <= 150,
		`top loaded message stays anchored at viewport top (got ${landedOffset}px)`,
	)

	// The outer app shell blocks vertical rubberbanding while inner scrollable panes contain their own overscroll.
	const overscroll = await bob.evaluate(`({
		html: getComputedStyle(document.documentElement).overscrollBehaviorY,
		sidebar: getComputedStyle(document.querySelector('.sidebar-body')).overscrollBehaviorY,
		timeline: getComputedStyle(document.querySelector('.timeline')).overscrollBehaviorY,
	})`)
	assert.deepEqual(
		overscroll,
		{ html: 'none', sidebar: 'contain', timeline: 'contain' },
		'shell and pane overscroll rules',
	)

	// On a finite pane (Settings), a near header tap smooth-scrolls to 0 without fade, and an iOS-style
	// parked status-bar tap (window scrollY 1 -> 0) scrolls the active pane to 0 and re-parks at 1.
	await bob.go('/settings')
	await bob.until(
		`document.querySelector('.Settings > .body')?.scrollHeight > document.querySelector('.Settings > .body')?.clientHeight`,
		'settings body scrolls',
	)
	assert.equal(
		await bob.evaluate(`getComputedStyle(document.querySelector('.Settings > .body')).overscrollBehaviorY`),
		'contain',
		'settings body contains overscroll',
	)
	await bob.evaluate(`document.querySelector('.Settings > .body').scrollTop = 200`)
	const nearFaded = await bob.evaluate(`(() => {
		document.querySelector('.Settings > header h1').click();
		return document.querySelector('.Settings > .body').classList.contains('top-fade');
	})()`)
	assert.equal(nearFaded, false, 'near header tap smooth-scrolls without fade')
	await bob.until(`document.querySelector('.Settings > .body').scrollTop === 0`, 'near header tap reaches top')
	await bob.evaluate(`(async () => {
		document.body.style.height = 'calc(100% + 1px)';
		document.body.style.paddingTop = '1px';
		window.scrollTo(0, 1);
		await new Promise((r) => setTimeout(r, 750));
		document.querySelector('.Settings > .body').scrollTop = 240;
		window.scrollTo(0, 0);
	})()`)
	await bob.until(
		`document.querySelector('.Settings > .body').scrollTop === 0`,
		'parked status-bar tap scrolls pane to top',
	)
	await bob.until(`window.scrollY === 1`, 'status-bar tap re-parks window scrollY at 1')
	await bob.evaluate(`(() => {
		document.body.style.height = '';
		document.body.style.paddingTop = '';
		window.scrollTo(0, 0);
	})()`)

	// Update pill stays hidden when up to date, and Settings -> What's new marks the current version.
	assert.equal(
		await alice.evaluate(`document.querySelector('.pill.update').hidden`),
		true,
		'update pill hidden when client matches dist/version.txt',
	)
	await alice.go('/settings')
	await alice.until(`document.querySelector('.Settings') !== null`, 'settings page')
	await alice.go('/settings/chat-style')
	await alice.until(`document.querySelector('.ChatStyle .options.size button') !== null`, 'chat style page')
	await alice.evaluate(`[...document.querySelectorAll('.ChatStyle .options.size button')].at(-1).click()`)
	await alice.until(
		`getComputedStyle(document.documentElement).getPropertyValue('--chat-size') === '17px' && document.querySelector('.ChatStyle .options.size button:last-child').ariaPressed === 'true'`,
		'chat style picks a size',
	)
	await alice.evaluate(`document.querySelector('.ChatStyle .back').click()`)
	await alice.until(`document.querySelector('.Settings') !== null`, 'back to settings')
	await alice.evaluate(
		`[...document.querySelectorAll('.Settings button')].find((b) => b.textContent === "What's new?").click()`,
	)
	await alice.until(`document.querySelector('dialog.dialog-changelog[open]') !== null`, 'changelog dialog opens')
	const changelogUi = await alice.evaluate(`(() => {
		const d = document.querySelector('dialog.dialog-changelog[open]');
		return {
			summary: d.querySelector('.changelog-summary').textContent,
			currentBadges: d.querySelectorAll('.changelog-badge.is-current').length,
			newBadges: d.querySelectorAll('.changelog-badge.is-new').length,
			totalItems: d.querySelectorAll('.changelog-item').length,
		};
	})()`)
	assert.equal(changelogUi.currentBadges, 1, 'exactly one Current badge shown')
	assert.equal(changelogUi.newBadges, 0, 'no New badges when up to date')
	assert.ok(changelogUi.totalItems >= 2, 'changelog shows recent history even when up to date')
	assert.ok(changelogUi.summary.includes('Up to date'), 'changelog summary reports Up to date')
	await alice.evaluate(`document.querySelector('dialog.dialog-changelog[open]')?.close()`)

	// Replies-only channel: owner posts, non-owner joins silently, replies via the one-tap strip without broadcast,
	// and sees the channel composer appear live when the owner unlocks the channel.
	await alice.go('/')
	await alice.until(`document.querySelector('.Sidebar .new-channel-btn') !== null`, 'new channel button')
	await alice.evaluate(`document.querySelector('.Sidebar .new-channel-btn').click()`)
	await alice.until(`document.querySelector('dialog[open] input[name=name]') !== null`, 'new channel dialog')
	await alice.evaluate(`(() => {
		const d = document.querySelector('dialog[open]');
		const name = d.querySelector('input[name=name]');
		name.value = 'news';
		name.dispatchEvent(new Event('input', { bubbles: true }));
		const checks = d.querySelectorAll('input[type=checkbox]');
		checks[1].click();
		d.querySelector('form').requestSubmit();
	})()`)
	await alice.until(`document.querySelector('.ChannelHeader h1')?.textContent === '#news'`, 'alice opens #news')
	const newsPath = await alice.evaluate(`location.pathname`)
	await alice.evaluate(`(() => {
		const ta = document.querySelector('.channel .composer textarea');
		ta.value = 'Announcement one';
		ta.dispatchEvent(new Event('input', { bubbles: true }));
		document.querySelector('.channel .composer button.primary').click();
	})()`)
	await shows(alice, ['alice: Announcement one'], 'owner announcement posted')

	await bob.go(newsPath)
	await bob.until(
		`(() => { const el = document.querySelector('.channel .join'); return !!el && !el.hidden; })()`,
		'bob sees preview join bar',
	)
	await bob.evaluate(`document.querySelector('.channel .join button.primary').click()`)
	await bob.until(
		`(() => { const el = document.querySelector('.channel .replies-only-bar'); return !!el && !el.hidden; })()`,
		'bob sees replies-only bar',
	)
	const bobNews = await bob.evaluate(`(() => ({
		composerHidden: document.querySelector('.channel .composer').hidden,
		editHidden: document.querySelector('.ChannelHeader .header-actions button').hidden,
		systemCount: document.querySelectorAll('.timeline .message.system').length,
		emptyStrip: document.querySelector('.timeline .ThreadStrip.is-empty .count')?.textContent?.trim(),
		emptyUnreadHidden: document.querySelector('.timeline .ThreadStrip.is-empty .unread')?.hidden,
	}))()`)
	assert.equal(bobNews.composerHidden, true, 'non-owner channel composer hidden in replies-only channel')
	assert.equal(bobNews.editHidden, true, 'non-owner edit/rename hidden in replies-only channel')
	assert.equal(bobNews.systemCount, 1, 'joining a replies-only channel adds no join system message')
	assert.equal(bobNews.emptyStrip, 'Reply in thread', 'one-tap Reply in thread strip shown on empty root message')
	assert.equal(bobNews.emptyUnreadHidden, true, 'empty thread strip hides unread badge')

	await bob.evaluate(`document.querySelector('.timeline .ThreadStrip.is-empty').click()`)
	await bob.until(`document.querySelector('.Thread .thread-composer textarea') !== null`, 'bob opens thread via strip')
	assert.equal(
		await bob.evaluate(`document.querySelector('.Thread .also-send-row').hidden`),
		true,
		'also-send checkbox hidden for non-owner in replies-only thread',
	)
	await bob.evaluate(`(() => {
		const ta = document.querySelector('.Thread .thread-composer textarea');
		ta.value = 'Great update!';
		ta.dispatchEvent(new Event('input', { bubbles: true }));
		document.querySelector('.Thread .thread-composer button.primary').click();
	})()`)
	await bob.until(
		`${message('Announcement one')}?.querySelector('.ThreadStrip:not([hidden]):not(.is-empty) .count')?.textContent === '1 reply'`,
		'empty strip transitions to 1 reply after thread reply',
	)

	// Owner turns off replies-only in Edit channel dialog; Bob's channel composer appears live.
	await alice.evaluate(`document.querySelector('.ChannelHeader .header-actions button').click()`)
	await alice.until(`document.querySelector('dialog[open] input[type=checkbox]') !== null`, 'edit channel dialog')
	await alice.evaluate(`(() => {
		const d = document.querySelector('dialog[open]');
		d.querySelector('input[type=checkbox]').click();
		d.querySelector('form').requestSubmit();
	})()`)
	await bob.until(
		`document.querySelector('.channel .replies-only-bar').hidden && !document.querySelector('.channel .composer').hidden`,
		'bob composer unlocks live when owner disables replies-only',
	)

	// Inline custom emoji: a click without prior pointerdown (iOS Safari touch fuzzing) and a touch long-press both
	// open EmojiPreview instead of MessageMenu, while mouse drag selection across the emoji stays silent.
	const emojiPng = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
		'base64',
	)
	assert.ok(mirror('browser-check').saveEmoji('ranger', emojiPng, 'https://example.com/ranger.png'))
	await send(alice, 'Compare :ranger: now')
	await alice.until(`document.querySelector('.timeline .inline-emoji') !== null`, 'inline custom emoji rendered')
	const fuzzedOpen = await alice.evaluate(`(() => {
		const el = document.querySelector('.timeline .inline-emoji');
		const r = el.getBoundingClientRect();
		el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
		const p = document.querySelector('.EmojiPreview');
		return { open: p.matches(':popover-open'), code: p.querySelector('.emoji-preview-code')?.textContent };
	})()`)
	assert.deepEqual(fuzzedOpen, { open: true, code: ':ranger:' }, 'click without pointerdown opens inline emoji preview')
	await alice.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
	await alice.until(`!document.querySelector('.EmojiPreview').matches(':popover-open')`, 'preview closes on Escape')

	const longPress = await alice.evaluate(`(async () => {
		const el = document.querySelector('.timeline .inline-emoji');
		const img = el.querySelector('img');
		const r = el.getBoundingClientRect();
		const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
		img.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: cx, clientY: cy }));
		await new Promise((res) => setTimeout(res, 470));
		img.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', clientX: cx, clientY: cy }));
		el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: cx, clientY: cy }));
		const p = document.querySelector('.EmojiPreview');
		return {
			emojiOpen: p.matches(':popover-open'),
			code: p.querySelector('.emoji-preview-code')?.textContent,
			menuOpen: !!document.querySelector('dialog.message-menu[open]'),
		};
	})()`)
	assert.deepEqual(
		longPress,
		{ emojiOpen: true, code: ':ranger:', menuOpen: false },
		'touch long-press on inline emoji opens preview instead of message menu',
	)
	await alice.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)

	const mouseDrag = await alice.evaluate(`(() => {
		const el = document.querySelector('.timeline .inline-emoji');
		const r = el.getBoundingClientRect();
		const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
		el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0, clientX: cx, clientY: cy }));
		window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', button: 0, clientX: cx + 20, clientY: cy }));
		window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse', button: 0, clientX: cx + 20, clientY: cy }));
		el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: cx + 20, clientY: cy }));
		return document.querySelector('.EmojiPreview').matches(':popover-open');
	})()`)
	assert.equal(mouseDrag, false, 'mouse drag across inline emoji never opens preview')

	assert.deepEqual(errors, [], 'browser errors')
	console.log('Browser check passed.')
} finally {
	await closeBrowser()
	await server.stop(true)
}
