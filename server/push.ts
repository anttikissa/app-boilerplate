// Push notifications for new messages and the Settings test button: Web Push (RFC 8291 encryption, RFC 8292
// VAPID) and APNs.
import { type ClientHttp2Session, connect } from 'node:http2'
import { type Message, nameOf, summaryOf } from '../shared/chat'
import { config, optionalSecret, secret } from './config'
import { db } from './db'
import { log } from './log'

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } }
type Target = {
	id: string
	user_id: string
	endpoint: string | null
	p256dh: string | null
	auth: string | null
	apns_token: string | null
	apns_sandbox: number | null
}

// The server sends to a browser's push address, so only the browsers' push services are allowed: https on the
// default port, no credentials, a known host, and keys of the sizes RFC 8291 sets (65-byte key, 16-byte secret).
const pushHosts =
	/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/
export function validSubscription(web: {
	endpoint?: unknown
	keys?: { p256dh?: unknown; auth?: unknown }
}): Subscription | null {
	const { endpoint, keys } = web
	if (typeof endpoint !== 'string' || typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string') return null
	if (!/^[A-Za-z0-9_-]{87}$/.test(keys.p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(keys.auth)) return null
	const url = URL.parse(endpoint)
	if (!url || url.protocol !== 'https:' || url.port || url.username || url.password || !pushHosts.test(url.hostname))
		return null
	return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } }
}

// One browser or iPhone has one push address: it moves to the session that registers it last.
export function subscribeWeb(session: string, sub: Subscription) {
	db.transaction(() => {
		unsubscribe(session)
		db.query(
			'UPDATE sessions SET push_endpoint = NULL, push_p256dh = NULL, push_auth = NULL WHERE push_endpoint = ?',
		).run(sub.endpoint)
		db.query('UPDATE sessions SET push_endpoint = ?, push_p256dh = ?, push_auth = ? WHERE id = ?').run(
			sub.endpoint,
			sub.keys.p256dh,
			sub.keys.auth,
			session,
		)
	})()
}

export function subscribeApns(session: string, token: string, sandbox: boolean) {
	db.transaction(() => {
		unsubscribe(session)
		db.query('UPDATE sessions SET apns_token = NULL, apns_sandbox = NULL WHERE apns_token = ?').run(token)
		db.query('UPDATE sessions SET apns_token = ?, apns_sandbox = ? WHERE id = ?').run(token, sandbox ? 1 : 0, session)
	})()
}

export function unsubscribe(session: string) {
	db.query(
		'UPDATE sessions SET push_endpoint = NULL, push_p256dh = NULL, push_auth = NULL, apns_token = NULL, apns_sandbox = NULL WHERE id = ?',
	).run(session)
}

const targetSql =
	'SELECT id, user_id, push_endpoint AS endpoint, push_p256dh AS p256dh, push_auth AS auth, apns_token, apns_sandbox FROM sessions'

// Sends one notification to one session. Returns what happened, for the log and the test button.
async function send(t: Target, n: { title: string; body: string; url: string; tag: string }) {
	if (config.test) return 'test: no push'
	if (t.endpoint) {
		if (!optionalSecret('VAPID_JSON')) return 'VAPID_JSON is not set'
		const res = await webPush({ endpoint: t.endpoint, keys: { p256dh: t.p256dh!, auth: t.auth! } }, JSON.stringify(n))
		if (res.status === 404 || res.status === 410) unsubscribe(t.id)
		return res.ok ? 'sent' : `web push HTTP ${res.status}`
	}
	if (t.apns_token) {
		if (!apnsConfigured()) return 'APNs is not configured'
		const payload = JSON.stringify({
			aps: { alert: { title: n.title, body: n.body }, sound: 'default', 'thread-id': n.tag },
			url: n.url,
		})
		const res = await apns(t.apns_token, !!t.apns_sandbox, payload, n.tag)
		if (res.status === 410) unsubscribe(t.id)
		return res.status === 200 ? 'sent' : `APNs HTTP ${res.status}`
	}
	return 'no push address'
}

// Notifies devices after a message is posted: channel members + @mentioned users for channel posts and
// broadcast replies; thread participants + @mentioned users for regular thread replies.
export async function notify(m: Message) {
	const channel = db.query<{ name: string }, [string]>('SELECT name FROM channels WHERE id = ?').get(m.channelId)!
	const targets =
		m.threadId && !m.alsoSend
			? db
					.query<Target, [string, string, string, string]>(
						`${targetSql} WHERE user_id != ?1 AND (push_endpoint IS NOT NULL OR apns_token IS NOT NULL)
						AND (NOT (SELECT private FROM channels WHERE id = ?2)
							OR user_id IN (SELECT user_id FROM members WHERE channel_id = ?2))
						AND (user_id = (SELECT user_id FROM messages WHERE id = ?3)
							OR user_id IN (SELECT user_id FROM messages WHERE thread_id = ?3 AND deleted_at IS NULL)
							OR user_id IN (SELECT user_id FROM mentions WHERE message_id = ?4))`,
					)
					.all(m.author.id, m.channelId, m.threadId, m.id)
			: db
					.query<Target, [string, string, string, string | null]>(
						`${targetSql} WHERE user_id != ?1 AND (push_endpoint IS NOT NULL OR apns_token IS NOT NULL)
						AND (user_id IN (SELECT user_id FROM members WHERE channel_id = ?2)
							OR ((NOT (SELECT private FROM channels WHERE id = ?2))
								AND (user_id IN (SELECT user_id FROM mentions WHERE message_id = ?3)
									OR (?4 IS NOT NULL AND (user_id = (SELECT user_id FROM messages WHERE id = ?4)
										OR user_id IN (SELECT user_id FROM messages WHERE thread_id = ?4 AND deleted_at IS NULL))))))`,
					)
					.all(m.author.id, m.channelId, m.id, m.threadId)
	const mentioned = new Set(m.mentions.map((u) => u.id))
	if (!targets.length) return
	const url = m.threadId ? `/c/${m.channelId}/t/${m.threadId}` : `/c/${m.channelId}`
	const n = {
		title: m.threadId && !m.alsoSend ? `Reply in #${channel.name}` : `#${channel.name}`,
		body: `${nameOf(m.author)}: ${summaryOf(m).slice(0, 300)}`,
		url,
		tag: m.threadId ?? m.channelId,
	}
	const mention = {
		...n,
		title: `${nameOf(m.author)} mentioned you in #${channel.name}`,
		body: summaryOf(m).slice(0, 300),
	}
	const outcomes = await Promise.all(
		targets.map((t) => send(t, mentioned.has(t.user_id) ? mention : n).catch((e) => `error: ${e.message}`)),
	)
	log(`push ${m.id}: ${targets.map((t, i) => `${t.id} ${outcomes[i]}`).join(', ')}`)
}

export async function test(session: string) {
	const t = db.query<Target, [string]>(`${targetSql} WHERE id = ?`).get(session)!
	const result = await send(t, {
		title: 'Test notification',
		body: 'Notifications work on this device.',
		url: '/settings',
		tag: 'test',
	}).catch((e) => `error: ${e.message}`)
	log(`test push ${session}: ${result}`)
	return result
}

export async function publicKey() {
	return optionalSecret('VAPID_JSON') ? (await vapid()).publicKey : null
}

// A new VAPID key pair as the VAPID_JSON secret's value.
export async function newVapidJson() {
	const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
		'sign',
	])) as CryptoKeyPair
	return JSON.stringify({
		publicKey: b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
		privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey),
	})
}

// --- Web Push (RFC 8291 payload encryption, RFC 8292 VAPID), from Ghost ---

const b64 = (b: Uint8Array) =>
	btoa(String.fromCharCode(...b))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '')
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const bytes = (s: string) => new TextEncoder().encode(s)
const concat = (...parts: ArrayLike<number>[]) => {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
	let at = 0
	for (const p of parts) {
		out.set(p, at)
		at += p.length
	}
	return out
}
const hmac = async (key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>) =>
	new Uint8Array(
		await crypto.subtle.sign(
			'HMAC',
			await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
			data,
		),
	)
const part = (o: object) => b64(bytes(JSON.stringify(o)))

// Keep the existing VAPID key pair so browser subscriptions survive deploys.
let keys: Promise<{ publicKey: string; privateKey: CryptoKey }> | undefined
const vapid = () => (keys ??= loadVapid())
async function loadVapid() {
	const json = secret('VAPID_JSON')
	try {
		const stored = JSON.parse(json) as { publicKey: string; privateKey: JsonWebKey }
		const privateKey = await crypto.subtle.importKey(
			'jwk',
			stored.privateKey,
			{ name: 'ECDSA', namedCurve: 'P-256' },
			false,
			['sign'],
		)
		return { publicKey: stored.publicKey, privateKey }
	} catch {
		throw new Error('VAPID_JSON is invalid.')
	}
}

async function webPush(sub: Subscription, payload: string) {
	const ua = unb64(sub.keys.p256dh)
	const local = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
		'deriveBits',
	])) as CryptoKeyPair
	const as = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey))
	const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
	const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256))
	const ikm = await hmac(await hmac(unb64(sub.keys.auth), secret), concat(bytes('WebPush: info\0'), ua, as, [1]))
	const salt = crypto.getRandomValues(new Uint8Array(16))
	const prk = await hmac(salt, ikm)
	const cek = (await hmac(prk, concat(bytes('Content-Encoding: aes128gcm\0'), [1]))).slice(0, 16)
	const nonce = (await hmac(prk, concat(bytes('Content-Encoding: nonce\0'), [1]))).slice(0, 12)
	const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
	const data = new Uint8Array(
		await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(bytes(payload), [2])),
	)
	const header = new Uint8Array(21)
	header.set(salt)
	new DataView(header.buffer).setUint32(16, 4096)
	header[20] = 65

	const { publicKey, privateKey } = await vapid()
	const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
		aud: new URL(sub.endpoint).origin,
		exp: Math.floor(Date.now() / 1000) + 43_200,
		sub: config.origin.startsWith('https:') ? config.origin : 'mailto:admin@example.com',
	})}`
	const signature = new Uint8Array(
		await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, bytes(unsigned)),
	)
	return fetch(sub.endpoint, {
		method: 'POST',
		redirect: 'manual',
		headers: {
			authorization: `vapid t=${unsigned}.${b64(signature)}, k=${publicKey}`,
			'content-encoding': 'aes128gcm',
			ttl: '86400',
			urgency: 'high',
		},
		body: concat(header, as, data),
	})
}

// --- APNs (token auth: an ES256 JWT from the team's .p8 key, HTTP/2) ---

export const apnsConfigured = () => !!optionalSecret('APNS_P8') && !!config.apns.keyId

// Apple takes a token up to an hour old and refuses a new one more often than every 20 minutes.
let apnsJwt: { token: string; at: number } | undefined
async function apnsAuth() {
	if (apnsJwt && Date.now() - apnsJwt.at < 50 * 60_000) return apnsJwt.token
	const pem = secret('APNS_P8').replace(/-----[^-]+-----|\s/g, '')
	const key = await crypto.subtle.importKey(
		'pkcs8',
		Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
		{ name: 'ECDSA', namedCurve: 'P-256' },
		false,
		['sign'],
	)
	const at = Date.now()
	const unsigned = `${part({ alg: 'ES256', kid: config.apns.keyId })}.${part({ iss: config.apns.team, iat: Math.floor(at / 1000) })}`
	const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(unsigned)))
	apnsJwt = { token: `${unsigned}.${b64(signature)}`, at }
	return apnsJwt.token
}

// One HTTP/2 connection per APNs host, opened again after Apple closes it.
const apnsHosts = new Map<string, ClientHttp2Session>()
function apnsHost(sandbox: boolean) {
	const host = sandbox ? 'api.sandbox.push.apple.com' : 'api.push.apple.com'
	let s = apnsHosts.get(host)
	if (!s || s.closed || s.destroyed) {
		const opened = connect(`https://${host}`)
		opened.on('error', () => apnsHosts.delete(host))
		opened.on('close', () => apnsHosts.delete(host))
		apnsHosts.set(host, opened)
		s = opened
	}
	return s
}

async function apns(token: string, sandbox: boolean, payload: string, collapse: string) {
	const auth = await apnsAuth()
	return new Promise<{ status: number }>((resolve, reject) => {
		const req = apnsHost(sandbox).request({
			':method': 'POST',
			':path': `/3/device/${token}`,
			authorization: `bearer ${auth}`,
			'apns-topic': config.apns.topic,
			'apns-push-type': 'alert',
			'apns-priority': '10',
			'apns-collapse-id': collapse,
		})
		let status = 0
		req.on('response', (h) => (status = Number(h[':status'])))
		req.on('data', () => {})
		req.on('end', () => resolve({ status }))
		req.on('error', reject)
		req.end(payload)
	})
}
