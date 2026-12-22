// Check the built UI and public agent workflow together without production data, secrets or push delivery.
import assert from 'node:assert/strict'
import { config } from './config'
import { fetch as handle } from './app'
import { requireBuild } from './static'
import { tid, secretId } from '../shared/tid'

assert(config.prod && config.test)
await requireBuild()
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: handle })
const url = server.url
const request = (path: string, method = 'GET', token = '', body?: unknown) =>
	fetch(new URL(path, url), {
		method,
		headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
		body: body === undefined ? undefined : JSON.stringify(body),
	})

async function call<T>(path: string, method = 'GET', token = '', body?: unknown): Promise<T> {
	const response = await request(path, method, token, body)
	assert(response.ok, `${method} ${path}: ${response.status}`)
	return response.json() as Promise<T>
}

try {
	const home = await request('/')
	assert.equal(home.headers.get('cache-control'), 'no-store')
	assert.match(home.headers.get('link') ?? '', /<\/llms\.txt>;\s*rel="service-doc"/)
	assert.match(home.headers.get('vary') ?? '', /\bAccept\b/i)
	const html = await home.text()
	assert.match(html, /href=["']\/llms\.txt["']/)
	assert.match(html, /__bootOk/)
	assert.equal(
		(await request('/api/client-log', 'POST', '', { kind: 'smoke_check', detail: 'ok', path: '/' })).status,
		204,
	)
	for (const path of ['/about', '/contact', '/privacy', '/llms.txt', '/api.md', '/robots.txt', '/sitemap.xml'])
		assert.equal((await request(path)).status, 200, path)
	assert.equal((await request('/not-a-route')).status, 404)
	const md404 = await fetch(new URL('/not-a-route', url), { headers: { accept: 'text/markdown' } })
	assert.equal(md404.status, 404)
	assert.match(md404.headers.get('content-type') ?? '', /^text\/markdown\b/)
	assert.match(await md404.text(), /\/llms\.txt/)
	const user = (username: string) =>
		call<{ token: string; user: { id: string; username: string } }>('/api/users', 'POST', '', {
			username,
			password: secretId(16),
			label: 'Smoke check',
		})
	const { token: alice } = await user(tid('u'))
	const { token: bob, user: bobUser } = await user(tid('u'))
	const { id } = await call<{ id: string }>('/api/channels', 'POST', alice, { name: tid('c') })
	const messages = `/api/channels/${id}/messages`
	const { id: original } = await call<{ id: string }>(messages, 'POST', alice, {
		text: 'Ready to release?',
		nonce: tid('n', 4),
	})
	const { code } = await call<{ code: string }>('/api/pairing-codes', 'POST', bob, {})
	const { token, session } = await call<{ token: string; session: { id: string } }>('/api/agent-tokens', 'POST', '', {
		code,
		label: 'Release helper',
	})
	const preview = await call<{ messages: import('../shared/chat').Message[] }>(messages, 'GET', token)
	assert.deepEqual(
		preview.messages.map((m) => m.kind ?? m.id),
		['created', original],
	)
	assert.equal((await request(messages, 'POST', token, { text: 'Early.', nonce: tid('n', 4) })).status, 403)
	await call(`/api/channels/${id}/members/me`, 'PUT', token)
	const reply = { text: 'Ready.', threadId: original, nonce: tid('n', 4) }
	const receipt = await call<import('../shared/chat').Message>(messages, 'POST', token, reply)
	assert.equal((await call<{ id: string }>(messages, 'POST', token, reply)).id, receipt.id)
	assert.equal(receipt.threadId, original)
	await call(`/api/messages/${original}/reactions/${encodeURIComponent('👍')}`, 'PUT', token)
	const { messages: history } = await call<{ messages: import('../shared/chat').Message[] }>(messages, 'GET', alice)
	assert.deepEqual(
		history.map((m) => m.kind ?? m.id),
		['created', original, 'joined'],
	)
	const [first] = history.filter((m) => !m.kind)
	assert.equal(first.thread?.count, 1)
	assert.deepEqual(first.reactions, [
		{
			emoji: '👍',
			count: 1,
			mine: false,
			users: [{ id: bobUser.id, username: bobUser.username, displayName: null }],
		},
	])
	const thread = await call<{ parent: import('../shared/chat').Message; messages: import('../shared/chat').Message[] }>(
		`/api/messages/${original}/replies`,
		'GET',
		alice,
	)
	assert.equal(thread.parent.id, original)
	assert.equal(thread.messages.length, 1)
	assert.equal(thread.messages[0].id, receipt.id)
	assert.equal((await request('/api/sessions', 'GET', token)).status, 403)
	assert.equal((await request(`/api/sessions/${session.id}`, 'DELETE', bob)).status, 204)
	assert.equal((await request(messages, 'GET', token)).status, 401)
	assert.equal((await request(messages, 'GET', bob)).status, 200)
	console.log('Release smoke check passed.')
} finally {
	await server.stop(true)
}
