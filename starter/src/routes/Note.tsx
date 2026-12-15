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
	const [merging, setMerging] = createSignal(false)
	function choose(text?: string) {
		setMerging(false)
		note.choose(text)
	}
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
						<strong>Text was edited remotely while you were editing. Which version to keep?</strong>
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
						<Show
							when={merging()}
							fallback={
								<div class="choices">
									<button onClick={() => choose(c().mine)}>Keep mine</button>
									<button onClick={() => choose()}>Keep theirs</button>
									<button onClick={() => setMerging(true)}>Merge</button>
								</div>
							}
						>
							{(() => {
								const merged = (
									<textarea aria-label="Merged text" rows="6" maxlength={maxLength} value={c().mine} />
								) as HTMLTextAreaElement
								return (
									<>
										<h2>Merged text</h2>
										<p>Starts as my changes. Copy anything you need from the remote changes above.</p>
										{merged}
										<div class="choices">
											<button onClick={() => choose(merged.value)}>Save merged text</button>
											<button onClick={() => setMerging(false)}>Back</button>
										</div>
									</>
								)
							})()}
						</Show>
					</aside>
				)}
			</Show>
			<Show when={note.updated()}>
				<button onClick={update}>Update available</button>
			</Show>
		</section>
	)
}
