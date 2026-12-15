// Two devices edit the note at once over HTTP, and both edits land.
import { expect, test } from 'bun:test'
import { fetch } from './app'

const call = async (method: string, path: string, token = '', body?: unknown) => {
	const res = await fetch(
		new Request('http://localhost' + path, {
			method,
			headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
			body: body === undefined ? undefined : JSON.stringify(body),
		}),
	)
	return { status: res.status, body: await res.json() }
}

test('edits on an older version merge, and retries apply once', async () => {
	const { token } = (await call('POST', '/api/users', '', { label: 'Test' })).body
	const { seq } = (await call('GET', '/api/note', token)).body
	await call('PUT', '/api/note', token, { seq, text: 'Lunch at noon', edit: 'e1' })
	const a = { seq: seq + 1, at: 0, del: 5, ins: 'Dinner', edit: 'e2' }
	expect((await call('PATCH', '/api/note', token, a)).body).toEqual({ seq: seq + 2 })
	expect((await call('PATCH', '/api/note', token, a)).body).toEqual({ seq: seq + 2 })
	await call('PATCH', '/api/note', token, { seq: seq + 1, at: 13, del: 0, ins: '!', edit: 'e3' })
	expect((await call('GET', '/api/note', token)).body.text).toBe('Dinner at noon!')
	expect((await call('PUT', '/api/note', token, { seq, text: '', edit: 'e4' })).status).toBe(409)
	expect((await call('PATCH', '/api/note', token, { ...a, seq: 999, edit: 'e5' })).status).toBe(409)
	const changes = (await call('GET', '/api/changes?since=' + (seq + 1), token)).body.changes
	expect(changes.map((c: { ins: string }) => c.ins)).toEqual(['Dinner', '!'])
	const version = seq + 3
	const add = { seq: version, at: 2, del: 0, ins: 'X', edit: 'e6' }
	const clear = { seq: version, at: 0, del: 15, ins: '', edit: 'e7' }
	expect((await call('PATCH', '/api/note', token, add)).status).toBe(200)
	expect((await call('PATCH', '/api/note', token, clear)).status).toBe(409)
	expect((await call('PATCH', '/api/note', token, { ...clear, seq: version + 1, del: 16 })).status).toBe(200)
	expect((await call('PATCH', '/api/note', token, { ...add, seq: version + 1, edit: 'e8' })).status).toBe(409)
})
