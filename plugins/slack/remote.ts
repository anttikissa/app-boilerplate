// Signs in to Slack by hand in a real, visible Chromium on the server, for when headless sign-in meets a
// CAPTCHA that blocks it. The person sees and drives the window from a phone through noVNC, types through a
// small keyboard page, then taps Done; the tool saves the session to .env and makes the profile the refresh one.
// Needs these server tools: Xvfb, x11vnc, xdotool, and noVNC files (/usr/share/novnc).
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { secretId } from '../../shared/tid'
import { findChrome, pickSlackCookies } from './browser'
import { startProxyRelay } from './proxy'
import { normalizeWorkspace, saveSlackSessionToEnv, verifySlackSession } from './session'

const flag = (name: string) => {
	const i = Bun.argv.indexOf(`--${name}`)
	return i > 0 ? Bun.argv[i + 1] : undefined
}
const has = (name: string) => Bun.argv.includes(`--${name}`)

if (has('help') || has('h') || !flag('workspace')) {
	console.log(`Usage:
  bun --no-env-file plugins/slack/remote.ts --workspace <slug> [--prod] [--port 8401] [--public-url <url>]
    [--proxy <host:port> --proxy-file <file> [--proxy-user-suffix <text>]] [--restart <unit>] [--data <dir>]

Opens a visible Chromium on a virtual screen, with a screen page and a keyboard page on 127.0.0.1:<port>
behind a secret path. Make that port public (for example through a reverse proxy) and open the links on
a phone. Sign in to Slack there; Sign in with Google avoids the CAPTCHA on Slack's email form. Then tap
Done on the keyboard page: the tool verifies and saves the session, signs the browser out of Google, and
makes the profile the one the server uses to renew the session.
The browser takes its time zone and language from TZ and LANG, so set them to match the proxy's country.`)
	process.exit(0)
}

const workspace = normalizeWorkspace(flag('workspace')!)
const port = Number(flag('port') ?? 8401)
const dataDir = flag('data') ?? 'data'
const profileDir = `${dataDir}/slack/browser-profile`
const newProfile = `${profileDir}-new`
const envFile = has('prod') ? '.env.prod' : '.env.dev'
const envPath = new URL(`../../${envFile}`, import.meta.url).pathname
const [width, height] = [480, 960]
const display = `:${70 + Math.floor(Math.random() * 20)}`
const key = secretId()
const work = `/tmp/slack-remote-${key}`
const vncSocket = `${work}/vnc.sock`
const children: ReturnType<typeof Bun.spawn>[] = []
const spawn = (cmd: string[], env?: Record<string, string>) => {
	const proc = Bun.spawn(cmd, { stdout: 'ignore', stderr: 'ignore', env: { ...process.env, ...env } })
	children.push(proc)
	return proc
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

mkdirSync(work, { recursive: true, mode: 0o700 })
let relay: Awaited<ReturnType<typeof startProxyRelay>> | undefined
const proxy = flag('proxy')
if (proxy) {
	const [user, password] = (await Bun.file(flag('proxy-file') ?? '').text()).trimEnd().split(/\r?\n/)
	if (!user || !password) throw new Error('--proxy-file must hold the user on line 1 and the password on line 2.')
	relay = await startProxyRelay(proxy, user + (flag('proxy-user-suffix') ?? ''), password)
}

spawn(['Xvfb', display, '-screen', '0', `${width}x${height}x24`, '-nolisten', 'tcp'])
for (let i = 0; !existsSync(`/tmp/.X11-unix/X${display.slice(1)}`); i++) {
	if (i > 50) throw new Error('Xvfb did not start.')
	await sleep(100)
}

// Starts Chromium on the new profile; with a debugging port only for the final read, so sign-in runs undebugged.
let chrome: ReturnType<typeof Bun.spawn>
const startChrome = (debug: boolean) => {
	rmSync(`${newProfile}/DevToolsActivePort`, { force: true })
	chrome = spawn(
		[
			findChrome(),
			...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
			`--user-data-dir=${newProfile}`,
			...(debug ? ['--remote-debugging-port=0'] : []),
			...(relay ? [`--proxy-server=${relay.url}`] : []),
			'--no-first-run',
			'--no-default-browser-check',
			'--window-position=0,0',
			`--window-size=${width},${height}`,
			`--app=https://${workspace}.slack.com/`,
		],
		{ DISPLAY: display },
	)
}
mkdirSync(newProfile, { recursive: true, mode: 0o700 })
startChrome(false)
spawn([
	'x11vnc',
	'-display',
	display,
	'-unixsock',
	vncSocket,
	'-rfbport',
	'0',
	'-forever',
	'-shared',
	'-nopw',
	'-quiet',
	'-noxdamage',
])

// noVNC blocks pinch zoom in its viewport tag; a person needs zoom to read CAPTCHA tiles on a phone.
const novnc = '/usr/share/novnc'
const vncHtml = readFileSync(`${novnc}/vnc.html`, 'utf8').replace(/,\s*maximum-scale=[\d.]+,\s*user-scalable=no/, '')
const keyboardPage = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<body style="font:18px system-ui;background:#111;color:#eee;padding:16px">
<p>Text goes into the field that has focus in the Slack window.</p>
<input id=t type=password autocomplete=off style="font-size:18px;width:100%;padding:10px;box-sizing:border-box">
<p><label><input type=checkbox onchange="t.type=this.checked?'text':'password'"> Show</label></p>
<p><button onclick=send(0)>Type</button> <button onclick=send(1)>Type + Enter</button>
<button onclick="post('key','BackSpace')">Backspace</button></p>
<p><a href="vnc.html?autoconnect=true&resize=scale&path=${key}/websockify" style="color:#9cf">Open the Slack window</a></p>
<p>When Slack shows your channels: <button onclick="post('done','').then(r=>r.text()).then(x=>s.textContent=x)">Done - save the session</button></p>
<p id=s></p>
<style>button{font-size:18px;padding:10px 16px}</style>
<script>const post=(p,b)=>fetch(p,{method:'POST',body:b})
async function send(e){const r=await post('type',JSON.stringify({text:t.value,enter:!!e}));s.textContent=r.ok?'Sent':'Failed';if(r.ok)t.value=''}</script>`

let finishing: Promise<string> | undefined
const xdotool = (...args: string[]) => Bun.spawn(['xdotool', ...args], { env: { ...process.env, DISPLAY: display } })

const server = Bun.serve<{ vnc?: Awaited<ReturnType<typeof Bun.connect>> }>({
	hostname: '127.0.0.1',
	port,
	idleTimeout: 60,
	async fetch(req, srv) {
		const path = new URL(req.url).pathname
		if (!path.startsWith(`/${key}/`)) return new Response('Not found', { status: 404 })
		const sub = path.slice(key.length + 2)
		if (sub === 'websockify')
			return srv.upgrade(req, { data: {} }) ? undefined : new Response('Upgrade failed', { status: 400 })
		if (sub === '') return new Response(keyboardPage, { headers: { 'content-type': 'text/html' } })
		if (sub === 'vnc.html') return new Response(vncHtml, { headers: { 'content-type': 'text/html' } })
		if (sub === 'type' && req.method === 'POST') {
			const { text, enter } = await req.json()
			await Bun.spawn(['xdotool', 'type', '--delay', '50', '--file', '-'], {
				env: { ...process.env, DISPLAY: display },
				stdin: new Blob([String(text)]),
			}).exited
			if (enter) await xdotool('key', 'Return').exited
			return new Response('ok')
		}
		if (sub === 'key' && req.method === 'POST') {
			await xdotool('key', 'BackSpace').exited
			return new Response('ok')
		}
		if (sub === 'done' && req.method === 'POST') {
			finishing ??= finish().catch((e) => {
				finishing = undefined
				return `Not saved: ${e instanceof Error ? e.message : e}`
			})
			return new Response(await finishing)
		}
		const file = Bun.file(`${novnc}/${sub}`)
		return !sub.includes('..') && (await file.exists())
			? new Response(file)
			: new Response('Not found', { status: 404 })
	},
	websocket: {
		async open(ws) {
			ws.data.vnc = await Bun.connect({
				unix: vncSocket,
				socket: {
					data: (_s, chunk) => void ws.sendBinary(chunk),
					close: () => ws.close(),
				},
			})
		},
		message(ws, msg) {
			ws.data.vnc?.write(typeof msg === 'string' ? Buffer.from(msg) : msg)
		},
		close(ws) {
			ws.data.vnc?.end()
		},
	},
})

// Reopens the window with a debugging port, reads the session, verifies and saves it, then cleans up.
async function finish(): Promise<string> {
	await closeChrome()
	startChrome(true)
	const portFile = `${newProfile}/DevToolsActivePort`
	for (let i = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); i++) {
		if (i > 100) throw new Error('Chromium did not open its debugging port.')
		await sleep(100)
	}
	const [cdpPort, wsPath] = readFileSync(portFile, 'utf8').trim().split('\n')
	const ws = new WebSocket(`ws://127.0.0.1:${cdpPort}${wsPath}`)
	await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)))
	let id = 0
	const waiting = new Map<number, (v: any) => void>()
	ws.onmessage = (e) => {
		const m = JSON.parse(String(e.data))
		waiting.get(m.id)?.(m.result ?? {})
	}
	const cdp = (method: string, params = {}, sessionId?: string) =>
		new Promise<any>((resolve) => {
			waiting.set(++id, resolve)
			ws.send(JSON.stringify({ id, method, params, sessionId }))
		})
	try {
		let session
		for (let i = 0; i < 30 && !session; i++, await sleep(1000)) {
			const { targetInfos } = await cdp('Target.getTargets')
			const page = targetInfos.find((t: any) => t.type === 'page' && t.url.includes('slack.com'))
			if (!page) continue
			const { sessionId } = await cdp('Target.attachToTarget', { targetId: page.targetId, flatten: true })
			const ev = await cdp(
				'Runtime.evaluate',
				{
					returnByValue: true,
					expression: `(() => { try { const c = JSON.parse(localStorage.localConfig_v2 || '{}'); const ts = Object.values(c.teams || {}); const t = ts.find((t) => t.domain === ${JSON.stringify(workspace)}) || ts[0]; return t && { token: t.token, domain: t.domain } } catch { return null } })()`,
				},
				sessionId,
			)
			const team = ev.result?.value
			const { cookie, dbd } = pickSlackCookies((await cdp('Network.getAllCookies')).cookies ?? [])
			if (team?.token && cookie)
				session = { token: team.token, cookie, ...(dbd ? { dbd } : {}), workspace: team.domain }
		}
		if (!session) throw new Error('Slack is not signed in yet in the window.')
		const check = await verifySlackSession(session)
		if (!check.ok) throw new Error(`Slack rejected the session: ${check.reason}`)
		saveSlackSessionToEnv(envPath, session)
		// The server keeps only the Slack sign-in, so it signs the profile out of Google.
		const { cookies } = await cdp('Network.getAllCookies')
		for (const c of cookies.filter((c: any) => /google|youtube|gstatic/.test(c.domain)))
			await cdp('Network.deleteCookies', { name: c.name, domain: c.domain, path: c.path })
		await Promise.race([cdp('Browser.close'), sleep(3000)])
		setTimeout(() => void stop(true), 500)
		return `Saved: signed in as @${check.user} in ${check.team}. You can close this page.`
	} finally {
		ws.close()
	}
}

async function closeChrome() {
	chrome.kill('SIGTERM')
	await Promise.race([chrome.exited, sleep(8000)])
}

async function stop(saved: boolean) {
	server.stop(true)
	await closeChrome()
	for (const proc of children) proc.kill()
	relay?.stop()
	rmSync(work, { recursive: true, force: true })
	if (saved) {
		rmSync(`${newProfile}/DevToolsActivePort`, { force: true })
		if (existsSync(profileDir)) renameSync(profileDir, `${profileDir}-old`)
		renameSync(newProfile, profileDir)
		rmSync(`${profileDir}-old`, { recursive: true, force: true })
		console.log(`Saved the Slack session to ${envFile} and made the profile the refresh profile.`)
		const unit = flag('restart')
		if (unit) {
			const r = Bun.spawnSync(['systemctl', '--user', 'restart', unit])
			console.log(r.exitCode === 0 ? `Restarted ${unit}.` : `systemctl --user restart ${unit} failed.`)
		}
	} else {
		rmSync(newProfile, { recursive: true, force: true })
		console.log('Stopped without saving.')
	}
	process.exit(0)
}

process.on('SIGINT', () => void stop(false))
process.on('SIGTERM', () => void stop(false))

const base = flag('public-url')?.replace(/\/$/, '') ?? `http://127.0.0.1:${port}`
console.log(`Keyboard page: ${base}/${key}/`)
console.log(`Slack window:  ${base}/${key}/vnc.html?autoconnect=true&resize=scale&path=${key}/websockify`)
console.log('Waiting for Done on the keyboard page. Press Ctrl-C to stop without saving.')
