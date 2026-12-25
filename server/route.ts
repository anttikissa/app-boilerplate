// What every API route file shares: route() to declare a method's access, body schema and handler, the
// body field schemas, and the helpers for answers, rate limits and logins.
import { type Auth, clearCookie, clearLegacyCookie, createSession, sessionCookie } from './auth'
import { type BodySchema, fail, HttpError, pub } from './http'
import { take } from './limits'
import { Schema, v } from './validate'

export type Ctx<B, A = Auth> = {
	req: Request
	url: URL
	// The path's [name] parts, decoded.
	params: Record<string, string>
	auth: A
	ip: string
	// The request body, checked by the route's schema.
	body: B
	// A response that stays open (the event stream) calls this when it ends, for the log.
	ended(): void
}
export type Result = Response | { status?: number; body?: unknown; headers?: HeadersInit }
type Handler<B, A = Auth> = (c: Ctx<B, A>) => Result | Promise<Result>
// public: no login; guest: public read when crawlable, else login; user: any login; owner: device login only.
export type Access = 'public' | 'guest' | 'user' | 'owner'
// limit: writes a minute per account on this route's own key, instead of the shared 60.
export type Route = { access: Access; schema?: BodySchema<any>; handle: Handler<any, any>; limit?: number }

// A file under server/api/ answers its URL path; each method it handles is an export, such as
// `export const GET = route('user', (c) => ...)`.
export function route(access: 'guest', handle: Handler<{}, Auth | null>): Route
export function route(access: 'public' | 'user' | 'owner', handle: Handler<{}>, options?: { limit: number }): Route
export function route<B>(
	access: 'public' | 'user' | 'owner',
	schema: BodySchema<B>,
	handle: Handler<B>,
	options?: { limit: number },
): Route
export function route(access: Access, a: any, b?: any, options?: { limit: number }): Route {
	if (typeof b === 'function') return { access, schema: a, handle: b, limit: options?.limit }
	return { access, handle: a, limit: (b as { limit: number } | undefined)?.limit }
}

// A text field checked by its shared rule; a missing one gets the rule's message for an empty value.
export const rule = (problem: (s: string) => string) => v.string(problem('')).refine((s) => !problem(s), problem)
export const given = (field: string) => v.string(`Add the "${field}" field.`)
const labelProblem = (s: string) =>
	!s.trim() ? 'Add a label.' : s.length > 100 ? 'Keep the label under 100 characters.' : ''
export const Label = pub(rule(labelProblem).transform((s) => s.trim()))
export const Cookie = pub(v.boolean('cookie must be true or false.').default(false))
export const Anything = new Schema((x) => x)

export const ok = (body: unknown, status = 200): Result => ({ status, body })

export function limited(key: string, n: number, windowMs: number, reason: string) {
	const seconds = take(key, n, windowMs)
	if (seconds) throw tooMany(seconds, reason)
}

export function tooMany(seconds: number, reason: string) {
	const e = new HttpError(429, 'rate_limited', `${reason} Wait ${seconds} s and try again.`)
	e.headers['retry-after'] = String(seconds)
	return e
}

// Signup, login and pairing share 10 requests a minute per IP.
export const authLimit = (ip: string) =>
	limited(`auth:${ip}`, 10, 60_000, 'Too many sign-in attempts from this address.')

export function logIn(user: { id: string }, label: string, cookie: boolean, status: number): Result {
	const { token } = createSession(user.id, 'device', label)
	if (cookie) return { status, body: { user }, headers: { 'set-cookie': sessionCookie(token) } }
	return { status, body: { user, token } }
}

export const logoutHeaders = (c: Ctx<unknown>): HeadersInit =>
	c.auth.session.cookie
		? [
				['set-cookie', clearCookie],
				['set-cookie', clearLegacyCookie],
			]
		: {}

// A change-log cursor from ?since= or Last-Event-ID.
export function cursor(value: string | null) {
	if (value === null) return null
	const n = Number(value)
	if (!Number.isInteger(n) || n < 0)
		fail(422, 'invalid', 'since must be a seq number from an earlier answer.', { field: 'since' })
	return n
}
