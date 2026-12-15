// Show the shared text and let the writer resolve conflicting edits explicitly.
import { onCleanup, onSettled, Show } from 'solid-js'
import { maxLength } from '../../shared/note'
import { editor } from '../lib/note'
import { typeToFocus } from '../lib/dom'
import { update } from '../components/ConfirmDialog'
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
	typeToFocus(() => field)
	onSettled(() => void note.connect())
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
				{(c) => (
					<aside>
						<strong>Someone else saved the note while you were editing. Pick the version to keep.</strong>
						<div class="versions">
							<section>
								<h2>Your version</h2>
								<pre>{c().mine}</pre>
								<button class="primary" onClick={() => note.choose(true)}>
									Keep mine
								</button>
								<small>Everyone sees your version. Their changes are lost.</small>
							</section>
							<section>
								<h2>Saved at {new Date(c().saved.edited).toLocaleTimeString()}</h2>
								<pre>{c().saved.text}</pre>
								<button onClick={() => note.choose(false)}>Keep saved</button>
								<small>Your changes are lost.</small>
							</section>
						</div>
					</aside>
				)}
			</Show>
			<Show when={note.updated()}>
				<button onClick={update}>Update available</button>
			</Show>
		</section>
	)
}
