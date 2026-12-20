// Slack web session credentials, cookie updates, HTTP xoxc token refresh, and atomic .env persistence.
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

export type SlackSession = {
	token: string
	cookie: string
	dbd?: string
	workspace?: string
}

export type RefreshResult =
	| { status: 'ok'; session: SlackSession; tokenChanged: boolean; cookieChanged: boolean; dbdChanged: boolean }
	| { status: 'blocked'; httpStatus: number }
	| { status: 'rate_limited'; retryAfterMs: number }
	| { status: 'signed_out' }
	| { status: 'error'; message: string }

export type AuthTestResult =
	| { ok: true; userId: string; user: string; team: string; teamId: string; url: string; workspace?: string }
	| { ok: false; reason: string; httpStatus: number }

export const slackUserAgent =
	'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'

const reservedSubdomains = new Set(['app', 'www', 'api', 'files', 'edgeapi', 'status', 'slack'])

export const cleanSecret = (value: string | undefined) => (value ?? '').trim().replace(/^(['"])(.*)\1$/, '$2')

export function isSlackHost(hostname: string) {
	return hostname === 'slack.com' || hostname.endsWith('.slack.com')
}

// Extracts the workspace subdomain from a Slack URL such as "https://example.slack.com/".
export function workspaceFromUrl(rawUrl: string | undefined): string | undefined {
	const text = (rawUrl ?? '').trim()
	if (!text) return undefined
	try {
		const u = new URL(text.includes('://') ? text : `https://${text}`)
		if (!u.hostname.endsWith('.slack.com')) return undefined
		const sub = u.hostname.slice(0, -'.slack.com'.length)
		if (!sub || sub.includes('.') || reservedSubdomains.has(sub)) return undefined
		return sub
	} catch {
		return undefined
	}
}

export function normalizeWorkspace(input: string): string {
	const cleaned = input.trim().toLowerCase()
	if (!cleaned) throw new Error('Workspace name is required.')
	const fromUrl = workspaceFromUrl(cleaned)
	if (fromUrl) return fromUrl
	const slug = cleaned.replace(/\.slack\.com$/, '')
	if (!/^[a-z0-9][a-z0-9-]*$/.test(slug) || reservedSubdomains.has(slug)) {
		throw new Error(`Invalid Slack workspace name: ${input}`)
	}
	return slug
}

export function buildCookieHeader(
	session: Pick<SlackSession, 'cookie' | 'dbd'>,
	opts: { includeSessionStart?: boolean } = {},
) {
	const parts = [`d=${session.cookie}`]
	if (session.dbd) parts.push(`dbd=${session.dbd}`)
	if (opts.includeSessionStart) parts.push(`d-s=${Math.floor(Date.now() / 1000) - 10}`)
	return parts.join('; ')
}

function isCookieDeletion(rawCookie: string, value: string) {
	if (!value || value.toLowerCase() === 'deleted') return true
	if (/;\s*max-age\s*=\s*0(?:\s*;|$)/i.test(rawCookie)) return true
	if (/;\s*expires\s*=\s*thu,\s*01[\s-]jan[\s-]1970/i.test(rawCookie)) return true
	return false
}

// Applies any fresh d or dbd Set-Cookie headers to session in place. Never logs cookie values.
export function applySetCookies(headers: Headers, session: SlackSession) {
	let cookieChanged = false
	let dbdChanged = false
	for (const raw of headers.getSetCookie?.() ?? []) {
		const dMatch = /^d=([^;]+)/.exec(raw)
		if (dMatch) {
			const val = dMatch[1].trim()
			if (!isCookieDeletion(raw, val) && val.startsWith('xoxd-') && val !== session.cookie) {
				session.cookie = val
				cookieChanged = true
			}
			continue
		}
		const dbdMatch = /^dbd=([^;]+)/.exec(raw)
		if (dbdMatch) {
			const val = dbdMatch[1].trim()
			if (!isCookieDeletion(raw, val) && val !== session.dbd) {
				session.dbd = val
				dbdChanged = true
			}
		}
	}
	return { cookieChanged, dbdChanged, changed: cookieChanged || dbdChanged }
}

// Pulls a fresh xoxc- token from Slack's boot/redirect HTML payload.
export function extractApiToken(html: string): string | undefined {
	const plain = /"api_token"\s*:\s*"(xoxc-[A-Za-z0-9-]+)"/.exec(html)
	if (plain) return plain[1]
	const escaped = /\\"api_token\\"\s*:\s*\\"(xoxc-[A-Za-z0-9-]+)\\"/.exec(html)
	if (escaped) return escaped[1]
	return undefined
}

// Mints a fresh xoxc- token (and captures rotated cookies) using Slack's web redirect endpoint.
export async function refreshTokenFromCookie(
	current: SlackSession,
	opts: { fetch?: (url: string, init: RequestInit) => Promise<Response>; maxRedirects?: number } = {},
): Promise<RefreshResult> {
	const doFetch = opts.fetch ?? fetch
	const maxRedirects = opts.maxRedirects ?? 5
	const next: SlackSession = { ...current }
	let cookieChanged = false
	let dbdChanged = false

	let url = next.workspace ? `https://${next.workspace}.slack.com/ssb/redirect` : 'https://app.slack.com/'

	for (let hop = 0; hop <= maxRedirects; hop++) {
		const parsed = new URL(url)
		if (!isSlackHost(parsed.hostname)) return { status: 'signed_out' }
		const foundWorkspace = workspaceFromUrl(url)
		if (foundWorkspace && !next.workspace) next.workspace = foundWorkspace

		const res = await doFetch(url, {
			method: 'GET',
			headers: {
				cookie: buildCookieHeader(next, { includeSessionStart: true }),
				'user-agent': slackUserAgent,
				accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
			},
			redirect: 'manual',
		})

		const cookies = applySetCookies(res.headers, next)
		if (cookies.cookieChanged) cookieChanged = true
		if (cookies.dbdChanged) dbdChanged = true

		if (res.status === 429) {
			const retryAfter = Number(res.headers.get('retry-after') ?? 5)
			return { status: 'rate_limited', retryAfterMs: (Number.isFinite(retryAfter) ? retryAfter : 5) * 1000 }
		}
		if (res.status === 403) return { status: 'blocked', httpStatus: 403 }

		if (res.status >= 300 && res.status < 400) {
			const loc = res.headers.get('location')
			if (!loc) return { status: 'signed_out' }
			url = new URL(loc, url).toString()
			continue
		}

		if (res.status < 200 || res.status >= 300) {
			return { status: 'error', message: `HTTP ${res.status}` }
		}

		const html = await res.text()
		const token = extractApiToken(html)
		if (token) {
			const tokenChanged = token !== next.token
			next.token = token
			return { status: 'ok', session: next, tokenChanged, cookieChanged, dbdChanged }
		}
		// If we landed on app.slack.com or a workspace sign-in page with no token, the d cookie is no longer valid.
		return { status: 'signed_out' }
	}

	return { status: 'error', message: 'Too many redirects while refreshing Slack session' }
}

// Verifies a Slack session against auth.test without logging secret values.
export async function verifySlackSession(
	session: SlackSession,
	opts: { fetch?: typeof fetch } = {},
): Promise<AuthTestResult> {
	const doFetch = opts.fetch ?? fetch
	const res = await doFetch('https://slack.com/api/auth.test', {
		method: 'POST',
		headers: {
			cookie: buildCookieHeader(session),
			'user-agent': slackUserAgent,
		},
		body: new URLSearchParams({ token: session.token }),
	})
	applySetCookies(res.headers, session)
	const raw = await res.text()
	let body: Record<string, unknown> | null = null
	try {
		body = JSON.parse(raw)
	} catch {}
	if (body && body.ok === true) {
		const url = String(body.url ?? '')
		const workspace = workspaceFromUrl(url) ?? session.workspace
		if (workspace) session.workspace = workspace
		return {
			ok: true,
			userId: String(body.user_id ?? ''),
			user: String(body.user ?? ''),
			team: String(body.team ?? ''),
			teamId: String(body.team_id ?? ''),
			url,
			workspace,
		}
	}
	const server = res.headers.get('server')
	const reason =
		(typeof body?.error === 'string' && body.error) ||
		res.headers.get('x-slack-failure') ||
		`HTTP ${res.status}${server ? ` ${server}` : ''}`
	return { ok: false, reason, httpStatus: res.status }
}

function formatEnvValue(value: string) {
	if (!value) return ''
	if (/[\s#'"`$\\]/.test(value)) {
		return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`
	}
	return value
}

// Atomically updates secret keys in a .env file (mode 0600), preserving comments and unrelated keys.
export function saveEnvSecrets(envPath: string, updates: Record<string, string | undefined>) {
	const existing = existsSync(envPath) ? readFileSync(envPath, 'utf8') : ''
	const lines = existing ? existing.replace(/\r\n/g, '\n').split('\n') : []
	if (lines.length && lines.at(-1) === '') lines.pop()

	const remaining = new Map<string, string>()
	for (const [k, v] of Object.entries(updates)) {
		if (v !== undefined) remaining.set(k, v)
	}

	const out = lines.map((line) => {
		const m = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line)
		if (!m || !remaining.has(m[1])) return line
		const key = m[1]
		const val = remaining.get(key)!
		remaining.delete(key)
		return `${key}=${formatEnvValue(val)}`
	})

	for (const [key, val] of remaining) {
		if (val) out.push(`${key}=${formatEnvValue(val)}`)
	}

	const content = out.length ? `${out.join('\n')}\n` : ''
	const tmp = `${envPath}.tmp.${process.pid}.${Date.now()}`
	writeFileSync(tmp, content, { mode: 0o600 })
	chmodSync(tmp, 0o600)
	renameSync(tmp, envPath)
}

export function saveSlackSessionToEnv(envPath: string, session: SlackSession) {
	saveEnvSecrets(envPath, {
		SLACK_TOKEN: session.token,
		SLACK_COOKIE: session.cookie,
		SLACK_DBD: session.dbd ?? '',
		...(session.workspace ? { SLACK_WORKSPACE: session.workspace } : {}),
	})
}
