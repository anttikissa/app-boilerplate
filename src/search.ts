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
searchInput.addEventListener('input', () => setState((s) => void (s.search = searchInput.value)))
searchInput.addEventListener('keydown', (e) => {
	if (e.key !== 'Escape' || !searchInput.value) return
	e.preventDefault()
	clear()
})

function clear() {
	searchInput.value = ''
	setState((s) => void (s.search = ''))
}

export const searchField = () => h('div', { class: 'sidebar-search' }, searchInput)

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
		clear()
		navigate(`/c/${m.channelId}`)
		showMessage(m.channelId, m.id)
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
