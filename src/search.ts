// Hello's search: the quick-search box (Cmd/Ctrl+F or the magnifier) over the current view, and the full message
// results page. Selecting a message opens it in the channel, however far back it is.
import { nameOf, type Message, type SearchResult, type User } from '../shared/chat'
import { api } from './api'
import { avatar, paintAvatar } from './avatar'
import { copy } from './copy'
import { bind, h, onHeaderTopTap, scope, topJump } from './dom'
import { chevronLeftIcon } from './threads'
import { channelOf, navigate, navigateToMessage, openProfile, setState, slide, state } from './state'

export const searching = () => state.path === '/search'

export const searchInput = h('input', {
	type: 'search',
	class: 'search-field',
	placeholder: copy.searchPlaceholder,
	'aria-label': copy.searchPlaceholder,
	autocomplete: 'off',
	enterkeyhint: 'search',
})
searchInput.addEventListener('input', () => {
	const q = searchInput.value
	if (!q.trim()) return leave()
	const url = `/search?q=${encodeURIComponent(q)}`
	history.replaceState(history.state, '', url)
	setState((s) => {
		s.path = '/search'
		s.search = q
		s.profile = null
	})
})
searchInput.addEventListener('keydown', (e) => {
	if (e.key !== 'Escape') return
	e.preventDefault()
	leave()
})
bind(
	() => state.search,
	(q) => q !== searchInput.value && (searchInput.value = q),
)

// Ends the search: back to the page it started from, or home when the search page was opened directly.
function leave() {
	if (state.path !== '/search') return
	if (history.state?.search) history.back()
	else navigate('/', true)
}

// Cmd+F on macOS and Ctrl+F elsewhere finds in messages instead of the page, when no dialog is open.
const mac = /Mac OS X|iPhone|iPad/.test(navigator.userAgent)
document.addEventListener('keydown', (e) => {
	if (
		e.key.toLowerCase() !== 'f' ||
		e.altKey ||
		e.shiftKey ||
		(mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey)
	)
		return
	if (!document.querySelector('.app')) return
	const box = document.querySelector<HTMLDialogElement>('dialog.quick-search')
	if (document.querySelector('dialog[open]') && !box) return
	e.preventDefault()
	if (box) return boxInput.select()
	openSearch()
})

export const mountSearch = (content: HTMLElement, results: HTMLElement) => content.append(results)

// Opens the full results page for the text, adding one Back step from where the search started.
function showResults(q: string) {
	slide(() => {
		history.pushState({ search: true }, '', `/search?q=${encodeURIComponent(q)}`)
		setState((s) => {
			s.path = '/search'
			s.search = q
			s.profile = null
		})
	})
}

function openHit(m: Message) {
	void navigateToMessage(m.channelId, m.id, m.threadId)
}

// The channels opened most recently on this device, newest first, for the empty quick-search box.
const recentKey = 'recentChannels'
const recentChannels = (): string[] => JSON.parse(localStorage.getItem(recentKey) ?? '[]')
bind(
	() => channelOf(state.path),
	(id) =>
		id &&
		localStorage.setItem(recentKey, JSON.stringify([id, ...recentChannels().filter((c) => c !== id)].slice(0, 8))),
)

const boxInput = h('input', {
	type: 'search',
	placeholder: copy.quickSearchPlaceholder,
	'aria-label': copy.quickSearchPlaceholder,
	autocomplete: 'off',
	enterkeyhint: 'search',
})

// The quick-search box. Empty, it lists unread and recent channels; with text, it offers the full message search
// first, then matching channels, people, and the best few messages. Arrow keys move the selection; Enter opens it.
function openSearch() {
	const rows: { el: HTMLElement; open: () => void }[] = []
	const list = h('div', { class: 'quick-list', role: 'listbox' })
	let selected = 0
	let timer: ReturnType<typeof setTimeout> | undefined
	// Only the latest search may show its answer.
	let asks = 0
	const d = h(
		'dialog',
		{ class: 'quick-search', 'aria-label': copy.searchPlaceholder },
		h('div', { class: 'quick-field' }, searchIcon(), boxInput),
		list,
	)
	const close = () => d.close()
	// A rename changes names, mentions and matches, so search again.
	const stopRenames = scope(() =>
		bind(
			() => state.renames,
			(n) => n && d.open && boxInput.dispatchEvent(new Event('input')),
		),
	)
	d.addEventListener('close', () => {
		clearTimeout(timer)
		stopRenames()
		d.remove()
	})
	d.addEventListener('click', (e) => e.target === d && close())

	const select = (i: number) => {
		rows[selected]?.el.classList.remove('selected')
		selected = Math.max(0, Math.min(i, rows.length - 1))
		rows[selected]?.el.classList.add('selected')
		rows[selected]?.el.scrollIntoView({ block: 'nearest' })
	}
	const row = (open: () => void, ...children: (Node | string | false | null | undefined)[]) => {
		const el = h('div', { class: 'quick-row', role: 'option' }, ...children)
		const i = rows.length
		rows.push({ el, open })
		el.addEventListener('click', () => {
			close()
			open()
		})
		el.addEventListener('mousemove', () => i !== selected && select(i))
		return el
	}
	const heading = (text: string) => h('h3', {}, text)
	const channelRow = (id: string) => {
		const c = state.channels[id]
		const unread = c.joined ? c.unreadCount : 0
		return row(
			() => navigate(`/c/${id}`),
			h('span', { class: 'quick-icon' }, '#'),
			h('span', { class: 'quick-text' }, c.name),
			!c.joined && h('span', { class: 'meta' }, copy.notJoined),
			unread > 0 && h('span', { class: 'unread-badge' }, String(unread)),
		)
	}
	const personRow = (u: User) => {
		const face = avatar()
		paintAvatar(face, u)
		return row(
			() => openProfile(u.username),
			face,
			h('span', { class: 'quick-text' }, nameOf(u)),
			u.displayName && h('span', { class: 'meta' }, `@${u.username}`),
		)
	}
	const messageRow = (r: SearchResult) => {
		const face = avatar()
		paintAvatar(face, r.message.author)
		const channel = state.channels[r.message.channelId]
		return row(
			() => openHit(r.message),
			face,
			h(
				'span',
				{ class: 'quick-text' },
				h(
					'span',
					{ class: 'meta' },
					[nameOf(r.message.author), channel && `#${channel.name}`, when(r.message.createdAt)]
						.filter(Boolean)
						.join(' · '),
				),
				h('span', { class: 'quick-excerpt' }, ...r.excerpt.map((part, i) => (i % 2 ? h('mark', {}, part) : part))),
			),
		)
	}

	function render(q: string, people: User[] = [], messages: SearchResult[] = []) {
		rows.length = 0
		const parts: Node[] = []
		const all = Object.values(state.channels)
		if (!q) {
			const unread = all.filter((c) => c.joined && (c.unreadCount > 0 || c.markedUnread)).map((c) => c.id)
			const recent = recentChannels().filter((id) => state.channels[id] && !unread.includes(id))
			const fallback = unread.length || recent.length ? [] : all.filter((c) => c.joined).map((c) => c.id)
			if (unread.length) parts.push(heading(copy.unreadChannels), ...unread.map(channelRow))
			if (recent.length) parts.push(heading(copy.recentChannels), ...recent.map(channelRow))
			if (fallback.length) parts.push(heading(copy.channels), ...fallback.map(channelRow))
		} else {
			parts.push(
				row(
					() => showResults(q),
					h('span', { class: 'quick-icon' }, searchIcon()),
					h('span', { class: 'quick-text' }, copy.searchMessagesFor, h('b', {}, q)),
				),
			)
			const key = q.toLowerCase()
			const channels = all
				.filter((c) => c.name.includes(key))
				.sort(
					(a, b) =>
						Number(b.name.startsWith(key)) - Number(a.name.startsWith(key)) ||
						Number(b.joined) - Number(a.joined) ||
						a.name.localeCompare(b.name),
				)
				.slice(0, 5)
			if (channels.length) parts.push(heading(copy.channels), ...channels.map((c) => channelRow(c.id)))
			if (people.length) parts.push(heading(copy.people), ...people.map(personRow))
			if (messages.length) parts.push(heading(copy.messages), ...messages.slice(0, 4).map(messageRow))
		}
		list.replaceChildren(...parts)
		selected = 0
		select(0)
	}

	boxInput.oninput = () => {
		const q = boxInput.value.trim()
		render(q)
		clearTimeout(timer)
		const n = ++asks
		if (!q) return
		timer = setTimeout(async () => {
			const a = await api<Answer>('GET', `/api/search?q=${encodeURIComponent(q)}`).catch(() => null)
			if (a && n === asks && d.open) render(q, a.people, a.results)
		}, 150)
	}
	boxInput.onkeydown = (e) => {
		if (e.key === 'Escape') {
			e.preventDefault()
			close()
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault()
			select(selected + (e.key === 'ArrowDown' ? 1 : -1))
		} else if (e.key === 'Enter' && !e.isComposing) {
			e.preventDefault()
			const r = rows[selected]
			if (!r) return
			close()
			r.open()
		}
	}

	document.body.append(d)
	d.showModal()
	boxInput.value = state.search
	boxInput.dispatchEvent(new Event('input'))
	boxInput.focus()
	boxInput.select()
}

function searchIcon() {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
	svg.setAttribute('viewBox', '0 0 16 16')
	svg.setAttribute('class', 'search-icon')
	svg.setAttribute('aria-hidden', 'true')
	const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
	circle.setAttribute('cx', '7')
	circle.setAttribute('cy', '7')
	circle.setAttribute('r', '4.6')
	circle.setAttribute('fill', 'none')
	circle.setAttribute('stroke', 'currentColor')
	circle.setAttribute('stroke-width', '1.5')
	const stem = document.createElementNS('http://www.w3.org/2000/svg', 'path')
	stem.setAttribute('d', 'm10.5 10.5 3.25 3.25')
	stem.setAttribute('fill', 'none')
	stem.setAttribute('stroke', 'currentColor')
	stem.setAttribute('stroke-width', '1.5')
	stem.setAttribute('stroke-linecap', 'round')
	svg.append(circle, stem)
	return svg
}

export const searchButton = () =>
	h(
		'button',
		{
			type: 'button',
			class: 'quiet search-button',
			'aria-label': copy.searchPlaceholder,
			title: copy.searchPlaceholder,
			onclick: openSearch,
		},
		searchIcon(),
	)

export const when = (iso: string) => {
	const d = new Date(iso)
	return new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
		hour: 'numeric',
		minute: '2-digit',
		hour12: state.clock === 'auto' ? undefined : state.clock === '12',
	}).format(d)
}

function hitView(r: SearchResult) {
	const m = r.message
	const face = avatar()
	paintAvatar(face, m.author)
	const channel = state.channels[m.channelId]
	const open = () => openHit(m)
	return h(
		'button',
		{ type: 'button', class: 'search-hit', onclick: open },
		face,
		h(
			'div',
			{ class: 'search-hit-body' },
			h(
				'div',
				{ class: 'search-hit-meta' },
				h('span', { class: 'nick' }, nameOf(m.author)),
				channel && h('span', { class: 'search-hit-channel' }, `#${channel.name}`),
				m.threadId && h('span', { class: 'search-hit-channel' }, copy.inThread),
				h('time', { datetime: m.createdAt }, when(m.createdAt)),
			),
			h('p', { class: 'search-hit-text' }, ...r.excerpt.map((part, i) => (i % 2 ? h('mark', {}, part) : part))),
		),
	)
}

type Answer = { results: SearchResult[]; total: number; next: number | null; people: User[] }

// The results page. Asks again 250 ms after the last keystroke and drops answers for older text.
export function searchView() {
	const title = h('h1', {})
	const count = h('span', { class: 'meta' })
	const results = h('div', { class: 'search-results' })
	const status = h('p', { class: 'empty' })
	const scroller = h('div', { class: 'search-scroll' }, results, status)
	let asked = ''
	let next: number | null = null
	let loading = false
	let timer: ReturnType<typeof setTimeout> | undefined
	let hits: SearchResult[] = []
	bind(
		() => state.clock,
		() => results.replaceChildren(...hits.map(hitView)),
	)
	// Only the latest request may show its answer.
	let request = 0
	const page = (q: string, offset: number) =>
		api<Answer>('GET', `/api/search?q=${encodeURIComponent(q)}&offset=${offset}`)

	async function load(q: string, offset: number) {
		const n = ++request
		loading = true
		try {
			const a = await page(q, offset)
			if (n !== request) return
			if (!offset) {
				hits = []
				results.replaceChildren()
				scroller.scrollTop = 0
			}
			hits.push(...a.results)
			results.append(...a.results.map(hitView))
			show(q, a)
		} catch (e) {
			if (n === request) status.textContent = (e as Error).message
		} finally {
			if (n === request) loading = false
		}
	}
	function show(q: string, a: Answer) {
		next = a.next
		count.textContent = copy.searchCount(a.total)
		status.textContent = a.total ? '' : copy.searchNone(q)
	}

	// A rename changes names, mentions and matches, so ask again for as many results as are shown, in place.
	bind(
		() => state.renames,
		async (r) => {
			if (!r || !asked) return
			const n = ++request
			const q = asked
			loading = true
			try {
				const got: SearchResult[] = []
				let a = await page(q, 0)
				got.push(...a.results)
				while (a.next !== null && got.length < hits.length) {
					a = await page(q, a.next)
					got.push(...a.results)
				}
				if (n !== request) return
				hits = got
				results.replaceChildren(...hits.map(hitView))
				show(q, a)
			} catch {
				// The shown results stay; the next search asks again.
			} finally {
				if (n === request) loading = false
			}
		},
	)

	bind(
		() => state.search.trim(),
		(q) => {
			title.replaceChildren(copy.resultsFor, h('b', {}, q))
			title.hidden = !q
			clearTimeout(timer)
			if (!q) {
				request++
				asked = ''
				next = null
				hits = []
				results.replaceChildren()
				count.textContent = status.textContent = ''
				return
			}
			timer = setTimeout(() => {
				asked = q
				next = null
				load(q, 0)
			}, 250)
		},
	)
	scroller.addEventListener('scroll', () => {
		if (next !== null && !loading && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 400)
			load(asked, next)
	})
	const head = h(
		'header',
		{},
		h(
			'button',
			{ type: 'button', class: 'quiet back search-back', 'aria-label': copy.back, onclick: leave },
			chevronLeftIcon(),
		),
		searchInput,
	)
	onHeaderTopTap(head, topJump(scroller))
	return h('section', { class: 'search-view' }, head, h('div', { class: 'search-summary' }, title, count), scroller)
}
