// The HTTP API's wire format: JSON by default, ASON for our own clients; one error body shape.
import { parse, stringify } from '../shared/ason'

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

export function text(body: Record<string, unknown>, field: string, required = true) {
	const value = body[field]
	if (value === undefined || value === null) {
		if (required) fail(422, 'invalid', `Add the "${field}" field.`, { field })
		return undefined
	}
	if (typeof value !== 'string') fail(422, 'invalid', `The "${field}" field must be a string.`, { field })
	return value
}

export function check(field: string, problem: string) {
	if (problem) fail(422, 'invalid', problem, { field })
}
