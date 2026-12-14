// Share file selection, ordering and uploads between composing and editing.
import './AttachmentTray.css'
import type { Attachment } from '../../shared/chat'
import { isImage } from '../../shared/chat'
import { upload } from '../lib/attach'
import { copy } from '../copy'

import { pastedFiles } from '../lib/dom'
import { pickEmoji } from './EmojiPicker'
import { menuIcon, emojiIconPaths, attachIconPaths, chevronLeftPaths, chevronRightPaths } from '../lib/icons'
function insertEmoji(input: HTMLTextAreaElement, emoji: string) {
	const start = input.selectionStart ?? input.value.length
	const end = input.selectionEnd ?? start
	input.setRangeText(`${emoji} `, start, end, 'end')
	input.dispatchEvent(new Event('input', { bubbles: true }))
	input.focus({ preventScroll: true })
}

export function composerEmojiButton(input: HTMLTextAreaElement) {
	const btn: HTMLButtonElement = (
		<button
			type="button"
			class="attach composer-emoji"
			aria-label={copy.addEmoji}
			title={copy.addEmoji}
			onClick={() => pickEmoji(btn, (emoji) => insertEmoji(input, emoji), { custom: true })}
		>
			{menuIcon(emojiIconPaths)}
		</button>
	) as HTMLButtonElement
	return btn
}

type PendingFile = {
	name: string
	preview: string | null
	revoke: boolean
	attachment?: Attachment
	done: Promise<Attachment | null>
}

// Attaches pasted files both when the input is focused and when typeToFocus() forwards a global paste.
export function bindFilePaste(input: HTMLElement, addFiles: (files: Iterable<File>) => void) {
	input.addEventListener('paste', (e) => {
		const files = pastedFiles(e)
		if (!files.length) return
		e.preventDefault()
		addFiles(files)
	})
	input.addEventListener('paste-files', (e) => {
		const files = (e as CustomEvent<File[]>).detail
		if (!files?.length) return
		e.preventDefault()
		addFiles(files)
	})
}

// Editable attachment strip shared by the composer and inline message editor: upload on pick, remove, and reorder.
export function attachmentTray(opts: { initial?: Attachment[]; onError: (msg: string) => void; onFocus?: () => void }) {
	let items: PendingFile[] = (opts.initial ?? []).map((f) => ({
		name: f.name,
		preview: isImage(f) ? `/files/${f.file}` : null,
		revoke: false,
		attachment: f,
		done: Promise.resolve(f),
	}))
	let dragIndex = -1
	const el = (<div class="AttachmentTray pending-files" hidden={!items.length} />) as HTMLDivElement
	const clearMarks = () => {
		for (const child of el.children) child.classList.remove('drop-before', 'drop-after')
	}
	const clearDrag = () => {
		dragIndex = -1
		for (const child of el.children) child.classList.remove('dragging', 'drop-before', 'drop-after')
	}
	const drop = (p: PendingFile) => {
		items = items.filter((x) => x !== p)
		if (p.revoke && p.preview) URL.revokeObjectURL(p.preview)
		render()
	}
	const move = (from: number, to: number, focusDir?: 'prev' | 'next') => {
		if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return
		const [moved] = items.splice(from, 1)
		items.splice(to, 0, moved)
		render()
		if (focusDir) {
			const card = el.children[to] as HTMLElement | undefined
			const primary = card?.querySelector<HTMLButtonElement>(`button[data-move="${focusDir}"]`)
			const fallback = card?.querySelector<HTMLButtonElement>(
				`button[data-move="${focusDir === 'prev' ? 'next' : 'prev'}"]`,
			)
			;(!primary?.disabled ? primary : fallback)?.focus()
		}
	}
	const render = () => {
		el.hidden = !items.length
		const multi = items.length > 1
		el.replaceChildren(
			...items.map((p, i) => {
				const remove = (
					<button
						type="button"
						class="quiet pending-remove"
						aria-label={copy.removeFile(p.name)}
						onClick={() => drop(p)}
					>
						×
					</button>
				) as HTMLButtonElement
				const controls = multi
					? ((
							<span class="pending-move">
								<button
									type="button"
									class="quiet"
									data-move="prev"
									disabled={i === 0}
									aria-label={copy.moveFileEarlier(p.name)}
									onClick={(e: MouseEvent) => move(i, i - 1, e.detail === 0 ? 'prev' : undefined)}
								>
									{menuIcon(chevronLeftPaths)}
								</button>
								<button
									type="button"
									class="quiet"
									data-move="next"
									disabled={i === items.length - 1}
									aria-label={copy.moveFileLater(p.name)}
									onClick={(e: MouseEvent) => move(i, i + 1, e.detail === 0 ? 'next' : undefined)}
								>
									{menuIcon(chevronRightPaths)}
								</button>
							</span>
						) as HTMLSpanElement)
					: null
				const node = p.preview
					? ((
							<span
								class={`pending-image${p.attachment ? '' : ' uploading'}${multi ? ' reorderable' : ''}`}
								title={p.name}
								draggable={multi ? 'true' : 'false'}
							>
								<img src={p.preview} alt={p.name} draggable="false" />
								{remove}
								{controls}
							</span>
						) as HTMLSpanElement)
					: ((
							<span class={`pending-file${multi ? ' reorderable' : ''}`} draggable={multi ? 'true' : 'false'}>
								{p.name}
								{controls}
								{remove}
							</span>
						) as HTMLSpanElement)
				if (multi) {
					node.addEventListener('dragstart', (e) => {
						dragIndex = i
						if (e.dataTransfer) {
							e.dataTransfer.effectAllowed = 'move'
							e.dataTransfer.setData('text/plain', String(i))
						}
						requestAnimationFrame(() => node.classList.add('dragging'))
					})
					node.addEventListener('dragend', clearDrag)
					node.addEventListener('dragover', (e) => {
						if (dragIndex === -1 || dragIndex === i) return
						e.preventDefault()
						e.stopPropagation()
						clearMarks()
						const rect = node.getBoundingClientRect()
						const before = e.clientX < rect.left + rect.width / 2
						if ((i === dragIndex + 1 && before) || (i === dragIndex - 1 && !before)) return
						node.classList.toggle('drop-before', before)
						node.classList.toggle('drop-after', !before)
					})
					node.addEventListener('dragleave', (e) => {
						if (!node.contains(e.relatedTarget as Node | null)) node.classList.remove('drop-before', 'drop-after')
					})
					node.addEventListener('drop', (e) => {
						if (dragIndex === -1) return
						e.preventDefault()
						e.stopPropagation()
						const rect = node.getBoundingClientRect()
						const before = e.clientX < rect.left + rect.width / 2
						let to = before ? i : i + 1
						if (dragIndex < to) to--
						const from = dragIndex
						clearDrag()
						move(from, to)
					})
				}
				return node
			}),
		)
	}
	const addFiles = (files: Iterable<File>) => {
		let added = false
		for (const file of files) {
			if (items.length >= 10) {
				opts.onError(copy.tooManyFiles)
				break
			}
			const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : null
			const p: PendingFile = {
				name: file.name || 'file',
				preview,
				revoke: !!preview,
				done: upload(file).then(
					(a) => {
						p.attachment = a
						if (items.includes(p)) render()
						return a
					},
					(e) => {
						opts.onError((e as Error).message)
						drop(p)
						return null
					},
				),
			}
			items.push(p)
			added = true
		}
		if (added) {
			render()
			opts.onFocus?.()
		}
	}
	const picker = (<input type="file" multiple={true} hidden={true} />) as HTMLInputElement
	picker.addEventListener('change', () => {
		addFiles(picker.files ?? [])
		picker.value = ''
	})
	const attachButton = () =>
		(
			<button type="button" class="attach" aria-label={copy.attach} title={copy.attach} onClick={() => picker.click()}>
				{menuIcon(attachIconPaths)}
			</button>
		) as HTMLButtonElement
	render()
	return {
		el,
		picker,
		attachButton,
		addFiles,
		count: () => items.length,
		hasUploading: () => items.some((p) => !p.attachment),
		ready: () => items.flatMap((p) => (p.attachment ? [p.attachment] : [])),
		clear: () => {
			for (const p of items) if (p.revoke && p.preview) URL.revokeObjectURL(p.preview)
			items = []
			render()
		},
		resolve: async () => (await Promise.all(items.map((p) => p.done))).filter((f): f is Attachment => f !== null),
		dispose: () => {
			for (const p of items) if (p.revoke && p.preview) URL.revokeObjectURL(p.preview)
		},
	}
}
