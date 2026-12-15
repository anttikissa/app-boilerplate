// Full emoji picker popover: recent/frequent, workspace custom emoji (incrementally rendered so 2,000+ custom
// emoji open instantly), standard Unicode groups, search by :shortcode: or English name, and bottom preview bar.
import './EmojiPicker.css'
import type { StandardGroup } from '../emoji'
import { For, Show, createMemo, createSignal, flush, onCleanup, onSettled, untrack } from 'solid-js'
import { Portal } from '@solidjs/web'
import { copy } from '../copy'

import { customEmojiList, emojiInfo, fold, loadStandardEmoji, recentEmoji, rememberEmoji } from '../emoji'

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

type PickRequest = PickEmojiOptions & { anchor: HTMLElement; onPick: (emoji: string) => void }

const batchSize = 96
const cellRowHeight = 38
const cols = 8

const [request, setRequest] = createSignal<PickRequest>()

// Opens the picker anchored near anchor (or opts.anchorRect); onPick receives a Unicode glyph or ":custom_name:".
export function pickEmoji(
	anchor: HTMLElement,
	onPick: (emoji: string) => void,
	opts?: (() => void) | PickEmojiOptions,
) {
	setRequest({ ...(typeof opts === 'function' ? { onRemove: opts } : opts), anchor, onPick })
}

// Rendered once in the workspace; it shows the picker that pickEmoji() asked for.
export default function EmojiPicker() {
	return (
		<Show when={request()} keyed>
			{(r) => <Picker request={r} onClose={() => request() === r && setRequest()} />}
		</Show>
	)
}

type Hydrator = { spacer: () => HTMLElement | undefined; step: () => boolean }

function Picker(props: { request: PickRequest; onClose: () => void }) {
	const { anchor, onPick, onRemove, custom = false, anchorRect } = props.request
	let el!: HTMLDivElement, grid!: HTMLDivElement, search!: HTMLInputElement
	let alive = true
	onCleanup(() => (alive = false))
	const [query, setQuery] = createSignal('')
	const [groups, setGroups] = createSignal<StandardGroup[]>([])
	const [failed, setFailed] = createSignal(false)
	const hydrators = new Map<string, Hydrator>()

	const toCell = (key: string): CellItem => {
		const info = emojiInfo(key)
		if (info.kind === 'custom') return { kind: 'custom', key: info.key, name: info.name, file: info.file }
		return { kind: 'unicode', key: info.key, name: info.name, glyph: info.glyph }
	}

	const sections = createMemo(() => {
		const q = fold(
			query()
				.trim()
				.replace(/^:+|:+$/g, ''),
		)
		const list: SectionSpec[] = []
		if (!q) {
			const recents = recentEmoji(custom).map(toCell)
			if (recents.length) list.push({ id: 'recent', title: copy.recentEmoji, items: recents })
		}
		if (custom) {
			const allCustom = customEmojiList()
			const matchedCustom = q ? allCustom.filter((c) => c.search.includes(q)) : allCustom
			if (matchedCustom.length) {
				list.push({
					id: 'custom',
					title: `${copy.customEmoji} (${matchedCustom.length})`,
					items: matchedCustom.map((c) => ({ kind: 'custom', key: `:${c.name}:`, name: c.name, file: c.file })),
				})
			}
		}
		for (const g of groups()) {
			const matched = q ? g.items.filter((e) => e.search.includes(q)) : g.items
			if (matched.length) {
				list.push({
					id: g.name,
					title: g.name,
					items: matched.map((e) => ({ kind: 'unicode', key: e.glyph, name: e.name, glyph: e.glyph })),
				})
			}
		}
		return list
	})
	const firstKey = () => sections()[0]?.items[0]?.key ?? ''

	const tabs = createMemo(() => {
		const list: { id: string; icon: string; label: string }[] = []
		if (recentEmoji(custom).length) list.push({ id: 'recent', icon: '🕒', label: copy.recentEmoji })
		if (custom && customEmojiList().length) list.push({ id: 'custom', icon: '⭐', label: copy.customEmoji })
		for (const g of groups()) list.push({ id: g.name, icon: g.icon, label: g.name })
		return list
	})

	// A hovered or focused cell shows in the foot; a new search falls back to its first result.
	const [hovered, setHovered] = createSignal<{ key: string; of: SectionSpec[] }>()
	const footKey = () => (hovered()?.of === sections() ? hovered()!.key : firstKey())
	const footInfo = createMemo(() => (footKey() ? emojiInfo(footKey()) : null))

	// Mounts more cells while a section's unrendered part is near view, so 2,000+ custom emoji stay fast.
	const hydrateVisible = () => {
		const gRect = grid.getBoundingClientRect()
		const topEdge = gRect.top - 120
		const bottomEdge = gRect.bottom + 320
		for (const item of hydrators.values()) {
			let guard = 0
			while (guard++ < 6) {
				const spacer = item.spacer()
				if (!spacer) break
				const r = spacer.getBoundingClientRect()
				if (r.top > bottomEdge || r.bottom < topEdge) break
				if (!item.step()) break
			}
		}
	}
	// Each new section list starts at the top and mounts what is in view.
	const resetGrid = () => {
		flush()
		grid.scrollTop = 0
		hydrateVisible()
	}

	const choose = (key: string) => {
		rememberEmoji(key)
		el.hidePopover()
		onPick(key)
	}

	const Section = (props: { spec: SectionSpec; eager: boolean }) => {
		// A new search makes new sections, so a section's props never change.
		const { spec, eager } = untrack(() => ({ spec: props.spec, eager: props.eager }))
		let spacer: HTMLDivElement | undefined
		const [count, setCount] = createSignal(eager ? Math.min(batchSize, spec.items.length) : 0)
		const step = () => {
			if (count() >= spec.items.length) return false
			const next = Math.min(spec.items.length, count() + batchSize)
			setCount(next)
			flush()
			return next < spec.items.length
		}
		hydrators.set(spec.id, { spacer: () => (count() < spec.items.length ? spacer : undefined), step })
		onCleanup(() => hydrators.get(spec.id)?.step === step && hydrators.delete(spec.id))
		return (
			<div class="emoji-section" data-group={spec.id}>
				<h4>{spec.title}</h4>
				<div class="emoji-cells">
					<For each={spec.items.slice(0, count())}>
						{(item) => (
							<button
								type="button"
								aria-label={item.kind === 'custom' ? item.key : item.name}
								onPointerEnter={() => setHovered({ key: item.key, of: sections() })}
								onFocus={() => setHovered({ key: item.key, of: sections() })}
								onClick={() => choose(item.key)}
							>
								{item.kind === 'custom' ? (
									<img src={`/files/${item.file}`} alt="" loading="lazy" decoding="async" />
								) : (
									item.glyph
								)}
							</button>
						)}
					</For>
				</div>
				<Show when={count() < spec.items.length}>
					<div
						ref={(e: HTMLDivElement) => (spacer = e)}
						class="emoji-spacer"
						style={{ height: `${Math.ceil((spec.items.length - count()) / cols) * cellRowHeight}px` }}
					/>
				</Show>
			</div>
		)
	}

	const place = () => {
		const a = anchorRect ?? anchor.getBoundingClientRect()
		const r = el.getBoundingClientRect()
		el.style.left = `${Math.min(Math.max(8, a.left), innerWidth - r.width - 8)}px`
		const top = a.bottom + 6 + r.height <= innerHeight - 8 ? a.bottom + 6 : a.top - r.height - 6
		el.style.top = `${top >= 8 ? top : Math.max(8, innerHeight - r.height - 8)}px`
	}

	// Recent and custom emoji show at once; the standard groups follow when /emoji.txt loads.
	onSettled(() => {
		el.showPopover()
		place()
		hydrateVisible()
		if (matchMedia('(hover: hover)').matches) search.focus()
		loadStandardEmoji().then(
			(g) => {
				if (!alive) return
				setGroups(g)
				resetGrid()
				place()
			},
			() => alive && setFailed(true),
		)
	})

	const loadFailed = () => failed() && (!custom || !customEmojiList().length)
	return (
		<Portal mount={anchor.closest('dialog') ?? document.body}>
			<div
				ref={el}
				class="EmojiPicker emoji-picker"
				popover="auto"
				role="dialog"
				aria-label={copy.chooseEmoji}
				onToggle={(e: ToggleEvent) => {
					if (e.newState !== 'closed') return
					props.onClose()
					if (anchor.isConnected) anchor.focus({ preventScroll: true })
				}}
			>
				<div class="emoji-tabs">
					<For each={tabs()}>
						{(t) => (
							<button
								type="button"
								title={t.label}
								aria-label={t.label}
								onClick={() => {
									if (query()) {
										search.value = ''
										setQuery('')
										resetGrid()
									}
									hydrators.get(t.id)?.step()
									const at = grid.querySelector<HTMLElement>(`[data-group="${CSS.escape(t.id)}"]`)
									if (at) {
										grid.scrollTop = at.offsetTop
										hydrateVisible()
									}
								}}
							>
								{t.icon}
							</button>
						)}
					</For>
				</div>
				<div class="emoji-head">
					<input
						ref={search}
						type="search"
						placeholder={copy.searchEmoji}
						aria-label={copy.searchEmoji}
						autocomplete="off"
						onInput={(e) => {
							setQuery(e.currentTarget.value)
							resetGrid()
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter' && firstKey()) {
								e.preventDefault()
								choose(firstKey())
							}
						}}
					/>
					{onRemove && (
						<button
							type="button"
							onClick={() => {
								el.hidePopover()
								onRemove()
							}}
						>
							{copy.noEmoji}
						</button>
					)}
				</div>
				<div ref={grid} class="emoji-grid" onScroll={hydrateVisible}>
					<Show
						when={!loadFailed() && sections().length}
						fallback={<p class="emoji-empty">{loadFailed() ? copy.emojiLoadFailed : copy.noEmojiFound}</p>}
					>
						<For each={sections()}>{(spec, i) => <Section spec={spec} eager={i() < 2} />}</For>
					</Show>
				</div>
				<div class="emoji-foot">
					<div class={['emoji-foot-preview', { glyph: footInfo()?.kind === 'unicode' }]} aria-hidden="true">
						{(() => {
							const info = footInfo()
							if (!info) return null
							return info.kind === 'custom' ? <img src={`/files/${info.file}`} alt="" decoding="async" /> : info.glyph
						})()}
					</div>
					<div class="emoji-foot-meta">
						<div class="emoji-foot-name">{footInfo()?.name ?? ''}</div>
						<div class="emoji-foot-code">
							{(() => {
								const info = footInfo()
								if (!info) return ''
								return `${info.code}${info.aliases[0] ? ` · :${info.aliases[0]}:` : ''}`
							})()}
						</div>
					</div>
				</div>
			</div>
		</Portal>
	)
}
