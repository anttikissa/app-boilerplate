// Unit tests for Slack session cookie handling, HTTP xoxc refresh, atomic .env saving, and CDP token/cookie pickers.
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { parseEnv } from 'node:util'
import { extractTokenFromRequest, pickSlackCookies } from './browser'
import {
	applySetCookies,
	buildCookieHeader,
	extractApiToken,
	normalizeWorkspace,
	refreshTokenFromCookie,
	saveSlackSessionToEnv,
	type SlackSession,
	workspaceFromUrl,
} from './session'

describe('Slack workspace and cookie helpers', () => {
	test('extracts and normalizes workspace slugs while rejecting reserved hosts', () => {
		expect(workspaceFromUrl('https://acme.slack.com/')).toBe('acme')
		expect(workspaceFromUrl('acme.slack.com/client/T1')).toBe('acme')
		expect(workspaceFromUrl('https://app.slack.com/client/T1')).toBeUndefined()
		expect(workspaceFromUrl('https://slack.com/')).toBeUndefined()

		expect(normalizeWorkspace('Acme')).toBe('acme')
		expect(normalizeWorkspace('https://my-team.slack.com/')).toBe('my-team')
		expect(() => normalizeWorkspace('app.slack.com')).toThrow()
		expect(() => normalizeWorkspace('bad host!')).toThrow()
	})

	test('builds cookie headers with optional dbd and applies Set-Cookie safely', () => {
		const session: SlackSession = { token: 'xoxc-old', cookie: 'xoxd-old' }
		expect(buildCookieHeader(session)).toBe('d=xoxd-old')

		const headers = new Headers()
		headers.append('set-cookie', 'dbd=fresh-dbd; Path=/; HttpOnly')
		headers.append('set-cookie', 'd=xoxd-rotated%2B1; Domain=.slack.com; HttpOnly')
		expect(applySetCookies(headers, session)).toEqual({ cookieChanged: true, dbdChanged: true, changed: true })
		expect(session.cookie).toBe('xoxd-rotated%2B1')
		expect(session.dbd).toBe('fresh-dbd')
		expect(buildCookieHeader(session)).toBe('d=xoxd-rotated%2B1; dbd=fresh-dbd')

		const deletion = new Headers()
		deletion.append('set-cookie', 'd=deleted; Max-Age=0')
		deletion.append('set-cookie', 'dbd=ignored; Max-Age=0')
		expect(applySetCookies(deletion, session)).toEqual({ cookieChanged: false, dbdChanged: false, changed: false })
		expect(session.cookie).toBe('xoxd-rotated%2B1')
		expect(session.dbd).toBe('fresh-dbd')
	})

	test('extracts xoxc api_token from plain or escaped HTML payloads', () => {
		expect(extractApiToken('{"api_token":"xoxc-111-222-aaa"}')).toBe('xoxc-111-222-aaa')
		expect(extractApiToken('\\"api_token\\":\\"xoxc-333-444-bbb\\"')).toBe('xoxc-333-444-bbb')
		expect(extractApiToken('<html>Sign in to Slack</html>')).toBeUndefined()
	})
})

describe('refreshTokenFromCookie', () => {
	test('follows Slack redirects, captures Set-Cookie, and mints a fresh xoxc token', async () => {
		const seen: { url: string; cookie: string | null }[] = []
		const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
			const url = String(input)
			const headers = new Headers(init?.headers)
			seen.push({ url, cookie: headers.get('cookie') })
			if (url === 'https://acme.slack.com/ssb/redirect') {
				const h = new Headers({ location: 'https://app.slack.com/client/T1' })
				h.append('set-cookie', 'dbd=dbd-2; Path=/')
				return new Response(null, { status: 302, headers: h })
			}
			return new Response('<script>var boot={"api_token":"xoxc-new-token-999"};</script>', { status: 200 })
		}) as unknown as typeof fetch

		const result = await refreshTokenFromCookie(
			{ token: 'xoxc-old', cookie: 'xoxd-valid', workspace: 'acme' },
			{ fetch: mockFetch },
		)
		expect(result).toEqual({
			status: 'ok',
			session: { token: 'xoxc-new-token-999', cookie: 'xoxd-valid', dbd: 'dbd-2', workspace: 'acme' },
			tokenChanged: true,
			cookieChanged: false,
			dbdChanged: true,
		})
		expect(seen[0].url).toBe('https://acme.slack.com/ssb/redirect')
		expect(seen[1].cookie).toContain('dbd=dbd-2')
	})

	test('reports blocked on HTTP 403, rate_limited on 429, and signed_out on sign-in HTML or external redirect', async () => {
		const blocked = await refreshTokenFromCookie(
			{ token: 'xoxc-old', cookie: 'xoxd-valid', workspace: 'acme' },
			{ fetch: (async () => new Response('', { status: 403 })) as unknown as typeof fetch },
		)
		expect(blocked).toEqual({ status: 'blocked', httpStatus: 403 })

		const limited = await refreshTokenFromCookie(
			{ token: 'xoxc-old', cookie: 'xoxd-valid', workspace: 'acme' },
			{
				fetch: (async () =>
					new Response('', { status: 429, headers: { 'retry-after': '3' } })) as unknown as typeof fetch,
			},
		)
		expect(limited).toEqual({ status: 'rate_limited', retryAfterMs: 3000 })

		const signedOut = await refreshTokenFromCookie(
			{ token: 'xoxc-old', cookie: 'xoxd-dead', workspace: 'acme' },
			{ fetch: (async () => new Response('<html>Sign in to acme</html>', { status: 200 })) as unknown as typeof fetch },
		)
		expect(signedOut).toEqual({ status: 'signed_out' })

		let calledExternal = false
		const externalRedirect = await refreshTokenFromCookie(
			{ token: 'xoxc-old', cookie: 'xoxd-valid', workspace: 'acme' },
			{
				fetch: (async (input: string | URL | Request) => {
					if (String(input).includes('evil.example')) {
						calledExternal = true
						return new Response('', { status: 200 })
					}
					return new Response(null, { status: 302, headers: { location: 'https://evil.example/steal' } })
				}) as unknown as typeof fetch,
			},
		)
		expect(externalRedirect).toEqual({ status: 'signed_out' })
		expect(calledExternal).toBe(false)
	})
})

describe('saveSlackSessionToEnv', () => {
	test('updates Slack keys atomically with mode 0600 while preserving other keys and comments', () => {
		const dir = mkdtempSync(`${tmpdir()}/slack-env-test-`)
		try {
			const envPath = `${dir}/.env.test`
			writeFileSync(
				envPath,
				'# Secrets\nVAPID_JSON=keep-me\nSLACK_TOKEN=xoxc-old\nSLACK_COOKIE=xoxd-old\nSLACK_DBD=old-dbd\n',
				{ mode: 0o600 },
			)
			saveSlackSessionToEnv(envPath, {
				token: 'xoxc-new-123',
				cookie: 'xoxd-new%2F456',
				workspace: 'acme',
			})
			const mode = statSync(envPath).mode & 0o777
			expect(mode).toBe(0o600)
			const raw = readFileSync(envPath, 'utf8')
			expect(raw).toContain('# Secrets')
			const parsed = parseEnv(raw)
			expect(parsed.VAPID_JSON).toBe('keep-me')
			expect(parsed.SLACK_TOKEN).toBe('xoxc-new-123')
			expect(parsed.SLACK_COOKIE).toBe('xoxd-new%2F456')
			expect(parsed.SLACK_DBD).toBe('')
			expect(parsed.SLACK_WORKSPACE).toBe('acme')
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})

describe('browser CDP extractors', () => {
	test('extracts xoxc token from Slack API requests across body formats and ignores other hosts', () => {
		expect(
			extractTokenFromRequest('https://acme.slack.com/api/client.boot', 'token=xoxc-1234567890-abcdef&version=1'),
		).toBe('xoxc-1234567890-abcdef')
		expect(
			extractTokenFromRequest(
				'https://slack.com/api/auth.test',
				'------boundary\r\nContent-Disposition: form-data; name="token"\r\n\r\nxoxc-9999999999-zzzz\r\n',
			),
		).toBe('xoxc-9999999999-zzzz')
		expect(
			extractTokenFromRequest('https://slack.com/api/users.info', undefined, {
				Authorization: 'Bearer xoxc-header-token-123',
			}),
		).toBe('xoxc-header-token-123')
		expect(extractTokenFromRequest('https://example.com/api/test', 'token=xoxc-should-ignore')).toBeUndefined()
	})

	test('picks freshest Slack d and dbd cookies while filtering non-Slack domains', () => {
		const picked = pickSlackCookies([
			{
				name: 'd',
				value: 'xoxd-other',
				domain: '.example.com',
				path: '/',
				expires: 99999,
				httpOnly: true,
				secure: true,
			},
			{ name: 'd', value: 'xoxd-older', domain: '.slack.com', path: '/', expires: 1000, httpOnly: true, secure: true },
			{ name: 'd', value: 'xoxd-newer', domain: '.slack.com', path: '/', expires: 2000, httpOnly: true, secure: true },
			{ name: 'dbd', value: 'dbd-fresh', domain: '.slack.com', path: '/', expires: 500, httpOnly: true, secure: true },
		])
		expect(picked).toEqual({ cookie: 'xoxd-newer', dbd: 'dbd-fresh' })
	})
})
