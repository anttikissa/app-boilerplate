// Visiting the app only checks for a session. Account creation requires a button press.
import { createSignal, onSettled, Show } from 'solid-js'
import './shell.css'
import './global.css'
import './App.css'
import { api } from './api'
import { login, join, devices } from './components/Devices'
import { confirmAction } from './components/Prompt'
import { topJump, onHeaderTopTap, trackKeyboard } from './lib/dom'
import Controls from './routes/Controls'
import Note from './routes/Note'
const session = await api('GET', '/api/me').catch(() => undefined)
const user = session?.user?.id
if (user) addEventListener('loggedout', () => location.reload(), { once: true })
if (!import.meta.env.DEV) navigator.serviceWorker?.register('/sw.js')
document.addEventListener('touchstart', () => {}, { passive: true })
export default function App() {
	const [dark, setDark] = createSignal(
		(localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) ===
			'dark',
	)
	function theme(value: boolean) {
		document.documentElement.classList.toggle('dark', value)
		localStorage.setItem('theme', value ? 'dark' : 'light')
		setDark(value)
	}
	document.documentElement.classList.toggle('dark', dark())
	const [gallery, setGallery] = createSignal(location.hash === '#controls' || location.pathname === '/components')
	addEventListener('hashchange', () => setGallery(location.hash === '#controls'))
	let main!: HTMLElement, header!: HTMLElement
	onSettled(() => {
		const top = topJump(main)
		onHeaderTopTap(header, top)
		trackKeyboard({ onTopTap: top.go, isTopJumping: top.active })
	})
	async function run(button: HTMLButtonElement, action: () => Promise<void>) {
		button.disabled = true
		try {
			await action()
		} catch (e) {
			confirmAction('Could not continue', (e as Error).message)
		} finally {
			button.disabled = false
		}
	}
	return (
		<div class="App app">
			<header ref={header}>
				<nav class="row">
					<a href="/#home">
						<strong>Shared note</strong>
					</a>
					{import.meta.env.DEV && <strong>DEV</strong>}
					<a href="/#controls">Controls</a>
					<button onClick={() => theme(!dark())}>{dark() ? 'Light' : 'Dark'}</button>
				</nav>
			</header>
			<main ref={main}>
				<div class="pane">
					<Show when={gallery()}>
						<Controls />
					</Show>
					<div class="stack" hidden={gallery()}>
						{!session ? (
							<button onClick={() => location.reload()}>Could not connect. Try again</button>
						) : user ? (
							<>
								<button onClick={(e) => run(e.currentTarget, devices)}>My devices</button>
								<Note user={user} />
							</>
						) : (
							<>
								<h1>Shared note</h1>
								<p>Write a note together. Everyone sees your changes as you type.</p>
								<div class="row">
									<button class="primary" onClick={(e) => run(e.currentTarget, login)}>
										Get started
									</button>
									<button onClick={join}>Use my existing account</button>
								</div>
								<small>Choose Get started to create an account. No email or password needed.</small>
							</>
						)}
					</div>
				</div>
			</main>
		</div>
	)
}
