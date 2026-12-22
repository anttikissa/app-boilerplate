// Check the built UI and public agent workflow together without production data, secrets or push delivery.
import assert from 'node:assert/strict'
import { config } from './config'
import { fetch as handle } from './app'
import { requireBuild } from './static'
import { tid } from '../shared/tid'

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
	for (const path of ['/llms.txt', '/api.md', '/robots.txt']) assert.equal((await request(path)).status, 200)
	assert.equal((await request('/api/note')).status, 401)
	const { token } = await call<{ token: string }>('/api/users', 'POST', '', { label: 'Owner' })
	const { code } = await call<{ code: string }>('/api/device-codes', 'POST', token)
	const pair = { label: 'Tablet', code: code.toUpperCase() }
	const other = await call<{ token: string }>('/api/sessions', 'POST', '', pair)
	assert.equal((await request('/api/sessions', 'POST', '', pair)).status, 401)
	const { seq } = await call<{ seq: number }>('/api/note', 'GET', token)
	const edit = { seq, text: 'Lunch at noon', edit: tid('e') }
	const saved = await call('/api/note', 'PUT', other.token, edit)
	assert.deepEqual(await call('/api/note', 'PUT', other.token, edit), saved)
	assert.equal((await request('/api/note', 'PUT', token, { ...edit, text: '', edit: tid('e') })).status, 409)
	const agentCode = await call<{ code: string }>('/api/pairing-codes', 'POST', token, { readOnly: true })
	const agent = await call<{ token: string; session: { id: string } }>('/api/agent-tokens', 'POST', '', {
		code: agentCode.code,
		label: 'Reader',
	})
	assert.deepEqual(await call('/api/note', 'GET', agent.token), saved)
	assert.equal((await request('/api/note', 'PUT', agent.token, edit)).status, 403)
	assert.equal((await request('/api/sessions', 'GET', agent.token)).status, 403)
	assert.equal((await request('/api/sessions/' + agent.session.id, 'DELETE', token)).status, 204)
	assert.equal((await request('/api/note', 'GET', agent.token)).status, 401)
	assert.deepEqual(await call('/api/note', 'GET', token), saved)
} finally {
	await server.stop(true)
}
