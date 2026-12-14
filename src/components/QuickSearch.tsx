// The quick-search box. Empty, it lists unread and recent channels; with text, it offers the full message search
// first, then matching channels, people, and the best few messages. Arrow keys move the selection; Enter opens it.
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from 'solid-js'
import { nameOf, type SearchResult, type User } from '../../shared/chat'
import { api } from '../api'
import { copy } from '../copy'
import { navigate, navigateToMessage, openProfile, state } from '../state'
import { recentChannels, showResults, when } from '../lib/search'
import Avatar from './Avatar'
import { marked } from './Hit'
import SearchIcon from './SearchIcon'
import './QuickSearch.css'

type Answer = { results: SearchResult[]; people: User[] }
type Row =
	| { kind: 'heading'; text: string }
	| { kind: 'all'; q: string }
	| { kind: 'channel'; id: string }
	| { kind: 'person'; user: User }
	| { kind: 'message'; result: SearchResult }

export default function QuickSearch(props: { onClosed: () => void }) {
	let dialog!: HTMLDialogElement
	let input!: HTMLInputElement
	let list!: HTMLDivElement
	const [q, setQ] = createSignal(state.search.trim())
	// The server's answer for the text it was asked with; only the latest question may show its answer.
	const [answer, setAnswer] = createSignal<Answer & { q: string }>()
	const [selected, setSelected] = createSignal(0)
	let timer: ReturnType<typeof setTimeout> | undefined
	let asks = 0

	function ask(text: string) {
		clearTimeout(timer)
		const n = ++asks
		if (!text) return
		timer = setTimeout(async () => {
			const a = await api<Answer>('GET', `/api/search?q=${encodeURIComponent(text)}`).catch(() => null)
			if (a && n === asks && dialog.open) setAnswer({ ...a, q: text })
		}, 150)
	}

	const rows = createMemo((): Row[] => {
		const text = q()
		const all = Object.values(state.channels)
		const out: Row[] = []
		const group = (heading: string, items: Row[]) =>
			items.length && out.push({ kind: 'heading', text: heading }, ...items)
		if (!text) {
			const unread = all.filter((c) => c.joined && (c.unreadCount > 0 || c.markedUnread)).map((c) => c.id)
			const recent = recentChannels().filter((id) => state.channels[id] && !unread.includes(id))
			const fallback = unread.length || recent.length ? [] : all.filter((c) => c.joined).map((c) => c.id)
			group(
				copy.unreadChannels,
				unread.map((id) => ({ kind: 'channel', id })),
			)
			group(
				copy.recentChannels,
				recent.map((id) => ({ kind: 'channel', id })),
			)
			group(
				copy.channels,
				fallback.map((id) => ({ kind: 'channel', id })),
			)
			return out
		}
		out.push({ kind: 'all', q: text })
		const key = text.toLowerCase()
		const channels = all
			.filter((c) => c.name.includes(key))
			.sort(
				(a, b) =>
					Number(b.name.startsWith(key)) - Number(a.name.startsWith(key)) ||
					Number(b.joined) - Number(a.joined) ||
					a.name.localeCompare(b.name),
			)
			.slice(0, 5)
		group(
			copy.channels,
			channels.map((c) => ({ kind: 'channel', id: c.id })),
		)
		const a = answer()?.q === text ? answer() : undefined
		group(
			copy.people,
			(a?.people ?? []).map((user) => ({ kind: 'person', user })),
		)
		group(
			copy.messages,
			(a?.results ?? []).slice(0, 4).map((result) => ({ kind: 'message', result })),
		)
		return out
	})
	const choices = createMemo(() => rows().filter((r) => r.kind !== 'heading'))

	function open(r: Row) {
		dialog.close()
		if (r.kind === 'all') showResults(r.q)
		else if (r.kind === 'channel') navigate(`/c/${r.id}`)
		else if (r.kind === 'person') openProfile(r.user.username)
		else if (r.kind === 'message')
			void navigateToMessage(r.result.message.channelId, r.result.message.id, r.result.message.threadId)
	}
	const select = (i: number) => setSelected(Math.max(0, Math.min(i, choices().length - 1)))

	createEffect(
		() => [q(), rows().length] as const,
		() => void setSelected(0),
	)
	createEffect(selected, () => list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }))
	// A rename changes names, mentions and matches, so search again.
	createEffect(
		() => state.renames,
		(n) => {
			if (n && dialog.open) ask(untrack(q))
		},
	)

	onSettled(() => {
		dialog.showModal()
		input.value = q()
		input.focus()
		input.select()
		ask(untrack(q))
		return () => clearTimeout(timer)
	})

	return (
		<dialog
			ref={dialog}
			class="QuickSearch"
			aria-label={copy.searchPlaceholder}
			onClose={props.onClosed}
			onClick={(e) => e.target === dialog && dialog.close()}
		>
			<div class="field">
				<SearchIcon />
				<input
					ref={input}
					type="search"
					placeholder={copy.quickSearchPlaceholder}
					aria-label={copy.quickSearchPlaceholder}
					autocomplete="off"
					enterkeyhint="search"
					onInput={(e) => {
						const text = e.currentTarget.value.trim()
						setQ(text)
						ask(text)
					}}
					onKeyDown={(e) => {
						if (e.key === 'Escape') {
							e.preventDefault()
							dialog.close()
						} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
							e.preventDefault()
							select(selected() + (e.key === 'ArrowDown' ? 1 : -1))
						} else if (e.key === 'Enter' && !e.isComposing) {
							e.preventDefault()
							const r = choices()[selected()]
							if (r) open(r)
						}
					}}
				/>
			</div>
			<div class="list" role="listbox" ref={list}>
				<For each={rows()}>
					{(r) => {
						if (r.kind === 'heading') return <h3>{r.text}</h3>
						const i = () => choices().indexOf(r)
						return (
							<div
								class={['row', { selected: i() === selected() }]}
								role="option"
								onClick={() => open(r)}
								onMouseMove={() => i() !== selected() && select(i())}
							>
								<RowBody row={r} />
							</div>
						)
					}}
				</For>
			</div>
		</dialog>
	)
}

function RowBody(props: { row: Row }) {
	const r = props.row
	if (r.kind === 'all')
		return (
			<>
				<span class="icon">
					<SearchIcon />
				</span>
				<span class="text">
					{copy.searchMessagesFor}
					<b>{r.q}</b>
				</span>
			</>
		)
	if (r.kind === 'channel') {
		const c = () => state.channels[r.id]!
		const unread = () => (c().joined ? c().unreadCount : 0)
		return (
			<>
				<span class="icon">#</span>
				<span class="text">{c().name}</span>
				<Show when={!c().joined}>
					<span class="meta">{copy.notJoined}</span>
				</Show>
				<Show when={unread() > 0}>
					<span class="unread-badge">{String(unread())}</span>
				</Show>
			</>
		)
	}
	if (r.kind === 'person')
		return (
			<>
				<Avatar user={r.user} />
				<span class="text">{nameOf(r.user)}</span>
				<Show when={r.user.displayName}>
					<span class="meta">@{r.user.username}</span>
				</Show>
			</>
		)
	if (r.kind !== 'message') return null
	const m = r.result.message
	const channel = state.channels[m.channelId]
	return (
		<>
			<Avatar user={m.author} />
			<span class="text excerpt-row">
				<span class="meta">
					{[nameOf(m.author), channel && `#${channel.name}`, when(m.createdAt)].filter(Boolean).join(' · ')}
				</span>
				<span class="excerpt">{marked(r.result.excerpt)}</span>
			</span>
		</>
	)
}
