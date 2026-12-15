// Show the shared text and let the writer resolve conflicting edits explicitly.
import { onCleanup, onSettled, Show } from 'solid-js'
import { maxLength } from '../../shared/note'
import { editor } from '../lib/note'
import { typeToFocus } from '../lib/dom'
import { update } from '../components/Prompt'
import './Note.css'
export default function Note(props: { user: string }) {
	const field = (
		<textarea
			aria-label="Shared note"
			rows="6"
			maxlength={maxLength}
			disabled
			placeholder="Write a note for everyone…"
		/>
	) as HTMLTextAreaElement
	const note = editor(props.user, field)
	onSettled(() => {
		void note.connect()
		typeToFocus(() => field)
	})
	onCleanup(note.stop)
	return (
		<section class="Note">
			<h1>Shared note</h1>
			<p>Everyone who signs in can read and edit this note.</p>
			{field}
			<p role="status">
				{note.status()} {note.online() ? '' : 'Waiting for a connection…'}
			</p>
			<Show when={note.failed()}>
				<button onClick={() => void note.connect()}>Try again</button>
			</Show>
			<Show when={note.conflict()}>
				<aside>
					<strong>Latest saved note</strong>
					<pre>{note.conflict()?.text}</pre>
					<div class="row">
						<button onClick={() => note.choose(false)}>Use the saved note</button>
						<button onClick={() => note.choose(true)}>Replace it with my text</button>
					</div>
				</aside>
			</Show>
			<Show when={note.updated()}>
				<button onClick={update}>Update available</button>
			</Show>
		</section>
	)
}
