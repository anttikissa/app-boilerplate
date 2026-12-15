// Share the login and signup fields between private workspaces and guest dialogs.
import { createSignal, Show } from 'solid-js'
import { passwordProblem, usernameProblem } from '../../shared/rules'
import { api } from '../api'
import { copy } from '../copy'
import Dialog from '../components/Dialog'
import { field, form } from '../components/Form'
import { state } from '../state'
import './Auth.css'
// A label that tells this browser apart in Settings, such as "Home screen web app on iPhone".
function deviceLabel() {
	const ua = navigator.userAgent
	const os = /iPhone/.test(ua)
		? 'iPhone'
		: /iPad|Macintosh/.test(ua) && navigator.maxTouchPoints > 1
			? 'iPad'
			: /Android/.test(ua)
				? 'Android'
				: /Mac OS X/.test(ua)
					? 'macOS'
					: /Windows/.test(ua)
						? 'Windows'
						: 'Linux'
	if (matchMedia('(display-mode: standalone)').matches) return `Home screen web app on ${os}`
	const browser = /Edg\//.test(ua)
		? 'Edge'
		: /Firefox\//.test(ua)
			? 'Firefox'
			: /Chrome\//.test(ua)
				? 'Chrome'
				: 'Safari'
	return `${browser} on ${os}`
}

function buildAuthForm(initialSignup: boolean, onToggle: (signup: boolean) => void, cancel?: HTMLButtonElement) {
	let signup = initialSignup
	const username = field(
		copy.username,
		{ name: 'username', autocomplete: 'username', autocapitalize: 'none' },
		(v) => (signup ? usernameProblem(v) : v ? '' : 'Enter your username.'),
		async (v) =>
			signup && !(await api<{ available: boolean }>('GET', `/api/usernames/${encodeURIComponent(v)}`)).available
				? copy.usernameTaken
				: '',
	)
	const password = field(
		copy.password,
		{ name: 'password', type: 'password', autocomplete: signup ? 'new-password' : 'current-password' },
		(v) => (signup ? passwordProblem(v) : v ? '' : 'Enter your password.'),
	)
	const submit = (
		<button type="submit" class="primary">
			{signup ? copy.signUp : copy.logIn}
		</button>
	) as HTMLButtonElement
	const toggle = (
		<button type="button" class="link" hidden={!state.signup}>
			{signup ? copy.haveAccount : copy.needAccount}
		</button>
	) as HTMLButtonElement
	toggle.addEventListener('click', () => {
		signup = !signup
		submit.textContent = signup ? copy.signUp : copy.logIn
		toggle.textContent = signup ? copy.haveAccount : copy.needAccount
		password.input.autocomplete = signup ? 'new-password' : 'current-password'
		username.show('')
		password.show('')
		onToggle(signup)
	})
	const f = form(
		[username, password],
		submit,
		async () => {
			await api('POST', signup ? '/api/users' : '/api/sessions', {
				username: username.value(),
				password: password.value(),
				label: deviceLabel(),
				cookie: true,
			})
			location.reload()
		},
		...(cancel ? [cancel] : []),
	)
	return { form: f, toggle, username }
}

type AuthAsk = { signup: boolean; reason: string }
const [authAsk, setAuthAsk] = createSignal<AuthAsk>()

// Ask a guest to log in or sign up before an action that needs an account.
export function openAuthModal(signup: boolean, reason: string) {
	setAuthAsk({ signup, reason })
}

// The guest login dialog while one is open; the app shell renders this once.
export function AuthDialog() {
	return (
		<Show when={authAsk()} keyed>
			{(ask) => <AuthModal ask={ask} />}
		</Show>
	)
}

function AuthModal(props: { ask: AuthAsk }) {
	const { reason, signup: initial } = props.ask
	const [signup, setSignup] = createSignal(initial)
	const close = () => setAuthAsk()
	const controls = buildAuthForm(
		initial,
		setSignup,
		(
			<button type="button" onClick={close}>
				{copy.cancel}
			</button>
		) as HTMLButtonElement,
	)
	return (
		<Dialog onClose={close} class="auth-dialog">
			<h2>{signup() ? copy.signUp : copy.logIn}</h2>
			<p class="dialog-reason">{reason}</p>
			{controls.form}
			<div class="auth-toggle-row">{controls.toggle}</div>
		</Dialog>
	)
}
export default function Auth() {
	const [signup, setSignup] = createSignal(false)
	const controls = buildAuthForm(false, setSignup)
	return (
		<main class="Auth">
			<div class="card">
				<div class="identity">
					<img class="brand-icon" src="/icon-32.png" alt="" width={24} height={24} />
					<span class="brand">{copy.appName}</span>
					{import.meta.env.DEV && <span class="dev-pill">{copy.dev}</span>}
				</div>
				<h1>{signup() ? copy.signUp : copy.logIn}</h1>
				<p class="meta">{copy.privateWorkspaceHelp}</p>
				{controls.form}
				{controls.toggle}
				<div class="links">
					<a href="/privacy">{copy.privacy}</a> · <a href="/llms.txt">{copy.useApi}</a>
				</div>
			</div>
		</main>
	)
}
