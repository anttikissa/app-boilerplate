// Share file selection, ordering and uploads between composing and editing.
import './AttachmentTray.css'
import type { Attachment } from '../../shared/chat'
import { isImage } from '../../shared/chat'
import { upload } from '../lib/attach'
import { copy } from '../copy'
import { For, Show, createSignal, flush } from 'solid-js'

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
	const [items, setItems] = createSignal<PendingFile[]>(
		(opts.initial ?? []).map((f) => ({
			name: f.name,
			preview: isImage(f) ? `/files/${f.file}` : null,
			revoke: false,
			attachment: f,
			done: Promise.resolve(f),
		})),
	)
	// Upload progress is not part of an item's identity, so a finished upload updates its card in place.
	const [uploaded, setUploaded] = createSignal(0)
	let dragIndex = -1
	const clearMarks = () => {
		for (const child of el.children) child.classList.remove('drop-before', 'drop-after')
	}
	const clearDrag = () => {
		dragIndex = -1
		for (const child of el.children) child.classList.remove('dragging', 'drop-before', 'drop-after')
	}
	const drop = (p: PendingFile) => {
		setItems((list) => list.filter((x) => x !== p))
		if (p.revoke && p.preview) URL.revokeObjectURL(p.preview)
	}
	const move = (from: number, to: number, focusDir?: 'prev' | 'next') => {
		const list = [...items()]
		if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return
		const [moved] = list.splice(from, 1)
		list.splice(to, 0, moved)
		setItems(list)
		if (focusDir) {
			flush()
			const card = el.children[to] as HTMLElement | undefined
			const primary = card?.querySelector<HTMLButtonElement>(`button[data-move="${focusDir}"]`)
			const fallback = card?.querySelector<HTMLButtonElement>(
				`button[data-move="${focusDir === 'prev' ? 'next' : 'prev'}"]`,
			)
			;(!primary?.disabled ? primary : fallback)?.focus()
		}
	}
	const dropSide = (e: DragEvent) => {
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
		return e.clientX < rect.left + rect.width / 2
	}
	const multi = () => items().length > 1
	const isUploaded = (p: PendingFile) => {
		uploaded()
		return !!p.attachment
	}
	const card = (p: PendingFile, i: () => number) => {
		const remove = (
			<button type="button" class="quiet pending-remove" aria-label={copy.removeFile(p.name)} onClick={() => drop(p)}>
				×
			</button>
		)
		const controls = (
			<Show when={multi()}>
				<span class="pending-move">
					<button
						type="button"
						class="quiet"
						data-move="prev"
						disabled={i() === 0}
						aria-label={copy.moveFileEarlier(p.name)}
						onClick={(e: MouseEvent) => move(i(), i() - 1, e.detail === 0 ? 'prev' : undefined)}
					>
						{menuIcon(chevronLeftPaths)}
					</button>
					<button
						type="button"
						class="quiet"
						data-move="next"
						disabled={i() === items().length - 1}
						aria-label={copy.moveFileLater(p.name)}
						onClick={(e: MouseEvent) => move(i(), i() + 1, e.detail === 0 ? 'next' : undefined)}
					>
						{menuIcon(chevronRightPaths)}
					</button>
				</span>
			</Show>
		)
		const drag = {
			onDragStart: (e: DragEvent) => {
				if (!multi()) return
				dragIndex = i()
				if (e.dataTransfer) {
					e.dataTransfer.effectAllowed = 'move'
					e.dataTransfer.setData('text/plain', String(i()))
				}
				const node = e.currentTarget as HTMLElement
				requestAnimationFrame(() => node.classList.add('dragging'))
			},
			onDragEnd: clearDrag,
			onDragOver: (e: DragEvent) => {
				if (dragIndex === -1 || dragIndex === i()) return
				e.preventDefault()
				e.stopPropagation()
				clearMarks()
				const before = dropSide(e)
				if ((i() === dragIndex + 1 && before) || (i() === dragIndex - 1 && !before)) return
				const node = e.currentTarget as HTMLElement
				node.classList.toggle('drop-before', before)
				node.classList.toggle('drop-after', !before)
			},
			onDragLeave: (e: DragEvent) => {
				const node = e.currentTarget as HTMLElement
				if (!node.contains(e.relatedTarget as Node | null)) node.classList.remove('drop-before', 'drop-after')
			},
			onDrop: (e: DragEvent) => {
				if (dragIndex === -1) return
				e.preventDefault()
				e.stopPropagation()
				let to = dropSide(e) ? i() : i() + 1
				if (dragIndex < to) to--
				const from = dragIndex
				clearDrag()
				move(from, to)
			},
		}
		return p.preview ? (
			<span
				class={['pending-image', { uploading: !isUploaded(p), reorderable: multi() }]}
				title={p.name}
				{...drag}
				draggable={multi() ? 'true' : 'false'}
			>
				<img src={p.preview} alt={p.name} draggable="false" />
				{remove}
				{controls}
			</span>
		) : (
			<span class={['pending-file', { reorderable: multi() }]} {...drag} draggable={multi() ? 'true' : 'false'}>
				{p.name}
				{controls}
				{remove}
			</span>
		)
	}
	const el = (
		<div class="AttachmentTray pending-files" hidden={!items().length}>
			<For each={items()}>{card}</For>
		</div>
	) as HTMLDivElement
	const addFiles = (files: Iterable<File>) => {
		const added: PendingFile[] = []
		for (const file of files) {
			if (items().length + added.length >= 10) {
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
						setUploaded((n) => n + 1)
						return a
					},
					(e) => {
						opts.onError((e as Error).message)
						drop(p)
						return null
					},
				),
			}
			added.push(p)
		}
		if (added.length) {
			setItems((list) => [...list, ...added])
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
	return {
		el,
		picker,
		attachButton,
		addFiles,
		count: () => items().length,
		hasUploading: () => items().some((p) => !p.attachment),
		ready: () => items().flatMap((p) => (p.attachment ? [p.attachment] : [])),
		clear: () => {
			for (const p of items()) if (p.revoke && p.preview) URL.revokeObjectURL(p.preview)
			setItems([])
		},
		resolve: async () => (await Promise.all(items().map((p) => p.done))).filter((f): f is Attachment => f !== null),
		dispose: () => {
			for (const p of items()) if (p.revoke && p.preview) URL.revokeObjectURL(p.preview)
		},
	}
}
