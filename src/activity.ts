// The inbox for mentions and replies, with one reading position per history entry.
import { type ActivityItem, nameOf } from '../shared/chat'
import { customEmojiNameOf } from '../shared/rules'
import { api } from './api'
import { avatar, paintAvatar } from './avatar'
import { copy } from './copy'
import { bind, h, onHeaderTopTap, topJump } from './dom'
import { searchButton, when } from './search'
import { navigateToMessage, state } from './state'
import { chevronLeftIcon } from './threads'

export function activityView() {
	const filters = h('div', { class: 'activity-filters' })
	const list = h('div', { class: 'search-results' })
	const status = h('p', { class: 'empty', role: 'status' })
	const scroll = h('div', { class: 'search-scroll' }, list, status)
	const head = h(
		'header',
		{},
		h('a', { href: '/', class: 'back', 'aria-label': copy.backToChannels }, chevronLeftIcon()),
		h('h1', {}, h('b', {}, copy.activity)),
		searchButton(),
	)
	const view = h('section', { class: 'search-view activity' }, head, filters, scroll)
	let items: ActivityItem[] = []
	let request = 0
	let query = ''
	function save() {
		if (!scroll.clientHeight || state.path !== '/activity') return
		history.replaceState({ ...history.state, activityTop: scroll.scrollTop }, '')
	}
	scroll.addEventListener('scrollend', save)
	onHeaderTopTap(head, topJump(scroll, { onLand: save }))
	function row(item: ActivityItem) {
		const face = avatar()
		paintAvatar(face, item.author)
		const open = () => {
			save()
			void navigateToMessage(item.channelId, item.firstUnread ?? item.id, item.threadId)
		}
		const label = item.reaction ? copy.activityReaction : item.names.length ? copy.activityThread : copy.activityMention
		const custom = item.reaction && customEmojiNameOf(item.reaction)
		const file = custom && Object.hasOwn(state.customEmoji, custom) && state.customEmoji[custom]
		const emoji = file
			? h('img', { class: 'custom-emoji', src: `/files/${file}`, alt: item.reaction, loading: 'lazy' })
			: item.reaction
		return h(
			'button',
			{
				class: 'search-hit activity-item' + (item.firstUnread ? ' unread' : ''),
				type: 'button',
				onclick: open,
				'data-key': item.reaction
					? `${item.id}-${item.author.id}-${item.reaction}`
					: item.names.length
						? item.threadId
						: item.id,
			},
			face,
			h(
				'div',
				{ class: 'search-hit-body' },
				h(
					'div',
					{ class: 'search-hit-meta' },
					h('span', { class: 'ch-name' }, item.names.join(', ') || nameOf(item.author)),
					item.createdAt && h('time', { datetime: item.createdAt }, when(item.createdAt)),
					item.firstUnread && h('span', { class: 'activity-dot', role: 'img', 'aria-label': copy.unreads }),
				),
				h('p', { class: 'search-hit-text' }, emoji && [copy.reacted, ' ', emoji, ': '], item.preview),
				h('span', { class: 'search-hit-channel' }, label + ' #' + state.channels[item.channelId]!.name),
			),
		)
	}
	function draw() {
		const top = scroll.scrollTop
		const y = scroll.getBoundingClientRect().top
		const old = top
			? ([...list.children].find((el) => el.getBoundingClientRect().bottom > y) as HTMLElement | undefined)
			: undefined
		const offset = old?.getBoundingClientRect().top
		list.replaceChildren(...items.map(row))
		const anchor = old && list.querySelector('[data-key="' + CSS.escape(old.dataset.key!) + '"]')
		if (anchor && offset !== undefined) scroll.scrollTop += anchor.getBoundingClientRect().top - offset
		else scroll.scrollTop = top || history.state?.activityTop || 0
	}
	async function load() {
		const n = ++request
		if (!items.length) status.textContent = copy.loadingActivity
		try {
			const result = await api<{ items: ActivityItem[] }>('GET', '/api/activity' + query)
			if (n !== request || !view.isConnected) return
			items = result.items
			status.textContent = items.length
				? ''
				: new URLSearchParams(query).has('unread')
					? copy.noUnreadActivity
					: copy.noActivity
			draw()
		} catch (e) {
			if (n === request) status.textContent = (e as Error).message
		}
	}
	function select() {
		query = location.search
		const params = new URLSearchParams(query)
		const current = params.get('filter') ?? 'all'
		filters.replaceChildren(
			...(['all', 'mentions', 'threads', 'unreads'] as const).map((key) => {
				const active = key === 'unreads' ? params.has('unread') : current === key
				const onclick = () => {
					if (key === 'unreads') active ? params.delete('unread') : params.set('unread', '1')
					else if (active) return
					else if (key === 'all') params.delete('filter')
					else params.set('filter', key)
					history.replaceState(null, '', '/activity' + (params.size ? '?' + params : ''))
					items = []
					list.replaceChildren()
					select()
				}
				return h(
					'button',
					{ type: 'button', 'aria-pressed': String(active), class: active ? 'primary' : '', onclick },
					copy[key],
				)
			}),
		)
		void load()
	}
	bind(
		() => [state.badge, state.activityVersion, state.renames] as const,
		() => {
			if (view.isConnected) void load()
		},
	)
	bind(
		() => [state.clock, state.customEmojiVersion] as const,
		() => {
			if (items.length && view.isConnected) draw()
		},
	)
	return {
		mount(content: HTMLElement) {
			if (query !== location.search) {
				items = []
				list.replaceChildren()
			}
			content.append(view)
			scroll.scrollTop = history.state?.activityTop ?? 0
			select()
		},
	}
}
