// List channels by membership and show live unread counts without replacing existing rows.
import { For, createMemo, createSignal, untrack } from 'solid-js'
import { state, channelOf, shownStatus } from '../state'
import {
	CHANNEL_DIVIDER,
	type ChannelSort,
	nextChannelSort,
	readChannelSort,
	saveChannelSort,
	sidebarChannelKeys,
} from '../lib/channelSort'
import { onHeaderTopTap, topJump } from '../lib/dom'
import { copy } from '../copy'
import Avatar from './Avatar'
import SearchButton from './SearchButton'
import { openAuthModal } from '../routes/Auth'
import './Sidebar.css'
export default function Sidebar(props: { onNew: () => void; onStatus: () => void; lock: () => SVGSVGElement }) {
	let head!: HTMLDivElement, body!: HTMLDivElement, sidebar!: HTMLElement
	// Logging in or out reloads the page, so this holds for the page's life.
	const guest = untrack(() => !state.me)
	const [sort, setSort] = createSignal<ChannelSort>(readChannelSort())
	const sortLabels: Record<ChannelSort, string> = {
		'unread-first': copy.channelSortUnreadFirst,
		mine: copy.channelSortMine,
		all: copy.channelSortAll,
	}
	const sortTip = () => copy.channelSortLabel(sortLabels[sort()], sortLabels[nextChannelSort(sort())])
	const channels = createMemo(() => Object.values(state.channels).sort((a, b) => a.name.localeCompare(b.name)))
	const primary = createMemo(() => (guest ? channels().map((c) => c.id) : sidebarChannelKeys(channels(), sort())))
	const other = createMemo(() =>
		channels()
			.filter((c) => !c.joined)
			.map((c) => c.id),
	)
	const status = () => shownStatus(state.me?.status)
	const release = () => sidebar.querySelector('.pressed')?.classList.remove('pressed')
	function row(id: string) {
		const channel = () => state.channels[id]
		const unread = () => (channel()?.joined ? channel()!.unreadCount : 0)
		const replies = () => (channel()?.joined ? channel()!.threadUnreadCount : 0)
		return (
			<li>
				<a
					href={'/c/' + id}
					class={['channel-link', { 'has-unread': unread() > 0, unjoined: !guest && !channel()?.joined }]}
					aria-current={channelOf(state.path) === id ? 'page' : undefined}
				>
					<span class="ch-prefix">{channel()?.private ? props.lock() : '#'}</span>
					<span class="ch-name">{channel()?.name}</span>
					{unread() > 0 ? (
						<span class="unread-badge" title={copy.unreadMessages(unread())}>
							{unread()}
						</span>
					) : replies() > 0 ? (
						<span class="unread-badge thread-unread-badge" title={copy.unreadReplies(replies())}>
							{replies()}
						</span>
					) : null}
				</a>
			</li>
		)
	}
	const view = (
		<nav
			class="Sidebar"
			ref={sidebar}
			aria-label={copy.channels}
			onPointerDown={(e) => {
				if (e.isPrimary && e.pointerType === 'touch')
					(e.target as Element).closest('.channel-link, .settings-link')?.classList.add('pressed')
			}}
			onPointerUp={release}
			onPointerCancel={release}
		>
			<div class="sidebar-head" ref={head}>
				<img class="brand-icon" src="/icon-32.png" alt="" width={24} height={24} />
				<span class="brand">{copy.appName}</span>
				{import.meta.env.DEV && <span class="dev-pill">{copy.dev}</span>}
				<SearchButton />
			</div>
			<div class="sidebar-body" ref={body}>
				{guest ? (
					<div class="guest-blurb">
						<p>{copy.guestBlurb}</p>
						<div class="guest-links">
							<a href="/about">{copy.about}</a>
							<a href="/privacy">{copy.privacy}</a>
							<a href="/llms.txt">{copy.useApi}</a>
						</div>
					</div>
				) : (
					<a href="/activity" class="settings-link" aria-current={state.path === '/activity' ? 'page' : undefined}>
						{copy.activity}
						<span class="unread-badge" hidden={!state.badge}>
							{state.badge}
						</span>
					</a>
				)}
				<div class="sidebar-section">
					<div class="sidebar-section-head">
						<h2 class="heading">{guest ? copy.publicChannels : copy.channels}</h2>
						<div class="sidebar-section-tools">
							{!guest && (
								<button
									type="button"
									class="quiet channel-sort-btn"
									title={sortTip()}
									aria-label={sortTip()}
									onClick={() => {
										const next = nextChannelSort(sort())
										setSort(next)
										saveChannelSort(next)
									}}
								>
									<svg
										class="sort-icon"
										viewBox="0 0 16 16"
										width="14"
										height="14"
										fill="none"
										stroke="currentColor"
										stroke-width={sort() === 'all' ? '1.5' : '1.6'}
										stroke-linecap="round"
										aria-hidden="true"
									>
										{sort() === 'unread-first' && <circle cx="4" cy="4.5" r="1.8" fill="currentColor" stroke="none" />}
										<path
											d={
												sort() === 'unread-first'
													? 'M8 4.5h5.5M3 8.5h10.5M3 12.5h7.5'
													: sort() === 'mine'
														? 'M3 4.5h10M3 8h10M3 11.5h10'
														: 'M6 3L4.8 13M11.2 3L10 13M3 6.2h10M2.5 10h10'
											}
										/>
									</svg>
									<span>{sortLabels[sort()]}</span>
								</button>
							)}
							<button
								type="button"
								class="quiet new-channel-btn"
								title={copy.newChannel}
								aria-label={copy.newChannel}
								onClick={() => (guest ? openAuthModal(true, copy.guestNewChannelReason) : props.onNew())}
							>
								<svg
									viewBox="0 0 16 16"
									width="14"
									height="14"
									fill="none"
									stroke="currentColor"
									stroke-width="1.8"
									stroke-linecap="round"
									aria-hidden="true"
								>
									<path d="M8 3.25v9.5M3.25 8h9.5" />
								</svg>
							</button>
						</div>
					</div>
					<ul class="channel-list">
						<For each={primary()}>
							{(id) => (id === CHANNEL_DIVIDER ? <li class="list-divider" role="separator" /> : row(id))}
						</For>
					</ul>
				</div>
				{!guest && (
					<div class="sidebar-section" hidden={sort() === 'all' || !other().length}>
						<h2 class="heading">{copy.otherChannels}</h2>
						<ul class="channel-list other">
							<For each={other()}>{row}</For>
						</ul>
					</div>
				)}
			</div>
			{guest ? (
				<div class="sidebar-foot guest-foot">
					<button type="button" class="primary" onClick={() => openAuthModal(true, copy.guestSignUpReason)}>
						{copy.signUp}
					</button>
					<button type="button" class="quiet" onClick={() => openAuthModal(false, copy.guestLogInReason)}>
						{copy.logIn}
					</button>
				</div>
			) : (
				<div class="sidebar-foot">
					<button
						type="button"
						class="me-btn quiet"
						onClick={props.onStatus}
						aria-label={state.me!.username + ', ' + (status() ? copy.statusLabel(status()!.text) : copy.setStatus)}
					>
						<Avatar user={state.me!} class="me-av" />
						<span class="me">
							{state.me!.username}
							{status() ? ' ' + (status()!.emoji ?? '💬') : ''}
						</span>
					</button>
					<a
						href="/settings"
						class="settings-link"
						aria-current={state.path.startsWith('/settings') ? 'page' : undefined}
					>
						{copy.settings}
					</a>
				</div>
			)}
		</nav>
	)
	onHeaderTopTap(head, topJump(body))
	return view
}
