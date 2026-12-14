// Full emoji picker popover: recent/frequent, workspace custom emoji (incrementally rendered so 2,000+ custom
// emoji open instantly), standard Unicode groups, search by :shortcode: or English name, and bottom preview bar.
import './EmojiPicker.css'
import type { StandardGroup } from '../emoji'
import { copy } from '../copy'

import { customEmojiList, emojiInfo, loadStandardEmoji, recentEmoji, rememberEmoji } from '../emoji'

export type PickEmojiOptions = {
	onRemove?: () => void
	custom?: boolean
	anchorRect?: DOMRect
}

type CellItem =
	| { kind: 'custom'; key: string; name: string; file: string }
	| { kind: 'unicode'; key: string; name: string; glyph: string }

type SectionSpec = {
	id: string
	title: string
	items: CellItem[]
}

const batchSize = 96
const cellRowHeight = 38
const cols = 8

// Opens the picker anchored near anchor (or opts.anchorRect); onPick receives a Unicode glyph or ":custom_name:".
export function pickEmoji(
	anchor: HTMLElement,
	onPick: (emoji: string) => void,
	opts?: (() => void) | PickEmojiOptions,
) {
	const {
		onRemove,
		custom = false,
		anchorRect,
	}: PickEmojiOptions = typeof opts === 'function' ? { onRemove: opts } : (opts ?? {})

	const search = (
		<input type="search" placeholder={copy.searchEmoji} aria-label={copy.searchEmoji} autocomplete="off" />
	) as HTMLInputElement
	const remove =
		onRemove &&
		((
			<button
				type="button"
				onClick={() => {
					el.hidePopover()
					onRemove()
				}}
			>
				{copy.noEmoji}
			</button>
		) as HTMLButtonElement)
	const tabs = (<div class="emoji-tabs" />) as HTMLDivElement
	const grid = (<div class="emoji-grid" />) as HTMLDivElement
	const footPreview = (<div class="emoji-foot-preview" aria-hidden="true" />) as HTMLDivElement
	const footName = (<div class="emoji-foot-name" />) as HTMLDivElement
	const footCode = (<div class="emoji-foot-code" />) as HTMLDivElement
	const foot = (
		<div class="emoji-foot">
			{footPreview}
			<div class="emoji-foot-meta">
				{footName}
				{footCode}
			</div>
		</div>
	) as HTMLDivElement
	const el = (
		<div class="EmojiPicker emoji-picker" popover="auto" role="dialog" aria-label={copy.chooseEmoji}>
			{tabs}
			<div class="emoji-head">
				{search}
				{remove}
			</div>
			{grid}
			{foot}
		</div>
	) as HTMLDivElement

	let standardGroups: StandardGroup[] = []
	let firstKey = ''
	let hydrators: { el: HTMLElement; step: () => boolean }[] = []

	const hydrateVisible = () => {
		const gRect = grid.getBoundingClientRect()
		const topEdge = gRect.top - 120
		const bottomEdge = gRect.bottom + 320
		for (const item of hydrators) {
			if (!item.el.isConnected) continue
			let guard = 0
			while (guard++ < 6) {
				const r = item.el.getBoundingClientRect()
				if (r.top > bottomEdge || r.bottom < topEdge) break
				if (!item.step()) break
			}
		}
	}

	const setPreview = (key: string) => {
		if (!key) {
			footPreview.replaceChildren()
			footName.textContent = ''
			footCode.textContent = ''
			return
		}
		const info = emojiInfo(key)
		footPreview.className = info.kind === 'unicode' ? 'emoji-foot-preview glyph' : 'emoji-foot-preview'
		if (info.kind === 'custom') {
			footPreview.replaceChildren((<img src={`/files/${info.file}`} alt="" decoding="async" />) as HTMLImageElement)
		} else {
			footPreview.textContent = info.glyph
		}
		footName.textContent = info.name
		const alias = info.aliases[0] ? ` · :${info.aliases[0]}:` : ''
		footCode.textContent = `${info.code}${alias}`
	}

	const choose = (key: string) => {
		rememberEmoji(key)
		el.hidePopover()
		onPick(key)
	}

	const cellButton = (item: CellItem) =>
		(
			<button
				type="button"
				aria-label={item.kind === 'custom' ? item.key : item.name}
				onPointerEnter={() => setPreview(item.key)}
				onFocus={() => setPreview(item.key)}
				onClick={() => choose(item.key)}
			>
				{item.kind === 'custom' ? (
					<img src={`/files/${item.file}`} alt="" loading="lazy" decoding="async" />
				) : (
					item.glyph
				)}
			</button>
		) as HTMLButtonElement

	const toCell = (key: string): CellItem | null => {
		const info = emojiInfo(key)
		if (info.kind === 'custom') return { kind: 'custom', key: info.key, name: info.name, file: info.file }
		return { kind: 'unicode', key: info.key, name: info.name, glyph: info.glyph }
	}

	// Builds one section with progressive chunk hydration so 2,000+ custom emoji mount only what is near view.
	const sectionHydrators = new Map<string, () => void>()
	const buildSection = (spec: SectionSpec, eager: boolean) => {
		const cells = (<div class="emoji-cells" />) as HTMLDivElement
		let rendered = 0
		const spacer = (<div class="emoji-spacer" />) as HTMLDivElement
		const syncSpacer = () => {
			const remaining = spec.items.length - rendered
			if (remaining <= 0) {
				spacer.remove()
				return
			}
			spacer.style.height = `${Math.ceil(remaining / cols) * cellRowHeight}px`
		}
		const appendBatch = (count = batchSize) => {
			if (rendered >= spec.items.length) return false
			const end = Math.min(spec.items.length, rendered + count)
			const frag = document.createDocumentFragment()
			for (let i = rendered; i < end; i++) frag.append(cellButton(spec.items[i]))
			cells.append(frag)
			rendered = end
			syncSpacer()
			return rendered < spec.items.length
		}
		const sec = (
			<div class="emoji-section" data-group={spec.id}>
				<h4>{spec.title}</h4>
				{cells}
				{spacer}
			</div>
		) as HTMLDivElement
		sectionHydrators.set(spec.id, () => void appendBatch(batchSize))
		if (eager) appendBatch(batchSize)
		else syncSpacer()
		if (rendered < spec.items.length) hydrators.push({ el: spacer, step: () => appendBatch(batchSize) })
		return sec
	}

	const render = () => {
		hydrators = []
		sectionHydrators.clear()

		const rawQ = search.value.trim().toLowerCase()
		const q = rawQ.replace(/^:+|:+$/g, '')
		const sections: SectionSpec[] = []

		if (!q) {
			const recents = recentEmoji(custom)
				.map(toCell)
				.filter((x): x is CellItem => x !== null)
			if (recents.length) sections.push({ id: 'recent', title: copy.recentEmoji, items: recents })
		}

		if (custom) {
			const allCustom = customEmojiList()
			const matchedCustom = q ? allCustom.filter((c) => c.search.includes(q)) : allCustom
			if (matchedCustom.length) {
				sections.push({
					id: 'custom',
					title: `${copy.customEmoji} (${matchedCustom.length})`,
					items: matchedCustom.map((c) => ({ kind: 'custom', key: `:${c.name}:`, name: c.name, file: c.file })),
				})
			}
		}

		for (const g of standardGroups) {
			const matched = q ? g.items.filter((e) => e.search.includes(q)) : g.items
			if (matched.length) {
				sections.push({
					id: g.name,
					title: g.name,
					items: matched.map((e) => ({ kind: 'unicode', key: e.glyph, name: e.name, glyph: e.glyph })),
				})
			}
		}

		firstKey = sections[0]?.items[0]?.key ?? ''
		setPreview(firstKey)

		let eagerBudget = 2
		grid.replaceChildren(
			...(sections.length
				? sections.map((sec) => {
						const eager = eagerBudget > 0
						if (eager) eagerBudget--
						return buildSection(sec, eager)
					})
				: [(<p class="emoji-empty">{copy.noEmojiFound}</p>) as HTMLParagraphElement]),
		)
		grid.scrollTop = 0
		queueMicrotask(hydrateVisible)
	}

	grid.addEventListener('scroll', hydrateVisible, { passive: true })

	const renderTabs = () => {
		const tabSpecs: { id: string; icon: string; label: string }[] = []
		if (recentEmoji(custom).length) tabSpecs.push({ id: 'recent', icon: '🕒', label: copy.recentEmoji })
		if (custom && customEmojiList().length) tabSpecs.push({ id: 'custom', icon: '⭐', label: copy.customEmoji })
		for (const g of standardGroups) tabSpecs.push({ id: g.name, icon: g.icon, label: g.name })
		tabs.replaceChildren(
			...tabSpecs.map(
				(t) =>
					(
						<button
							type="button"
							title={t.label}
							aria-label={t.label}
							onClick={() => {
								if (search.value) {
									search.value = ''
									render()
								}
								sectionHydrators.get(t.id)?.()
								const at = grid.querySelector<HTMLElement>(`[data-group="${CSS.escape(t.id)}"]`)
								if (at) {
									grid.scrollTop = at.offsetTop
									hydrateVisible()
								}
							}}
						>
							{t.icon}
						</button>
					) as HTMLButtonElement,
			),
		)
	}

	search.addEventListener('input', render)
	search.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' && firstKey) {
			e.preventDefault()
			choose(firstKey)
		}
	})
	el.addEventListener('toggle', (e) => {
		if ((e as ToggleEvent).newState === 'closed') {
			el.remove()
			if (anchor.isConnected) anchor.focus({ preventScroll: true })
		}
	})

	;(anchor.closest('dialog') ?? document.body).append(el)
	el.showPopover()

	const place = () => {
		const a = anchorRect ?? anchor.getBoundingClientRect()
		const r = el.getBoundingClientRect()
		el.style.left = `${Math.min(Math.max(8, a.left), innerWidth - r.width - 8)}px`
		const top = a.bottom + 6 + r.height <= innerHeight - 8 ? a.bottom + 6 : a.top - r.height - 6
		el.style.top = `${top >= 8 ? top : Math.max(8, innerHeight - r.height - 8)}px`
	}

	// Render recent + custom immediately before /emoji.txt finishes, then append standard groups when loaded.
	renderTabs()
	render()
	place()
	if (matchMedia('(hover: hover)').matches) search.focus()

	loadStandardEmoji().then(
		(groups) => {
			if (!el.isConnected) return
			standardGroups = groups
			renderTabs()
			render()
			place()
		},
		() => {
			if (!el.isConnected) return
			if (!custom || !customEmojiList().length)
				grid.replaceChildren((<p class="emoji-empty">{copy.emojiLoadFailed}</p>) as HTMLParagraphElement)
		},
	)
}
