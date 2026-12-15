// Dev-only component gallery at /components: every basic control in its states on one page, so a
// half-styled control (browser defaults showing through) is seen before it ships.
import type { JSX } from '@solidjs/web'
import Dialog from '../components/Dialog'
import ConfirmDialog, { confirmDialog } from '../components/ConfirmDialog'
import { toast } from '../components/Toast'
import { field, form } from '../components/Form'
import { tooltip } from '../components/Tooltip'

import Range from '../components/Range'
import { createSignal, Show } from 'solid-js'
import './Components.css'

function section(title: string, ...rows: JSX.Element[]) {
	return (
		<section class="gallery-section">
			<h2>{title}</h2>
			{rows}
		</section>
	) as HTMLElement
}

function row(label: string, ...items: JSX.Element[]) {
	return (
		<div class="gallery-row">
			<div class="gallery-label">{label}</div>
			<div class="actions">{items}</div>
		</div>
	) as HTMLDivElement
}

function buttons(cls: string) {
	return [
		(
			<button type="button" class={cls}>
				Button
			</button>
		) as HTMLButtonElement,
		(
			<button type="button" class={cls} disabled={true}>
				Disabled
			</button>
		) as HTMLButtonElement,
	]
}

function options(disabled = false) {
	return (
		<select disabled={disabled} aria-label="Clear after">
			{['Never', '30 minutes', '1 hour', '4 hours', 'Today', 'This week'].map((t) => (
				<option>{t}</option>
			))}
		</select>
	) as HTMLSelectElement
}

function FormDialog(props: { onClose: () => void }) {
	const name = field('Name', { name: 'name', placeholder: 'Your name', autofocus: true }, (v) =>
		v ? '' : 'Enter a name.',
	)
	return (
		<Dialog onClose={props.onClose}>
			<h2>Form dialog</h2>
			{form(
				[name],
				(
					<button type="submit" class="primary">
						Save
					</button>
				) as HTMLButtonElement,
				async () => props.onClose(),
				(
					<button type="button" onClick={props.onClose}>
						Cancel
					</button>
				) as HTMLButtonElement,
			)}
		</Dialog>
	)
}

export default function Components() {
	const [leading, setLeading] = createSignal(22)
	const [formOpen, setFormOpen] = createSignal(false)
	const withError = field('With error', { value: 'x' }, () => 'This value is not valid.')
	withError.check()
	const tip = (<button type="button">Hover or focus me</button>) as HTMLButtonElement
	tooltip(tip, () => 'A tooltip')
	return (
		<main class="Components">
			<h1>Components</h1>
			<p class="gallery-note">Every basic control in its states. The page follows the system light or dark theme.</p>
			{section(
				'Buttons',
				row('Default', ...buttons('')),
				row('Primary', ...buttons('primary')),
				row('Danger', ...buttons('danger')),
				row('Quiet', ...buttons('quiet')),
				row('Link', ...buttons('link')),
			)}
			{section(
				'Text fields',
				<div class="Form form">
					{field('Empty', { placeholder: 'Placeholder' }).el}
					{field('Filled', { value: 'Some text' }).el}
					{withError.el}
					{field('Disabled', { value: 'Some text', disabled: true }).el}
					<div class="field">
						<label for="gallery-area">Text area</label>
						<textarea id="gallery-area" rows={3} placeholder="Placeholder" />
					</div>
				</div>,
			)}
			{section(
				'Sliders',
				(<Range label="Leading" min={19} max={27} value={leading()} onChange={setLeading} />) as HTMLElement,
			)}
			{section('Dropdowns', row('Default', options()), row('Disabled', options(true)))}
			{section(
				'Checkboxes',
				<div class="settings-stack">
					<label class="checkbox">
						<input type="checkbox" />
						Off
					</label>
					<label class="checkbox">
						<input type="checkbox" checked={true} />
						On
					</label>
					<label class="checkbox">
						<input type="checkbox" disabled={true} />
						Disabled
					</label>
				</div>,
			)}
			{section('Badges', row('Badge', <span class="badge">This device</span>))}
			{section(
				'Overlays',
				row(
					'Open',
					<button type="button" onClick={() => setFormOpen(true)}>
						Form dialog
					</button>,
					<button
						type="button"
						onClick={() => confirmDialog('Delete this item?', 'You cannot undo this.', 'Delete', true)}
					>
						Confirm dialog
					</button>,
					<button type="button" onClick={() => toast('A short message')}>
						Toast
					</button>,
					tip,
				),
			)}
			<Show when={formOpen()}>
				<FormDialog onClose={() => setFormOpen(false)} />
			</Show>
			<ConfirmDialog />
		</main>
	) as HTMLElement
}
