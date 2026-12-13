// Dev-only component gallery at /components: every basic control in its states on one page, so a
// half-styled control (browser defaults showing through) is seen before it ships.
import { dialog, h, toast } from './dom'
import { field, form } from './form'
import { tooltip } from './tooltip'
import { rangeControl } from './range'

function section(title: string, ...rows: Node[]) {
	return h('section', { class: 'gallery-section' }, h('h2', {}, title), ...rows)
}

function row(label: string, ...items: Node[]) {
	return h(
		'div',
		{ class: 'gallery-row' },
		h('div', { class: 'gallery-label' }, label),
		h('div', { class: 'actions' }, items),
	)
}

function buttons(cls: string) {
	return [
		h('button', { type: 'button', class: cls }, 'Button'),
		h('button', { type: 'button', class: cls, disabled: true }, 'Disabled'),
	]
}

function options(disabled = false) {
	return h(
		'select',
		{ disabled, 'aria-label': 'Clear after' },
		['Never', '30 minutes', '1 hour', '4 hours', 'Today', 'This week'].map((t) => h('option', {}, t)),
	)
}

function openForm() {
	const name = field('Name', { name: 'name', placeholder: 'Your name' }, (v) => (v ? '' : 'Enter a name.'))
	const cancel = h('button', { type: 'button', onclick: () => d.close() }, 'Cancel')
	const f = form([name], h('button', { type: 'submit', class: 'primary' }, 'Save'), async () => d.close(), cancel)
	const d = dialog('Form dialog', [f], name.input)
}

function openConfirm() {
	const d = dialog('Delete this item?', [
		h('p', {}, 'You cannot undo this.'),
		h(
			'div',
			{ class: 'dialog-actions' },
			h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'),
			h('button', { type: 'button', class: 'danger', onclick: () => d.close() }, 'Delete'),
		),
	])
}

export function galleryView() {
	const withError = field('With error', { value: 'x' }, () => 'This value is not valid.')
	withError.check()
	const tip = h('button', { type: 'button' }, 'Hover or focus me')
	tooltip(tip, () => 'A tooltip')
	return h(
		'main',
		{ class: 'gallery' },
		h('h1', {}, 'Components'),
		h(
			'p',
			{ class: 'gallery-note' },
			'Every basic control in its states. The page follows the system light or dark theme.',
		),
		section(
			'Buttons',
			row('Default', ...buttons('')),
			row('Primary', ...buttons('primary')),
			row('Danger', ...buttons('danger')),
			row('Quiet', ...buttons('quiet')),
			row('Link', ...buttons('link')),
		),
		section(
			'Text fields',
			h(
				'div',
				{ class: 'form' },
				field('Empty', { placeholder: 'Placeholder' }).el,
				field('Filled', { value: 'Some text' }).el,
				withError.el,
				field('Disabled', { value: 'Some text', disabled: true }).el,
				h(
					'div',
					{ class: 'field' },
					h('label', { for: 'gallery-area' }, 'Text area'),
					h('textarea', { id: 'gallery-area', rows: 3, placeholder: 'Placeholder' }),
				),
			),
		),
		section('Sliders', rangeControl('Leading', 19, 27, 22, () => {}).el),
		section('Dropdowns', row('Default', options()), row('Disabled', options(true))),
		section(
			'Checkboxes',
			h(
				'div',
				{ class: 'settings-stack' },
				h('label', { class: 'checkbox' }, h('input', { type: 'checkbox' }), 'Off'),
				h('label', { class: 'checkbox' }, h('input', { type: 'checkbox', checked: true }), 'On'),
				h('label', { class: 'checkbox' }, h('input', { type: 'checkbox', disabled: true }), 'Disabled'),
			),
		),
		section('Badges', row('Badge', h('span', { class: 'badge' }, 'This device'))),
		section(
			'Overlays',
			row(
				'Open',
				h('button', { type: 'button', onclick: openForm }, 'Form dialog'),
				h('button', { type: 'button', onclick: openConfirm }, 'Confirm dialog'),
				h('button', { type: 'button', onclick: () => toast('A short message') }, 'Toast'),
				tip,
			),
		),
	)
}
