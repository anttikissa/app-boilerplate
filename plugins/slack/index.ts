// Mirrors the Slack channels one person is in, read-only: a week of history at first, then live changes
// over Slack's real-time WebSocket. It signs in as that person with their web session (SLACK_TOKEN, an
// xoxc- token, and the d and dbd cookies SLACK_COOKIE and SLACK_DBD), as their own browser does.
import { readFileSync } from 'node:fs'
import type { Plugin } from '../../server/plugins'

type SlackUser = {
	id: string
	name: string
	deleted?: boolean
	tz?: string
	profile: { display_name?: string; real_name?: string; title?: string; image_72?: string; avatar_hash?: string }
}
type SlackMessage = {
	type?: string
	subtype?: string
	ts: string
	thread_ts?: string
	user?: string
	bot_id?: string
	username?: string
	text?: string
	files?: { name?: string; title?: string }[]
	edited?: { ts: string }
	reactions?: { name: string; users: string[] }[]
	reply_count?: number
}
type SlackChannel = { id: string; name: string; created: number; is_archived?: boolean }

const week = 7 * 24 * 3600 * 1000
const userAgent =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
const emoji = new Map(
	readFileSync(new URL('emoji.txt', import.meta.url), 'utf8')
		.split('\n')
		.filter(Boolean)
		.map((line) => line.split(' ') as [string, string]),
)
const ms = (ts: string) => Math.round(Number(ts) * 1000)
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

// A Slack emoji name, such as +1::skin-tone-2, as Unicode; undefined for custom workspace emoji.
function toEmoji(name: string) {
	const [base, tone] = name.split('::')
	const e = emoji.get(base)
	return e && tone ? e + (emoji.get(tone) ?? '') : e
}

export const start: Plugin['start'] = ({ mirror, secret, log }) => {
	const clean = (s: string) => s.trim().replace(/^['"]|['"]$/g, '')
	const token = clean(secret('TOKEN'))
	const cookie = `d=${clean(secret('COOKIE'))}; dbd=${clean(secret('DBD'))}`
	let me = ''
	const people = new Map<string, SlackUser>()

	async function call<T>(method: string, params: Record<string, string | number> = {}): Promise<T> {
		for (;;) {
			const res = await fetch(`https://slack.com/api/${method}`, {
				method: 'POST',
				headers: { cookie, 'user-agent': userAgent },
				body: new URLSearchParams({
					token,
					...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
				}),
			})
			if (res.status === 429) {
				await Bun.sleep(Number(res.headers.get('retry-after') ?? 5) * 1000)
				continue
			}
			const body = (await res.json()) as T & { ok: boolean; error?: string }
			if (!body.ok) throw new Error(`${method}: ${body.error ?? res.status}`)
			return body
		}
	}

	// Every page of a list method, joined.
	async function all<T>(method: string, key: string, params: Record<string, string | number>) {
		const out: T[] = []
		let cursor = ''
		do {
			const page = await call<Record<string, T[]> & { response_metadata?: { next_cursor?: string } }>(method, {
				...params,
				limit: 200,
				...(cursor && { cursor }),
			})
			out.push(...page[key])
			cursor = page.response_metadata?.next_cursor ?? ''
		} while (cursor)
		return out
	}

	async function person(id: string) {
		let u = people.get(id)
		if (!u) {
			u = id.startsWith('B')
				? { id, name: 'bot', profile: {} }
				: await call<{ user: SlackUser }>('users.info', { user: id }).then(
						(r) => r.user,
						() => ({ id, name: id.toLowerCase(), profile: {} }),
					)
			people.set(id, u)
		}
		return u
	}

	// Mirrors a person when new or when their name or photo changed.
	async function user(id: string, botName?: string) {
		const u = await person(id)
		const hash = u.profile.avatar_hash ?? ''
		const known = mirror.find(id)
		const displayName = botName ?? (u.profile.display_name || u.profile.real_name || u.name)
		if (known && known.meta === hash && !botName) return
		const url = known?.meta === hash ? null : u.profile.image_72
		const data = url ? new Uint8Array(await (await fetch(url)).arrayBuffer()) : null
		mirror.user({
			id,
			names: [displayName, u.name, u.profile.real_name ?? ''],
			displayName,
			title: u.profile.title,
			timezone: u.tz,
			photo: data?.length ? { name: 'photo.png', data } : null,
			meta: hash,
		})
	}

	// Slack markup as plain text: <@U1> as @username, <#C1|name> as #name, links as "label (url)".
	async function text(m: SlackMessage) {
		const ids = [...(m.text ?? '').matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)].map((x) => x[1])
		for (const id of ids) await user(id)
		const body = (m.text ?? '')
			.replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id) => `@${mirror.name(id) ?? id}`)
			.replace(/<#([A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id, name) => `#${mirror.name(id) ?? name ?? id}`)
			.replace(/<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>/g, (_, name) => name ?? '@group')
			.replace(/<!date\^[^|>]*\|([^>]*)>/g, '$1')
			.replace(/<!([a-z]+)(?:\|[^>]*)?>/g, '@$1')
			.replace(/<([^|>]+)\|([^>]+)>/g, (_, url, label) =>
				label === url.replace(/^mailto:/, '') ? label : `${label} (${url})`,
			)
			.replace(/<([^>]+)>/g, '$1')
			.replace(/:([a-z0-9_+'-]+(?:::skin-tone-\d)?):/g, (all, name) => toEmoji(name) ?? all)
		const files = (m.files ?? []).map((f) => `📎 ${f.title || f.name || 'file'}`)
		return unescape([body, ...files].filter(Boolean).join('\n'))
	}

	const shown = (m: SlackMessage) =>
		!m.subtype || ['thread_broadcast', 'bot_message', 'file_share', 'me_message', 'tombstone'].includes(m.subtype)

	async function message(channel: string, m: SlackMessage) {
		if (!shown(m)) return
		const author = m.user ?? m.bot_id ?? 'B0'
		await user(author, m.user ? undefined : (m.username ?? 'bot'))
		const reactions: { emoji: string; users: string[] }[] = []
		for (const r of m.reactions ?? []) {
			const e = toEmoji(r.name)
			if (!e) continue
			for (const u of r.users) await user(u)
			reactions.push({ emoji: e, users: r.users })
		}
		const reply = m.thread_ts && m.thread_ts !== m.ts ? m.thread_ts : null
		if (reply && !mirror.find(`${channel}/${reply}`)) return thread(channel, reply)
		mirror.message({
			id: `${channel}/${m.ts}`,
			channel,
			user: author,
			text: await text(m),
			createdAt: ms(m.ts),
			thread: reply && `${channel}/${reply}`,
			alsoSend: m.subtype === 'thread_broadcast',
			editedAt: m.edited ? ms(m.edited.ts) : null,
			deleted: m.subtype === 'tombstone',
			reactions,
		})
	}

	// A thread's root and every reply.
	async function thread(channel: string, ts: string) {
		const [root, ...replies] = await all<SlackMessage>('conversations.replies', 'messages', { channel, ts })
		if (root?.ts !== ts) return
		await message(channel, { ...root, thread_ts: undefined })
		for (const r of replies) await message(channel, r)
	}

	// New messages since the channel's last sync, or a week of them for a new channel.
	async function history(channel: string) {
		const since = mirror.find(channel)?.meta || String((Date.now() - week) / 1000)
		const list = (await all<SlackMessage>('conversations.history', 'messages', { channel, oldest: since })).reverse()
		for (const m of list) {
			await message(channel, m)
			if (m.reply_count) await thread(channel, m.ts)
		}
		const last = list.at(-1)?.ts
		if (last) mirror.note(channel, last)
		return list.length
	}

	// Mirrors a channel one joined, its history first so it opens with everything read.
	async function follow(c: SlackChannel) {
		mirror.channel({ id: c.id, name: c.name, createdAt: c.created * 1000 })
		const count = await history(c.id)
		mirror.member(c.id, me, true)
		return count
	}

	// Makes the mirrored channels and memberships match Slack, then catches up on what changed.
	async function sync() {
		const channels = (
			await all<SlackChannel>('users.conversations', 'channels', {
				types: 'public_channel,private_channel',
				exclude_archived: 'true',
				user: me,
			})
		).filter((c) => !c.is_archived)
		const now = new Set(channels.map((c) => c.id))
		for (const id of mirror.ids('c')) if (!now.has(id)) mirror.member(id, me, false)
		let count = 0
		for (const c of channels) count += await follow(c)
		log(`synced ${channels.length} channels, ${count} new messages`)
	}

	// One job at a time, so live events and catch-up never interleave.
	let queue = Promise.resolve()
	const run = (what: string, job: () => Promise<unknown>) =>
		void (queue = queue.then(job).then(
			() => {},
			(e) => log(`${what} failed: ${e instanceof Error ? e.message : e}`),
		))

	async function event(e: Record<string, any>) {
		const following = (channel: string) => !!mirror.find(channel)
		if (e.type === 'message' && following(e.channel)) {
			if (e.subtype === 'message_deleted') return mirror.deleteMessage(`${e.channel}/${e.deleted_ts}`)
			if (e.subtype === 'message_changed') return message(e.channel, e.message)
			if (e.subtype === 'message_replied') return
			await message(e.channel, e as SlackMessage)
			if (!e.thread_ts) mirror.note(e.channel, e.ts)
		} else if ((e.type === 'reaction_added' || e.type === 'reaction_removed') && e.item?.type === 'message') {
			const emoji = toEmoji(e.reaction)
			if (!emoji || !following(e.item.channel)) return
			await user(e.user)
			mirror.react(`${e.item.channel}/${e.item.ts}`, e.user, emoji, e.type === 'reaction_added')
		} else if (e.type === 'channel_joined' || e.type === 'group_joined') {
			log(`joined #${e.channel.name}`)
			await follow(e.channel)
		} else if ((e.type === 'channel_left' || e.type === 'group_left') && following(e.channel)) {
			log(`left ${mirror.name(e.channel)}`)
			mirror.member(e.channel, me, false)
		} else if (e.type === 'channel_rename' && following(e.channel.id)) {
			mirror.channel({ id: e.channel.id, name: e.channel.name, createdAt: e.channel.created * 1000 })
		} else if (e.type === 'user_change' && mirror.find(e.user.id)) {
			people.set(e.user.id, e.user)
			await user(e.user.id)
		}
	}

	// Connects to Slack's real-time API, catches up, and reconnects after a drop, waiting longer after each failure.
	async function connect(delay = 1000): Promise<void> {
		try {
			me = (await call<{ user_id: string }>('auth.test')).user_id
			await user(me)
			const { url } = await call<{ url: string }>('rtm.connect')
			const ws = new WebSocket(url, { headers: { cookie, 'user-agent': userAgent } } as any)
			let heard = Date.now()
			const ping = setInterval(() => {
				if (Date.now() - heard > 90_000) ws.close()
				else ws.send(JSON.stringify({ type: 'ping', id: Date.now() }))
			}, 30_000)
			ws.onopen = () => {
				log('connected')
				delay = 1000
				run('sync', sync)
			}
			ws.onmessage = (m) => {
				heard = Date.now()
				const e = JSON.parse(String(m.data))
				if (e.type === 'goodbye') ws.close()
				else run(e.type, () => event(e))
			}
			ws.onclose = () => {
				clearInterval(ping)
				log(`disconnected; reconnecting in ${delay / 1000} s`)
				setTimeout(() => connect(Math.min(delay * 2, 300_000)), delay)
			}
		} catch (e) {
			const why = e instanceof Error ? e.message : String(e)
			const signedOut = /invalid_auth|not_authed|token_revoked/.test(why)
			log(signedOut ? `Slack signed us out (${why}): save a new SLACK_TOKEN, SLACK_COOKIE and SLACK_DBD` : why)
			const wait = signedOut ? 600_000 : delay
			setTimeout(() => connect(Math.min(delay * 2, 300_000)), wait)
		}
	}

	void connect()
}
