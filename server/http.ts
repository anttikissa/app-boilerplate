// The HTTP API's wire format: JSON by default, ASON for our own clients; one error body shape.
import { parse, stringify } from '../shared/ason'
import { Schema, v, ValidationError } from './validate'

export class HttpError extends Error {
	constructor(
		public status: number,
		public code: string,
		message: string,
		public extra: Record<string, unknown> = {},
		public headers: Record<string, string> = {},
	) {
		super(message)
	}
}

export function fail(status: number, code: string, message: string, extra?: Record<string, unknown>): never {
	throw new HttpError(status, code, message, extra)
}

export const wantsAson = (req: Request) => (req.headers.get('accept') ?? '').includes('application/ason')

export function encode(req: Request, value: unknown) {
	return wantsAson(req) ? stringify(value, 'short') : JSON.stringify(value)
}

export function respond(req: Request, status: number, body: unknown, headers: Record<string, string> = {}) {
	if (status === 204) return new Response(null, { status, headers })
	const type = wantsAson(req) ? 'application/ason' : 'application/json'
	return new Response(encode(req, body), { status, headers: { 'content-type': `${type}; charset=utf-8`, ...headers } })
}

export function errorResponse(req: Request, e: HttpError) {
	return respond(req, e.status, { error: e.code, message: e.message, ...e.extra }, e.headers)
}

// The request body as an object. An empty body is {}.
export async function readBody(req: Request): Promise<Record<string, unknown>> {
	const text = await req.text()
	if (!text.trim()) return {}
	const type = req.headers.get('content-type') ?? ''
	let value: unknown
	try {
		value = type.includes('application/ason') ? parse(text) : JSON.parse(text)
	} catch {
		fail(400, 'bad_body', 'The request body is not valid JSON. Send a JSON object with Content-Type: application/json.')
	}
	if (!value || typeof value !== 'object' || Array.isArray(value))
		fail(400, 'bad_body', 'The request body must be a JSON object.')
	return value as Record<string, unknown>
}

// A failed body check answers with its first problem and the field it is under.
export const invalid = (e: ValidationError) =>
	new HttpError(422, 'invalid', e.issues[0]!.message, { field: e.issues[0]!.path })

// What the log may show of each body field: public fields as sent, private text only its length, secrets
// nothing. Fields a route does not declare never reach the log.
export type Privacy = 'public' | 'length' | 'omit'
export type Field<T> = Schema<T> & { readonly privacy: Privacy }
const tag = <T>(s: Schema<T>, privacy: Privacy): Field<T> => Object.assign(new Schema<T>(s.check), { privacy })
export const pub = <T>(s: Schema<T>) => tag(s, 'public')
export const privateText = <T>(s: Schema<T>) => tag(s, 'length')
export const secret = <T>(s: Schema<T>) => tag(s, 'omit')

export class BodySchema<T> extends Schema<T> {
	constructor(
		check: Schema<T>['check'],
		readonly shape: Record<string, Field<any>>,
	) {
		super(check)
	}
}

// A request body's schema; every field carries a privacy tag.
export function body<S extends Record<string, Field<any>>>(shape: S) {
	return new BodySchema(v.object(shape).check, shape)
}

// The body as the log shows it, such as " { name: 'builds', text: '<11 chars>' }", or '' for none.
export function brief(schema: BodySchema<unknown>, raw: Record<string, unknown>) {
	const shown: Record<string, unknown> = {}
	for (const [key, field] of Object.entries(schema.shape)) {
		const x = raw[key]
		if (x === undefined || field.privacy === 'omit') continue
		shown[key] =
			field.privacy === 'length'
				? `<${String(x).length} chars>`
				: typeof x === 'string' && x.length > 60
					? `${x.slice(0, 59)}…`
					: x
	}
	return Object.keys(shown).length ? ` ${stringify(shown, 'short')}` : ''
}
