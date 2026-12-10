// Live non-LLM Crumb Oy persona bot runner over Hello's real HTTP + SSE API (ASON wire format).
// Usage: bun seed/crumb/simulator.ts [--url http://localhost:4040] [--data data] [--ambient 90] [--fast] [--dry-run]

import { Database } from 'bun:sqlite'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parse, stringify } from '../../shared/ason'
import type { Change, Channel, Message } from '../../shared/chat'
import { secretId, tid } from '../../shared/tid'
import { PersonaMarkov } from './markov'
import {
	ACTIVE_BOT_NAMES,
	type BotAction,
	createPlannerState,
	PERSONAS,
	type PlannerState,
	planResponses,
	recordBotPost,
} from './personas'

type Options = {
	url: string
	dataDir: string
	tokensFile: string
	ambientSeconds: number
	fast: boolean
	dryRun: boolean
}

function parseArgs(argv: string[]): Options {
	let url = 'http://localhost:4040'
	let dataDir = 'data'
	let tokensFile = ''
	let ambientSeconds = 0
	let fast = false
	let dryRun = false

	for (let i = 0; i < argv.length; i++) {
		const a = argv[i]!
		if (a === '--url' && argv[i + 1]) url = argv[++i]!.replace(/\/+$/, '')
		else if (a === '--data' && argv[i + 1]) dataDir = argv[++i]!
		else if (a === '--tokens' && argv[i + 1]) tokensFile = argv[++i]!
		else if (a === '--ambient' && argv[i + 1]) ambientSeconds = Math.max(10, Number(argv[++i]) || 0)
		else if (a === '--fast') fast = true
		else if (a === '--dry-run') dryRun = true
		else if (a === '--help' || a === '-h') {
			console.log(
				'Usage: bun seed/crumb/simulator.ts [--url http://localhost:4040] [--data data] [--tokens <file>] [--ambient <sec>] [--fast] [--dry-run]',
			)
			process.exit(0)
		}
	}

	return {
		url,
		dataDir,
		tokensFile: tokensFile || `${dataDir}/bot-tokens.ason`,
		ambientSeconds,
		fast,
		dryRun,
	}
}

const clockFmt = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Europe/Helsinki',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hour12: false,
})

const log = (msg: string) => console.log(`${clockFmt.format(new Date())} ${msg}`)
const sha256 = (s: string) => new Bun.CryptoHasher('sha256').update(s).digest('hex')

function openDb(dbPath: string): Database {
	const db = new Database(dbPath)
	db.exec('PRAGMA busy_timeout=5000;')
	db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;')
	return db
}

// Train per-persona Markov models, channel affinities, and reaction palettes strictly from each user's own history.
function trainFromDb(db: Database): { state: PlannerState; channelNames: Map<string, string> } {
	const englishCutoff = Date.parse('2026-07-13T00:00:00Z')
	const users = db
		.query<{ id: string; username: string }, []>('SELECT id, username FROM users')
		.all()
		.filter((u) => ACTIVE_BOT_NAMES.has(u.username))
	const nameById = new Map(users.map((u) => [u.id, u.username]))

	const channelNames = new Map<string, string>()
	for (const c of db.query<{ id: string; name: string }, []>('SELECT id, name FROM channels').all()) {
		channelNames.set(c.id, c.name)
	}

	const allMsgs = new Map<string, string[]>()
	const englishMsgs = new Map<string, string[]>()
	const channelAffinity = new Map<string, Map<string, number>>()
	for (const u of users) {
		allMsgs.set(u.username, [])
		englishMsgs.set(u.username, [])
		channelAffinity.set(u.username, new Map())
	}

	// Single table scan across all messages instead of 35 per-user queries.
	for (const r of db
		.query<{ user_id: string; channel_id: string; text: string; created_at: number }, []>(
			'SELECT user_id, channel_id, text, created_at FROM messages WHERE kind IS NULL AND deleted_at IS NULL',
		)
		.iterate()) {
		const username = nameById.get(r.user_id)
		if (!username) continue
		allMsgs.get(username)!.push(r.text)
		if (r.created_at >= englishCutoff) englishMsgs.get(username)!.push(r.text)
		const chName = channelNames.get(r.channel_id)
		if (chName) {
			const aff = channelAffinity.get(username)!
			aff.set(chName, (aff.get(chName) ?? 0) + 1)
		}
	}

	const learnedReactions = new Map<string, string[]>()
	const reactCounts = new Map<string, Map<string, number>>()
	for (const r of db
		.query<{ user_id: string; emoji: string; n: number }, []>(
			'SELECT user_id, emoji, count(*) AS n FROM reactions GROUP BY user_id, emoji',
		)
		.all()) {
		const username = nameById.get(r.user_id)
		if (!username) continue
		let m = reactCounts.get(username)
		if (!m) {
			m = new Map()
			reactCounts.set(username, m)
		}
		m.set(r.emoji, r.n)
	}
	for (const [username, counts] of reactCounts) {
		learnedReactions.set(
			username,
			[...counts.entries()]
				.sort((a, b) => b[1] - a[1])
				.slice(0, 5)
				.map(([e]) => e),
		)
	}

	const models = new Map<string, PersonaMarkov>()
	let totalTrained = 0
	for (const u of users) {
		const eng = englishMsgs.get(u.username)!
		const corpus = eng.length >= 50 ? eng : allMsgs.get(u.username)!
		models.set(u.username, new PersonaMarkov(u.username, corpus))
		totalTrained += corpus.length
	}

	log(`Trained ${models.size} Crumb persona brains on ${totalTrained.toLocaleString('en-US')} messages.`)
	return { state: createPlannerState(models, channelAffinity, learnedReactions), channelNames }
}

async function apiFetch(
	url: string,
	token: string,
	path: string,
	init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; data: any }> {
	const headers: Record<string, string> = {
		authorization: `Bearer ${token}`,
		accept: 'application/ason',
	}
	let body: string | undefined
	if (init.body !== undefined) {
		headers['content-type'] = 'application/ason'
		body = stringify(init.body, 'short')
	}
	const res = await fetch(`${url}${path}`, { method: init.method ?? 'GET', headers, body })
	const text = await res.text()
	const data = text.trim() ? parse(text) : null
	return { status: res.status, data }
}

// Load cached agent tokens from <data>/bot-tokens.ason, verify them against the running server,
// and mint fresh Hello agent sessions in <data>/app.sqlite for any active bot missing a valid token.
async function ensureTokens(db: Database, opts: Options): Promise<Map<string, string>> {
	const cached: Record<string, string> = {}
	if (existsSync(opts.tokensFile)) {
		try {
			const parsed = parse(readFileSync(opts.tokensFile, 'utf8'))
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
					if (typeof v === 'string') cached[k] = v
				}
			}
		} catch {
			// Rebuild unreadable cache cleanly.
		}
	}

	const users = db
		.query<{ id: string; username: string }, []>('SELECT id, username FROM users')
		.all()
		.filter((u) => ACTIVE_BOT_NAMES.has(u.username))

	const tokens = new Map<string, string>()
	const insertSession = db.query(
		`INSERT INTO sessions (id, user_id, token_hash, kind, label, created_at, last_used_at, read_only, expires_at)
		VALUES (?, ?, ?, 'agent', 'crumb-bot', ?, ?, 0, NULL)`,
	)

	let minted = 0
	const toMint: { id: string; username: string }[] = []
	await Promise.all(
		users.map(async (u) => {
			const existing = cached[u.username]
			if (existing) {
				try {
					const check = await apiFetch(opts.url, existing, '/api/me')
					if (check.status === 200) {
						tokens.set(u.username, existing)
						return
					}
				} catch {
					// Fall through to minting if token failed.
				}
			}
			toMint.push(u)
		}),
	)

	if (toMint.length) {
		const now = Date.now()
		db.transaction(() => {
			for (const u of toMint) {
				const token = secretId(25)
				insertSession.run(tid('s'), u.id, sha256(token), now, now)
				tokens.set(u.username, token)
				minted++
			}
		})()
	}

	const obj: Record<string, string> = {}
	for (const [k, v] of [...tokens.entries()].sort((a, b) => a[0].localeCompare(b[0]))) obj[k] = v
	writeFileSync(opts.tokensFile, `${stringify(obj)}\n`, { mode: 0o600 })
	try {
		chmodSync(opts.tokensFile, 0o600)
	} catch {}

	if (minted > 0) log(`Provisioned ${minted} agent tokens (saved in ${opts.tokensFile}).`)
	else log(`Verified ${tokens.size} cached agent tokens against ${opts.url}.`)
	return tokens
}

// Stream server-sent events for one bot persona with clean automatic reconnect.
async function watchBotStream(
	username: string,
	token: string,
	url: string,
	signal: AbortSignal,
	onChange: (observer: string, change: Change) => void,
) {
	let backoff = 1000
	while (!signal.aborted) {
		try {
			const res = await fetch(`${url}/api/events`, {
				headers: { authorization: `Bearer ${token}`, accept: 'application/ason' },
				signal,
			})
			if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
			backoff = 1000

			const reader = res.body.getReader()
			const decoder = new TextDecoder()
			let buffer = ''

			while (!signal.aborted) {
				const { done, value } = await reader.read()
				if (done) break
				buffer += decoder.decode(value, { stream: true })

				let sep: number
				while ((sep = buffer.indexOf('\n\n')) !== -1) {
					const frame = buffer.slice(0, sep)
					buffer = buffer.slice(sep + 2)
					let eventName = ''
					const dataLines: string[] = []
					for (const rawLine of frame.split('\n')) {
						const line = rawLine.replace(/\r$/, '')
						if (!line || line.startsWith(':')) continue
						if (line.startsWith('event:')) eventName = line.slice(6).trim()
						else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
					}
					if (!dataLines.length || eventName === 'hello') continue
					try {
						const change = parse(dataLines.join('\n')) as Change
						if (change && typeof change === 'object' && 'type' in change) onChange(username, change)
					} catch {
						// Ignore malformed frame.
					}
				}
			}
		} catch (err) {
			if (signal.aborted) return
			const wait = backoff + Math.floor(Math.random() * 600)
			if (username === 'mikko') log(`SSE reconnect (${err instanceof Error ? err.message : err}) in ${wait}ms...`)
			await Bun.sleep(wait)
			backoff = Math.min(15_000, backoff * 2)
		}
	}
}

async function main() {
	const opts = parseArgs(process.argv.slice(2))
	const dbPath = `${opts.dataDir}/app.sqlite`
	if (!existsSync(dbPath)) {
		console.error(`No database at ${dbPath}. Import the Crumb history first: ./cli import seed/crumb/out/history`)
		process.exit(1)
	}

	const db = openDb(dbPath)
	const { state, channelNames } = trainFromDb(db)
	const tokens = await ensureTokens(db, opts)
	db.close()

	const abort = new AbortController()
	const timers = new Set<ReturnType<typeof setTimeout>>()
	const schedule = (ms: number, fn: () => void) => {
		const delay = opts.fast ? Math.max(200, Math.floor(ms * 0.35)) : ms
		const t = setTimeout(() => {
			timers.delete(t)
			if (!abort.signal.aborted) fn()
		}, delay)
		timers.add(t)
	}

	const shutdown = () => {
		log('Stopping Crumb bots...')
		abort.abort()
		for (const t of timers) clearTimeout(t)
		timers.clear()
		process.exit(0)
	}
	process.on('SIGINT', shutdown)
	process.on('SIGTERM', shutdown)

	// Coalesce each incoming message across all bot SSE streams so we know the exact live member set.
	type Bucket = { message: Message; observers: Set<string> }
	const pendingBuckets = new Map<string, Bucket>()
	const seenMessages = new Set<string>()
	// Track messages sent by this runner so we know their exact cascade hop (1 or 2).
	const botMessageHops = new Map<string, number>()
	const pendingBotPosts = new Map<string, number>()
	const postKey = (channelId: string, username: string, text: string) => `${channelId}\t${username}\t${text}`

	async function resolveChannelName(channelId: string, observer: string): Promise<string> {
		const known = channelNames.get(channelId)
		if (known) return known
		const token = tokens.get(observer)
		if (!token) return channelId
		try {
			const res = await apiFetch(opts.url, token, '/api/channels')
			if (res.status === 200 && Array.isArray(res.data?.channels)) {
				for (const ch of res.data.channels as Channel[]) channelNames.set(ch.id, ch.name)
			}
		} catch {}
		return channelNames.get(channelId) ?? channelId
	}

	async function executeAction(action: BotAction, channelName: string) {
		const token = tokens.get(action.username)
		if (!token) return

		if (action.kind === 'react') {
			log(`#${channelName} @${action.username} reacts ${action.emoji} (${action.reason})`)
			if (opts.dryRun) return
			try {
				await apiFetch(
					opts.url,
					token,
					`/api/messages/${action.messageId}/reactions/${encodeURIComponent(action.emoji)}`,
					{
						method: 'PUT',
					},
				)
			} catch (err) {
				log(`react error @${action.username}: ${err instanceof Error ? err.message : err}`)
			}
			return
		}

		log(`#${channelName} @${action.username}: ${action.text} (${action.reason}, hop ${action.hop})`)
		recordBotPost(action.username, action.channelId, Date.now(), state)
		if (opts.dryRun) return

		const key = postKey(action.channelId, action.username, action.text)
		pendingBotPosts.set(key, action.hop)
		try {
			const payload: Record<string, unknown> = { text: action.text, nonce: tid('n', 4) }
			if (action.replyTo) payload.threadId = action.replyTo
			const res = await apiFetch(opts.url, token, `/api/channels/${action.channelId}/messages`, {
				method: 'POST',
				body: payload,
			})
			if (res.status >= 200 && res.status < 300 && res.data?.id) {
				const postedId = res.data.id as string
				botMessageHops.set(postedId, action.hop)
				if (action.editedText && action.editAfterMs) {
					schedule(action.editAfterMs, async () => {
						log(`#${channelName} @${action.username} (edited): ${action.editedText}`)
						try {
							await apiFetch(opts.url, token, `/api/messages/${postedId}`, {
								method: 'PATCH',
								body: { text: action.editedText },
							})
						} catch {}
					})
				}
			} else {
				log(`post ${res.status} @${action.username}: ${res.data?.message ?? 'failed'}`)
			}
		} catch (err) {
			log(`post error @${action.username}: ${err instanceof Error ? err.message : err}`)
		} finally {
			setTimeout(() => pendingBotPosts.delete(key), 10_000).unref()
		}
	}

	async function flushBucket(messageId: string) {
		const bucket = pendingBuckets.get(messageId)
		if (!bucket) return
		pendingBuckets.delete(messageId)

		const m = bucket.message
		const channelName = await resolveChannelName(m.channelId, [...bucket.observers][0]!)
		const key = postKey(m.channelId, m.author.username, m.text)
		let hop = botMessageHops.get(m.id) ?? pendingBotPosts.get(key) ?? 0
		// Guard against external/unknown bot accounts looping.
		if (hop === 0 && ACTIVE_BOT_NAMES.has(m.author.username)) hop = 2

		const actions = planResponses(
			{
				messageId: m.id,
				channelId: m.channelId,
				channelName,
				authorUsername: m.author.username,
				text: m.text,
				kind: m.kind,
				mentions: (m.mentions ?? []).map((u) => u.username),
				observers: [...bucket.observers],
				hop,
				nowMs: Date.now(),
			},
			state,
		)

		for (const action of actions) {
			schedule(action.delayMs, () => {
				void executeAction(action, channelName)
			})
		}
	}

	const onChange = (observer: string, change: Change) => {
		if (change.type === 'channel' || change.type === 'member') {
			channelNames.set(change.channel.id, change.channel.name)
			return
		}
		if (change.type !== 'message') return

		const m = change.message
		if (m.deletedAt || m.editedAt || m.reactions.length > 0) return
		// Ignore updates on historical messages (e.g. pins/reactions to old posts).
		if (Math.abs(Date.now() - Date.parse(m.createdAt)) > 60_000) return

		const existing = pendingBuckets.get(m.id)
		if (existing) {
			existing.observers.add(observer)
			return
		}
		if (seenMessages.has(m.id)) return
		seenMessages.add(m.id)
		if (seenMessages.size > 2000) {
			const first = seenMessages.values().next().value
			if (first) seenMessages.delete(first)
		}

		pendingBuckets.set(m.id, { message: m, observers: new Set([observer]) })
		setTimeout(() => {
			void flushBucket(m.id)
		}, 140)
	}

	// Connect SSE streams gently (staggered by 15ms) so every active bot hears every channel it belongs to.
	const activeList = PERSONAS.map((p) => p.username).filter((u) => tokens.has(u))
	for (let i = 0; i < activeList.length; i++) {
		const username = activeList[i]!
		const token = tokens.get(username)!
		setTimeout(() => {
			if (!abort.signal.aborted) void watchBotStream(username, token, opts.url, abort.signal, onChange)
		}, i * 15)
	}

	// Optional slow ambient office chatter when --ambient <seconds> is explicitly requested.
	if (opts.ambientSeconds > 0) {
		const ambientChannels = ['random', 'lunch', 'eng', 'bread-pics', 'memes', 'company']
		const channelIdsByName = new Map<string, string>()
		for (const [id, name] of channelNames) channelIdsByName.set(name, id)
		const tick = () => {
			const chName = ambientChannels[Math.floor(Math.random() * ambientChannels.length)]!
			const chId = channelIdsByName.get(chName)
			const speakers = PERSONAS.filter(
				(p) => !p.reactionOnly && p.talkativeness >= 0.8 && p.homeChannels.includes(chName),
			)
			if (chId && speakers.length) {
				const spec = speakers[Math.floor(Math.random() * speakers.length)]!
				const text = state.models.get(spec.username)?.generate([], Math.random)
				if (text) {
					void executeAction(
						{ kind: 'post', username: spec.username, channelId: chId, text, delayMs: 0, hop: 1, reason: 'ambient' },
						chName,
					)
				}
			}
			const jitter = opts.ambientSeconds * (0.7 + Math.random() * 0.6) * 1000
			schedule(jitter, tick)
		}
		schedule(opts.ambientSeconds * 1000, tick)
	}

	log(
		`Crumb bots live (${activeList.length} personas, 2 strict reaction-only) on ${opts.url}${opts.dryRun ? ' [dry-run]' : ''}. Press Ctrl+C to stop.`,
	)
}

void main()
