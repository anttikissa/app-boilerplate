// Reveal the password without replacing the input or moving its caret.
import './Password.css'
import { createSignal, Show } from 'solid-js'
export default function Password() {
	const [shown, setShown] = createSignal(false)
	return (
		<span class="Password">
			<input type={shown() ? 'text' : 'password'} autocomplete="off" />
			<button
				type="button"
				aria-label={shown() ? 'Hide password' : 'Show password'}
				onClick={() => setShown((v) => !v)}
			>
				<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">
					<path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
					<circle cx="12" cy="12" r="3" />
					<Show when={shown()}>
						<path d="M4 4L20 20" />
					</Show>
				</svg>
			</button>
		</span>
	)
}
