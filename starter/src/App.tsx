// Visiting the app only checks for a session. Account creation requires a button press.
import { createSignal, Show } from 'solid-js'
import './shell.css'
import './global.css'
import './App.css'
import { api } from './api'
import type { Session } from '../shared/session'
import { login } from './lib/device'
import ConfirmDialog, { attempt } from './components/ConfirmDialog'
import Devices from './components/Devices'
import SignIn from './components/SignIn'
import { topJump, onHeaderTopTap, trackKeyboard } from './lib/dom'
import Controls from './routes/Controls'
import Note from './routes/Note'
const session = await api('GET', '/api/me').catch(() => undefined)
const user = session?.user?.id
if (user) addEventListener('loggedout', () => location.reload(), { once: true })
if (!import.meta.env.DEV) navigator.serviceWorker?.register('/sw.js')
document.addEventListener('touchstart', () => {}, { passive: true })
export default function App() {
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
				<a href="/#home">
					<strong>Shared note</strong>
				</a>
				{import.meta.env.DEV && <strong>DEV</strong>}
				<a href="/#controls">Controls</a>
				<button onClick={() => theme(!dark())}>{dark() ? 'Light' : 'Dark'}</button>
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
