// Search state outside any one screen: the Cmd/Ctrl+F shortcut, the recent-channel list, leaving the results
// page, and the time format search and Activity share.
import { render } from '@solidjs/web'
import { createEffect, createRoot } from 'solid-js'
import QuickSearch from '../components/QuickSearch'
import { channelOf, navigate, setState, slide, state } from '../state'

export const searching = () => state.path === '/search'

// Ends the search: back to the page it started from, or home when the search page was opened directly.
export function leaveSearch() {
	if (state.path !== '/search') return
	if (history.state?.search) history.back()
	else navigate('/', true)
}

// Shows the typed text in the results page, replacing the current entry so typing does not fill history.
export function typeSearch(q: string) {
	if (!q.trim()) return leaveSearch()
	history.replaceState(history.state, '', `/search?q=${encodeURIComponent(q)}`)
	setState((s) => {
		s.path = '/search'
		s.search = q
		s.profile = null
	})
}

// Opens the full results page for the text, adding one Back step from where the search started.
export function showResults(q: string) {
	slide(() => {
		history.pushState({ search: true }, '', `/search?q=${encodeURIComponent(q)}`)
		setState((s) => {
			s.path = '/search'
			s.search = q
			s.profile = null
		})
	})
}

// The channels opened most recently on this device, newest first, for the empty quick-search box.
const recentKey = 'recentChannels'
export const recentChannels = (): string[] => JSON.parse(localStorage.getItem(recentKey) ?? '[]')
createRoot(() =>
	createEffect(
		() => channelOf(state.path),
		(id) => {
			if (id)
				localStorage.setItem(recentKey, JSON.stringify([id, ...recentChannels().filter((c) => c !== id)].slice(0, 8)))
		},
	),
)

// Opens the quick-search box, or selects its text when it is already open.
export function openSearch() {
	const open = document.querySelector<HTMLDialogElement>('dialog.QuickSearch')
	if (open) return open.querySelector('input')?.select()
	const host = document.createElement('div')
	document.body.append(host)
	const dispose = render(
		() =>
			QuickSearch({
				onClosed: () => {
					dispose()
					host.remove()
				},
			}),
		host,
	)
}

// Cmd+F on macOS and Ctrl+F elsewhere finds in messages instead of the page, when no other dialog is open.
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
	if (document.querySelector('dialog[open]:not(.QuickSearch)')) return
	e.preventDefault()
	openSearch()
})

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
