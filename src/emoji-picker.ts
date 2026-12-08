// The emoji picker: search by English name, jump to a group, and pick again from your recent emoji. The list
// (public/emoji.txt, made by scripts/emoji-data.ts) loads on first open, so pages that never open it stay light.
import { copy } from './copy'
import { h, replace } from './dom'

type Group = { icon: string; name: string; emoji: [string, string][] }

const recentKey = 'recent-emoji'
const recentMax = 16
let groups: Promise<Group[]> | undefined

const split = (line: string) =>
	[line.slice(0, line.indexOf(' ')), line.slice(line.indexOf(' ') + 1)] as [string, string]

function load() {
	groups ??= fetch('/emoji.txt')
		.then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
		.then((text) =>
			text
				.trim()
				.split('\n\n')
				.map((block) => {
					const [head, ...lines] = block.split('\n')
					const [icon, name] = split(head)
					return { icon, name, emoji: lines.map(split) }
				}),
		)
	groups.catch(() => (groups = undefined))
	return groups
}

function recent(): string[] {
	try {
		return JSON.parse(localStorage.getItem(recentKey) ?? '[]')
	} catch {
		return []
	}
}

function remember(emoji: string) {
	localStorage.setItem(recentKey, JSON.stringify([emoji, ...recent().filter((e) => e !== emoji)].slice(0, recentMax)))
}

// Opens the picker under anchor; onPick gets the chosen emoji. With onRemove, a "No emoji" button undoes a choice.
export function pickEmoji(anchor: HTMLElement, onPick: (emoji: string) => void, onRemove?: () => void) {
	const search = h('input', { type: 'search', placeholder: copy.searchEmoji, 'aria-label': copy.searchEmoji })
	const remove =
		onRemove &&
		h(
			'button',
			{
				type: 'button',
				onclick: () => {
					el.hidePopover()
					onRemove()
				},
			},
			copy.noEmoji,
		)
	const grid = h('div', { class: 'emoji-grid' })
	const tabs = h('div', { class: 'emoji-tabs' })
	const el = h(
		'div',
		{ class: 'emoji-picker', popover: 'auto' },
		h('div', { class: 'emoji-head' }, search, remove),
		grid,
		tabs,
	)
	let all: Group[] = []
	let first = ''

	const choose = (emoji: string) => {
		remember(emoji)
		el.hidePopover()
		onPick(emoji)
	}
	const section = (name: string, emoji: [string, string][]) => [
		h('h4', {}, name),
		h(
			'div',
			{ class: 'emoji-cells' },
			emoji.map(([e, title]) => h('button', { type: 'button', title, onclick: () => choose(e) }, e)),
		),
	]
	const render = () => {
		const q = search.value.trim().toLowerCase()
		const shown = all
			.map((g) => ({ ...g, emoji: q ? g.emoji.filter(([, n]) => n.includes(q)) : g.emoji }))
			.filter((g) => g.emoji.length)
		const names = new Map(all.flatMap((g) => g.emoji))
		const mine = q ? [] : recent().map((e) => [e, names.get(e) ?? e] as [string, string])
		first = shown[0]?.emoji[0][0] ?? ''
		replace(
			grid,
			mine.length ? section(copy.recentEmoji, mine) : [],
			shown.map((g) => h('div', { 'data-group': g.name }, section(g.name, g.emoji))),
			shown.length ? [] : h('p', { class: 'emoji-empty' }, copy.noEmojiFound),
		)
		grid.scrollTop = 0
	}

	search.addEventListener('input', render)
	search.addEventListener('keydown', (e) => e.key === 'Enter' && first && (e.preventDefault(), choose(first)))
	el.addEventListener('toggle', (e) => {
		if ((e as ToggleEvent).newState === 'closed') {
			el.remove()
			anchor.focus()
		}
	})

	;(anchor.closest('dialog') ?? document.body).append(el)
	el.showPopover()
	// Below the anchor, else above it, else as low as fits; again once the group buttons make it taller.
	const place = () => {
		const a = anchor.getBoundingClientRect()
		const r = el.getBoundingClientRect()
		el.style.left = `${Math.min(Math.max(8, a.left), innerWidth - r.width - 8)}px`
		const top = a.bottom + 6 + r.height <= innerHeight - 8 ? a.bottom + 6 : a.top - r.height - 6
		el.style.top = `${top >= 8 ? top : Math.max(8, innerHeight - r.height - 8)}px`
	}
	place()
	search.focus()

	load().then(
		(g) => {
			all = g
			replace(
				tabs,
				g.map((group) =>
					h(
						'button',
						{
							type: 'button',
							title: group.name,
							'aria-label': group.name,
							onclick: () => {
								if (search.value) {
									search.value = ''
									render()
								}
								const at = grid.querySelector<HTMLElement>(`[data-group="${CSS.escape(group.name)}"]`)
								if (at) grid.scrollTop = at.offsetTop
							},
						},
						group.icon,
					),
				),
			)
			render()
			place()
		},
		() => replace(grid, h('p', { class: 'emoji-empty' }, copy.emojiLoadFailed)),
	)
}
