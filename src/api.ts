// HTTP calls to our server in ASON, with the server's error codes and messages kept for the UI.
import { parse, stringify } from '../shared/ason'

export class ApiError extends Error {
	constructor(
		public status: number,
		public code: string,
		message: string,
		public field?: string,
	) {
		super(message)
	}
}

export async function api<T = any>(method: string, path: string, body?: unknown, retryDeploy = true): Promise<T> {
	let res: Response
	try {
		res = await fetch(path, {
			method,
			headers: { accept: 'application/ason', ...(body === undefined ? {} : { 'content-type': 'application/ason' }) },
			body: body === undefined ? undefined : stringify(body, 'short'),
		})
	} catch {
		throw new ApiError(0, 'offline', 'Could not reach the server. Check the connection and try again.')
	}
	// During a deploy the server answers 503 with Retry-After; wait and send again.
	const retry = Number(res.headers.get('retry-after'))
	if (retryDeploy && res.status === 503 && retry) {
		await new Promise((r) => setTimeout(r, retry * 1000))
		return api(method, path, body)
	}
	const text = await res.text()
	const value = text ? (parse(text) as any) : null
	if (res.status === 401) dispatchEvent(new Event('loggedout'))
	if (!res.ok)
		throw new ApiError(res.status, value?.error ?? 'error', value?.message ?? `HTTP ${res.status}`, value?.field)
	return value as T
}
