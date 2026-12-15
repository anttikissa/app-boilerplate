// Ask a short question from any handler. The app shell shows the one open question.
import { createSignal, Show } from 'solid-js'
import Dialog from './Dialog'
type Question = { title: string; text: string; action?: string; answer: (yes: boolean) => void }
const [question, setQuestion] = createSignal<Question>()

// Resolves true only when the reader picks the action. Without an action, the dialog only informs.
export function confirmDialog(title: string, text: string, action?: string) {
	question()?.answer(false)
	return new Promise<boolean>((resolve) =>
		setQuestion({
			title,
			text,
			action,
			answer: (yes) => {
				setQuestion()
				resolve(yes)
			},
		}),
	)
}

// Report any failure of a user action in the same dialog.
export async function attempt(action: () => Promise<unknown>) {
	try {
		await action()
	} catch (e) {
		void confirmDialog('Could not continue', (e as Error).message)
	}
}

export async function update() {
	if (await confirmDialog('An update is ready', 'Reload to use the new version. Your note will stay here.', 'Reload'))
		location.reload()
}

export default function ConfirmDialog() {
	return (
		<Show when={question()}>
			{(q) => (
				<Dialog onClose={() => q().answer(false)}>
					<form
						class="stack"
						onSubmit={(e) => {
							e.preventDefault()
							q().answer(true)
						}}
					>
						<h2>{q().title}</h2>
						<p>{q().text}</p>
						<div class="row">
							<button type="button" onClick={() => q().answer(false)}>
								{q().action ? 'Cancel' : 'Close'}
							</button>
							<Show when={q().action}>
								<button class="primary">{q().action}</button>
							</Show>
						</div>
					</form>
				</Dialog>
			)}
		</Show>
	)
}
