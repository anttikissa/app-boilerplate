// The API's dispatch: it finds the route file under server/api/ for a path, checks login, access, origin
// and the write limit, checks the body, logs the request, and sends other paths to the static files.
import type { Server } from 'bun'
import { type Auth, authenticate } from './auth'
import { config } from './config'
import { brief, errorResponse, fail, HttpError, invalid, readBody, respond } from './http'
import { log } from './log'
import { limited, type Route } from './route'
import { serveStatic } from './static'
import { ValidationError } from './validate'

const router = new Bun.FileSystemRouter({ dir: `${import.meta.dir}/api`, style: 'nextjs', fileExtensions: ['.ts'] })
const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']

// The client's IP. A request through Caddy on this host comes from loopback with X-Forwarded-For, whose last
// entry Caddy wrote; a direct request uses its own address, so a forged header cannot pick the IP.
const loopback = /^(127\.|::1$|::ffff:127\.)/

const sameOrigin = (origin: string | null, host: string) => {
	if (!origin) return false
	const parsed = URL.parse(origin)
	return !!parsed && parsed.host === host
}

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
	if (!url.pathname.startsWith('/api/')) {
		const res = await serveStatic(req, url.pathname)
		if (res.status >= 400 || url.pathname === '/' || url.pathname === '/index.html') {
			const ip = ipOf(req, server)
			const ref = res.status >= 400 ? req.headers.get('referer') : null
			const ua =
				res.status >= 400 && url.pathname.startsWith('/assets/')
					? (req.headers.get('user-agent') ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, 80)
					: ''
			log(
				[
					'static',
					loopback.test(ip) ? 'local' : ip,
					req.method,
					url.pathname,
					res.status,
					ref && `ref=${ref}`,
					ua && `[${ua}]`,
				]
					.filter(Boolean)
					.join(' '),
			)
		}
		return res
	}
	const t0 = performance.now()
	const n = (requests++).toString(36)
	const ip = ipOf(req, server)
	// Search text is private, like message text: the log shows only its length.
	const what = `${req.method} ${url.pathname}${url.search.replace(/([?&]q=)[^&]*/, `$1<${url.searchParams.get('q')?.length} chars>`)}`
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
		const match = router.match(url.pathname.slice('/api'.length))
		if (!match) fail(404, 'not_found', 'No API endpoint has this path. See /api.md.')
		const file: Record<string, Route> = await import(match.filePath)
		const r = file[req.method]
		if (!methods.includes(req.method) || !r)
			fail(405, 'method_not_allowed', `Use ${methods.filter((m) => file[m]).join(' or ')} on this path.`)
		const write = req.method !== 'GET'
		const hasBearer = /^Bearer\s+\S+/i.test(req.headers.get('authorization') ?? '')
		const origin = req.headers.get('origin')
		// Reject cross-site browser writes on every endpoint unless authenticated by Bearer token.
		if (write && !hasBearer) {
			if (req.headers.get('sec-fetch-site') === 'cross-site')
				fail(403, 'forbidden', 'This request came from another site.')
			if (origin !== null && !sameOrigin(origin, url.host))
				fail(403, 'forbidden', 'This request came from another site.')
		}
		auth = r.access === 'public' ? null : authenticate(req)
		if (r.access !== 'public') {
			if (!auth && !(r.access === 'guest' && config.crawlable && req.method === 'GET'))
				fail(401, 'unauthenticated', 'Log in, or send Authorization: Bearer <token>.')
			if (auth) {
				if (r.access === 'owner' && auth.session.kind === 'agent')
					fail(
						403,
						'agent_forbidden',
						'Agent tokens cannot manage the account. Ask the account owner to do this in Settings.',
					)
				if (write && auth.session.readOnly && !url.pathname.startsWith('/api/sessions/current'))
					fail(403, 'read_only', 'This token is read-only.')
				// A cookie write must carry this site's Origin header.
				if (write && auth.session.cookie && !sameOrigin(origin, url.host))
					fail(403, 'forbidden', 'This request came from another site.')
				if (write)
					r.limit
						? limited(`${req.method} ${url.pathname}:${auth.user.id}`, r.limit, 60_000, 'Too many changes.')
						: limited(`writes:${auth.user.id}`, 60, 60_000, 'Too many changes.')
			}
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
			params: match.params,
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
