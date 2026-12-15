// Exercise real controls in both themes without writing to the shared note.
import { createSignal, Show } from 'solid-js'
import { tooltip } from '../components/Tooltip'
import Dialog from '../components/Dialog'
import Menu from '../components/Menu'
import Password from '../components/Password'
import { confirmDialog, update } from '../components/ConfirmDialog'
import { toast } from '../components/Toast'
import './Controls.css'
export default function Controls() {
	const [saving, setSaving] = createSignal(false),
		[invalid, setInvalid] = createSignal(false),
		[volume, setVolume] = createSignal('40'),
		[renaming, setRenaming] = createSignal(false)
	const remove = () => toast('Item removed.', () => toast('Item restored.'))
	return (
		<article class="Controls stack">
			<h1>Controls</h1>
			<p>Try the controls with a keyboard, mouse or touch.</p>
			<section class="stack">
				<h2>Buttons and feedback</h2>
				<div class="row">
					<button
						class="primary"
						disabled={saving()}
						onClick={() => {
							setSaving(true)
							setTimeout(() => {
								setSaving(false)
								toast('Saved.')
							}, 850)
						}}
					>
						{saving() ? 'Saving…' : 'Save'}
					</button>
					<button onClick={() => confirmDialog('Saved', 'Your changes are saved.')}>Show a message</button>
					<button
						onClick={async () => {
							if (await confirmDialog('Delete this item?', 'This is a sample confirmation.', 'Delete')) remove()
						}}
					>
						Delete an item
					</button>
					<button disabled>Disabled</button>
					<button onClick={remove}>Try Undo</button>
					<button onClick={update}>Update available</button>
					<button ref={(el) => tooltip(el, () => 'A short explanation.')}>Tooltip</button>
				</div>
				<Menu
					label="Right-click or press and hold."
					actions={{
						Duplicate: () => toast('Duplicate selected.'),
						Rename: () => setRenaming(true),
						Delete: remove,
					}}
				/>
				<Show when={renaming()}>
					<Dialog onClose={() => setRenaming(false)}>
						<h2>Rename item</h2>
						<form
							class="stack"
							onSubmit={(e) => {
								e.preventDefault()
								toast('Renamed to ' + (new FormData(e.currentTarget).get('name') || 'nothing') + '.')
								setRenaming(false)
							}}
						>
							<input name="name" aria-label="Name" value="Sample item" autofocus />
							<div class="row">
								<button class="primary">Rename</button>
								<button type="button" onClick={() => setRenaming(false)}>
									Cancel
								</button>
							</div>
						</form>
					</Dialog>
				</Show>
			</section>
			<section class="stack">
				<h2>Fields</h2>
				<label class="stack">
					Name
					<input
						placeholder="Enter a name"
						aria-describedby="validation"
						onBlur={(e) => setInvalid(e.currentTarget.value.length === 1)}
						onInput={(e) => {
							if (invalid()) setInvalid(e.currentTarget.value.length === 1)
						}}
					/>
				</label>
				<Show when={invalid()}>
					<small id="validation" role="alert">
						Enter at least two characters.
					</small>
				</Show>
				<label class="stack">
					Password preview
					<Password />
				</label>
				<label class="stack">
					Notes
					<textarea
						rows="2"
						placeholder="This field grows as you type."
						onInput={(e) => {
							const el = e.currentTarget
							el.style.height = 'auto'
							el.style.height = el.scrollHeight + 2 + 'px'
						}}
					/>
				</label>
				<label class="stack">
					Language
					<select>
						<option>English</option>
						<option>Suomi</option>
						<option>Svenska</option>
					</select>
				</label>
			</section>
			<section class="stack">
				<h2>Choices</h2>
				<div class="row">
					<label class="row">
						<input type="checkbox" checked />
						Include details
					</label>
					<label class="row">
						<input type="checkbox" role="switch" />
						Notifications
					</label>
				</div>
				<div class="row">
					<label class="row">
						<input type="radio" name="size" checked />
						Small
					</label>
					<label class="row">
						<input type="radio" name="size" />
						Large
					</label>
				</div>
				<label class="row">
					Volume
					<input type="range" value={volume()} onInput={(e) => setVolume(e.currentTarget.value)} />
					<output>{volume()}</output>
				</label>
			</section>
		</article>
	)
}
