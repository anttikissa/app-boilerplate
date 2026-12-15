// Ask a short question from any handler. The app shell shows the one open question.
import { createSignal, Show } from 'solid-js'
import { copy } from '../copy'
import Dialog from './Dialog'
type Question = { title: string; text: string; action: string; danger?: boolean; answer: (yes: boolean) => void }
const [question, setQuestion] = createSignal<Question>()

// Resolves true only when the reader picks the action.
export function confirmDialog(title: string, text: string, action: string, danger = false) {
	question()?.answer(false)
	return new Promise<boolean>((resolve) =>
		setQuestion({
			title,
			text,
			action,
			danger,
			answer: (yes) => {
				setQuestion()
				resolve(yes)
			},
		}),
	)
}

export default function ConfirmDialog() {
	return (
		<Show when={question()} keyed>
			{(q) => (
				<Dialog onClose={() => q.answer(false)} class="dialog-compact">
					<h2>{q.title}</h2>
					<p>{q.text}</p>
					<div class="dialog-actions">
						<button type="button" autofocus={true} onClick={() => q.answer(false)}>
							{copy.cancel}
						</button>
						<button type="button" class={q.danger ? 'danger' : 'primary'} onClick={() => q.answer(true)}>
							{q.action}
						</button>
					</div>
				</Dialog>
			)}
		</Show>
	)
}
