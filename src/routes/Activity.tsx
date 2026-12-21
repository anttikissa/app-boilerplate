// The inbox for mentions and replies, with one reading position per history entry.
import { createEffect, createSignal, For, onSettled, untrack } from 'solid-js'
import { type ActivityItem, nameOf } from '../../shared/chat'
import { customEmojiNameOf } from '../../shared/rules'
import { api } from '../api'
import Hit from '../components/Hit'
import SearchButton from '../components/SearchButton'
import { copy } from '../copy'
import { onHeaderTopTap, topJump } from '../lib/dom'
import { when } from '../lib/search'
import { navigateToMessage, state } from '../state'
import BackIcon from '../components/BackIcon'
import './Activity.css'

const filterKeys = ['all', 'mentions', 'threads', 'unreads'] as const
const keyOf = (item: ActivityItem) =>
	item.reaction ? `${item.id}-${item.author.id}-${item.reaction}` : item.names.length ? item.threadId! : item.id

export default function Activity() {
	let scroll!: HTMLDivElement
	let list!: HTMLDivElement
	let head!: HTMLElement
	// The URL's query owns the filters; the loaded list is server data the store does not hold.
	const [query, setQuery] = createSignal(location.search)
	const [items, setItems] = createSignal<ActivityItem[]>([])
	const [status, setStatus] = createSignal('')
	const params = () => new URLSearchParams(query())
	let request = 0

	function save() {
		if (!scroll.clientHeight || state.path !== '/activity') return
		history.replaceState({ ...history.state, activityTop: scroll.scrollTop }, '')
	}

	// Keeps the first visible row in place when the list reloads, else restores the saved position.
	function show(next: ActivityItem[]) {
		const top = scroll.scrollTop
		const y = scroll.getBoundingClientRect().top
		const old = top
			? ([...list.children].find((el) => el.getBoundingClientRect().bottom > y) as HTMLElement | undefined)
			: undefined
		const offset = old?.getBoundingClientRect().top
		setItems(next)
		requestAnimationFrame(() => {
			const anchor = old && list.querySelector('[data-key="' + CSS.escape(old.dataset.key!) + '"]')
			if (anchor && offset !== undefined) scroll.scrollTop += anchor.getBoundingClientRect().top - offset
			else scroll.scrollTop = top || history.state?.activityTop || 0
		})
	}

	async function load() {
		const n = ++request
		const q = untrack(query)
		if (!untrack(items).length) setStatus(copy.loadingActivity)
		try {
			const result = await api<{ items: ActivityItem[] }>('GET', '/api/activity' + q)
			if (n !== request || !scroll.isConnected) return
			setStatus(
				result.items.length ? '' : new URLSearchParams(q).has('unread') ? copy.noUnreadActivity : copy.noActivity,
			)
			show(result.items)
		} catch (e) {
			if (n === request) setStatus((e as Error).message)
		}
	}

	function pick(key: (typeof filterKeys)[number]) {
		const p = params()
		const active = key === 'unreads' ? p.has('unread') : (p.get('filter') ?? 'all') === key
		if (key === 'unreads') active ? p.delete('unread') : p.set('unread', '1')
		else if (active) return
		else if (key === 'all') p.delete('filter')
		else p.set('filter', key)
		history.replaceState(null, '', '/activity' + (p.size ? '?' + p : ''))
		setItems([])
		setQuery(location.search)
	}

	onSettled(() => {
		scroll.scrollTop = history.state?.activityTop ?? 0
	})
	createEffect(
		() => [query(), state.badge, state.activityVersion, state.renames] as const,
		() => void load(),
	)

	const emoji = (item: ActivityItem) => {
		const custom = item.reaction && customEmojiNameOf(item.reaction)
		const file = custom && Object.hasOwn(state.customEmoji, custom) && state.customEmoji[custom]
		return file ? (
			<img class="custom-emoji" src={`/files/${file}`} alt={item.reaction!} loading="lazy" />
		) : (
			item.reaction
		)
	}

	const view = (
		<section class="Activity">
			<header ref={head}>
				<a href="/" class="back" aria-label={copy.backToChannels}>
					<BackIcon />
				</a>
				<h1>
					<b>{copy.activity}</b>
				</h1>
				<SearchButton />
			</header>
			<div class="filters">
				<For each={filterKeys}>
					{(key) => {
						const active = () =>
							key === 'unreads' ? params().has('unread') : (params().get('filter') ?? 'all') === key
						return (
							<button
								type="button"
								aria-pressed={active() ? 'true' : 'false'}
								class={{ primary: active() }}
								onClick={() => pick(key)}
							>
								{copy[key]}
							</button>
						)
					}}
				</For>
			</div>
			<div class="scroll" ref={scroll} onScrollEnd={save}>
				<div class="results" ref={list}>
					<For each={items()}>
						{(item) => (
							<Hit
								class={['item', { unread: !!item.firstUnread }]}
								key={keyOf(item)}
								author={item.author}
								onClick={() => {
									save()
									void navigateToMessage(item.channelId, item.firstUnread ?? item.id, item.threadId)
								}}
								meta={
									<>
										<span class="name">{item.names.join(', ') || nameOf(item.author)}</span>
										{item.createdAt && <time datetime={item.createdAt}>{when(item.createdAt)}</time>}
										{item.firstUnread &&
											(item.names.length ? (
												<span class="unread-badge" role="img" aria-label={copy.unreadMessages(item.unreadCount)}>
													{item.unreadCount}
												</span>
											) : (
												<span class="dot" role="img" aria-label={copy.unreads} />
											))}
									</>
								}
								text={
									<>
										{item.reaction && [copy.reacted, ' ', emoji(item), ': ']}
										{item.preview}
									</>
								}
								channel={
									(item.reaction
										? copy.activityReaction
										: item.names.length
											? copy.activityThread
											: copy.activityMention) +
									' #' +
									state.channels[item.channelId]!.name
								}
							/>
						)}
					</For>
				</div>
				<p class="empty" role="status">
					{status()}
				</p>
			</div>
		</section>
	)
	onHeaderTopTap(head, topJump(scroll, { onLand: save }))
	return view
}
