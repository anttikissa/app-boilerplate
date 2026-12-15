// The search results page. Asks again 250 ms after the last keystroke and drops answers for older text.
import { createEffect, createSignal, For, onSettled, Show } from 'solid-js'
import { nameOf, type SearchResult } from '../../shared/chat'
import { api } from '../api'
import Hit, { marked } from '../components/Hit'
import { copy } from '../copy'
import { onHeaderTopTap, topJump } from '../lib/dom'
import { leaveSearch, typeSearch, when } from '../lib/search'
import { navigateToMessage, state } from '../state'
import BackIcon from '../components/BackIcon'
import './Search.css'

type Answer = { results: SearchResult[]; total: number; next: number | null }

export default function Search() {
	let head!: HTMLElement
	let scroller!: HTMLDivElement
	let input!: HTMLInputElement
	// The found messages are server data the store does not hold.
	const [hits, setHits] = createSignal<SearchResult[]>([])
	const [total, setTotal] = createSignal<number>()
	const [status, setStatus] = createSignal('')
	let asked = ''
	let next: number | null = null
	let loading = false
	let timer: ReturnType<typeof setTimeout> | undefined
	// Only the latest request may show its answer.
	let request = 0
	const page = (q: string, offset: number) =>
		api<Answer>('GET', `/api/search?q=${encodeURIComponent(q)}&offset=${offset}`)
	const q = () => state.search.trim()

	function show(text: string, a: Answer) {
		next = a.next
		setTotal(a.total)
		setStatus(a.total ? '' : copy.searchNone(text))
	}

	async function load(text: string, offset: number) {
		const n = ++request
		loading = true
		try {
			const a = await page(text, offset)
			if (n !== request) return
			if (!offset) scroller.scrollTop = 0
			setHits((h) => (offset ? [...h, ...a.results] : a.results))
			show(text, a)
		} catch (e) {
			if (n === request) setStatus((e as Error).message)
		} finally {
			if (n === request) loading = false
		}
	}

	createEffect(q, (text) => {
		clearTimeout(timer)
		if (!text) {
			request++
			asked = ''
			next = null
			setHits([])
			setTotal(undefined)
			setStatus('')
			return
		}
		timer = setTimeout(() => {
			asked = text
			next = null
			void load(text, 0)
		}, 250)
	})

	// A rename changes names, mentions and matches, so ask again for as many results as are shown, in place.
	createEffect(
		() => state.renames,
		(r) => void refresh(r),
	)
	async function refresh(r: number) {
		if (!r || !asked) return
		const n = ++request
		const text = asked
		const shown = hits().length
		loading = true
		try {
			const got: SearchResult[] = []
			let a = await page(text, 0)
			got.push(...a.results)
			while (a.next !== null && got.length < shown) {
				a = await page(text, a.next)
				got.push(...a.results)
			}
			if (n !== request) return
			setHits(got)
			show(text, a)
		} catch {
			// The shown results stay; the next search asks again.
		} finally {
			if (n === request) loading = false
		}
	}

	onSettled(() => {
		return () => clearTimeout(timer)
	})

	const view = (
		<section class="Search">
			<header ref={head}>
				<button type="button" class="quiet back" aria-label={copy.back} onClick={leaveSearch}>
					<BackIcon />
				</button>
				<input
					ref={input}
					type="search"
					class="search-field"
					placeholder={copy.searchPlaceholder}
					aria-label={copy.searchPlaceholder}
					autocomplete="off"
					enterkeyhint="search"
					value={state.search}
					onInput={(e) => typeSearch(e.currentTarget.value)}
					onKeyDown={(e) => {
						if (e.key !== 'Escape') return
						e.preventDefault()
						leaveSearch()
					}}
				/>
			</header>
			<div class="summary">
				<Show when={q()}>
					<h1>
						{copy.resultsFor}
						<b>{q()}</b>
					</h1>
				</Show>
				<span class="meta">{total() === undefined ? '' : copy.searchCount(total()!)}</span>
			</div>
			<div
				class="scroll"
				ref={scroller}
				onScroll={() => {
					if (next !== null && !loading && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 400)
						void load(asked, next)
				}}
			>
				<div class="results">
					<For each={hits()}>
						{(r) => {
							const m = r.message
							return (
								<Hit
									author={m.author}
									onClick={() => void navigateToMessage(m.channelId, m.id, m.threadId)}
									meta={
										<>
											<span class="nick">{nameOf(m.author)}</span>
											{state.channels[m.channelId] && <span class="channel">#{state.channels[m.channelId]!.name}</span>}
											{m.threadId && <span class="channel">{copy.inThread}</span>}
											<time datetime={m.createdAt}>{when(m.createdAt)}</time>
										</>
									}
									text={marked(r.excerpt)}
								/>
							)
						}}
					</For>
				</div>
				<p class="empty">{status()}</p>
			</div>
		</section>
	)
	onHeaderTopTap(head, topJump(scroller))
	return view
}
