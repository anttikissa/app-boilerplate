// Visiting the app only checks for a session. Account creation requires a button press.
import { createEffect, createSignal, Show } from 'solid-js'
import './shell.css'
import './global.css'
import './App.css'
import { api } from './api'
import type { Session } from '../shared/session'
import { login } from './lib/device'
import ConfirmDialog, { attempt } from './components/ConfirmDialog'
import Devices from './components/Devices'
import SignIn from './components/SignIn'
import { markAppBooted, reportClientError } from './lib/boot'
import { topJump, onHeaderTopTap, trackKeyboard } from './lib/dom'
import Controls from './routes/Controls'
import Note from './routes/Note'
const session = await Promise.race([
	api('GET', '/api/me'),
	new Promise<undefined>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
]).catch((err) => {
	reportClientError('me_failed', err instanceof Error ? err.message : String(err))
	return undefined
})
const user = session?.user?.id
if (user) addEventListener('loggedout', () => location.reload(), { once: true })
if (!import.meta.env.DEV) navigator.serviceWorker?.register('/sw.js')
document.addEventListener('touchstart', () => {}, { passive: true })
// Testing aid: Chrome's offline mode keeps open event streams alive, so this toggle blocks requests and closes streams.
const [offline, setOffline] = createSignal(false)
const streams = new Set<EventSource>()
let blocked = false
{
	const { fetch, EventSource } = window
	window.fetch = ((...a: Parameters<typeof fetch>) =>
		blocked ? Promise.reject(new TypeError('Offline (toggle)')) : fetch(...a)) as typeof fetch
	window.EventSource = class extends EventSource {
		constructor(...a: ConstructorParameters<typeof EventSource>) {
			super(...a)
			streams.add(this)
			if (blocked) queueMicrotask(() => (this.close(), this.dispatchEvent(new Event('error'))))
		}
	}
}
function toggleOffline() {
	blocked = !blocked
	setOffline(blocked)
	if (blocked) for (const s of streams) (s.close(), s.dispatchEvent(new Event('error')), streams.delete(s))
}
export default function App() {
	createEffect(() => {}, markAppBooted)
	const initial =
		(localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) ===
		'dark'
	document.documentElement.classList.toggle('dark', initial)
	const [dark, setDark] = createSignal(initial)
	function theme(value: boolean) {
		document.documentElement.classList.toggle('dark', value)
		localStorage.setItem('theme', value ? 'dark' : 'light')
		setDark(value)
	}
	const [gallery, setGallery] = createSignal(location.hash === '#controls' || location.pathname === '/components')
	addEventListener('hashchange', () => setGallery(location.hash === '#controls'))
	const [signingIn, setSigningIn] = createSignal(false)
	const [sessions, setSessions] = createSignal<Session[]>()
	const loadSessions = () =>
		attempt(async () => setSessions((await api<{ sessions: Session[] }>('GET', '/api/sessions')).sessions))
	async function run(button: HTMLButtonElement, action: () => Promise<unknown>) {
		button.disabled = true
		await action()
		button.disabled = false
	}
	const header = (
		<header>
			<nav class="row">
				<a href="/#home">Shared note</a>
				<a href="/#controls">Controls</a>
				{import.meta.env.DEV && <strong>DEV</strong>}
				<label class="row">
					<input type="checkbox" role="switch" checked={offline()} onChange={toggleOffline} />
					Simulate offline
				</label>
				<label class="row">
					<input type="checkbox" role="switch" checked={dark()} onChange={(e) => theme(e.currentTarget.checked)} />
					Dark
				</label>
			</nav>
		</header>
	) as HTMLElement
	const main = (
		<main>
			<div class="pane">
				<Show when={gallery()}>
					<Controls />
				</Show>
				<div class="stack" hidden={gallery()}>
					{!session ? (
						<button onClick={() => location.reload()}>Could not connect. Try again</button>
					) : user ? (
						<>
							<button onClick={loadSessions}>My devices</button>
							<Note user={user} />
						</>
					) : (
						<>
							<h1>Shared note</h1>
							<p>Write a note together. Everyone sees your changes as you type.</p>
							<div class="row">
								<button class="primary" onClick={(e) => run(e.currentTarget, () => attempt(login))}>
									Get started
								</button>
								<button onClick={() => setSigningIn(true)}>Use my existing account</button>
							</div>
							<small>Choose Get started to create an account. No email or password needed.</small>
						</>
					)}
				</div>
			</div>
		</main>
	) as HTMLElement
	const top = topJump(main)
	onHeaderTopTap(header, top)
	trackKeyboard({ onTopTap: top.go, isTopJumping: top.active })
	return (
		<div class="App app">
			{header}
			{main}
			<Show when={signingIn()}>
				<SignIn onClose={() => setSigningIn(false)} />
			</Show>
			<Show when={sessions()}>
				{(list) => <Devices sessions={list()} onClose={() => setSessions()} onChange={loadSessions} />}
			</Show>
			<ConfirmDialog />
		</div>
	)
}
