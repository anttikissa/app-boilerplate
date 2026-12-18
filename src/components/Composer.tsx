// Compose a channel post or thread reply with attachments.
import './Composer.css'
import { messageProblem } from '../../shared/rules'

import { createEffect, onCleanup } from 'solid-js'
import { copy } from '../copy'

import { mentionSuggest } from './Mentions'
import { emojiSuggest } from './EmojiSuggest'
import { send, state, readOnly } from '../state'
import { composerEmojiButton, bindFilePaste, attachmentTray } from './AttachmentTray'
export function Composer(props: { channelId: string; threadId?: string }) {
	const channelId = props.channelId
	const threadId = props.threadId ?? null
	const isThread = !!threadId
	const placeholder = isThread ? copy.replyInThreadPlaceholder : copy.messagePlaceholder
	const input = (
		<textarea
			id={isThread ? `thread-composer-${threadId}` : `composer-${channelId}`}
			rows={1}
			placeholder={placeholder}
			aria-label={placeholder}
		/>
	) as HTMLTextAreaElement
	const error = (<div class="field-error" role="alert" />) as HTMLDivElement
	const alsoSendInput = isThread ? ((<input type="checkbox" />) as HTMLInputElement) : null
	const alsoSendText = isThread ? ((<span />) as HTMLSpanElement) : null
	const alsoSendRow =
		isThread && alsoSendInput && alsoSendText
			? ((
					<label class="checkbox also-send-row">
						{alsoSendInput}
						{alsoSendText}
					</label>
				) as HTMLLabelElement)
			: null
	alsoSendRow?.addEventListener('click', (e) => {
		if (e.target === alsoSendInput || document.activeElement !== input || !matchMedia('(pointer: coarse)').matches)
			return
		e.preventDefault()
		alsoSendInput!.click()
	})
	if (isThread && alsoSendText) {
		createEffect(
			() => state.channels[channelId]?.name ?? '',
			(name) => void (alsoSendText.textContent = copy.alsoSendToChannel(name)),
		)
	}
	// Files upload as soon as they are picked; Send waits for the ones still on the way.
	const tray = attachmentTray({
		onError: (msg) => (error.textContent = msg),
		onFocus: () => input.focus({ preventScroll: true }),
	})
	onCleanup(() => tray.dispose())
	bindFilePaste(input, tray.addFiles)
	const mentions = mentionSuggest(input, channelId, () => state.me?.id)
	const emojiAc = emojiSuggest(input)
	const submitLabel = isThread ? copy.reply : copy.send
	const submit = () => {
		if (tray.hasUploading()) return (error.textContent = copy.waitForUploads)
		const text = input.value.trim() ? input.value : ''
		const files = tray.ready()
		const problem = messageProblem(text)
		if (problem && !(files.length && !text)) return (error.textContent = problem)
		try {
			send(channelId, text, files, threadId, !!alsoSendInput?.checked)
		} catch (e) {
			return (error.textContent = (e as Error).message)
		}
		error.textContent = ''
		tray.clear()
		input.value = ''
		if (alsoSendInput) alsoSendInput.checked = false
	}
	input.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault()
			submit()
		} else if (
			!input.value &&
			!e.defaultPrevented &&
			!e.isComposing &&
			e.metaKey &&
			!e.ctrlKey &&
			!e.altKey &&
			!e.shiftKey &&
			(e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
			/Mac OS X|iPhone|iPad/.test(navigator.userAgent)
		) {
			e.preventDefault()
			history.go(e.key === 'ArrowLeft' ? -1 : 1)
		}
	})
	const button = (
		<button type="button" class="primary" onClick={submit}>
			{submitLabel}
		</button>
	) as HTMLButtonElement
	const composer = (
		<div
			class={['Composer composer', { 'thread-composer': isThread }]}
			hidden={!isThread && (!state.channels[channelId]?.joined || readOnly(channelId))}
		>
			{mentions}
			{emojiAc}
			{tray.el}
			<div class="composer-row">
				{tray.attachButton()}
				{composerEmojiButton(input)}
				{tray.picker}
				{input}
				{button}
			</div>
			{alsoSendRow}
			{error}
		</div>
	) as HTMLDivElement
	composer.addEventListener('dragover', (e) => {
		if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
	})
	composer.addEventListener('drop', (e) => {
		if (!e.dataTransfer?.files.length) return
		e.preventDefault()
		tray.addFiles(e.dataTransfer.files)
	})
	return composer
}
