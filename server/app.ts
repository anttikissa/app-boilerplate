// The HTTP API's routes, their permission checks and rate limits, and the dispatch to static files.
import { readFileSync } from 'node:fs'
import type { Server } from 'bun'
import { config } from './config'
import {
	type Auth,
	authenticate,
	checkPassword,
	clearCookie,
	createPairingCode,
	createSession,
	redeemPairingCode,
	revoke,
	revokeOthers,
	sessionCookie,
	sessionOf,
	sessions,
	setPassword,
	signup,
} from './auth'
import * as chat from './chat'
import { db } from './db'
import {
	body,
	type BodySchema,
	brief,
	encode,
	errorResponse,
	fail,
	HttpError,
	invalid,
	privateText,
	pub,
	readBody,
	respond,
	secret,
} from './http'
import { hit, reset, take, wait } from './limits'
import { log } from './log'
import * as push from './push'
import { serveStatic } from './static'
import { changes, closeSessions, lastSeq, stream } from './sync'
import { Schema, v, ValidationError } from './validate'
import {
	channelNameProblem,
	emojiProblem,
	labelProblem,
	messageProblem,
	nonceProblem,
	passwordProblem,
	usernameProblem,
} from '../shared/rules'

function gitHead() {
	const out = Bun.spawnSync(['git', 'rev-parse', '--short', 'HEAD'], { cwd: import.meta.dir })
	return out.exitCode ? 'unknown' : out.stdout.toString().trim()
}

// Single source of truth for the served web build's version, written by scripts/build.ts into
// config.dist/version.txt. Falls back to git HEAD when no web build exists (e.g. unit tests).
export function currentVersion() {
	try {
		const built = readFileSync(`${config.dist}/version.txt`, 'utf8').trim()
		if (built) return built
	} catch {}
	return gitHead()
}

export const version = currentVersion()

type Ctx<B> = {
	req: Request
	url: URL
	params: string[]
	auth: Auth
	ip: string
	// The request body, checked by the route's schema.
	body: B
	// A response that stays open (the event stream) calls this when it ends, for the log.
	ended(): void
}
type Result = Response | { status?: number; body?: unknown; headers?: Record<string, string> }
type Handler<B> = (c: Ctx<B>) => Result | Promise<Result>
// public: no login; user: any login; owner: a device login, never an agent token.
type Access = 'public' | 'user' | 'owner'
type Route = { method: string; pattern: RegExp; access: Access; schema?: BodySchema<any>; handle: Handler<any> }

const routes: Route[] = []
function route(method: string, path: string, access: Access, handle: Handler<{}>): void
function route<B>(method: string, path: string, access: Access, schema: BodySchema<B>, handle: Handler<B>): void
function route(method: string, path: string, access: Access, a: any, b?: any) {
	const pattern = new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`)
	routes.push({ method, pattern, access, schema: b && a, handle: b ?? a })
}

// A text field checked by its shared rule; a missing one gets the rule's message for an empty value.
const rule = (problem: (s: string) => string) => v.string(problem('')).refine((s) => !problem(s), problem)
const given = (field: string) => v.string(`Add the "${field}" field.`)
const Label = pub(rule(labelProblem).transform((s) => s.trim()))
const Cookie = pub(v.boolean('cookie must be true or false.').default(false))
const Anything = new Schema((x) => x)

const ok = (body: unknown, status = 200): Result => ({ status, body })

function limited(key: string, n: number, windowMs: number, reason: string) {
	const seconds = take(key, n, windowMs)
	if (seconds) throw tooMany(seconds, reason)
}

function tooMany(seconds: number, reason: string) {
	const e = new HttpError(429, 'rate_limited', `${reason} Wait ${seconds} s and try again.`)
	e.headers['retry-after'] = String(seconds)
	return e
}

// Signup, login and pairing share 10 requests a minute per IP.
const authLimit = (ip: string) => limited(`auth:${ip}`, 10, 60_000, 'Too many sign-in attempts from this address.')

function logIn(
	c: Ctx<unknown>,
	user: { id: string; username: string },
	label: string,
	cookie: boolean,
	status: number,
): Result {
	const { token } = createSession(user.id, 'device', label)
	if (cookie) return { status, body: { user }, headers: { 'set-cookie': sessionCookie(token) } }
	return { status, body: { user, token } }
}

const logoutHeaders = (c: Ctx<unknown>): Record<string, string> =>
	c.auth.session.cookie ? { 'set-cookie': clearCookie } : {}

// --- Accounts ---

const Signup = body({
	username: pub(rule(usernameProblem)),
	password: secret(rule(passwordProblem)),
	label: Label,
	cookie: Cookie,
})

route('POST', '/api/users', 'public', Signup, async (c) => {
	authLimit(c.ip)
	const { username, password, label, cookie } = c.body
	limited(`signup:${c.ip}`, 5, 3_600_000, 'Too many new accounts from this address.')
	const user = await signup(username, password)
	log(`signup ${user.id} ${username}`)
	return logIn(c, user, label, cookie, 201)
})

route('GET', '/api/usernames/:name', 'public', (c) => {
	const name = c.params[0]
	return ok({ available: !usernameProblem(name) && !db.query('SELECT 1 FROM users WHERE username = ?').get(name) })
})

const Login = body({
	username: pub(given('username')),
	password: secret(given('password')),
	label: Label,
	cookie: Cookie,
})

route('POST', '/api/sessions', 'public', Login, async (c) => {
	authLimit(c.ip)
	const { username, password, label, cookie } = c.body
	const key = `login:${username.toLowerCase()}`
	const seconds = wait(key, 10, 15 * 60_000)
	if (seconds) throw tooMany(seconds, 'Too many wrong passwords for this username.')
	const user = await checkPassword(username, password)
	if (!user) {
		hit(key)
		fail(401, 'wrong_password', 'The username or password is wrong.')
	}
	reset(key)
	return logIn(c, user, label, cookie, 200)
})

route('GET', '/api/me', 'user', (c) => ok({ user: c.auth.user, session: sessionOf(c.auth, c.auth.session.id) }))

route('DELETE', '/api/sessions/current', 'user', (c) => {
	revoke(c.auth.user.id, c.auth.session.id)
	closeSessions([c.auth.session.id])
	return { status: 204, headers: logoutHeaders(c) }
})

route('GET', '/api/sessions', 'owner', (c) => ok({ sessions: sessions(c.auth) }))

route('DELETE', '/api/sessions/:id', 'owner', (c) => {
	sessionOf(c.auth, c.params[0])
	revoke(c.auth.user.id, c.params[0])
	closeSessions([c.params[0]])
	return { status: 204 }
})

route('DELETE', '/api/sessions', 'owner', (c) => {
	closeSessions(revokeOthers(c.auth.user.id, c.auth.session.id))
	return { status: 204 }
})

const NewPassword = body({ current: secret(given('current')), password: secret(rule(passwordProblem)) })

route('PUT', '/api/me/password', 'owner', NewPassword, async (c) => {
	const { current, password } = c.body
	if (!(await checkPassword(c.auth.user.username, current)))
		fail(403, 'wrong_password', 'The current password is wrong.', { field: 'current' })
	await setPassword(c.auth.user.id, password)
	return { status: 204 }
})

// Deleting an account keeps its messages, so others' timelines and replies stay whole, under a name that
// cannot log in; it leaves every channel and ends every session.
route('DELETE', '/api/me', 'owner', body({ password: secret(given('password')) }), async (c) => {
	if (!(await checkPassword(c.auth.user.username, c.body.password)))
		fail(403, 'wrong_password', 'The password is wrong.', { field: 'password' })
	const id = c.auth.user.id
	const joined = db.query<{ channel_id: string }, [string]>('SELECT channel_id FROM members WHERE user_id = ?').all(id)
	for (const m of joined) chat.leave(m.channel_id, id)
	const ended = revokeOthers(id, '')
	db.query('DELETE FROM pairing_codes WHERE user_id = ?').run(id)
	db.query("UPDATE users SET username = 'deleted-' || id, password_hash = '' WHERE id = ?").run(id)
	closeSessions(ended)
	log(`deleted account ${id}`)
	return { status: 204, headers: logoutHeaders(c) }
})

const days = 'expiresInDays must be a whole number from 1 to 365, or left out.'
const NewCode = body({
	readOnly: pub(v.boolean('readOnly must be true or false.').default(false)),
	expiresInDays: pub(v.int(days).min(1, days).max(365, days).optional()),
})

route('POST', '/api/pairing-codes', 'owner', NewCode, (c) =>
	ok(createPairingCode(c.auth.user.id, c.body.readOnly, c.body.expiresInDays ?? null), 201),
)

route('POST', '/api/agent-tokens', 'public', body({ code: secret(given('code')), label: Label }), (c) => {
	authLimit(c.ip)
	const paired = redeemPairingCode(c.body.code, c.body.label)
	if (!paired)
		fail(401, 'invalid_code', 'This pairing code is wrong, used or expired. Ask the account owner for a new one.')
	log(`paired agent ${paired.id} for ${paired.user.id}`)
	const session = sessions({
		user: paired.user,
		session: { id: paired.id, kind: 'agent', readOnly: false, cookie: false, expiresAt: null },
	}).find((s) => s.id === paired.id)
	return ok({ user: paired.user, token: paired.token, session }, 201)
})

// --- Chat ---

route('GET', '/api/channels', 'user', (c) =>
	ok({ channels: chat.channels(c.auth.user.id, c.url.searchParams.get('q') ?? '') }),
)

const ChannelName = body({ name: pub(rule(channelNameProblem)) })

route('POST', '/api/channels', 'user', ChannelName, (c) => ok(chat.createChannel(c.auth.user.id, c.body.name), 201))

route('GET', '/api/channels/:id', 'user', (c) => ok(chat.channel(c.params[0], c.auth.user.id)))
route('PATCH', '/api/channels/:id', 'user', ChannelName, (c) =>
	ok(chat.renameChannel(c.params[0], c.auth.user.id, c.body.name)),
)
route('PUT', '/api/channels/:id/members/me', 'user', (c) => ok(chat.join(c.params[0], c.auth.user.id)))
route('DELETE', '/api/channels/:id/members/me', 'user', (c) => ok(chat.leave(c.params[0], c.auth.user.id)))

route('GET', '/api/channels/:id/messages', 'user', (c) => {
	const q = c.url.searchParams
	const limit = q.has('limit') ? Number(q.get('limit')) : 50
	if (!Number.isInteger(limit) || limit < 1 || limit > 100)
		fail(422, 'invalid', 'limit must be a whole number from 1 to 100.', { field: 'limit' })
	return ok(chat.history(c.params[0], c.auth.user.id, q.get('before'), limit))
})

const MessageText = privateText(rule(messageProblem))
const NewMessage = body({
	text: MessageText,
	nonce: pub(rule(nonceProblem)),
	replyTo: pub(v.string('replyTo must be a message id.').optional()),
})

route('POST', '/api/channels/:id/messages', 'user', NewMessage, (c) => {
	const { text, nonce, replyTo } = c.body
	const { message: m, created } = chat.post(c.params[0], c.auth.user.id, text, replyTo ?? null, nonce)
	if (created) push.notify(m).catch((e) => log(`push ${m.id} failed: ${e.message}`))
	return ok(m, created ? 201 : 200)
})

route('GET', '/api/messages/:id', 'user', (c) => ok(chat.message(c.params[0], c.auth.user.id)))
route('PATCH', '/api/messages/:id', 'user', body({ text: MessageText }), (c) =>
	ok(chat.editMessage(c.params[0], c.auth.user.id, c.body.text)),
)
route('DELETE', '/api/messages/:id', 'user', (c) => ok(chat.deleteMessage(c.params[0], c.auth.user.id)))

for (const method of ['PUT', 'DELETE'])
	route(method, '/api/messages/:id/reactions/:emoji', 'user', (c) => {
		const problem = emojiProblem(c.params[1])
		if (problem) fail(422, 'invalid', problem, { field: 'emoji' })
		return ok(chat.react(c.params[0], c.auth.user.id, c.params[1], method === 'PUT'))
	})

// --- Sync and updates ---

function gitLog(args: string[]) {
	const out = Bun.spawnSync(['git', 'log', '--format=%h%x09%cI%x09%s', ...args], { cwd: import.meta.dir })
	if (out.exitCode) return []
	return out.stdout
		.toString()
		.trim()
		.split('\n')
		.filter(Boolean)
		.map((l) => {
			const [hash, date, subject] = l.split('\t')
			return { hash, date, subject }
		})
}

function isCommit(ref: string) {
	return (
		/^[0-9a-f]{4,40}$/.test(ref) &&
		Bun.spawnSync(['git', 'rev-parse', '--verify', `${ref}^{commit}`], { cwd: import.meta.dir }).exitCode === 0
	)
}

function isAncestor(ancestor: string, descendant: string) {
	return (
		Bun.spawnSync(['git', 'merge-base', '--is-ancestor', ancestor, descendant], { cwd: import.meta.dir }).exitCode === 0
	)
}

route('GET', '/api/version', 'public', () => ok({ version: currentVersion(), seq: lastSeq() }))

route('GET', '/api/changelog', 'public', (c) => {
	const latest = currentVersion()
	const head = isCommit(latest) ? latest : 'HEAD'
	const sinceParam = c.url.searchParams.get('since') ?? ''
	const current = /^[0-9a-f]{4,40}$/.test(sinceParam) ? sinceParam : null
	if (current && isCommit(current) && isAncestor(current, head)) {
		const newer = gitLog([`${current}..${head}`]).map((x) => ({ ...x, isNew: true, isCurrent: false }))
		const tailLimit = Math.max(5, 20 - newer.length)
		const older = gitLog(['-n', String(tailLimit), current]).map((x, i) => ({
			...x,
			isNew: false,
			isCurrent: i === 0,
		}))
		return ok({ version: latest, current, commits: [...newer, ...older] })
	}
	const commits = gitLog(['-n', '20', head]).map((x, i) => ({
		...x,
		isNew: false,
		isCurrent: current ? x.hash === current : i === 0,
	}))
	return ok({ version: latest, current, commits })
})

function cursor(value: string | null) {
	if (value === null) return null
	const n = Number(value)
	if (!Number.isInteger(n) || n < 0)
		fail(422, 'invalid', 'since must be a seq number from an earlier answer.', { field: 'since' })
	return n
}

route('GET', '/api/changes', 'user', (c) => ok(changes(cursor(c.url.searchParams.get('since')) ?? 0, c.auth.user.id)))

route('GET', '/api/events', 'user', (c) => {
	const since = cursor(c.req.headers.get('last-event-id') ?? c.url.searchParams.get('since'))
	const body = stream(
		c.auth.user.id,
		c.auth.session.id,
		c.auth.session.expiresAt,
		since,
		currentVersion(),
		(v) => encode(c.req, v),
		c.ended,
	)
	return new Response(body, {
		headers: {
			'content-type': 'text/event-stream; charset=utf-8',
			'cache-control': 'no-cache',
			'x-accel-buffering': 'no',
		},
	})
})

// --- Push ---

route('GET', '/api/push/key', 'public', async () => ok({ publicKey: await push.publicKey() }))

route('PUT', '/api/sessions/current/push', 'owner', body({ web: secret(Anything), apns: secret(Anything) }), (c) => {
	const web = c.body.web as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined
	const apns = c.body.apns as { token?: unknown; sandbox?: unknown } | undefined
	if (web) {
		const sub = push.validSubscription(web)
		if (!sub)
			fail(422, 'invalid', 'This push subscription is not from a supported browser push service.', { field: 'web' })
		push.subscribeWeb(c.auth.session.id, sub)
	} else if (apns && typeof apns.token === 'string' && /^[0-9a-f]{64,200}$/i.test(apns.token))
		push.subscribeApns(c.auth.session.id, apns.token, apns.sandbox === true)
	else fail(422, 'invalid', 'Send {web: <PushSubscription JSON>} or {apns: {token, sandbox}}.')
	return { status: 204 }
})

route('DELETE', '/api/sessions/current/push', 'owner', (c) => {
	push.unsubscribe(c.auth.session.id)
	return { status: 204 }
})

route('POST', '/api/sessions/:id/test-push', 'owner', async (c) => {
	const s = sessionOf(c.auth, c.params[0])
	if (!s.push) fail(409, 'no_push', 'This device has not turned on notifications.')
	const result = await push.test(s.id)
	if (result !== 'sent' && result !== 'test: no push')
		fail(502, 'push_failed', `The notification was not sent: ${result}.`)
	return ok({ sent: true })
})

// --- Dispatch ---

// The client's IP. A request through Caddy on this host comes from loopback with X-Forwarded-For, whose last
// entry Caddy wrote; a direct request uses its own address, so a forged header cannot pick the IP.
const loopback = /^(127\.|::1$|::ffff:127\.)/

function ipOf(req: Request, server?: Server<unknown>) {
	const peer = server?.requestIP(req)?.address ?? '127.0.0.1'
	if (!loopback.test(peer)) return peer
	return req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || peer
}

// "3ms", "12s" or "2m5s".
function duration(ms: number) {
	if (ms < 10_000) return `${ms}ms`
	const s = Math.round(ms / 1000)
	return s < 120 ? `${s}s` : `${Math.floor(s / 60)}m${s % 60}s`
}

// For the hourly stats line: requests, server errors and slow requests since the last one.
export const counts = { requests: 0, errors: 0, slow: 0 }
let requests = 0

// Each API request logs two lines tied by its number in base 36: "<n> > <ip> <user> GET /api/x <body>" when it
// starts, and "<n> < GET /api/x 200 3ms" when it ends; an event stream ends when it closes. A request over
// 500 ms ends with "slow".
export async function fetch(req: Request, server?: Server<unknown>): Promise<Response> {
	const url = new URL(req.url)
	if (!url.pathname.startsWith('/api/')) return serveStatic(req, url.pathname)
	const t0 = performance.now()
	const n = (requests++).toString(36)
	const ip = ipOf(req, server)
	const what = `${req.method} ${url.pathname}${url.search}`
	let auth: Auth | null = null
	let started = false
	const start = (detail = '') => {
		if (started) return
		started = true
		const who = auth ? ` ${auth.user.id}${auth.session.kind === 'agent' ? ' agent' : ''}` : ''
		log(`${n} > ${loopback.test(ip) ? 'local' : ip}${who} ${what}${detail}`)
	}
	const done = (status: number, note = '', open = false) => {
		start()
		const ms = Math.round(performance.now() - t0)
		const slow = ms > 500 && !open
		counts.requests++
		if (status >= 500) counts.errors++
		if (slow) counts.slow++
		log(`${n} < ${what} ${status} ${duration(ms)}${note}${slow ? ' slow' : ''}`)
	}
	try {
		let match: RegExpExecArray | null = null
		const found = routes.filter((r) => r.pattern.test(url.pathname))
		const r = found.find((r) => r.method === req.method)
		if (!r) {
			if (found.length) fail(405, 'method_not_allowed', `Use ${found.map((r) => r.method).join(' or ')} on this path.`)
			fail(404, 'not_found', 'No API endpoint has this path. See /api.md.')
		}
		match = r.pattern.exec(url.pathname)!
		auth = r.access === 'public' ? null : authenticate(req)
		if (r.access !== 'public') {
			if (!auth) fail(401, 'unauthenticated', 'Log in, or send Authorization: Bearer <token>.')
			if (r.access === 'owner' && auth.session.kind === 'agent')
				fail(
					403,
					'agent_forbidden',
					'Agent tokens cannot manage the account. Ask the account owner to do this in Settings.',
				)
			const write = req.method !== 'GET'
			if (write && auth.session.readOnly && !url.pathname.startsWith('/api/sessions/current'))
				fail(403, 'read_only', 'This token is read-only.')
			// A cookie write must come from this site's own pages.
			const origin = req.headers.get('origin')
			if (write && auth.session.cookie && origin && new URL(origin).host !== url.host)
				fail(403, 'forbidden', 'This request came from another site.')
			if (write) limited(`writes:${auth.user.id}`, 60, 60_000, 'Too many changes.')
		}
		let input: unknown = {}
		if (r.schema) {
			const raw = await readBody(req)
			start(brief(r.schema, raw))
			input = r.schema.parse(raw)
		}
		start()
		const result = await r.handle({
			req,
			url,
			params: match.slice(1).map(decodeURIComponent),
			auth: auth!,
			ip,
			body: input,
			ended: () => done(200, '', true),
		})
		// Only the event stream answers with a Response; it stays open.
		if (result instanceof Response) {
			server?.timeout(req, 0)
			return result
		}
		const res = respond(req, result.status ?? 200, result.body, result.headers)
		done(res.status)
		return res
	} catch (thrown) {
		const e = thrown instanceof ValidationError ? invalid(thrown) : thrown
		if (e instanceof HttpError) {
			done(e.status, ` ${e.code}${e.extra.field ? ` ${e.extra.field}` : ''}`)
			return errorResponse(req, e)
		}
		log(`${n} failed: ${(e as Error).stack}`)
		done(500, ' server_error')
		return respond(req, 500, { error: 'server_error', message: 'Something went wrong on the server. Try again later.' })
	}
}
