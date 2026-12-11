// Headless Chromium CDP driver for Slack email-code login and silent browser-profile session refresh.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { extractApiToken, isSlackHost, normalizeWorkspace, type SlackSession, workspaceFromUrl } from './session'

type CdpCookie = {
	name: string
	value: string
	domain: string
	path: string
	expires: number
	httpOnly: boolean
	secure: boolean
}

export type BrowserHandle = {
	cdp: (method: string, params?: Record<string, unknown>, sessionId?: string) => Promise<any>
	sessionId: string
	navigate: (url: string) => Promise<void>
	evaluate: <T = any>(expression: string) => Promise<T>
	typeText: (text: string, delayMs?: number) => Promise<void>
	getObservedToken: () => string | undefined
	getSlackCookies: () => Promise<{ cookie?: string; dbd?: string }>
	close: () => Promise<void>
}

export type BrowserRefreshResult =
	| { status: 'ok'; session: SlackSession }
	| { status: 'signed_out' }
	| { status: 'captcha'; message: string }

export type EmailCodeLoginOptions = {
	profileDir: string
	workspace: string
	email: string
	askCode: () => Promise<string>
	// Sends all browser traffic through this proxy (for example a local relay URL).
	proxyServer?: string
	// Lets a person solve a CAPTCHA in the headless page; resolves when the person is done.
	solveCaptcha?: (browser: BrowserHandle, isSolved: () => Promise<boolean>) => Promise<void>
	log?: (message: string) => void
}

export type EmailCodeLoginResult = {
	session: SlackSession
	alreadySignedIn: boolean
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Serialize launches per profile directory so two refreshes never fight over one Chrome profile lock.
const profileLocks = new Map<string, Promise<unknown>>()

async function withProfileLock<T>(profileDir: string, fn: () => Promise<T>): Promise<T> {
	const prev = profileLocks.get(profileDir) ?? Promise.resolve()
	let release!: () => void
	const current = new Promise<void>((resolve) => {
		release = resolve
	})
	const tail = prev.then(() => current)
	profileLocks.set(profileDir, tail)
	await prev
	try {
		return await fn()
	} finally {
		release()
		if (profileLocks.get(profileDir) === tail) profileLocks.delete(profileDir)
	}
}

export function findChrome(): string {
	const chrome = [
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/usr/bin/chromium-browser',
		'/usr/bin/chromium',
		'/usr/bin/google-chrome',
		'google-chrome',
		'chromium-browser',
		'chromium',
	].find((candidate) => existsSync(candidate) || Boolean(Bun.which(candidate)))
	if (!chrome) throw new Error('Chrome or Chromium not found.')
	return chrome
}

// Extracts an xoxc- token from an outgoing Slack API request body or Authorization header.
export function extractTokenFromRequest(
	url: string,
	postData?: string,
	headers?: Record<string, string>,
): string | undefined {
	try {
		const u = new URL(url)
		if (!isSlackHost(u.hostname) || !u.pathname.includes('/api/')) return undefined
	} catch {
		return undefined
	}
	for (const [k, v] of Object.entries(headers ?? {})) {
		if (k.toLowerCase() === 'authorization') {
			const m = /Bearer\s+(xoxc-[A-Za-z0-9-]+)/i.exec(v)
			if (m) return m[1]
		}
	}
	if (!postData) return undefined
	const direct = /(?:^|[&\s"'])(?:token["']?\s*[:=]\s*["']?|name="token"\r?\n\r?\n)(xoxc-[A-Za-z0-9-]+)/.exec(postData)
	if (direct) return direct[1]
	const fallback = /\b(xoxc-[A-Za-z0-9-]{20,})\b/.exec(postData)
	return fallback?.[1]
}

// Picks the best Slack d (xoxd-) and dbd cookies from CDP's cookie list.
export function pickSlackCookies(cookies: CdpCookie[]): { cookie?: string; dbd?: string } {
	const slackCookies = cookies.filter((c) => {
		const host = c.domain.replace(/^\./, '').toLowerCase()
		return isSlackHost(host) && Boolean(c.value)
	})
	const byFreshness = (a: CdpCookie, b: CdpCookie) => (b.expires || 0) - (a.expires || 0)
	const d = slackCookies.filter((c) => c.name === 'd' && c.value.startsWith('xoxd-')).sort(byFreshness)[0]
	const dbd = slackCookies.filter((c) => c.name === 'dbd' && c.value.toLowerCase() !== 'deleted').sort(byFreshness)[0]
	return { cookie: d?.value, dbd: dbd?.value }
}

// Opens headless Chromium on a persistent profile with clean CDP shutdown so Chrome 158 flushes cookies.
export async function openBrowser(profileDir: string, proxyServer?: string): Promise<BrowserHandle> {
	mkdirSync(profileDir, { recursive: true, mode: 0o700 })
	const portFile = `${profileDir}/DevToolsActivePort`
	if (existsSync(portFile)) rmSync(portFile, { force: true })

	const chrome = findChrome()
	const proc = Bun.spawn(
		[
			chrome,
			...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
			'--headless=new',
			'--remote-debugging-port=0',
			`--user-data-dir=${profileDir}`,
			'--no-first-run',
			'--no-default-browser-check',
			'--disable-background-networking',
			'--disable-component-update',
			'--disable-sync',
			'--disable-default-apps',
			'--disable-features=Translate,OptimizationHints,MediaRouter',
			...(proxyServer ? [`--proxy-server=${proxyServer}`] : []),
			'about:blank',
		],
		{ stdout: 'ignore', stderr: 'ignore' },
	)

	let ws: WebSocket | null = null
	let closed = false
	const close = async () => {
		if (closed) return
		closed = true
		try {
			if (ws && ws.readyState === WebSocket.OPEN) {
				await Promise.race([cdp('Browser.close'), sleep(2000)])
			}
		} catch {}
		try {
			ws?.close()
		} catch {}
		// Wait for Chromium to flush its cookie DB to disk before escalating to SIGTERM (needed on Chrome 158).
		const exited = await Promise.race([proc.exited.then(() => true), sleep(8000).then(() => false)])
		if (!exited) {
			try {
				proc.kill('SIGTERM')
			} catch {}
			const killed = await Promise.race([proc.exited.then(() => true), sleep(3000).then(() => false)])
			if (!killed) {
				try {
					proc.kill('SIGKILL')
				} catch {}
			}
		}
	}

	let nextId = 0
	const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
	let observedToken: string | undefined

	const cdp = (method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> =>
		new Promise((resolve, reject) => {
			if (!ws || ws.readyState !== WebSocket.OPEN) return reject(new Error(`CDP socket closed before ${method}`))
			const id = ++nextId
			pending.set(id, { resolve, reject })
			ws.send(JSON.stringify({ id, method, params, sessionId }))
		})

	try {
		for (let i = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); i++) {
			if (i > 120) throw new Error('Chromium did not open its DevTools port.')
			await sleep(100)
		}
		const [port, wsPath] = readFileSync(portFile, 'utf8').trim().split('\n')
		ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`)
		await new Promise<void>((resolve, reject) => {
			ws!.onopen = () => resolve()
			ws!.onerror = () => reject(new Error('Failed to connect to Chromium DevTools WebSocket.'))
		})
		ws.onmessage = (event) => {
			const msg = JSON.parse(String(event.data))
			if (msg.id !== undefined) {
				const waiter = pending.get(msg.id)
				if (!waiter) return
				pending.delete(msg.id)
				if (msg.error) waiter.reject(new Error(`${msg.error.message} ${msg.error.data ?? ''}`.trim()))
				else waiter.resolve(msg.result)
				return
			}
			if (msg.method === 'Network.requestWillBeSent') {
				const req = msg.params?.request
				if (req?.url) {
					const found = extractTokenFromRequest(req.url, req.postData, req.headers)
					if (found) observedToken = found
				}
			}
		}
		ws.onclose = () => {
			for (const [, waiter] of pending) waiter.reject(new Error('Chromium DevTools connection closed.'))
			pending.clear()
		}

		const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' })
		const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true })
		for (const domain of ['Page', 'Runtime', 'Network']) await cdp(`${domain}.enable`, {}, sessionId)

		const evaluate = async <T = any>(expression: string): Promise<T> => {
			const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)
			if (r.exceptionDetails) {
				throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? 'Evaluation error')
			}
			return r.result?.value as T
		}

		const navigate = async (url: string) => {
			await cdp('Page.navigate', { url }, sessionId)
		}

		const typeText = async (text: string, delayMs = 0) => {
			if (!delayMs) {
				await cdp('Input.insertText', { text }, sessionId)
				return
			}
			for (const ch of text) {
				await cdp('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, unmodifiedText: ch, key: ch }, sessionId)
				await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }, sessionId)
				await sleep(delayMs)
			}
		}

		const getSlackCookies = async () => {
			const { cookies } = (await cdp('Network.getAllCookies', {}, sessionId)) as { cookies: CdpCookie[] }
			return pickSlackCookies(cookies ?? [])
		}

		return {
			cdp,
			sessionId,
			navigate,
			evaluate,
			typeText,
			getObservedToken: () => observedToken,
			getSlackCookies,
			close,
		}
	} catch (err) {
		await close()
		throw err
	}
}

async function inspectPageState(browser: BrowserHandle, workspace?: string) {
	return browser.evaluate<{
		href: string
		captcha: boolean
		hasEmailField: boolean
		hasCodeField: boolean
		browserLink: string | null
		alertText: string
		localToken: string | null
		localWorkspace: string | null
		htmlToken: string | null
	}>(`(() => {
		const isVisible = (el) => {
			if (!el) return false
			const r = el.getBoundingClientRect()
			const s = getComputedStyle(el)
			return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
		}
		const captcha = Boolean(
			document.querySelector('iframe[src*="captcha"], iframe[src*="turnstile"], iframe[src*="arkose"], .g-recaptcha, [data-sitekey]')
		)
		const emailEl = document.querySelector('#signup_email, input[data-qa="email_field"]')
		const codeInputs = [...document.querySelectorAll(
			'[data-qa="confirmation_code_input"] input, input[aria-label*="digit" i], input[aria-label*="code" i], input[name*="code" i], input[maxlength="1"]'
		)].filter(isVisible)
		const browserAnchor = [...document.querySelectorAll('a[href]')].find((a) => {
			if (!isVisible(a)) return false
			const t = (a.textContent || '').toLowerCase()
			return t.includes('use slack in your browser') || t.includes('open in browser') || a.getAttribute('href')?.includes('/client/')
		})
		const alertEl = [...document.querySelectorAll('[role="alert"], [data-qa*="error"], .c-alert__message, .p-signin_form__error')].find((el) => isVisible(el) && el.textContent?.trim())
		let localToken = null
		let localWorkspace = null
		try {
			const raw = localStorage.getItem('localConfig_v2')
			if (raw) {
				const cfg = JSON.parse(raw)
				const teams = cfg && typeof cfg.teams === 'object' ? Object.values(cfg.teams) : []
				const want = ${JSON.stringify(workspace ?? '')}
				const match =
					(want && teams.find((t) => t && t.domain === want && typeof t.token === 'string' && t.token.startsWith('xoxc-'))) ||
					(cfg.lastActiveTeamId && cfg.teams?.[cfg.lastActiveTeamId]?.token?.startsWith('xoxc-') ? cfg.teams[cfg.lastActiveTeamId] : null) ||
					teams.find((t) => t && typeof t.token === 'string' && t.token.startsWith('xoxc-'))
				if (match) {
					localToken = match.token
					localWorkspace = match.domain || null
				}
			}
		} catch {}
		let htmlToken = null
		try {
			const html = document.documentElement?.innerHTML || ''
			const m = /"api_token"\\s*:\\s*"(xoxc-[A-Za-z0-9-]+)"/.exec(html)
			if (m) htmlToken = m[1]
		} catch {}
		return {
			href: location.href,
			captcha,
			hasEmailField: isVisible(emailEl),
			hasCodeField: codeInputs.length > 0,
			browserLink: browserAnchor ? browserAnchor.href : null,
			alertText: alertEl ? alertEl.textContent.trim().slice(0, 240) : '',
			localToken,
			localWorkspace,
			htmlToken,
		}
	})()`)
}

async function readSession(browser: BrowserHandle, workspace?: string): Promise<SlackSession | null> {
	const [cookies, state] = await Promise.all([browser.getSlackCookies(), inspectPageState(browser, workspace)])
	const token = state.localToken ?? state.htmlToken ?? browser.getObservedToken()
	if (!cookies.cookie || !token) return null
	return {
		token,
		cookie: cookies.cookie,
		...(cookies.dbd ? { dbd: cookies.dbd } : {}),
		workspace: state.localWorkspace ?? workspaceFromUrl(state.href) ?? workspace,
	}
}

// Reopens a persistent Chromium profile headlessly to renew dbd and xoxc without user interaction.
export async function refreshSessionInBrowser(profileDir: string, workspace?: string): Promise<BrowserRefreshResult> {
	const slug = workspace ? normalizeWorkspace(workspace) : undefined
	return withProfileLock(profileDir, async () => {
		const browser = await openBrowser(profileDir)
		try {
			const startUrl = slug ? `https://${slug}.slack.com/ssb/redirect` : 'https://app.slack.com/client'
			await browser.navigate(startUrl)

			const deadline = Date.now() + 25_000
			let navigatedToClient = false
			while (Date.now() < deadline) {
				await sleep(600)
				const state = await inspectPageState(browser, slug)
				if (state.captcha) {
					return { status: 'captcha', message: 'Slack showed a CAPTCHA or anti-bot challenge.' }
				}
				const session = await readSession(browser, slug)
				if (session) {
					// Give Slack a brief moment to settle any DBSC dbd cookie update before closing.
					await sleep(1500)
					const settled = (await readSession(browser, slug)) ?? session
					return { status: 'ok', session: settled }
				}
				if (state.hasEmailField) return { status: 'signed_out' }
				if (state.browserLink && !navigatedToClient) {
					navigatedToClient = true
					await browser.navigate(state.browserLink)
				}
			}

			// Final fallback check against HTML source in case Slack stayed on ssb/redirect.
			const html = await browser.evaluate<string>(`document.documentElement?.innerHTML || ''`)
			const cookies = await browser.getSlackCookies()
			const token = extractApiToken(html) ?? browser.getObservedToken()
			if (cookies.cookie && token) {
				return {
					status: 'ok',
					session: {
						token,
						cookie: cookies.cookie,
						...(cookies.dbd ? { dbd: cookies.dbd } : {}),
						workspace: slug,
					},
				}
			}
			return { status: 'signed_out' }
		} finally {
			await browser.close()
		}
	})
}

// Runs Slack's email-code sign-in in headless Chromium using a persistent profile directory.
export async function loginWithEmailCode(opts: EmailCodeLoginOptions): Promise<EmailCodeLoginResult> {
	const workspace = normalizeWorkspace(opts.workspace)
	const email = opts.email.trim()
	if (!email || !email.includes('@')) throw new Error('A valid email address is required.')
	const log = opts.log ?? (() => {})

	return withProfileLock(opts.profileDir, async () => {
		const browser = await openBrowser(opts.profileDir, opts.proxyServer)
		try {
			log(`Opening https://${workspace}.slack.com/ in headless Chromium...`)
			await browser.navigate(`https://${workspace}.slack.com/`)

			// 1. Wait for either an already-authenticated session or the email sign-in field.
			const readyDeadline = Date.now() + 25_000
			while (Date.now() < readyDeadline) {
				await sleep(500)
				const state = await inspectPageState(browser, workspace)
				if (state.captcha) {
					throw new Error('Slack showed a CAPTCHA or anti-bot challenge. Stopping without bypassing it.')
				}
				const existing = await readSession(browser, workspace)
				if (existing) {
					await sleep(1500)
					return { session: (await readSession(browser, workspace)) ?? existing, alreadySignedIn: true }
				}
				if (state.hasEmailField) break
				if (state.browserLink) {
					await browser.navigate(state.browserLink)
				}
			}

			const beforeSubmit = await inspectPageState(browser, workspace)
			if (!beforeSubmit.hasEmailField) {
				throw new Error(`Slack email sign-in field did not appear (current page: ${beforeSubmit.href}).`)
			}

			// 2. Dismiss cookie banner if present, fill email, and click "Sign In With Email".
			await browser.evaluate(`(() => {
				const accept = document.querySelector('#onetrust-accept-btn-handler')
				if (accept && accept.getBoundingClientRect().width > 0) accept.click()
				const input = document.querySelector('#signup_email, input[data-qa="email_field"]')
				if (!input) throw new Error('Email field disappeared')
				input.focus()
				input.value = ''
			})()`)
			await browser.typeText(email)
			await browser.evaluate(`(() => {
				const input = document.querySelector('#signup_email, input[data-qa="email_field"]')
				if (!input) throw new Error('Email field missing')
				if (input.value !== ${JSON.stringify(email)}) {
					const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
					setter?.call(input, ${JSON.stringify(email)})
					input.dispatchEvent(new Event('input', { bubbles: true }))
					input.dispatchEvent(new Event('change', { bubbles: true }))
				}
				const submit = document.querySelector('#submit_btn, button[data-qa="submit_button"]')
				if (!submit) throw new Error('Submit button not found')
				submit.click()
			})()`)

			// 3. Wait for the 6-character email confirmation code screen.
			log('Submitted email; waiting for Slack confirmation code prompt...')
			let codePromptDeadline = Date.now() + 25_000
			let codeReady = false
			let lastAlert = ''
			while (Date.now() < codePromptDeadline) {
				await sleep(500)
				const state = await inspectPageState(browser, workspace)
				if (state.captcha) {
					if (!opts.solveCaptcha) {
						throw new Error('Slack showed a CAPTCHA after submitting email. Stopping without bypassing it.')
					}
					await opts.solveCaptcha(browser, async () => !(await inspectPageState(browser, workspace)).captcha)
					codePromptDeadline = Date.now() + 25_000
					continue
				}
				if (state.hasCodeField) {
					codeReady = true
					break
				}
				if (state.alertText) lastAlert = state.alertText
			}
			if (!codeReady) {
				throw new Error(
					`Slack did not show the confirmation code screen in time.${lastAlert ? ` Last alert: ${lastAlert}` : ''}`,
				)
			}

			// 4. Ask the user for the 6-character code and type it into the confirmation input(s).
			const rawCode = (await opts.askCode()).trim()
			const code = rawCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
			if (code.length < 6) throw new Error('Expected a 6-character confirmation code.')

			await browser.evaluate(`(() => {
				const isVisible = (el) => {
					const r = el.getBoundingClientRect()
					const s = getComputedStyle(el)
					return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
				}
				const input = [...document.querySelectorAll(
					'[data-qa="confirmation_code_input"] input, input[aria-label*="digit" i], input[aria-label*="code" i], input[name*="code" i], input[maxlength="1"]'
				)].find(isVisible)
				if (!input) throw new Error('Confirmation code input disappeared')
				input.focus()
			})()`)
			await browser.typeText(code, 45)

			// 5. Wait for Slack to complete login and boot the web client.
			log('Code entered; waiting for Slack to sign in...')
			let loginDeadline = Date.now() + 40_000
			let clickedBrowserLink = false
			let forcedRedirect = false
			let codeAlert = ''
			while (Date.now() < loginDeadline) {
				await sleep(700)
				const state = await inspectPageState(browser, workspace)
				if (state.captcha) {
					if (!opts.solveCaptcha) {
						throw new Error('Slack showed a CAPTCHA after entering the code. Stopping without bypassing it.')
					}
					await opts.solveCaptcha(browser, async () => !(await inspectPageState(browser, workspace)).captcha)
					loginDeadline = Date.now() + 40_000
					continue
				}
				const session = await readSession(browser, workspace)
				if (session) {
					// Let Slack settle cookies (including any DBSC dbd cookie) before closing.
					await sleep(2000)
					return { session: (await readSession(browser, workspace)) ?? session, alreadySignedIn: false }
				}
				if (state.alertText && state.hasCodeField) codeAlert = state.alertText
				if (state.browserLink && !clickedBrowserLink) {
					clickedBrowserLink = true
					log('Following browser client link...')
					await browser.navigate(state.browserLink)
					continue
				}
				// If the d cookie already arrived on a workspace launch page, navigate straight to ssb/redirect to boot.
				const cookies = await browser.getSlackCookies()
				if (cookies.cookie && !forcedRedirect && !state.hasCodeField) {
					forcedRedirect = true
					await browser.navigate(`https://${workspace}.slack.com/ssb/redirect`)
				}
			}

			throw new Error(
				`Timed out waiting for Slack session cookies and token after entering the code.${codeAlert ? ` Last alert: ${codeAlert}` : ''}`,
			)
		} finally {
			await browser.close()
		}
	})
}
