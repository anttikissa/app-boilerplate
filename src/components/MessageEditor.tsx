// Edit the message text and attachments in place.
import './MessageEditor.css'
import type { Message, Attachment } from '../../shared/chat'

import { messageProblem } from '../../shared/rules'
import { copy } from '../copy'
import { deep, snapshot } from 'solid-js'

import { emojiSuggest } from './EmojiSuggest'

import { composerEmojiButton, bindFilePaste, attachmentTray } from './AttachmentTray'
export function messageEditor(
	current: Pick<Message, 'text' | 'files'>,
	persist: (text: string, files: Attachment[]) => void | Promise<void>,
	close: () => void,
	resending = false,
) {
	const input = (
		<textarea
			class="edit-input"
			rows={resending ? 3 : 1}
			value={current.text}
			placeholder={copy.messagePlaceholder}
			aria-label={copy.edit}
		/>
	) as HTMLTextAreaElement
	const error = (<div class="field-error" role="alert" />) as HTMLDivElement
	const tray = attachmentTray({
		initial: snapshot(deep(current.files)),
		onError: (msg) => (error.textContent = msg),
		onFocus: () => input.focus({ preventScroll: true }),
	})
	const label = resending ? copy.send : copy.save
	const cancel = (
		<button type="button" onClick={close}>
			{copy.cancel}
		</button>
	) as HTMLButtonElement
	const save = (
		<button type="button" class="primary">
			{label}
		</button>
	) as HTMLButtonElement
	const submit = async () => {
		const text = input.value
		const problem = messageProblem(text)
		if (problem && !(tray.count() && !text.trim())) return (error.textContent = problem)
		error.textContent = ''
		save.disabled = true
		if (tray.hasUploading()) save.textContent = copy.uploading
		try {
			const files = await tray.resolve()
			const afterProblem = messageProblem(text)
			if (afterProblem && !(files.length && !text.trim())) {
				if (!error.textContent) error.textContent = afterProblem
				return
			}
			await persist(text.trim() ? text : '', files)
		} catch (e) {
			error.textContent = (e as Error).message
		} finally {
			save.disabled = false
			save.textContent = label
		}
	}
	save.addEventListener('click', submit)
	if (!resending) bindFilePaste(input, tray.addFiles)
	const emojiAc = emojiSuggest(input)
	input.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault()
			submit()
		}
	})
	const box = (
		<div class="MessageEditor edit-box">
			{emojiAc}
			{tray.el}
			{input}
			{error}
			<div class="edit-actions">
				<div class="edit-tools">
					{!resending && [tray.attachButton(), tray.picker]}
					{composerEmojiButton(input)}
				</div>
				<div class="actions">
					{cancel}
					{save}
				</div>
			</div>
		</div>
	) as HTMLDivElement
	box.addEventListener('keydown', (e) => {
		if (e.key === 'Escape') {
			e.preventDefault()
			close()
		}
	})
	if (!resending)
		box.addEventListener('dragover', (e) => {
			if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
		})
	if (!resending)
		box.addEventListener('drop', (e) => {
			if (!e.dataTransfer?.files.length) return
			e.preventDefault()
			e.stopPropagation()
			tray.addFiles(e.dataTransfer.files)
		})
	queueMicrotask(() => {
		input.focus({ preventScroll: true })
		input.setSelectionRange(input.value.length, input.value.length)
	})
	return { el: box, input, dispose: tray.dispose }
}
