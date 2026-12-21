// Mirrors the Slack channels one person is in, read-only: 90 days of history at first, then live changes
// over Slack's real-time WebSocket. It signs in as that person with their web session (SLACK_TOKEN, an
// xoxc- token, and the d and dbd cookies SLACK_COOKIE and SLACK_DBD), as their own browser does.
import { existsSync, readFileSync } from 'node:fs'
import { apiCall } from '../../server/apiUsage'
import { imageInfo, maxEmojiBytes, maxFileBytes, photoSizes } from '../../server/files'
import { config } from '../../server/config'
import { fail } from '../../server/http'
import { mentionPattern, urlSpans, type Attachment, type Preview } from '../../shared/chat'
import type { Plugin } from '../../server/plugins'
import { customEmojiNamePattern } from '../../shared/rules'
import { refreshSessionInBrowser } from './browser'
import {
	applySetCookies,
	buildCookieHeader,
	cleanSecret,
	refreshTokenFromCookie,
	saveSlackSessionToEnv,
	type SlackSession,
	slackUserAgent,
	workspaceFromUrl,
} from './session'

type SlackUser = {
	id: string
	name: string
	deleted?: boolean
	tz?: string
	profile: {
		display_name?: string
		real_name?: string
		title?: string
		image_72?: string
		image_512?: string
		image_1024?: string
		avatar_hash?: string
	}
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
	files?: SlackFile[]
	attachments?: SlackUnfurl[]
	edited?: { ts: string }
	reactions?: { name: string; users: string[] }[]
	reply_count?: number
}
type SlackChannel = { id: string; name: string; created: number; is_archived?: boolean }
type SlackUnfurl = {
	from_url?: string
	original_url?: string
	title?: string
	title_link?: string
	service_name?: string
	text?: string
	image_url?: string
	thumb_url?: string
}
type SlackFile = { id?: string; name?: string; title?: string; size?: number; mode?: string; url_private?: string }

const week = 7 * 24 * 3600 * 1000
const historyWindow = 90 * 24 * 3600 * 1000
const userAgent = slackUserAgent
const emoji = new Map(
	readFileSync(new URL('emoji.txt', import.meta.url), 'utf8')
		.split('\n')
		.filter(Boolean)
		.map((line) => line.split(' ') as [string, string]),
)
const slackName = new Map([...emoji].reverse().map(([name, char]) => [char, name]))
const ms = (ts: string) => Math.round(Number(ts) * 1000)
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const stripUrl = (s: string) =>
	s
		.replace(/^https?:\/\//i, '')
		.replace(/^www\./i, '')
		.replace(/\/+$/, '')

function isRedundantLinkLabel(url: string, label: string) {
	if (!/^https?:\/\//i.test(url)) return false
	const u = stripUrl(url)
	const l = stripUrl(label)
	if (l === u) return true
	const prefix = label.endsWith('...')
		? stripUrl(label.slice(0, -3))
		: label.endsWith('…')
			? stripUrl(label.slice(0, -1))
			: null
	return !!prefix && prefix.length >= 4 && u.startsWith(prefix)
}

// Slack markup as plain text: <@U1> as @username, <#C1|name> as #name, links without redundant URL labels.
export function formatSlackText(
	raw: string,
	opts: {
		user: (id: string) => string | null
		channel: (id: string) => string | null
		emoji?: (name: string) => string | undefined
		files?: { name?: string; title?: string }[]
	},
) {
	const emojiOf = opts.emoji ?? ((name: string) => toEmoji(name.toLowerCase()))
	const body = raw
		.replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id) => `@${opts.user(id) || id}`)
		.replace(/<#([A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id, label) => `#${opts.channel(id) || label || id}`)
		.replace(/<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>/g, (_, name) => name || '@group')
		.replace(/<!date\^[^|>]*\|([^>]*)>/g, '$1')
		.replace(/<!([a-z]+)(?:\|[^>]*)?>/g, '@$1')
		.replace(/<([^|>]+)\|([^>]*)>/g, (_, url, label) => {
			if (!label) return url
			const u = unescape(url)
			const l = unescape(label)
			if (l === u.replace(/^mailto:/, '')) return label
			return isRedundantLinkLabel(u, l) ? url : `${label} (${url})`
		})
		.replace(/<([^>]+)>/g, '$1')
		.replace(/:([a-zA-Z0-9_+'-]+(?:::skin-tone-\d)?):/g, (all, name) => emojiOf(name) ?? all)
	const files = (opts.files ?? []).map((f) => `📎 ${f.title || f.name || 'file'}`)
	return unescape([body, ...files].filter(Boolean).join('\n'))
}

// Links to mirrored Slack channels, threads and messages as links to their copies here; links to anything
// else stay.
export function localSlackLinks(text: string, local: (externalId: string) => string | null, origin: string) {
	return text.replace(
		/https:\/\/[a-z0-9-]+\.slack\.com\/archives\/([A-Z0-9]+)(?:\/p(\d{10})(\d{6}))?(?:\?[\w.=&%-]*[\w=&%-])?/g,
		(url, ch, sec, frac) => {
			const channel = local(ch)
			if (!channel) return url
			const root = new URL(url).searchParams.get('thread_ts')
			const thread = root && local(`${ch}/${root}`)
			const message = sec && local(`${ch}/${sec}.${frac}`)
			const path = thread ? `/c/${channel}/t/${thread}` : `/c/${channel}`
			return `${origin}${path}${message && message !== thread ? `?m=${message}` : ''}`
		},
	)
}

// Collapses previously mirrored redundant "example.com/a (https://example.com/a/)" links to the bare URL.
export function collapseRedundantLinks(text: string) {
	return text.replace(/(?<![\w/.:])([^\s(]+) \((https?:\/\/[^)\s]+)\)/g, (all, label, url) =>
		isRedundantLinkLabel(url, label) ? url : all,
	)
}

// A Slack emoji name, such as +1::skin-tone-2, as Unicode; undefined for custom workspace emoji.
function toEmoji(name: string) {
	const [base, tone] = name.split('::')
	const e = emoji.get(base)
	return e && tone ? e + (emoji.get(tone) ?? '') : e
}

// Only fetch custom emoji images from Slack's HTTPS CDN, with no credentials in the URL.
export function isAllowedSlackEmojiUrl(raw: string) {
	try {
		const u = new URL(raw)
		return (
			u.protocol === 'https:' &&
			!u.username &&
			!u.password &&
			(u.hostname === 'slack-edge.com' || u.hostname.endsWith('.slack-edge.com'))
		)
	} catch {
		return false
	}
}

export type ResolvedSlackEmoji = { kind: 'unicode'; value: string } | { kind: 'custom'; name: string; url: string }

// Resolves a Slack emoji name (standard Unicode, skin-toned standard, custom image, or alias chain).
export function resolveSlackEmoji(rawName: string, catalog: ReadonlyMap<string, string>): ResolvedSlackEmoji | null {
	const lower = rawName.toLowerCase()
	const direct = toEmoji(lower)
	if (direct) return { kind: 'unicode', value: direct }
	const [rawBase, tone] = lower.split('::')
	let cur = rawBase
	const seen = new Set<string>()
	for (let hops = 0; hops < 8; hops++) {
		if (!cur || seen.has(cur)) return null
		seen.add(cur)
		const val = catalog.get(cur)
		if (!val) {
			const u = toEmoji(tone ? `${cur}::${tone}` : cur)
			return u ? { kind: 'unicode', value: u } : null
		}
		if (val.startsWith('alias:')) {
			cur = val.slice('alias:'.length).toLowerCase()
			continue
		}
		if (customEmojiNamePattern.test(rawBase) && isAllowedSlackEmojiUrl(val))
			return { kind: 'custom', name: rawBase, url: val }
		return null
	}
	return null
}

function slackFetch(operation: string, url: string, init?: RequestInit) {
	return apiCall('Slack', operation, () => fetch(url, init))
}

// Downloads a Slack emoji image without credentials, guarding redirects and capping bytes while reading.
async function downloadEmoji(startUrl: string): Promise<Uint8Array | null> {
	let url = startUrl
	for (let redirects = 0; redirects <= 3; redirects++) {
		if (!isAllowedSlackEmojiUrl(url)) return null
		const res = await slackFetch('emoji.download', url, {
			redirect: 'manual',
			headers: { 'user-agent': userAgent },
			signal: AbortSignal.timeout(15_000),
		})
		if (res.status >= 300 && res.status < 400) {
			const loc = res.headers.get('location')
			if (!loc) return null
			url = new URL(loc, url).href
			continue
		}
		if (!res.ok || !res.body) return null
		const declared = Number(res.headers.get('content-length') ?? 0)
		if (declared > maxEmojiBytes) return null
		const reader = res.body.getReader()
		const chunks: Uint8Array[] = []
		let total = 0
		for (;;) {
			const { done, value } = await reader.read()
			if (done) break
			total += value.byteLength
			if (total > maxEmojiBytes) {
				await reader.cancel().catch(() => {})
				return null
			}
			chunks.push(value)
		}
		const out = new Uint8Array(total)
		let at = 0
		for (const c of chunks) {
			out.set(c, at)
			at += c.byteLength
		}
		return out
	}
	return null
}

export const start: Plugin['start'] = ({ mirror, secret, optionalSecret, data, envPath, log }) => {
	const session: SlackSession = {
		token: cleanSecret(secret('TOKEN')),
		cookie: cleanSecret(secret('COOKIE')),
		dbd: cleanSecret(optionalSecret('DBD')) || undefined,
		workspace: cleanSecret(optionalSecret('WORKSPACE')) || undefined,
	}
	const profileDir = `${data}/browser-profile`
	const cookieHeader = () => buildCookieHeader(session)
	let me = ''
	const people = new Map<string, SlackUser>()
	const channelNames = new Map<string, string | null>()
	let slackEmoji = new Map<string, string>()
	let refreshing: Promise<boolean> | null = null

	function persistSession() {
		if (!envPath) return
		try {
			saveSlackSessionToEnv(envPath, session)
		} catch (e) {
			log(`failed to save refreshed Slack credentials: ${e instanceof Error ? e.message : e}`)
		}
	}

	function applySession(next: SlackSession) {
		session.token = next.token
		session.cookie = next.cookie
		session.dbd = next.dbd
		if (next.workspace) session.workspace = next.workspace
		persistSession()
	}

	// Refreshes expired xoxc tokens via HTTP redirect, falling back to the saved Chromium profile for DBSC dbd renewal.
	function refreshSession(reason: string): Promise<boolean> {
		if (refreshing) return refreshing
		refreshing = (async () => {
			const httpRes = await refreshTokenFromCookie(session, {
				fetch: (url, init) => slackFetch('session.refresh', url, init),
			})
			if (httpRes.status === 'ok') {
				applySession(httpRes.session)
				const changed = [httpRes.tokenChanged && 'token', httpRes.cookieChanged && 'd', httpRes.dbdChanged && 'dbd']
					.filter(Boolean)
					.join(', ')
				log(`refreshed Slack session via HTTP (${changed || 'reverified'}) after ${reason}`)
				return true
			}
			if (httpRes.status === 'rate_limited') {
				await Bun.sleep(httpRes.retryAfterMs)
				return false
			}
			if (existsSync(profileDir) && (httpRes.status === 'blocked' || httpRes.status === 'signed_out')) {
				try {
					const browserRes = await refreshSessionInBrowser(profileDir, session.workspace)
					if (browserRes.status === 'ok') {
						applySession(browserRes.session)
						log(`refreshed Slack session via saved browser profile after ${reason}`)
						return true
					}
					if (browserRes.status === 'captcha') log(browserRes.message)
				} catch (e) {
					log(`browser session refresh failed: ${e instanceof Error ? e.message : e}`)
				}
			}
			return false
		})().finally(() => {
			refreshing = null
		})
		return refreshing
	}

	const isAuthFailure = (reason: string) => /invalid_auth|not_authed|token_expired|token_revoked/.test(reason)

	async function call<T>(method: string, params: Record<string, string | number> = {}): Promise<T> {
		let refreshed = false
		for (;;) {
			const res = await slackFetch(method, `https://slack.com/api/${method}`, {
				method: 'POST',
				headers: { cookie: cookieHeader(), 'user-agent': userAgent },
				body: new URLSearchParams({
					token: session.token,
					...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
				}),
			})
			if (applySetCookies(res.headers, session).changed) persistSession()
			if (res.status === 429) {
				await Bun.sleep(Number(res.headers.get('retry-after') ?? 5) * 1000)
				continue
			}
			if (res.status === 403 && !refreshed) {
				refreshed = true
				if (await refreshSession(`${method} HTTP 403`)) continue
			}
			const raw = await res.text()
			let body: (T & { ok?: boolean; error?: string }) | null = null
			try {
				body = JSON.parse(raw)
			} catch {}
			if (!body || typeof body !== 'object' || !body.ok) {
				const server = res.headers.get('server')
				const reason =
					body?.error ??
					res.headers.get('x-slack-failure') ??
					`HTTP ${res.status}${server ? ` ${server}` : ''} (${raw.length}B)`
				if (isAuthFailure(reason) && !refreshed) {
					refreshed = true
					if (await refreshSession(`${method} ${reason}`)) continue
				}
				if (
					(method === 'chat.postMessage' || method === 'files.completeUploadExternal') &&
					body?.ok === false &&
					body.error &&
					/^(channel_not_found|not_in_channel|is_archived|cannot_reply_to_message|restricted_action(?:_\w+)?|posting_to_channel_denied|no_permission|no_text|msg_too_long)$/.test(
						body.error,
					)
				)
					fail(422, 'upstream_refused', `Slack refused the message (${body.error}).`)
				throw new Error(`${method}: ${reason}`)
			}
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

	// Mirrors a person, updating their names, and their photo when it changed.
	async function user(id: string, botName?: string) {
		const u = await person(id)
		// The "2:" prefix marks photos mirrored in two sizes, so people mirrored with only a small photo get both.
		const hash = `2:${u.profile.avatar_hash ?? ''}`
		const known = mirror.find(id)
		const displayName = botName ?? (u.profile.display_name || u.profile.real_name || u.name)
		const p = u.profile
		const url = known?.meta === hash ? null : p.image_1024 || p.image_512 || p.image_72
		const data = url ? new Uint8Array(await (await slackFetch('avatar.download', url)).arrayBuffer()) : null
		mirror.user({
			id,
			// A bot posts under many names, so it keeps its first one; a failed lookup (name = the id) renames no one.
			names: known && (botName || u.name === id.toLowerCase()) ? [] : [displayName, u.name, u.profile.real_name ?? ''],
			displayName,
			title: u.profile.title,
			timezone: u.tz,
			photo: data?.length ? await photoSizes(data).catch(() => null) : null,
			meta: hash,
		})
	}

	async function channelName(id: string) {
		const known = mirror.name(id)
		if (known) return known
		if (channelNames.has(id)) return channelNames.get(id) ?? null
		const name = await call<{ channel: { name?: string } }>('conversations.info', { channel: id }).then(
			(r) => r.channel.name || null,
			() => null,
		)
		channelNames.set(id, name)
		return name
	}

	function unicodeEmoji(name: string) {
		const r = resolveSlackEmoji(name, slackEmoji)
		return r?.kind === 'unicode' ? r.value : undefined
	}

	function reactionEmoji(name: string) {
		const r = resolveSlackEmoji(name, slackEmoji)
		if (!r) return null
		return r.kind === 'unicode' ? r.value : `:${r.name}:`
	}

	// Downloads a Slack file with the session, or null when it is too large, gone, or Slack answers with a page.
	async function downloadFile(f: SlackFile) {
		if (!f.url_private || new URL(f.url_private).hostname !== 'files.slack.com' || (f.size ?? 0) > maxFileBytes)
			return null
		const res = await slackFetch('files.download', f.url_private, {
			headers: { cookie: cookieHeader(), authorization: `Bearer ${session.token}`, 'user-agent': userAgent },
			signal: AbortSignal.timeout(60_000),
		})
		if (!res.ok || res.headers.get('content-type')?.startsWith('text/html')) return null
		const data = new Uint8Array(await res.arrayBuffer())
		return data.length && data.length <= maxFileBytes ? data : null
	}

	// The message's files saved in this app, and the ones it could not save (shown as names in the text).
	async function files(channel: string, author: string, m: SlackMessage) {
		const saved: Attachment[] = []
		const missing: SlackFile[] = []
		for (const f of m.files ?? []) {
			let a = f.id ? mirror.savedFile(f.id) : null
			if (!a && f.id && f.mode !== 'tombstone') {
				const data = await downloadFile(f).catch(() => null)
				if (data) a = mirror.file(f.id, { name: f.name || f.title || 'file', data, user: author, channel })
			}
			if (a) saved.push(a)
			else missing.push(f)
		}
		return { saved, missing }
	}

	// Downloads a preview image through Slack's image proxy, as Slack's own clients do, so this server never
	// fetches an address a web page chose. Null when over 2 MB or not an image.
	async function downloadPreviewImage(url: string) {
		if (!/^https?:\/\//.test(url)) return null
		const proxied = `https://slack-imgs.com/?c=1&o1=ro&url=${encodeURIComponent(url)}`
		const res = await slackFetch('preview.download', proxied, {
			redirect: 'error',
			headers: { 'user-agent': userAgent },
			signal: AbortSignal.timeout(15_000),
		})
		if (!res.ok || Number(res.headers.get('content-length') ?? 0) > maxEmojiBytes) return null
		const data = new Uint8Array(await res.arrayBuffer())
		return data.length <= maxEmojiBytes && imageInfo(data) ? data : null
	}

	// Slack's link previews (unfurls) as cards, each image saved here once per image URL.
	async function previews(channel: string, author: string, m: SlackMessage) {
		const out: Preview[] = []
		for (const a of m.attachments ?? []) {
			const url = a.from_url || a.original_url || a.title_link
			if (!url || !/^https?:/.test(url) || (!a.title && !a.text)) continue
			const imageUrl = a.image_url || a.thumb_url
			const key = `preview/${channel}/${imageUrl}`
			let image = imageUrl ? mirror.savedFile(key) : null
			if (!image && imageUrl) {
				const data = await downloadPreviewImage(imageUrl).catch(() => null)
				if (data) image = mirror.file(key, { name: 'preview', data, user: author, channel })
			}
			const plain = (s: string, max: number) => formatted(s).slice(0, max)
			out.push({
				url,
				...(a.title && { title: plain(a.title, 300) }),
				...(a.service_name && { site: plain(a.service_name, 100) }),
				...(a.text && { text: plain(a.text, 500) }),
				...(image && { image }),
			})
		}
		return out
	}

	// Slack markup as plain text, resolving referenced people and channels first.
	async function text(m: SlackMessage, missingFiles: SlackFile[] = m.files ?? []) {
		const raw = m.text ?? ''
		const userIds = new Set([...raw.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)].map((x) => x[1]))
		for (const id of userIds) await user(id)
		const channelIds = new Set([...raw.matchAll(/<#([A-Z0-9]+)(?:\|[^>]*)?>/g)].map((x) => x[1]))
		for (const id of channelIds) await channelName(id)
		return formatted(raw, missingFiles)
	}

	// Slack markup as plain text with names known here, and Slack links to mirrored content as links here.
	const formatted = (raw: string, files?: SlackFile[]) =>
		localSlackLinks(
			formatSlackText(raw, {
				user: (id) => mirror.name(id),
				channel: (id) => mirror.name(id) || channelNames.get(id) || null,
				emoji: unicodeEmoji,
				files,
			}),
			local,
			config.origin,
		)
	const local = (externalId: string) => mirror.find(externalId)?.local_id ?? null

	const shown = (m: SlackMessage) =>
		!m.subtype || ['thread_broadcast', 'bot_message', 'file_share', 'me_message', 'tombstone'].includes(m.subtype)

	async function message(channel: string, m: SlackMessage, nonce?: string, live = false) {
		if (!shown(m)) return
		const author = m.user ?? m.bot_id ?? 'B0'
		await user(author, m.user ? undefined : (m.username ?? 'bot'))
		const reactions: { emoji: string; users: string[] }[] = []
		for (const r of m.reactions ?? []) {
			const e = reactionEmoji(r.name)
			if (!e) continue
			for (const u of r.users) await user(u)
			reactions.push({ emoji: e, users: r.users })
		}
		const reply = m.thread_ts && m.thread_ts !== m.ts ? m.thread_ts : null
		if (reply && !mirror.find(`${channel}/${reply}`)) return thread(channel, reply, live ? m.ts : undefined)
		const { saved, missing } = await files(channel, author, m)
		mirror.message({
			id: `${channel}/${m.ts}`,
			channel,
			user: author,
			text: await text(m, missing),
			files: saved,
			previews: await previews(channel, author, m),
			createdAt: ms(m.ts),
			live,
			nonce,
			thread: reply && `${channel}/${reply}`,
			alsoSend: m.subtype === 'thread_broadcast',
			editedAt: m.edited ? ms(m.edited.ts) : null,
			deleted: m.subtype === 'tombstone',
			reactions,
		})
	}

	// A thread's root and every reply.
	async function thread(channel: string, ts: string, liveTs?: string) {
		const [root, ...replies] = await all<SlackMessage>('conversations.replies', 'messages', { channel, ts })
		if (root?.ts !== ts) return
		await message(channel, { ...root, thread_ts: undefined })
		for (const r of replies) await message(channel, r, undefined, r.ts === liveTs)
	}

	// The Slack timestamps between which a channel's history is complete, saved as "last from". From is empty
	// for channels mirrored before the history window grew to 90 days.
	const span = (channel: string) => {
		const [last = '', from = ''] = (mirror.find(channel)?.meta ?? '').split(' ')
		return { last, from }
	}
	const saveSpan = (channel: string, s: { last: string; from: string }) => mirror.note(channel, `${s.last} ${s.from}`)
	const windowStart = () => String((Date.now() - historyWindow) / 1000)
	const needsBackfill = (channel: string) => {
		const { last, from } = span(channel)
		return !!last && (!from || +from > +windowStart())
	}

	// Messages and threads since a Slack timestamp, oldest first.
	async function messagesSince(channel: string, oldest: string) {
		const list = (await all<SlackMessage>('conversations.history', 'messages', { channel, oldest })).reverse()
		for (const m of list) {
			await message(channel, m)
			if (m.reply_count) await thread(channel, m.ts)
		}
		return { count: list.length, last: list.at(-1)?.ts ?? '' }
	}

	// New messages since the channel's last sync, or the history window for a new channel.
	async function history(channel: string) {
		const s = span(channel)
		const start = windowStart()
		const { count, last } = await messagesSince(channel, s.last || start)
		if (last) saveSpan(channel, { last, from: s.from || (s.last ? '' : start) })
		return count
	}

	// Fills in the history window of a channel mirrored with a shorter one. Its read position then follows Slack
	// even backward, once, so channels unread there with older messages are unread here too.
	async function backfill(channel: string) {
		const start = windowStart()
		const { count, last } = await messagesSince(channel, start)
		const s = span(channel)
		saveSpan(channel, { last: +last > +s.last ? last : s.last, from: start })
		mirror.member(channel, me, true)
		await slackRead(channel, false)
		return count
	}

	async function slackRead(channel: string, forwardOnly = true) {
		const info = await call<{ channel: { last_read?: string } }>('conversations.info', { channel }).catch(() => null)
		if (info?.channel.last_read) mirror.setRead(channel, me, ms(info.channel.last_read), forwardOnly)
	}

	function applyThreadRead(channel: string, root: string, last: string, forwardOnly: boolean) {
		if (channel && root && last && Number.isFinite(ms(last)))
			mirror.setThreadRead(`${channel}/${root}`, me, ms(last), forwardOnly)
	}

	async function syncThreadReads() {
		let cursor = ''
		for (;;) {
			const page = await call<{
				threads: { root_msg: { channel: string; ts: string; last_read: string } }[]
				has_more: boolean
				max_ts: string
			}>('subscriptions.thread.getView', {
				limit: 100,
				fetch_threads_state: 'true',
				priority_mode: 'all',
				...(cursor && { current_ts: cursor }),
			})
			for (const { root_msg: root } of page.threads) applyThreadRead(root.channel, root.ts, root.last_read, true)
			if (!page.has_more || !page.max_ts || page.max_ts === cursor || +page.max_ts < +windowStart()) break
			cursor = page.max_ts
		}
	}

	async function follow(c: SlackChannel, liveJoin = false) {
		const joinNow = liveJoin || !!mirror.find(c.id)
		mirror.channel({ id: c.id, name: c.name, createdAt: c.created * 1000 })
		if (joinNow) mirror.member(c.id, me, true)
		const count = await history(c.id)
		mirror.member(c.id, me, true)
		await slackRead(c.id)
		return count
	}

	// Repairs locally resolvable channel refs and redundant "label (url)" pairs without calling Slack.
	function repairLocal() {
		let refs = 0
		for (const m of mirror.messagesMatching('*#[CG][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z]*')) {
			const next = m.text.replace(/(?<![\w/])#([CG][A-Z0-9]{6,})(?![A-Z0-9])/g, (all, id) => {
				const name = mirror.name(id) || channelNames.get(id)
				return name ? `#${name}` : all
			})
			if (next !== m.text) {
				mirror.setText(m.id, next)
				refs++
			}
		}
		let links = 0
		for (const m of mirror.messagesMatching('* (http*://*)*')) {
			const next = collapseRedundantLinks(m.text)
			if (next !== m.text) {
				mirror.setText(m.id, next)
				links++
			}
		}
		for (const m of mirror.messagesMatching('*.slack.com/archives/*')) {
			const next = localSlackLinks(m.text, local, config.origin)
			if (next !== m.text) {
				mirror.setText(m.id, next)
				links++
			}
		}
		let previews = 0
		for (const m of mirror.previewsMatching('*<[h@#!m]*')) {
			const next = m.previews.map((p) => ({
				...p,
				...(p.title && { title: formatted(p.title) }),
				...(p.text && { text: formatted(p.text) }),
			}))
			if (mirror.setPreviews(m.id, next)) previews++
		}
		if (refs || links || previews)
			log(`repaired ${refs} channel refs, ${links} links, ${previews} link previews locally`)
	}

	// One mirrored message as Slack has it now, by its outside id, or undefined.
	async function slackMessage(externalId: string) {
		const [channel, ts] = externalId.split('/')
		const lookup = (method: string) =>
			call<{ messages: SlackMessage[] }>(method, {
				channel,
				ts,
				latest: ts,
				oldest: ts,
				inclusive: 'true',
				limit: 1,
			}).then(
				(r) => r.messages.find((x) => x.ts === ts),
				() => undefined,
			)
		return (await lookup('conversations.history')) ?? (await lookup('conversations.replies'))
	}

	// Resolves remaining raw #C.../#G... channel ids via conversations.info.
	async function repairRemote() {
		let refs = 0
		for (const m of mirror.messagesMatching('*#[CG][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z][0-9A-Z]*')) {
			const ids = new Set([...m.text.matchAll(/(?<![\w/])#([CG][A-Z0-9]{6,})(?![A-Z0-9])/g)].map((x) => x[1]))
			for (const id of ids) await channelName(id)
			const next = m.text.replace(/(?<![\w/])#([CG][A-Z0-9]{6,})(?![A-Z0-9])/g, (all, id) => {
				const name = mirror.name(id) || channelNames.get(id)
				return name ? `#${name}` : all
			})
			if (next !== m.text) {
				mirror.setText(m.id, next)
				refs++
			}
		}
		if (refs) log(`repaired ${refs} channel refs from Slack`)
		let fixed = 0
		for (const m of mirror.messagesMatching('*📎*')) {
			const found = await slackMessage(m.id)
			if (!found?.files?.length) continue
			await message(m.id.split('/')[0], found)
			if (!mirror.messagesMatching('*📎*').some((x) => x.id === m.id)) fixed++
		}
		if (fixed) log(`saved files for ${fixed} messages`)
		if (!previewsBackfilled) {
			previewsBackfilled = true
			// Slack message links mirrored as channel links before message links here existed.
			let relinked = 0
			for (const m of mirror.messagesMatching(`*${config.origin}/c/*`)) {
				if (m.text.includes('?m=')) continue
				const found = await slackMessage(m.id)
				if (!found || !/slack\.com\/archives\/[A-Z0-9]+\/p\d/.test(found.text ?? '')) continue
				await message(m.id.split('/')[0], found)
				relinked++
			}
			if (relinked) log(`refetched ${relinked} messages with Slack message links`)
			const oldest = String((Date.now() - week) / 1000)
			let n = 0
			for (const channel of mirror.ids('c')) {
				if (!channelNames.has(channel)) continue
				for (const m of await all<SlackMessage>('conversations.history', 'messages', { channel, oldest })) {
					if (m.attachments?.length) {
						await message(channel, m)
						n++
					}
					if (m.reply_count)
						for (const r of await all<SlackMessage>('conversations.replies', 'messages', { channel, ts: m.ts }))
							if (r.ts !== m.ts && r.attachments?.length) {
								await message(channel, r)
								n++
							}
				}
			}
			log(`checked link previews on ${n} messages`)
		}
	}
	let previewsBackfilled = false

	// Loads Slack's custom emoji catalog; keeps the previous catalog on failure so chat never stalls.
	async function loadEmojiCatalog() {
		try {
			const { emoji: list } = await call<{ emoji: Record<string, string> }>('emoji.list')
			const next = new Map<string, string>()
			for (const [k, v] of Object.entries(list ?? {})) if (typeof v === 'string') next.set(k.toLowerCase(), v)
			slackEmoji = next
			return true
		} catch (e) {
			log(`emoji.list failed: ${e instanceof Error ? e.message : e}`)
			return false
		}
	}

	// Downloads new or changed custom emoji images once per unique URL; aliases share one file on disk.
	// Single-flight and non-blocking so a large initial workspace catalog never stalls live message events.
	let emojiSync: Promise<void> | null = null
	let emojiSyncAgain = false
	function scheduleEmojiSync() {
		if (emojiSync) {
			emojiSyncAgain = true
			return
		}
		emojiSync = (async () => {
			do {
				emojiSyncAgain = false
				await syncEmojiImages()
			} while (emojiSyncAgain)
		})()
			.catch((e) => log(`custom emoji sync failed: ${e instanceof Error ? e.message : e}`))
			.finally(() => {
				emojiSync = null
			})
	}

	async function syncEmojiImages() {
		const cached = mirror.cachedEmoji()
		const byUrl = new Map<string, string[]>()
		for (const name of slackEmoji.keys()) {
			const resolved = resolveSlackEmoji(name, slackEmoji)
			if (!resolved || resolved.kind !== 'custom') continue
			if (cached.get(resolved.name)?.sourceUrl === resolved.url) continue
			const names = byUrl.get(resolved.url)
			if (names) names.push(resolved.name)
			else byUrl.set(resolved.url, [resolved.name])
		}
		if (!byUrl.size) return
		const jobs = [...byUrl.entries()]
		let saved = 0
		let failed = 0
		let next = 0
		const worker = async () => {
			for (;;) {
				const item = jobs[next++]
				if (!item) return
				const [url, names] = item
				try {
					let file = mirror.emojiByUrl(url)
					if (!file) {
						const data = await downloadEmoji(url)
						if (!data) {
							failed++
							continue
						}
						file = mirror.saveEmoji(names[0], data, url)
						if (!file) {
							failed++
							continue
						}
						saved++
						for (let i = 1; i < names.length; i++) {
							if (mirror.setEmoji(names[i], file, url)) saved++
						}
					} else {
						for (const name of names) {
							if (mirror.setEmoji(name, file, url)) saved++
						}
					}
				} catch {
					failed++
				}
			}
		}
		await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, worker))
		if (saved || failed) log(`cached ${saved} custom emoji${failed ? ` (${failed} skipped)` : ''}`)
	}

	// Makes the mirrored channels and memberships match Slack, then catches up on what changed.
	async function sync() {
		const emojiOk = await loadEmojiCatalog()
		const channels = (
			await all<SlackChannel>('users.conversations', 'channels', {
				types: 'public_channel,private_channel',
				exclude_archived: 'true',
				user: me,
			})
		).filter((c) => !c.is_archived)
		for (const c of channels) channelNames.set(c.id, c.name)
		const now = new Set(channels.map((c) => c.id))
		for (const id of mirror.ids('c')) if (!now.has(id)) mirror.member(id, me, false)
		let count = 0
		for (const c of channels) count += await follow(c)
		await repairRemote()
		log(`synced ${channels.length} channels, ${count} new messages`)
		if (emojiOk) scheduleEmojiSync()
		// Name and photo changes made while disconnected; the list loads outside the queue so live events keep flowing.
		void all<SlackUser>('users.list', 'members', {}).then(
			(list) =>
				run('people', async () => {
					for (const u of list)
						if (mirror.find(u.id)) {
							people.set(u.id, u)
							await user(u.id)
						}
				}),
			(e) => log(`users.list failed: ${e instanceof Error ? e.message : e}`),
		)
		const older = channels.filter((c) => needsBackfill(c.id))
		// One job per channel, so live events wait for at most one channel's history.
		older.forEach((c, i) =>
			run('backfill', async () => {
				if (!needsBackfill(c.id)) return
				log(`backfilled #${c.name}: ${await backfill(c.id)} messages (${i + 1}/${older.length})`)
			}),
		)
		run('thread reads', syncThreadReads)
	}

	// One job at a time, so live events, catch-up and relayed writes never interleave.
	let queue = Promise.resolve()
	const serial = <T>(job: () => Promise<T>) => {
		const p = queue.then(job)
		queue = p.then(
			() => {},
			() => {},
		)
		return p
	}
	const run = (what: string, job: () => Promise<unknown>) =>
		void serial(job).catch((e) => log(`${what} failed: ${e instanceof Error ? e.message : e}`))

	async function event(e: Record<string, any>) {
		const following = (channel: string) => !!mirror.find(channel)
		if (e.type === 'message' && following(e.channel)) {
			if (e.subtype === 'message_deleted') return mirror.deleteMessage(`${e.channel}/${e.deleted_ts}`)
			if (e.subtype === 'message_changed') return message(e.channel, e.message)
			if (e.subtype === 'message_replied') return
			await message(e.channel, e as SlackMessage, undefined, true)
			if (!e.thread_ts) saveSpan(e.channel, { last: e.ts, from: span(e.channel).from })
		} else if ((e.type === 'reaction_added' || e.type === 'reaction_removed') && e.item?.type === 'message') {
			const emoji = reactionEmoji(e.reaction)
			if (!emoji || !following(e.item.channel)) return
			await user(e.user)
			mirror.react(`${e.item.channel}/${e.item.ts}`, e.user, emoji, e.type === 'reaction_added')
		} else if (e.type === 'emoji_changed') {
			if (await loadEmojiCatalog()) scheduleEmojiSync()
		} else if (e.type === 'channel_joined' || e.type === 'group_joined') {
			log(`joined #${e.channel.name}`)
			channelNames.set(e.channel.id, e.channel.name)
			await follow(e.channel, true)
		} else if ((e.type === 'channel_left' || e.type === 'group_left') && following(e.channel)) {
			log(`left ${mirror.name(e.channel)}`)
			mirror.member(e.channel, me, false)
		} else if (e.type === 'channel_rename' && following(e.channel.id)) {
			channelNames.set(e.channel.id, e.channel.name)
			mirror.channel({ id: e.channel.id, name: e.channel.name, createdAt: e.channel.created * 1000 })
		} else if (
			(e.type === 'channel_marked' || e.type === 'group_marked' || e.type === 'im_marked') &&
			following(e.channel)
		) {
			mirror.setRead(e.channel, me, ms(e.ts))
		} else if (e.type === 'thread_marked' && e.subscription) {
			const { channel, thread_ts, last_read } = e.subscription
			applyThreadRead(channel, thread_ts, last_read, false)
		} else if (e.type === 'user_change' && mirror.find(e.user.id)) {
			people.set(e.user.id, e.user)
			await user(e.user.id)
		}
	}

	// Connects to Slack's real-time API, catches up, and reconnects after a drop, waiting longer after each failure.
	async function connect(delay = 1000): Promise<void> {
		try {
			const auth = await call<{ user_id: string; url?: string }>('auth.test')
			me = auth.user_id
			const discovered = workspaceFromUrl(auth.url)
			if (discovered && discovered !== session.workspace) {
				session.workspace = discovered
				persistSession()
			}
			await user(me)
			const { url } = await call<{ url: string }>('rtm.connect')
			const ws = new WebSocket(url, { headers: { cookie: cookieHeader(), 'user-agent': userAgent } } as any)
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
			const signedOut = isAuthFailure(why)
			log(signedOut ? `Slack signed us out (${why}): run plugins/slack/login.ts to sign in again` : why)
			const wait = signedOut ? 600_000 : delay
			setTimeout(() => connect(Math.min(delay * 2, 300_000)), wait)
		}
	}

	repairLocal()
	mirror.onRead((channel, who, message) => {
		if (who !== me) return
		const ts = message.split('/')[1]
		if (ts)
			call('conversations.mark', { channel, ts }).catch((e) =>
				log(`marking ${channel} read failed: ${e instanceof Error ? e.message : e}`),
			)
	})
	mirror.onThreadRead((thread, who, reply, read) => {
		if (who !== me) return
		const [channel, thread_ts] = split(thread)
		const ts = split(reply)[1]
		run('marking thread', () => call('subscriptions.thread.mark', { channel, thread_ts, ts, read: read ? 1 : 0 }))
	})
	// Antti's own writes in a mirrored channel go to Slack as him; the mirror shows them once Slack has them.
	// Each write runs in the event queue, so an older result never overwrites a newer Slack event.
	const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
	// Escapes text for Slack and turns @username of a mirrored person into a Slack mention; URLs stay as they are.
	const outgoing = (text: string) => {
		const urls = urlSpans(text)
		let out = ''
		let at = 0
		for (const m of text.matchAll(mentionPattern)) {
			const end = m.index + m[0].length
			const id = !urls.some((u) => m.index < u.end && end > u.start) && mirror.outsideUser(m[1])
			if (!id) continue
			out += escape(text.slice(at, m.index)) + `<@${id}>`
			at = end
		}
		return out + escape(text.slice(at))
	}
	const fetchOne = async (channel: string, ts: string, nonce?: string) => {
		const one = (method: string) =>
			call<{ messages: SlackMessage[] }>(method, {
				channel,
				ts,
				latest: ts,
				oldest: ts,
				inclusive: 'true',
				limit: 1,
			}).then((r) => r.messages.find((x) => x.ts === ts))
		const m = (await one('conversations.history')) ?? (await one('conversations.replies'))
		if (!m) throw new Error(`Slack has no message ${channel}/${ts}`)
		await message(channel, m, nonce)
	}
	// The ts of the message that shares an uploaded file; Slack fills it in shortly after the upload.
	const sharedTs = async (file: string, channel: string) => {
		for (let i = 0; i < 20; i++) {
			const { file: f } = await call<{ file: { shares?: Record<string, Record<string, { ts: string }[]>> } }>(
				'files.info',
				{ file },
			)
			const ts = f.shares?.public?.[channel]?.[0]?.ts ?? f.shares?.private?.[channel]?.[0]?.ts
			if (ts) return ts
			await Bun.sleep(500)
		}
		throw new Error(`Slack did not share file ${file}`)
	}
	// Slack names an emoji with a skin tone as name::skin-tone-N.
	const nameOf = (e: string) => {
		const custom = e.match(/^:(.+):$/)?.[1]
		if (custom) return custom
		const tone = slackName.get(e.slice(-2))
		if (tone?.startsWith('skin-tone-')) {
			const base = slackName.get(e.slice(0, -2))
			return base && `${base}::${tone}`
		}
		return slackName.get(e)
	}
	const split = (id: string) => id.split('/') as [string, string]
	mirror.relay({
		can: (channel, who) => !!me && who === me && !!mirror.find(channel),
		post: (channel, text, files, thread, alsoSend, nonce) =>
			serial(async () => {
				const threadTs = thread && split(thread)[1]
				let ts: string
				if (files.length) {
					const ids = []
					for (const f of files) {
						const u = await call<{ upload_url: string; file_id: string }>('files.getUploadURLExternal', {
							filename: f.name,
							length: f.data.length,
						})
						const up = await slackFetch('files.upload', u.upload_url, { method: 'POST', body: f.data })
						if (!up.ok) throw new Error(`upload failed with ${up.status}`)
						ids.push({ id: u.file_id, title: f.name })
					}
					await call('files.completeUploadExternal', {
						files: JSON.stringify(ids),
						channel_id: channel,
						...(text && { initial_comment: outgoing(text) }),
						...(threadTs && { thread_ts: threadTs }),
					})
					ts = await sharedTs(ids[0].id, channel)
					await fetchOne(channel, ts, nonce)
				} else {
					const r = await call<{ ts: string; message: SlackMessage }>('chat.postMessage', {
						channel,
						text: outgoing(text),
						...(threadTs && { thread_ts: threadTs, reply_broadcast: String(alsoSend) }),
					})
					ts = r.ts
					await message(channel, { ...r.message, ts }, nonce)
				}
				return `${channel}/${ts}`
			}),
		edit: (id, text) =>
			serial(async () => {
				const [channel, ts] = split(id)
				await call('chat.update', { channel, ts, text: outgoing(text) })
				await fetchOne(channel, ts)
			}),
		remove: (id) =>
			serial(async () => {
				const [channel, ts] = split(id)
				await call('chat.delete', { channel, ts })
				mirror.deleteMessage(id)
			}),
		react: (id, e, on) =>
			serial(async () => {
				const [channel, timestamp] = split(id)
				const name = nameOf(e)
				if (!name) throw new Error(`no Slack name for ${e}`)
				await call(on ? 'reactions.add' : 'reactions.remove', { channel, timestamp, name }).catch((x) => {
					if (!/already_reacted|no_reaction/.test(String(x?.message ?? x))) throw x
				})
				mirror.react(id, me, e, on)
			}),
	})
	void connect()
}
