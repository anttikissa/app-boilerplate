// Use the same dismissal and error handling for every modal action.
import { dialog } from './Dialog'
export function promptBox(title: string, children: HTMLElement[], action?: string, run?: () => unknown) {
	const error = (<p role="alert" hidden />) as HTMLElement
	const cancel = (
		<button type="button" onClick={() => box.close()}>
			{action ? 'Cancel' : 'Close'}
		</button>
	) as HTMLButtonElement
	const submit = (
		<button class="primary" type="submit">
			{action}
		</button>
	) as HTMLButtonElement
	const form = (
		<form
			novalidate
			class="stack"
			onSubmit={async (e) => {
				e.preventDefault()
				if (submit.disabled) return
				submit.disabled = true
				try {
					await run?.()
					box.close()
				} catch (err) {
					error.hidden = false
					error.textContent = (err as Error).message
				} finally {
					submit.disabled = false
				}
			}}
		>
			{children}
			{error}
			<div class="row">
				{cancel}
				{action && submit}
			</div>
		</form>
	) as HTMLFormElement
	const box = dialog(title, [form], form.querySelector('input') ?? cancel)
	box.closedBy = 'any'
	return box
}
export function confirmAction(title: string, text: string, action?: string, run?: () => unknown) {
	return promptBox(title, [(<p>{text}</p>) as HTMLElement], action, run)
}
export function update() {
	confirmAction('An update is ready', 'Reload to use the new version. Your note will stay here.', 'Reload', () =>
		location.reload(),
	)
}
