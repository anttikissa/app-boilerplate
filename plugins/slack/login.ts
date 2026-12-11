// Interactive CLI to sign in to Slack with headless Chromium (email magic code) or silently refresh the saved profile.
import { createInterface } from 'node:readline/promises'
import { loginWithEmailCode, refreshSessionInBrowser } from './browser'
import { serveCaptcha } from './captcha'
import { startProxyRelay } from './proxy'
import { normalizeWorkspace, saveSlackSessionToEnv, verifySlackSession } from './session'

function flag(name: string): string | undefined {
	const i = Bun.argv.indexOf(`--${name}`)
	return i > 0 ? Bun.argv[i + 1] : undefined
}

const has = (name: string) => Bun.argv.includes(`--${name}`)

async function promptLine(question: string): Promise<string> {
	const rl = createInterface({ input: process.stdin, output: process.stdout })
	try {
		return (await rl.question(question)).trim()
	} finally {
		rl.close()
	}
}

if (has('help') || has('h')) {
	console.log(`Usage:
  bun --no-env-file plugins/slack/login.ts --workspace <slug> --email <email> [--prod] [--data <dir>] [--profile <dir>] [--restart <unit>] [--captcha-port <port>] [--proxy <host:port> --proxy-file <file> [--proxy-user-suffix <text>]]
  bun --no-env-file plugins/slack/login.ts --refresh [--workspace <slug>] [--prod] [--data <dir>] [--profile <dir>] [--restart <unit>]

Signs in to Slack via headless Chromium using a persistent browser profile, verifies the session,
and writes SLACK_TOKEN, SLACK_COOKIE, SLACK_DBD, and SLACK_WORKSPACE to .env.dev (or .env.prod with --prod).
With --captcha-port, a CAPTCHA opens a page on 127.0.0.1:<port> where a person can solve it.
With --proxy, the sign-in browser goes through that proxy. The file holds the user on line 1 and the password on line 2;
--proxy-user-suffix is appended to the user (for example a provider's country or session option).`)
	process.exit(0)
}

const prod = has('prod')
const dataDir = flag('data') ?? 'data'
const profileDir = flag('profile') ?? `${dataDir}/slack/browser-profile`
const envFile = prod ? '.env.prod' : '.env.dev'
const envPath = new URL(`../../${envFile}`, import.meta.url).pathname
const restartUnit = flag('restart')
const captchaPort = flag('captcha-port')

async function finish(session: Awaited<ReturnType<typeof loginWithEmailCode>>['session'], note: string) {
	const check = await verifySlackSession(session)
	if (!check.ok) {
		throw new Error(`auth.test rejected the captured session: ${check.reason}`)
	}
	saveSlackSessionToEnv(envPath, session)
	console.log(
		`${note}: signed in as @${check.user} in ${check.team} (${session.workspace ?? 'unknown'}); ` +
			`dbd cookie ${session.dbd ? 'present' : 'not set'}. Saved to ${envFile}.`,
	)
	if (restartUnit) {
		const proc = Bun.spawnSync(['systemctl', '--user', 'restart', restartUnit], {
			stdout: 'inherit',
			stderr: 'inherit',
		})
		if (proc.exitCode !== 0) {
			throw new Error(`systemctl --user restart ${restartUnit} failed (exit ${proc.exitCode})`)
		}
		console.log(`Restarted ${restartUnit}.`)
	}
}

try {
	if (has('refresh')) {
		const rawWorkspace = flag('workspace')
		const workspace = rawWorkspace ? normalizeWorkspace(rawWorkspace) : undefined
		const result = await refreshSessionInBrowser(profileDir, workspace)
		if (result.status === 'captcha') {
			console.error(`Blocked: ${result.message}`)
			process.exit(1)
		}
		if (result.status === 'signed_out') {
			console.error('Saved browser profile is signed out. Re-run without --refresh to sign in with an email code.')
			process.exit(1)
		}
		await finish(result.session, 'Refreshed')
	} else {
		const rawWorkspace = flag('workspace') ?? (await promptLine('Slack workspace (e.g. myteam): '))
		const workspace = normalizeWorkspace(rawWorkspace)
		const email = flag('email') ?? (await promptLine('Email address: '))
		const proxy = flag('proxy')
		let relay: Awaited<ReturnType<typeof startProxyRelay>> | undefined
		if (proxy) {
			const [user, password] = (await Bun.file(flag('proxy-file') ?? '').text()).trimEnd().split(/\r?\n/)
			if (!user || !password) throw new Error('--proxy-file must hold the user on line 1 and the password on line 2.')
			relay = await startProxyRelay(proxy, user + (flag('proxy-user-suffix') ?? ''), password)
			console.log(`Using proxy ${proxy}.`)
		}
		const { session, alreadySignedIn } = await loginWithEmailCode({
			profileDir,
			workspace,
			email,
			log: (msg) => console.log(msg),
			askCode: () => promptLine('Enter the 6-character code from your email: '),
			proxyServer: relay?.url,
			...(captchaPort && {
				solveCaptcha: (browser, isSolved) =>
					serveCaptcha(browser, Number(captchaPort), isSolved, (msg) => console.log(msg)),
			}),
		})
		relay?.stop()
		await finish(session, alreadySignedIn ? 'Reused active profile' : 'Logged in')
	}
} catch (err) {
	console.error(err instanceof Error ? err.message : String(err))
	process.exit(1)
}
