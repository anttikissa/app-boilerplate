// Join an existing account with a single-use code from another device.
import { createSignal, Show } from 'solid-js'
import { login } from '../lib/device'
import Dialog from './Dialog'
export default function SignIn(props: { onClose: () => void }) {
	const [error, setError] = createSignal('')
	const [busy, setBusy] = createSignal(false)
	return (
		<Dialog onClose={props.onClose}>
			<form
				class="stack"
				novalidate
				onSubmit={async (e) => {
					e.preventDefault()
					setBusy(true)
					try {
						await login(new FormData(e.currentTarget).get('code') as string)
					} catch (err) {
						setError((err as Error).message)
						setBusy(false)
					}
				}}
			>
				<h2>Sign in with a code</h2>
				<p>On your other device, open My devices and choose Sign in on another device.</p>
				<input name="code" aria-label="Sign-in code" autocomplete="one-time-code" required autofocus />
				<Show when={error()}>
					<p role="alert">{error()}</p>
				</Show>
				<div class="row">
					<button type="button" onClick={props.onClose}>
						Cancel
					</button>
					<button class="primary" disabled={busy()}>
						Sign in
					</button>
				</div>
			</form>
		</Dialog>
	)
}
