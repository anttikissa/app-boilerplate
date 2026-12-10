// Hello's message search: the field at the top of the sidebar and the results page that replaces the channel
// view while it has text. Selecting a result opens its message in the channel, however far back it is.
import { nameOf, type SearchResult } from '../shared/chat'
import { api } from './api'
import { avatar, paintAvatar } from './avatar'
import { copy } from './copy'
import { bind, h } from './dom'
import { navigate, setState, showMessage, state } from './state'

export const searching = () => !!state.search.trim()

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
	// The first word adds one Back step; later keystrokes only update it.
	if (state.path === '/search') history.replaceState(history.state, '', url)
	else history.pushState({ search: true }, '', url)
	setState((s) => {
		s.path = '/search'
		s.search = q
		s.profile = null
	})
})
searchInput.addEventListener('keydown', (e) => {
	if (e.key !== 'Escape' || !searchInput.value) return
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

// Cmd+F on macOS and Ctrl+F elsewhere finds in messages instead of the page, while the field is on screen.
const mac = /Mac OS X|iPhone|iPad/.test(navigator.userAgent)
document.addEventListener('keydown', (e) => {
	if (
		e.key.toLowerCase() !== 'f' ||
		e.altKey ||
		e.shiftKey ||
		(mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey)
	)
		return
	if (!searchInput.checkVisibility() || document.querySelector('dialog[open]')) return
	e.preventDefault()
	searchInput.focus()
	searchInput.select()
})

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

export const searchField = () =>
	h('div', { class: 'sidebar-search' }, h('div', { class: 'sidebar-search-box' }, searchIcon(), searchInput))

const when = (iso: string) => {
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
	const open = () => {
		if (m.threadId) {
			navigate(`/c/${m.channelId}/t/${m.threadId}`)
			showMessage(m.channelId, m.id, m.threadId)
		} else {
			navigate(`/c/${m.channelId}`)
			showMessage(m.channelId, m.id)
		}
	}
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

type Answer = { results: SearchResult[]; total: number; next: number | null }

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

	async function load(q: string, offset: number) {
		loading = true
		try {
			const a = await api<Answer>('GET', `/api/search?q=${encodeURIComponent(q)}&offset=${offset}`)
			if (q !== asked) return
			if (!offset) {
				results.replaceChildren()
				scroller.scrollTop = 0
			}
			results.append(...a.results.map(hitView))
			next = a.next
			count.textContent = copy.searchCount(a.total)
			status.textContent = a.total ? '' : copy.searchNone(q)
		} catch (e) {
			if (q === asked) status.textContent = (e as Error).message
		} finally {
			loading = false
		}
	}

	bind(
		() => state.search.trim(),
		(q) => {
			title.replaceChildren(copy.resultsFor, h('b', {}, q))
			clearTimeout(timer)
			if (!q) return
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
	return h('section', { class: 'search-view' }, h('header', {}, title, count), scroller)
}
