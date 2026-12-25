// Regression tests for server security boundaries: cookies, CSRF, content types, body caps,
// uploaded file isolation/sandboxing/pruning, SSE stream limits, global code limits, and headers.
import { existsSync } from 'node:fs'
import { expect, test } from 'bun:test'
import { fetch } from './app'
import { config } from './config'
import { db } from './db'
import { pruneUploads, saveFile } from './files'
import { reset } from './limits'
import { maxStreamsPerIp } from './sync'

let ipSeq = 0
const nextIp = () => `198.51.100.${++ipSeq}`

async function signup(username: string, cookie = false) {
	const ip = nextIp()
	const res = await fetch(
		new Request('http://localhost/api/users', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'x-forwarded-for': ip,
				...(cookie ? { origin: 'http://localhost' } : {}),
			},
			body: JSON.stringify({ username, password: 'password1', label: 'test', cookie }),
		}),
	)
	expect(res.status).toBe(201)
	const body = (await res.json()) as { user: { id: string; username: string }; token?: string }
	const setCookie = res.headers.get('set-cookie')
	return { ...body.user, token: body.token ?? '', cookie: setCookie?.split(';')[0] ?? '', setCookie: setCookie ?? '' }
}

test('session cookie uses s, accepts legacy session fallback, and clears both on logout', async () => {
	const u = await signup('sec_cookie_user', true)
	expect(u.cookie.startsWith('s=')).toBe(true)
	expect(u.setCookie).toContain('HttpOnly')
	expect(u.setCookie).toContain('SameSite=Lax')

	const legacyCookie = `session=${u.cookie.slice(2)}`
	const me = await fetch(new Request('http://localhost/api/me', { headers: { cookie: legacyCookie } }))
	expect(me.status).toBe(200)
	expect(me.headers.get('x-content-type-options')).toBe('nosniff')

	const logout = await fetch(
		new Request('http://localhost/api/sessions/current', {
			method: 'DELETE',
			headers: { cookie: legacyCookie, origin: 'http://localhost' },
		}),
	)
	expect(logout.status).toBe(204)
	const cleared = logout.headers.getSetCookie().join('\n')
	expect(cleared).toContain('s=;')
	expect(cleared).toContain('session=;')
})

test('CSRF blocks missing/null/foreign Origin and Sec-Fetch-Site cross-site writes', async () => {
	const u = await signup('sec_csrf_user', true)
	const post = (headers: Record<string, string>) =>
		fetch(
			new Request('http://localhost/api/channels', {
				method: 'POST',
				headers: { 'content-type': 'application/json', cookie: u.cookie, ...headers },
				body: JSON.stringify({ name: `ch-${Math.random().toString(36).slice(2, 8)}` }),
			}),
		)

	expect((await post({})).status).toBe(403)
	expect((await post({ origin: 'null' })).status).toBe(403)
	expect((await post({ origin: 'https://evil.example.com' })).status).toBe(403)
	expect((await post({ origin: 'http://localhost', 'sec-fetch-site': 'cross-site' })).status).toBe(403)
	expect((await post({ origin: 'http://localhost', 'sec-fetch-site': 'same-origin' })).status).toBe(201)

	// Public write endpoints also reject cross-site browser requests.
	const crossLogin = await fetch(
		new Request('http://localhost/api/sessions', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'sec-fetch-site': 'cross-site',
				'x-forwarded-for': nextIp(),
			},
			body: JSON.stringify({ username: 'sec_csrf_user', password: 'password1', label: 'web', cookie: true }),
		}),
	)
	expect(crossLogin.status).toBe(403)
})

test('JSON/ASON endpoints enforce content type and streamed size caps', async () => {
	const u = await signup('sec_body_user')
	const plain = await fetch(
		new Request('http://localhost/api/channels', {
			method: 'POST',
			headers: { authorization: `Bearer ${u.token}`, 'content-type': 'text/plain' },
			body: JSON.stringify({ name: 'plain' }),
		}),
	)
	expect(plain.status).toBe(415)

	const hugeJson = await fetch(
		new Request('http://localhost/api/channels', {
			method: 'POST',
			headers: {
				authorization: `Bearer ${u.token}`,
				'content-type': 'application/json',
				'content-length': String(2 * 1024 * 1024),
			},
			body: JSON.stringify({ name: 'huge' }),
		}),
	)
	expect(hugeJson.status).toBe(413)

	const hugeFile = await fetch(
		new Request('http://localhost/api/files?name=huge.bin', {
			method: 'POST',
			headers: {
				authorization: `Bearer ${u.token}`,
				'content-length': String(101 * 1024 * 1024),
			},
			body: new Uint8Array([1, 2, 3]),
		}),
	)
	expect(hugeFile.status).toBe(413)
})

test('uploaded PDFs download sandboxed, private files cannot be stolen, and stale orphans prune', async () => {
	const alice = await signup('sec_file_alice')
	const bob = await signup('sec_file_bob')

	// Upload a PDF and post it in an open channel: must still download as attachment with sandbox CSP.
	const pdfRes = await fetch(
		new Request('http://localhost/api/files?name=doc.pdf', {
			method: 'POST',
			headers: { authorization: `Bearer ${alice.token}` },
			body: new TextEncoder().encode('%PDF-1.4\n%fake'),
		}),
	)
	expect(pdfRes.status).toBe(201)
	const pdf = (await pdfRes.json()) as { file: string; name: string }
	const servedPdf = await fetch(
		new Request(`http://localhost/files/${pdf.file}`, { headers: { authorization: `Bearer ${alice.token}` } }),
	)
	expect(servedPdf.status).toBe(200)
	expect(servedPdf.headers.get('content-disposition')).toBe('attachment')
	expect(servedPdf.headers.get('content-security-policy')).toContain('sandbox')
	expect(servedPdf.headers.get('content-security-policy')).toContain("default-src 'none'")

	// Alice uploads a PNG; Bob cannot attach Alice's unsent upload to a channel or steal it as his profile photo.
	const png = new Uint8Array(40)
	png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 2])
	const upRes = await fetch(
		new Request('http://localhost/api/files?name=secret.png', {
			method: 'POST',
			headers: { authorization: `Bearer ${alice.token}` },
			body: png,
		}),
	)
	const img = (await upRes.json()) as { file: string; name: string }
	const servedImg = await fetch(
		new Request(`http://localhost/files/${img.file}`, { headers: { authorization: `Bearer ${alice.token}` } }),
	)
	expect(servedImg.headers.get('content-security-policy')).toContain('sandbox')

	const bobChanRes = await fetch(
		new Request('http://localhost/api/channels', {
			method: 'POST',
			headers: { authorization: `Bearer ${bob.token}`, 'content-type': 'application/json' },
			body: JSON.stringify({ name: 'bob-open' }),
		}),
	)
	const bobChan = (await bobChanRes.json()) as { id: string }
	const stealMsg = await fetch(
		new Request(`http://localhost/api/channels/${bobChan.id}/messages`, {
			method: 'POST',
			headers: { authorization: `Bearer ${bob.token}`, 'content-type': 'application/json' },
			body: JSON.stringify({ files: [{ file: img.file, name: 'stolen.png' }], nonce: 'steal1' }),
		}),
	)
	expect(stealMsg.status).toBe(422)

	const stealPhoto = await fetch(
		new Request('http://localhost/api/me/photo', {
			method: 'PUT',
			headers: { authorization: `Bearer ${bob.token}`, 'content-type': 'application/json' },
			body: JSON.stringify({ file: img.file }),
		}),
	)
	expect(stealPhoto.status).toBe(422)

	// Unattached uploads older than 30 days are pruned; attached ones survive.
	const oldOrphan = saveFile(png, 'old.png', alice.id)
	const oldAttached = saveFile(png, 'kept.png', alice.id, bobChan.id)
	const past = Date.now() - 31 * 86_400_000
	db.query('UPDATE uploads SET created_at = ? WHERE file IN (?, ?)').run(past, oldOrphan.file, oldAttached.file)
	expect(pruneUploads()).toBeGreaterThanOrEqual(1)
	expect(existsSync(`${config.files}/${oldOrphan.file}`)).toBe(false)
	expect(existsSync(`${config.files}/${oldAttached.file}`)).toBe(true)
})

test('SSE caps open streams per IP and releases slots on cancel', async () => {
	const u = await signup('sec_sse_user')
	const ip = nextIp()
	const readers: ReadableStreamDefaultReader<Uint8Array>[] = []
	try {
		for (let i = 0; i < maxStreamsPerIp; i++) {
			const res = await fetch(
				new Request('http://localhost/api/events', {
					headers: { authorization: `Bearer ${u.token}`, 'x-forwarded-for': ip },
				}),
			)
			expect(res.status).toBe(200)
			expect(res.headers.get('x-content-type-options')).toBe('nosniff')
			readers.push(res.body!.getReader())
		}
		const over = await fetch(
			new Request('http://localhost/api/events', {
				headers: { authorization: `Bearer ${u.token}`, 'x-forwarded-for': ip },
			}),
		)
		expect(over.status).toBe(429)
		expect(over.headers.get('retry-after')).toBeTruthy()
	} finally {
		for (const r of readers) await r.cancel().catch(() => {})
	}
	const after = await fetch(
		new Request('http://localhost/api/events', {
			headers: { authorization: `Bearer ${u.token}`, 'x-forwarded-for': ip },
		}),
	)
	expect(after.status).toBe(200)
	await after.body!.getReader().cancel()
})

test('pairing code redemption enforces a global rate limit across IPs', async () => {
	reset('agent-code:global')
	try {
		for (let i = 0; i < 30; i++) {
			const res = await fetch(
				new Request('http://localhost/api/agent-tokens', {
					method: 'POST',
					headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
					body: JSON.stringify({ code: 'aaaa', label: 'probe' }),
				}),
			)
			expect(res.status).toBe(401)
		}
		const blocked = await fetch(
			new Request('http://localhost/api/agent-tokens', {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
				body: JSON.stringify({ code: 'aaaa', label: 'probe' }),
			}),
		)
		expect(blocked.status).toBe(429)
	} finally {
		reset('agent-code:global')
	}
})

test('HTML responses include CSP, frame denial, referrer policy, and nosniff', async () => {
	const res = await fetch(new Request('http://localhost/'))
	expect(res.status).toBe(200)
	expect(res.headers.get('x-content-type-options')).toBe('nosniff')
	expect(res.headers.get('x-frame-options')).toBe('DENY')
	expect(res.headers.get('referrer-policy')).toBe('same-origin')
	expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
})
