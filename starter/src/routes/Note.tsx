// Show the shared text and let the writer resolve conflicting edits explicitly.
import { createSignal, onCleanup, onSettled, Show } from 'solid-js'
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
	const [reference, setReference] = createSignal<string>()
	function merge(mine: string) {
		setReference(mine)
		note.choose()
	}
	onSettled(() => void note.connect())
	onCleanup(note.stop)
	return (
		<section class="Note">
			<h1>Shared note</h1>
			<p>Everyone who signs in can read and edit this note.</p>
			{field}
			<Show when={reference()}>
				{(mine) => (
					<section class="reference">
						<h2>Your changes</h2>
						<p>Copy anything you need into the note above.</p>
						<pre>{mine()}</pre>
						<button onClick={() => setReference()}>Done</button>
					</section>
				)}
			</Show>
			<p role="status">
				{note.status()} {note.online() ? '' : 'Waiting for a connection…'}
			</p>
			<Show when={note.failed()}>
				<button onClick={() => void note.connect()}>Try again</button>
			</Show>
			<Show when={note.conflict()}>
				{(c) => (
					<aside>
						<p>Text was edited remotely while you were editing. Which version to keep?</p>
						<div class="versions">
							<section>
								<h2>My changes</h2>
								<pre>{c().mine}</pre>
							</section>
							<section>
								<h2>Remote changes</h2>
								<pre>{c().saved.text}</pre>
							</section>
						</div>
						<div class="choices">
							<button onClick={() => note.choose(c().mine)}>Keep mine</button>
							<button onClick={() => note.choose()}>Keep theirs</button>
							<button onClick={() => merge(c().mine)}>Merge</button>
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
