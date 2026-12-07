// Form fields with the app's validation timing: no error while a value is unfinished, a check on leaving the
// field, then on every keystroke once an error shows; server-only checks after a 300 ms pause.
import { ApiError } from './api'
import { h } from './dom'

let ids = 0

export type Field = {
	el: HTMLElement
	input: HTMLInputElement
	value(): string
	check(): boolean
	show(problem: string): void
}

export function field(
	label: string,
	attrs: Record<string, unknown>,
	rule: (v: string) => string = () => '',
	server?: (v: string) => Promise<string>,
): Field {
	const id = `f${++ids}`
	const input = h('input', { id, 'aria-describedby': `${id}-error`, ...attrs })
	const error = h('div', { id: `${id}-error`, class: 'field-error' })
	let shown = false
	let latest = 0
	const show = (problem: string) => {
		shown = !!problem
		error.textContent = problem
		input.setAttribute('aria-invalid', String(shown))
	}
	const check = () => {
		const problem = rule(input.value)
		show(problem)
		return !problem
	}
	input.addEventListener('blur', () => input.value && check())
	input.addEventListener('input', () => {
		if (shown) check()
		if (!server || rule(input.value)) return
		const mine = ++latest
		const value = input.value
		setTimeout(async () => {
			if (mine !== latest) return
			const problem = await server(value).catch(() => '')
			if (mine === latest && problem) show(problem)
		}, 300)
	})
	return {
		el: h('div', { class: 'field' }, h('label', { for: id }, label), input, error),
		input,
		value: () => input.value,
		check,
		show,
	}
}

// A form that checks every field on submit, focuses the first error and shows the server's answer under its
// field, or under the form.
export function form(fields: Field[], submit: HTMLButtonElement, action: () => Promise<void>, ...extra: Node[]) {
	const error = h('div', { class: 'form-error', role: 'alert' })
	const actions = h('div', { class: 'form-actions' }, extra, submit)
	const el = h(
		'form',
		{ class: 'form', novalidate: true },
		fields.map((f) => f.el),
		error,
		actions,
	)
	el.addEventListener('submit', async (e) => {
		e.preventDefault()
		error.textContent = ''
		const bad = fields.filter((f) => !f.check())
		if (bad.length) return bad[0].input.focus()
		submit.disabled = true
		try {
			await action()
		} catch (err) {
			const e = err as ApiError
			const f = e.field ? fields.find((f) => f.input.name === e.field) : undefined
			if (f) {
				f.show(e.message)
				f.input.focus()
			} else error.textContent = e.message
		} finally {
			submit.disabled = false
		}
	})
	return el
}
