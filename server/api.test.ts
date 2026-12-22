// The API contract and its trust boundaries: membership, agent tokens, idempotent writes and sync visibility.
import { describe, expect, setSystemTime, test } from 'bun:test'
import { parse } from '../shared/ason'
import type { Attachment, Change, Channel, Message } from '../shared/chat'
import { tid } from '../shared/tid'
import { fetch } from './app'
import { config } from './config'
import { out } from './log'
type Json = any

// Each signup comes from its own address, so the per-address limits never trip.
let ips = 0
const ip = () => ({ 'x-forwarded-for': `10.0.0.${++ips}` })

async function call(
	method: string,
	path: string,
	token?: string,
	body?: unknown,
	headers: Record<string, string> = {},
) {
	const res = await fetch(
		new Request(`http://localhost${path}`, {
			method,
			headers: {
				...(token ? { authorization: `Bearer ${token}` } : {}),
				'content-type': 'application/json',
				...headers,
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		}),
	)
	const text = await res.text()
	return { status: res.status, headers: res.headers, body: text ? (JSON.parse(text) as Json) : null }
}

let n = 0
async function account(username = `user${++n}`) {
	const res = await call('POST', '/api/users', undefined, { username, password: 'password1', label: 'test' }, ip())
	expect(res.status).toBe(201)
	return { ...res.body.user, token: res.body.token as string }
}

async function pair(owner: string, options = {}) {
	const { body } = await call('POST', '/api/pairing-codes', owner, options)
	const res = await call(
		'POST',
		'/api/agent-tokens',
		undefined,
		{ code: body.code.toUpperCase(), label: 'agent' },
		ip(),
	)
	expect(res.status).toBe(201)
	return res.body.token as string
}

test('display preferences belong only to the signed-in account', async () => {
	const a = await account(),
		b = await account()
	const path = '/api/me/preferences'
	const prefs = async (token: string) => (await call('GET', '/api/me', token)).body.preferences
	const style = {
		face: 'Inter',
		size: 16,
		leading: 22,
		name: 1.25,
		paragraph: 0.5,
		messageGap: 12,
		light: 500,
		dark: 300,
	} as const
	expect(await prefs(a.token)).toBeNull()
	const cursor = (await call('GET', '/api/version')).body.seq
	expect((await call('PATCH', path, a.token, { chatStyle: style })).status).toBe(200)
	await call('PATCH', path, a.token, { clock: '24' })
	expect((await call('PATCH', path, a.token, { chatStyle: { ...style, leading: 90 } })).status).toBe(422)
	const expected = { clock: '24', chatStyle: style } as const
	expect(await prefs(a.token)).toEqual(expected)
	expect(await prefs(b.token)).toBeNull()
	const changes = async (token: string) =>
		((await call('GET', '/api/changes?since=' + cursor, token)).body.changes as Change[]).filter(
			(c) => c.type === 'preferences',
		)
	expect((await changes(a.token)).at(-1)?.preferences).toEqual(expected)
	expect(await changes(b.token)).toEqual([])
})

describe('membership boundary', () => {
	test('a non-member can preview messages, cannot post or react, and can write after joining', async () => {
		const alice = await account()
		const bob = await account()
		const channel: Channel = (await call('POST', '/api/channels', alice.token, { name: 'boundary' })).body
		expect(channel.joined).toBe(true)
		const posted = await call('POST', `/api/channels/${channel.id}/messages`, alice.token, { text: 'hi', nonce: 'a1' })
		expect(posted.status).toBe(201)

		const preview = await call('GET', `/api/channels/${channel.id}/messages`, bob.token)
		expect(preview.status).toBe(200)
		expect(preview.body.messages.map((m: Message) => m.kind ?? m.text)).toEqual(['created', 'hi'])
		expect(preview.body.before).toBe(null)
		expect((await call('GET', `/api/messages/${posted.body.id}`, bob.token)).status).toBe(200)

		for (const [method, path, body] of [
			['POST', `/api/channels/${channel.id}/messages`, { text: 'no', nonce: 'b1' }],
			['PUT', `/api/messages/${posted.body.id}/reactions/${encodeURIComponent('👍')}`],
		] as const) {
			const res = await call(method, path, bob.token, body)
			expect(res.status).toBe(403)
			expect(res.body.error).toBe('not_member')
		}
		const before = (await call('GET', '/api/changes?since=0', bob.token)).body.changes as Change[]
		expect(before.some((c) => c.type === 'message')).toBe(false)

		expect((await call('PUT', `/api/channels/${channel.id}/members/me`, bob.token)).body.joined).toBe(true)
		expect(
			(await call('POST', `/api/channels/${channel.id}/messages`, bob.token, { text: 'joined', nonce: 'b2' })).status,
		).toBe(201)
		expect(
			(await call('PUT', `/api/messages/${posted.body.id}/reactions/${encodeURIComponent('👍')}`, bob.token)).status,
		).toBe(200)
	})

	test('joins, leaves and renames add system messages that take reactions but not replies or edits', async () => {
		const alice = await account()
		const bob = await account()
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: 'arrivals' })).body
		await call('PUT', `/api/channels/${c.id}/members/me`, bob.token)
		await call('PATCH', `/api/channels/${c.id}`, alice.token, { name: 'arrivals-2' })
		await call('DELETE', `/api/channels/${c.id}/members/me`, bob.token)
		const messages: Message[] = (await call('GET', `/api/channels/${c.id}/messages`, alice.token)).body.messages
		expect(messages.map((m) => [m.author.username, m.kind, m.text])).toEqual([
			[alice.username, 'created', ''],
			[bob.username, 'joined', ''],
			[alice.username, 'renamed', 'arrivals-2'],
			[bob.username, 'left', ''],
		])
		const joined = messages[1]
		expect(
			(await call('PUT', `/api/messages/${joined.id}/reactions/${encodeURIComponent('👋')}`, alice.token)).status,
		).toBe(200)
		const reply = await call('POST', `/api/channels/${c.id}/messages`, alice.token, {
			text: 'hi',
			nonce: 's1',
			threadId: joined.id,
		})
		expect(reply.body.error).toBe('system_message')
		expect((await call('PATCH', `/api/messages/${messages[0].id}`, alice.token, { text: 'x' })).body.error).toBe(
			'system_message',
		)
	})

	test('only members see a private channel, its messages, changes and files; members add others', async () => {
		const alice = await account()
		const bob = await account()
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: 'secret', private: true })).body
		expect(c.private).toBe(true)
		const png = new Uint8Array(40)
		png.set([
			0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1,
		])
		const file: Attachment = JSON.parse(
			await (
				await fetch(
					new Request('http://localhost/api/files?name=a.png', {
						method: 'POST',
						headers: { authorization: `Bearer ${alice.token}` },
						body: png,
					}),
				)
			).text(),
		)
		const open = (token?: string) =>
			fetch(
				new Request(
					`http://localhost/files/${file.file}`,
					token ? { headers: { authorization: `Bearer ${token}` } } : {},
				),
			).then((r) => r.status)
		expect([await open(alice.token), await open(bob.token)]).toEqual([200, 404])
		const posted = await call('POST', `/api/channels/${c.id}/messages`, alice.token, { files: [file], nonce: 'p1' })

		const hidden = async () => {
			expect((await call('GET', '/api/channels', bob.token)).body.channels.some((x: Channel) => x.id === c.id)).toBe(
				false,
			)
			for (const path of [`/api/channels/${c.id}`, `/api/channels/${c.id}/messages`, `/api/messages/${posted.body.id}`])
				expect((await call('GET', path, bob.token)).status).toBe(404)
			expect((await call('PUT', `/api/channels/${c.id}/members/me`, bob.token)).status).toBe(404)
			expect([await open(bob.token), await open()]).toEqual([404, 404])
		}
		await hidden()
		const seen = (await call('GET', '/api/changes?since=0', bob.token)).body.changes as Change[]
		const about = (x: Change) =>
			x.type === 'message'
				? x.message.channelId
				: x.type === 'thread_read'
					? x.read.channelId
					: x.type === 'user' || x.type === 'emoji' || x.type === 'preferences'
						? null
						: x.channel.id
		expect(seen.some((x) => about(x) === c.id)).toBe(false)

		expect((await call('POST', `/api/channels/${c.id}/members`, bob.token, { username: bob.username })).status).toBe(
			404,
		)
		const added = await call('POST', `/api/channels/${c.id}/members`, alice.token, { username: bob.username })
		expect(added.body.memberCount).toBe(2)
		expect(await open(bob.token)).toBe(200)
		const messages: Message[] = (await call('GET', `/api/channels/${c.id}/messages`, bob.token)).body.messages
		expect(messages.map((m) => [m.kind, m.text])).toEqual([
			['created', ''],
			[null, ''],
			['added', bob.username],
		])

		expect((await call('DELETE', `/api/channels/${c.id}/members/me`, bob.token)).body).toMatchObject({
			joined: false,
			private: true,
		})
		await hidden()
	})

	test('requests without a valid login get 401 on protected routes and invalid tokens', async () => {
		expect((await call('GET', '/api/me')).status).toBe(401)
		expect((await call('POST', '/api/channels', undefined, { name: 'unauth' })).status).toBe(401)
		expect((await call('GET', '/api/channels', 'nope')).body.error).toBe('invalid_token')
	})

	test('guests read open channels when crawlable, never private channels, and get 401 when private', async () => {
		const alice = await account()
		const open: Channel = (await call('POST', '/api/channels', alice.token, { name: `open-${tid('c').slice(-6)}` }))
			.body
		const secret: Channel = (
			await call('POST', '/api/channels', alice.token, { name: `priv-${tid('c').slice(-6)}`, private: true })
		).body
		const msg: Message = (
			await call('POST', `/api/channels/${open.id}/messages`, alice.token, {
				text: 'Guest visible',
				nonce: tid('n', 4),
			})
		).body
		const secretMsg: Message = (
			await call('POST', `/api/channels/${secret.id}/messages`, alice.token, { text: 'Top secret', nonce: tid('n', 4) })
		).body

		const list = await call('GET', '/api/channels')
		expect(list.status).toBe(200)
		expect(list.body.channels.some((c: Channel) => c.id === open.id && !c.joined)).toBe(true)
		expect(list.body.channels.some((c: Channel) => c.id === secret.id)).toBe(false)
		expect((await call('GET', `/api/channels/${open.id}`)).status).toBe(200)
		expect((await call('GET', `/api/channels/${secret.id}`)).status).toBe(404)
		expect(
			(await call('GET', `/api/channels/${open.id}/messages`)).body.messages.some((m: Message) => m.id === msg.id),
		).toBe(true)
		expect((await call('GET', `/api/channels/${secret.id}/messages`)).status).toBe(404)
		expect((await call('GET', `/api/messages/${msg.id}`)).status).toBe(200)
		expect((await call('GET', `/api/messages/${secretMsg.id}`)).status).toBe(404)

		const prev = config.crawlable
		config.crawlable = false
		try {
			expect((await call('GET', '/api/channels')).status).toBe(401)
			expect((await call('GET', `/api/channels/${open.id}/messages`)).status).toBe(401)
		} finally {
			config.crawlable = prev
		}
	})
})

describe('writes', () => {
	test('a retried post with the same nonce returns the first message', async () => {
		const alice = await account()
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: 'retries' })).body
		const first = await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text: 'once', nonce: 'n1' })
		const again = await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text: 'once', nonce: 'n1' })
		expect(first.status).toBe(201)
		expect(again.status).toBe(200)
		expect(again.body.id).toBe(first.body.id)
		const reply = await call('POST', `/api/channels/${c.id}/messages`, alice.token, {
			text: 'reply',
			nonce: 'n2',
			threadId: first.body.id,
		})
		expect(reply.body.threadId).toBe(first.body.id)
		expect(reply.body.alsoSend).toBe(false)
		expect(reply.body.threadParent).toEqual({
			id: first.body.id,
			author: { id: alice.id, username: alice.username, displayName: null, photo: null },
			excerpt: 'once',
		})
	})

	test('reactions are idempotent and count per user', async () => {
		const alice = await account()
		const bob = await account()
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: 'reactions' })).body
		await call('PUT', `/api/channels/${c.id}/members/me`, bob.token)
		const m = (await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text: 'x', nonce: 'r1' })).body
		const path = `/api/messages/${m.id}/reactions/${encodeURIComponent('👍')}`
		await call('PUT', path, alice.token)
		await call('PUT', path, alice.token)
		const both = (await call('PUT', path, bob.token)).body
		expect(both.reactions).toEqual([
			{
				emoji: '👍',
				count: 2,
				mine: true,
				users: [
					{ id: alice.id, username: alice.username, displayName: null },
					{ id: bob.id, username: bob.username, displayName: null },
				],
			},
		])
		const after = (await call('DELETE', path, bob.token)).body
		expect(after.reactions).toEqual([
			{
				emoji: '👍',
				count: 1,
				mine: false,
				users: [{ id: alice.id, username: alice.username, displayName: null }],
			},
		])
		expect((await call('PUT', `/api/messages/${m.id}/reactions/x`, bob.token)).status).toBe(422)
	})

	test('authors can edit and delete messages, replies keep the original excerpt, and members can rename channels', async () => {
		const alice = await account()
		const bob = await account()
		const ch: Channel = (await call('POST', '/api/channels', alice.token, { name: 'editroom' })).body
		const foo: Channel = (await call('POST', '/api/channels', alice.token, { name: 'foo' })).body
		await call('PUT', `/api/channels/${ch.id}/members/me`, bob.token)
		await call('PUT', `/api/channels/${foo.id}/members/me`, bob.token)

		const m1: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, alice.token, { text: 'original text', nonce: 'e1' })
		).body
		expect(m1.editedAt).toBe(null)
		expect(m1.deletedAt).toBe(null)
		await call('PUT', `/api/messages/${m1.id}/reactions/${encodeURIComponent('👍')}`, bob.token)

		const reply: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
				text: 'replying to original',
				threadId: m1.id,
				nonce: 'e2',
			})
		).body
		expect(reply.threadParent?.excerpt).toBe('original text')

		// Non-author cannot edit or delete.
		expect((await call('PATCH', `/api/messages/${m1.id}`, bob.token, { text: 'hijack' })).status).toBe(403)
		expect((await call('DELETE', `/api/messages/${m1.id}`, bob.token)).status).toBe(403)

		// Capture Bob's cursor before sleep.
		const since = (await call('GET', '/api/version')).body.seq

		// While Bob is asleep: Alice edits m1, renames #foo -> #bar, and deletes a second message.
		const edited = await call('PATCH', `/api/messages/${m1.id}`, alice.token, { text: 'updated text' })
		expect(edited.status).toBe(200)
		expect(edited.body.text).toBe('updated text')
		expect(edited.body.editedAt).toBeTruthy()

		// Thread parent preview reflects the edited root text.
		const refetchedReply = (await call('GET', `/api/messages/${reply.id}`, bob.token)).body as Message
		expect(refetchedReply.threadParent?.excerpt).toBe('updated text')

		// Channel rename works and rejects taken names.
		const renamed = await call('PATCH', `/api/channels/${foo.id}`, alice.token, { name: 'bar' })
		expect(renamed.status).toBe(200)
		expect(renamed.body.name).toBe('bar')
		expect((await call('PATCH', `/api/channels/${foo.id}`, alice.token, { name: 'editroom' })).status).toBe(409)

		// Delete clears text and reactions, leaves a tombstone, and keeps existing thread summary intact.
		const deleted = await call('DELETE', `/api/messages/${m1.id}`, alice.token)
		expect(deleted.status).toBe(200)
		expect(deleted.body.deletedAt).toBeTruthy()
		expect(deleted.body.text).toBe('')
		expect(deleted.body.reactions).toEqual([])
		expect(deleted.body.thread?.count).toBe(1)
		expect((await call('PATCH', `/api/messages/${m1.id}`, alice.token, { text: 'again' })).status).toBe(409)
		expect((await call('PUT', `/api/messages/${m1.id}/reactions/${encodeURIComponent('👍')}`, bob.token)).status).toBe(
			409,
		)

		// A deleted message with no replies cannot start a new thread.
		const m2: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, alice.token, { text: 'solo', nonce: 'e2b' })
		).body
		await call('DELETE', `/api/messages/${m2.id}`, alice.token)
		expect(
			(
				await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
					text: 'late reply',
					threadId: m2.id,
					nonce: 'e3',
				})
			).status,
		).toBe(409)

		// Bob catches up from his pre-sleep cursor cleanly without 404s.
		const caughtUp = (await call('GET', `/api/changes?since=${since}`, bob.token)).body
		expect(
			caughtUp.changes.some((c: Change) => c.type === 'channel' && c.channel.id === foo.id && c.channel.name === 'bar'),
		).toBe(true)
		const msgChange = caughtUp.changes.findLast((c: Change) => c.type === 'message' && c.message.id === m1.id)
		expect(msgChange?.message.deletedAt).toBeTruthy()
	})

	test('threads stay one level deep, filter channel timelines, support broadcasts, and update live on reply/delete', async () => {
		const alice = await account()
		const bob = await account()
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: 'threads' })).body
		await call('PUT', `/api/channels/${c.id}/members/me`, bob.token)

		// alsoSend requires threadId.
		expect(
			(await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text: 'bad', alsoSend: true, nonce: 't0' }))
				.status,
		).toBe(422)

		const root: Message = (
			await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text: 'root message', nonce: 't1' })
		).body
		expect(root.thread).toBe(null)

		const since = (await call('GET', '/api/version')).body.seq
		const r1: Message = (
			await call('POST', `/api/channels/${c.id}/messages`, bob.token, {
				text: 'first reply',
				threadId: root.id,
				nonce: 't2',
			})
		).body
		expect(r1.threadId).toBe(root.id)
		expect(r1.alsoSend).toBe(false)

		// Replying to a reply flattens to the root message (one level deep).
		const r2: Message = (
			await call('POST', `/api/channels/${c.id}/messages`, alice.token, {
				text: 'broadcast reply',
				threadId: r1.id,
				alsoSend: true,
				nonce: 't3',
			})
		).body
		expect(r2.threadId).toBe(root.id)
		expect(r2.alsoSend).toBe(true)

		// Channel history shows root and broadcast r2, but hides thread-only r1.
		const chHistory = (await call('GET', `/api/channels/${c.id}/messages`, alice.token)).body.messages as Message[]
		const chIds = chHistory.filter((m) => !m.kind).map((m) => m.id)
		expect(chIds).toEqual([root.id, r2.id])
		const rootInHistory = chHistory.find((m) => m.id === root.id)!
		expect(rootInHistory.thread?.count).toBe(2)
		// Most recent replier (alice) comes first, followed by bob.
		expect(rootInHistory.thread?.participants.map((u) => u.id)).toEqual([alice.id, bob.id])

		// Thread endpoint returns parent + all replies oldest first.
		const threadPage = (await call('GET', `/api/messages/${root.id}/replies`, bob.token)).body
		expect(threadPage.parent.id).toBe(root.id)
		expect(threadPage.messages.map((m: Message) => m.id)).toEqual([r1.id, r2.id])

		// Change log emitted an updated root message alongside the replies.
		const caught = (await call('GET', `/api/changes?since=${since}`, bob.token)).body.changes as Change[]
		expect(
			caught.some((ch) => ch.type === 'message' && ch.message.id === root.id && ch.message.thread?.count === 2),
		).toBe(true)

		// Deleting a reply updates the root summary count and participants.
		await call('DELETE', `/api/messages/${r2.id}`, alice.token)
		const rootAfter = (await call('GET', `/api/messages/${root.id}`, alice.token)).body as Message
		expect(rootAfter.thread?.count).toBe(1)
		expect(rootAfter.thread?.participants.map((u) => u.id)).toEqual([bob.id])
	})
})

test('only new live mentions and followed replies alert, and read positions clear the badge', async () => {
	const { mirror } = await import('./mirror')
	const { db } = await import('./db')
	const alice = await account()
	const source = mirror('alerts')
	db.query("INSERT INTO mirror_ids (source, external_id, local_id) VALUES ('alerts', 'a', ?)").run(alice.id)
	source.user({ id: 'b', names: ['writer'], displayName: 'Writer' })
	const now = Date.now()
	const channel = source.channel({ id: 'room', name: 'alerts', createdAt: now })
	source.member('room', 'a', true)
	await call('PUT', '/api/sessions/current/push', alice.token, { apns: { token: 'e'.repeat(64) } })
	const count = async () => (await call('GET', '/api/changes', alice.token)).body.badge
	const base = { channel: 'room', user: 'b', text: 'ordinary', createdAt: now }
	const lines: string[] = []
	const write = out.write
	out.write = (line) => void lines.push(line)
	try {
		const root = source.message({ ...base, id: 'root', text: `@${alice.username}` })
		source.message({ ...base, id: 'old', thread: 'root', createdAt: now + 1 })
		source.message({ ...base, id: 'quiet', live: true, createdAt: now + 2 })
		await call('PUT', `/api/channels/${channel}/read`, alice.token, {})
		expect(await count()).toBe(0)
		const mention = source.message({
			...base,
			id: 'mention',
			text: `@${alice.username}`,
			live: true,
			createdAt: now + 3,
		})
		const reply = { ...base, id: 'reply', thread: 'root', live: true, createdAt: now + 4 }
		const id = source.message(reply)
		source.message(reply)
		expect(await count()).toBe(2)
		expect(lines.filter((l) => l.includes('test: no push'))).toEqual([
			expect.stringContaining(`push ${mention}:`),
			expect.stringContaining(`push ${id}:`),
		])
		const feed = async (q = '') => (await call('GET', '/api/activity' + q, alice.token)).body.items
		expect((await feed('?unread')).map((i: Json) => i.id)).toEqual([id, mention])
		expect((await feed('?filter=mentions')).map((i: Json) => i.id)).toEqual([mention, root])
		source.message({ ...reply, id: 'later', createdAt: now + 5 })
		expect((await feed()).map((i: Json) => i.unreadCount)).toEqual([2, 1])
		await call('PUT', `/api/messages/${root}/read`, alice.token, {})
		expect(await count()).toBe(1)
		expect((await feed())[0].id).toBe(mention)
		expect(await feed('?filter=threads&unread')).toEqual([])
		await call('PUT', `/api/channels/${channel}/read`, alice.token, {})
		expect(await count()).toBe(0)
	} finally {
		out.write = write
	}
})

test('mirrored history restores missing watches without moving existing reads', async () => {
	const { mirror } = await import('./mirror')
	const { db } = await import('./db')
	const alice = await account()
	const source = mirror('history')
	db.query("INSERT INTO mirror_ids (source, external_id, local_id) VALUES ('history', 'a', ?)").run(alice.id)
	source.user({ id: 'b', names: ['otherwriter'], displayName: 'Writer' })
	const now = Date.now()
	source.channel({ id: 'room', name: 'history', createdAt: now - 200000000 })
	const base = { channel: 'room', user: 'b', text: 'old', createdAt: now - 100000000 }
	const root = source.message({ ...base, id: 'root' })
	const reply = { ...base, thread: 'root' }
	source.message({ ...reply, id: 'old', createdAt: now - 99000000 })
	const mine = { ...reply, id: 'mine', user: 'a', createdAt: now - 4000 }
	const ownId = source.message(mine)
	const first = source.message({ ...reply, id: 'one', createdAt: now - 3000 })
	const latest = source.message({ ...reply, id: 'two', text: '@' + alice.username, createdAt: now - 2000 })
	source.member('room', 'a', true)
	const feed = async (q = '') => (await call('GET', '/api/activity?unread' + q, alice.token)).body.items
	expect(await feed()).toMatchObject([{ id: latest, threadId: root, firstUnread: first }])
	expect(await feed('&filter=mentions')).toMatchObject([{ id: latest, firstUnread: latest }])
	const marks: unknown[] = []
	source.onThreadRead((...args) => marks.push(args))
	source.setThreadRead('root', 'a', now - 3000, true)
	expect(await feed()).toMatchObject([{ firstUnread: latest }])
	source.setThreadRead('root', 'a', now - 4000, true)
	expect(await feed()).toMatchObject([{ firstUnread: latest }])
	source.setThreadRead('root', 'a', now - 2000)
	expect(await feed()).toEqual([])
	source.setThreadRead('root', 'a', now - 4000)
	expect(await feed()).toMatchObject([{ firstUnread: first }])
	expect(marks).toEqual([])
	await call('PUT', '/api/messages/' + root + '/read', alice.token, { unreadFrom: latest })
	await call('PUT', '/api/messages/' + root + '/read', alice.token, {})
	expect(marks).toEqual([
		['root', 'a', 'two', false],
		['root', 'a', 'two', true],
	])
	source.member('room', 'a', true)
	source.react('mine', 'b', '👍', true)
	const all = async () => (await call('GET', '/api/activity', alice.token)).body.items
	const live = (await all())[0]
	expect(live).toMatchObject({
		id: ownId,
		threadId: root,
		reaction: '👍',
		author: { displayName: 'Writer' },
		preview: 'old',
		firstUnread: null,
	})
	expect(live.createdAt).toBeTruthy()
	source.message({
		...mine,
		reactions: [
			{ emoji: '👍', users: ['a', 'b'] },
			{ emoji: ':wave:', users: ['b'] },
		],
	})
	expect(await all()).toMatchObject([live, { id: latest }, { id: ownId, reaction: ':wave:', createdAt: null }])
	expect(await feed()).toEqual([])
	source.member('room', 'a', false)
	expect((await call('GET', '/api/activity', alice.token)).body.items).toEqual([])
})

describe('mentions', () => {
	test('@username in any case mentions a real user, follows edits, and pushes to a mentioned non-member', async () => {
		const alice = await account()
		const bob = await account()
		const carol = await account()
		const channel: Channel = (await call('POST', '/api/channels', alice.token, { name: 'mentions' })).body
		await call('PUT', `/api/channels/${channel.id}/members/me`, bob.token)
		const members = await call('GET', `/api/channels/${channel.id}/members`, carol.token)
		expect(members.body.members.map((u: Json) => u.username)).toEqual([alice.username, bob.username])

		await call('PUT', '/api/sessions/current/push', carol.token, { apns: { token: 'a'.repeat(64) } })
		const sessions = (await call('GET', '/api/sessions', carol.token)).body.sessions as Json[]
		const carolSession = sessions.find((s) => s.current).id
		const lines: string[] = []
		const write = out.write
		out.write = (line) => void lines.push(line)
		const text = `@${carol.username.toUpperCase()} and @nobody, mail x@${bob.username}.fi`
		const posted: Message = (
			await call('POST', `/api/channels/${channel.id}/messages`, alice.token, { text, nonce: 'm1' })
		).body
		await Bun.sleep(10)
		out.write = write
		expect(posted.mentions).toEqual([{ id: carol.id, username: carol.username }])
		expect(lines.some((l) => l.includes(`push ${posted.id}: `) && l.includes(carolSession))).toBe(true)

		const edited = await call('PATCH', `/api/messages/${posted.id}`, alice.token, { text: `hi @${bob.username}` })
		expect(edited.body.mentions).toEqual([{ id: bob.id, username: bob.username }])
		const deleted = await call('DELETE', `/api/messages/${posted.id}`, alice.token)
		expect(deleted.body.mentions).toEqual([])
	})
})

describe('agent tokens', () => {
	test('an agent token works for chat but not account management, and stops when revoked', async () => {
		const alice = await account()
		const agent = await pair(alice.token)
		expect((await call('GET', '/api/me', agent)).body.session.kind).toBe('agent')
		expect((await call('POST', '/api/channels', agent, { name: 'agentmade' })).status).toBe(201)
		for (const [method, path, body] of [
			['GET', '/api/sessions'],
			['DELETE', '/api/sessions'],
			['PUT', '/api/me/password', { current: 'password1', password: 'password2' }],
			['DELETE', '/api/me', { password: 'password1' }],
			['POST', '/api/pairing-codes', {}],
		] as const) {
			const res = await call(method, path, agent, body)
			expect(res.status).toBe(403)
			expect(res.body.error).toBe('agent_forbidden')
		}
		const listed = (await call('GET', '/api/sessions', alice.token)).body.sessions
		const id = listed.find((s: { kind: string }) => s.kind === 'agent').id
		expect((await call('DELETE', `/api/sessions/${id}`, alice.token)).status).toBe(204)
		expect((await call('GET', '/api/channels', agent)).status).toBe(401)
		expect((await call('GET', '/api/channels', alice.token)).status).toBe(200)
	})

	test('a pairing code works once', async () => {
		const alice = await account()
		const { body } = await call('POST', '/api/pairing-codes', alice.token, {})
		expect(body.code).toMatch(/^[0-9a-z]{4}$/)
		expect((await call('POST', '/api/agent-tokens', undefined, { code: body.code, label: 'a' })).status).toBe(201)
		expect((await call('POST', '/api/agent-tokens', undefined, { code: body.code, label: 'a' })).status).toBe(401)
	})

	test('a read-only token cannot write', async () => {
		const alice = await account()
		const agent = await pair(alice.token, { readOnly: true })
		expect((await call('GET', '/api/channels', agent)).status).toBe(200)
		expect((await call('POST', '/api/channels', agent, { name: 'readonly' })).body.error).toBe('read_only')
	})

	test('an expired token gets 401, and its open event stream ends', async () => {
		const alice = await account()
		const agent = await pair(alice.token, { expiresInDays: 1 })
		const res = await fetch(
			new Request('http://localhost/api/events', { headers: { authorization: `Bearer ${agent}` } }),
		)
		const reader = res.body!.getReader()
		await reader.read()
		setSystemTime(new Date(Date.now() + 2 * 86_400_000))
		try {
			expect((await call('GET', '/api/channels', agent)).body.error).toBe('token_expired')
			// The stream checks expiry before it sends the next change.
			await call('POST', '/api/channels', alice.token, { name: 'afterexpiry' })
			let done = false
			for (let i = 0; i < 5 && !done; i++) done = (await reader.read()).done
			expect(done).toBe(true)
		} finally {
			setSystemTime()
		}
	})
})

describe('sync', () => {
	test('a member change reaches only its member; others see the channel change', async () => {
		const alice = await account()
		const bob = await account()
		const since = (await call('GET', '/api/version')).body.seq
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: 'visibility' })).body
		const forAlice = (await call('GET', `/api/changes?since=${since}`, alice.token)).body
		const forBob = (await call('GET', `/api/changes?since=${since}`, bob.token)).body
		const types = (changes: Change[]) =>
			changes.filter((x) => x.type !== 'channel' || x.channel.id === c.id).map((x) => x.type)
		expect(types(forAlice.changes)).toContain('member')
		expect(types(forBob.changes)).not.toContain('member')
		expect(forBob.changes.find((x: Change) => x.type === 'channel' && x.channel.id === c.id).channel.joined).toBe(false)
		expect(forBob.seq).toBe(forAlice.seq)
		expect(forAlice.more).toBe(false)
	})

	test('an event stream resumes after Last-Event-ID and speaks ASON on request', async () => {
		const alice = await account()
		const bob = await account()
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: 'stream' })).body
		await call('PUT', `/api/channels/${c.id}/members/me`, bob.token)
		const since = (await call('GET', '/api/version')).body.seq
		await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text: 'missed', nonce: 's1' })
		const res = await fetch(
			new Request('http://localhost/api/events', {
				headers: { authorization: `Bearer ${alice.token}`, 'last-event-id': String(since), accept: 'application/ason' },
			}),
		)
		const reader = res.body!.getReader()
		let text = ''
		while (!text.includes('missed')) text += (await reader.read()).value
		await reader.cancel()
		const [hello, event] = text.split('\n\n')
		expect(hello).toContain('event: hello')
		const data = parse(/^data: (.*)$/m.exec(event)![1]) as Json
		expect(data.type).toBe('message')
		expect(data.message.text).toBe('missed')
		expect(data.message.nonce).toBe('s1')
		const { changes } = (await call('GET', `/api/changes?since=${since}`, bob.token)).body
		const other = changes.find((x: Change) => x.type === 'message' && x.message.id === data.message.id)
		expect(other.message.text).toBe('missed')
		expect(other.message.nonce).toBeUndefined()
		expect(Number(/^id: (\d+)$/m.exec(event)![1])).toBe(data.seq)
	})

	test('a status shows on its author everywhere, expires, and reaches others as a user change', async () => {
		const alice = await account()
		const bob = await account()
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: 'status' })).body
		await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text: 'hi', nonce: 'st1' })
		const since = (await call('GET', '/api/version')).body.seq
		const until = new Date(Date.now() + 60_000).toISOString()
		const set = await call('PUT', '/api/me/status', alice.token, {
			text: ' At booth B12 ',
			emoji: '📍',
			expiresAt: until,
		})
		expect(set.body.status).toEqual({ text: 'At booth B12', emoji: '📍', expiresAt: until })
		const forBob = (await call('GET', `/api/changes?since=${since}`, bob.token)).body.changes as Change[]
		expect(forBob.find((x) => x.type === 'user')).toMatchObject({
			user: { id: alice.id, status: { text: 'At booth B12' } },
		})
		const authorStatus = async () =>
			((await call('GET', `/api/channels/${c.id}/messages`, bob.token)).body.messages as Message[]).at(-1)!.author
				.status
		expect((await authorStatus())?.emoji).toBe('📍')
		expect((await call('PUT', '/api/me/status', alice.token, { text: 'x', emoji: 'xx' })).status).toBe(422)
		setSystemTime(new Date(Date.now() + 120_000))
		expect(await authorStatus()).toBeNull()
		setSystemTime()
		expect((await call('DELETE', '/api/me/status', alice.token)).status).toBe(204)
		expect((await call('GET', '/api/me/status', alice.token)).body.status).toBeNull()
	})

	test('changelog highlights new commits and marks the running version', async () => {
		const all = (await call('GET', '/api/changelog')).body
		expect(all.version).toBeTruthy()
		expect(all.commits.length).toBeGreaterThanOrEqual(2)
		expect(all.commits[0].isCurrent).toBe(true)
		expect(all.commits[0].isNew).toBe(false)

		const prev = all.commits[1].hash
		const diff = (await call('GET', `/api/changelog?since=${prev}`)).body
		expect(diff.current).toBe(prev)
		expect(diff.commits[0].hash).toBe(all.commits[0].hash)
		expect(diff.commits[0].isNew).toBe(true)
		expect(diff.commits[0].isCurrent).toBe(false)
		const cur = diff.commits.find((x: { hash: string }) => x.hash === prev)
		expect(cur).toBeTruthy()
		expect(cur.isCurrent).toBe(true)
		expect(cur.isNew).toBe(false)

		const same = (await call('GET', `/api/changelog?since=${all.commits[0].hash}`)).body
		expect(same.commits.filter((x: { isNew: boolean }) => x.isNew)).toEqual([])
		expect(same.commits[0].isCurrent).toBe(true)
	})
})

describe('wire format', () => {
	test('errors share one shape; ASON bodies are read and written', async () => {
		const res = await call('GET', '/api/nope')
		expect(res.status).toBe(404)
		expect(Object.keys(res.body)).toEqual(['error', 'message'])
		const ason = await fetch(
			new Request('http://localhost/api/users', {
				method: 'POST',
				headers: { 'content-type': 'application/ason', accept: 'application/ason', ...ip() },
				body: "{ username: 'asonuser', password: 'password1', label: 'ason' }",
			}),
		)
		expect(ason.status).toBe(201)
		expect(ason.headers.get('content-type')).toContain('application/ason')
		expect((parse(await ason.text()) as Json).user.username).toBe('asonuser')
	})

	test('a cookie write from another site is refused', async () => {
		const res = await fetch(
			new Request('http://localhost/api/users', {
				method: 'POST',
				headers: { 'content-type': 'application/json', ...ip() },
				body: JSON.stringify({ username: 'cookieuser', password: 'password1', label: 'web', cookie: true }),
			}),
		)
		const cookie = res.headers.get('set-cookie')!.split(';')[0]
		expect((await res.json()).token).toBeUndefined()
		const write = (origin: string) =>
			call('POST', '/api/channels', undefined, { name: `c${origin.length}` }, { cookie, origin })
		expect((await write('http://evil.example.com')).status).toBe(403)
		expect((await write('http://localhost')).status).toBe(201)
	})
})

// Caddy on this host replaces X-Forwarded-For with the client's address, so the header is trusted only from
// loopback; a direct client cannot pick its address to dodge the limits.
describe('attachments', () => {
	test('a message carries uploaded files; images get their size and files serve safely', async () => {
		const alice = await account()
		const channel: Channel = (await call('POST', '/api/channels', alice.token, { name: 'files' })).body
		const upload = (name: string, data: Uint8Array<ArrayBuffer>) =>
			fetch(
				new Request(`http://localhost/api/files?name=${name}`, {
					method: 'POST',
					headers: { authorization: `Bearer ${alice.token}` },
					body: data,
				}),
			).then(async (r) => ({ status: r.status, body: JSON.parse(await r.text()) }))
		// A 3 x 2 PNG header is enough to read its size.
		const png = new Uint8Array(40)
		png.set([
			0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 3, 0, 0, 0, 2,
		])
		const image = await upload('photo.jpg', png)
		expect(image.status).toBe(201)
		expect(image.body).toMatchObject({ name: 'photo.jpg', size: 40, w: 3, h: 2 })
		expect(image.body.file).toMatch(/\.png$/)
		const page = await upload('page.html', new TextEncoder().encode('<script>alert(1)</script>'))

		const post = (body: unknown) => call('POST', `/api/channels/${channel.id}/messages`, alice.token, body)
		const sent = await post({ files: [image.body, { file: page.body.file, name: 'page.html' }], nonce: 'f1' })
		expect(sent.status).toBe(201)
		expect(sent.body.text).toBe('')
		expect(sent.body.files).toEqual([image.body, { file: page.body.file, name: 'page.html', size: 25 }])
		expect((await post({ text: ' ', nonce: 'f2' })).status).toBe(422)
		expect((await post({ files: [{ file: 'aaaaaaaaaaaaaaaa.png', name: 'x' }], nonce: 'f3' })).status).toBe(422)

		const reply = await post({ text: 'nice', threadId: sent.body.id, nonce: 'f4' })
		expect(reply.body.threadParent.excerpt).toBe('📎 photo.jpg 📎 page.html')
		const served = await fetch(new Request(`http://localhost/files/${image.body.file}`))
		expect(served.headers.get('content-type')).toBe('image/png')
		const html = await fetch(new Request(`http://localhost/files/${page.body.file}`))
		expect(html.headers.get('content-disposition')).toBe('attachment')
		expect(html.headers.get('content-type')).toBe('application/octet-stream')
		// A minimal MP4: ftyp, then moov > trak > tkhd with a 90° rotation and a 1280 x 720 track.
		const box = (type: string, body: Uint8Array) => {
			const out = new Uint8Array(8 + body.length)
			new DataView(out.buffer).setUint32(0, out.length)
			out.set(new TextEncoder().encode(type), 4)
			out.set(body, 8)
			return out
		}
		const tkhd = new Uint8Array(84)
		const t = new DataView(tkhd.buffer)
		t.setInt32(44, 0x10000)
		t.setInt32(52, -0x10000)
		t.setUint32(76, 1280 << 16)
		t.setUint32(80, 720 << 16)
		const mp4 = new Uint8Array([...box('ftyp', new Uint8Array(8)), ...box('moov', box('trak', box('tkhd', tkhd)))])
		const video = await upload('clip.mp4', mp4)
		expect(video.body).toMatchObject({ w: 720, h: 1280 })
		const own = { headers: { authorization: `Bearer ${alice.token}` } }
		const played = await fetch(new Request(`http://localhost/files/${video.body.file}`, own))
		expect(played.headers.get('content-type')).toBe('video/mp4')
		const part = await fetch(
			new Request(`http://localhost/files/${image.body.file}`, { headers: { range: 'bytes=1-3' } }),
		)
		expect(part.status).toBe(206)
		expect(part.headers.get('content-range')).toBe('bytes 1-3/40')
		expect(await part.text()).toBe('PNG')

		const deleted = await call('DELETE', `/api/messages/${sent.body.id}`, alice.token)
		expect(deleted.body.files).toEqual([])
	})

	test('a profile photo shows on its author and reaches others as a user change', async () => {
		const alice = await account()
		const bob = await account()
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: 'photos' })).body
		await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text: 'hi', nonce: 'ph1' })
		const upload = (data: Uint8Array<ArrayBuffer>) =>
			fetch(
				new Request('http://localhost/api/files?name=me.png', {
					method: 'POST',
					headers: { authorization: `Bearer ${alice.token}` },
					body: data,
				}),
			).then(async (r) => JSON.parse(await r.text()) as { file: string })
		const picked = (await upload(await Bun.file('public/icon-512.png').bytes())).file
		const text = (await upload(new TextEncoder().encode('not an image, just some text here'))).file
		expect((await call('PUT', '/api/me/photo', alice.token, { file: text })).status).toBe(422)
		expect((await call('PUT', '/api/me/photo', alice.token, { file: 'aaaaaaaaaaaaaaaa.png' })).status).toBe(422)

		const since = (await call('GET', '/api/version')).body.seq
		const set = await call('PUT', '/api/me/photo', alice.token, { file: picked })
		const { photo, photoLarge } = set.body.user
		expect(photo).toMatch(/\.webp$/)
		expect(photoLarge).toMatch(/\.webp$/)
		// The small photo is for avatars, the large one for the profile page; neither grows past the 512 px source.
		const size = async (f: string) =>
			(await new Bun.Image(await Bun.file(`${config.files}/${f}`).bytes()).metadata()).width
		expect(await size(photo)).toBe(192)
		expect(await size(photoLarge)).toBe(512)
		const forBob = (await call('GET', `/api/changes?since=${since}`, bob.token)).body.changes as Change[]
		expect(forBob.find((x) => x.type === 'user')).toMatchObject({ user: { id: alice.id, photo } })
		const author = async () =>
			((await call('GET', `/api/channels/${c.id}/messages`, bob.token)).body.messages as Message[]).at(-1)!.author
		expect((await author()).photo).toBe(photo)
		expect((await call('GET', '/api/me', alice.token)).body.user.photo).toBe(photo)
		expect((await call('DELETE', '/api/me/photo', alice.token)).status).toBe(204)
		expect((await author()).photo).toBeNull()
	})

	test('editing converts between image-only and text-only, and adds, removes, and reorders files', async () => {
		const alice = await account()
		const channel: Channel = (await call('POST', '/api/channels', alice.token, { name: 'editfiles' })).body
		const upload = (name: string, data: Uint8Array<ArrayBuffer>) =>
			fetch(
				new Request(`http://localhost/api/files?name=${name}`, {
					method: 'POST',
					headers: { authorization: `Bearer ${alice.token}` },
					body: data,
				}),
			).then(async (r) => JSON.parse(await r.text()) as Attachment)
		const png = (w: number, h: number) => {
			const b = new Uint8Array(40)
			b.set([
				0x89,
				0x50,
				0x4e,
				0x47,
				0x0d,
				0x0a,
				0x1a,
				0x0a,
				0,
				0,
				0,
				13,
				0x49,
				0x48,
				0x44,
				0x52,
				0,
				0,
				0,
				w,
				0,
				0,
				0,
				h,
			])
			return b
		}
		const img1 = await upload('first.png', png(3, 2))
		const img2 = await upload('second.png', png(4, 3))

		// 1. Image-only post -> edit to remove image and add text -> text-only post with editedAt.
		const imgOnly: Message = (
			await call('POST', `/api/channels/${channel.id}/messages`, alice.token, { files: [img1], nonce: 'ef1' })
		).body
		expect(imgOnly.text).toBe('')
		expect(imgOnly.files).toEqual([img1])
		const toText = await call('PATCH', `/api/messages/${imgOnly.id}`, alice.token, {
			text: 'now text only',
			files: [],
		})
		expect(toText.status).toBe(200)
		expect(toText.body.text).toBe('now text only')
		expect(toText.body.files).toEqual([])
		expect(toText.body.editedAt).toBeTruthy()

		// 2. Text-only post -> edit to remove text and add image -> image-only post with editedAt.
		const textOnly: Message = (
			await call('POST', `/api/channels/${channel.id}/messages`, alice.token, { text: 'plain text', nonce: 'ef2' })
		).body
		const toImg = await call('PATCH', `/api/messages/${textOnly.id}`, alice.token, {
			text: '',
			files: [img1],
		})
		expect(toImg.status).toBe(200)
		expect(toImg.body.text).toBe('')
		expect(toImg.body.files).toEqual([img1])
		expect(toImg.body.editedAt).toBeTruthy()

		// 3. Add a second image, reorder, keep files when only text is sent, and reject empty edits.
		const added = await call('PATCH', `/api/messages/${textOnly.id}`, alice.token, { files: [img1, img2] })
		expect(added.status).toBe(200)
		expect(added.body.files).toEqual([img1, img2])
		const reordered = await call('PATCH', `/api/messages/${textOnly.id}`, alice.token, { files: [img2, img1] })
		expect(reordered.status).toBe(200)
		expect(reordered.body.files).toEqual([img2, img1])
		const same = await call('PATCH', `/api/messages/${textOnly.id}`, alice.token, { text: '', files: [img2, img1] })
		expect(same.body.editedAt).toBe(reordered.body.editedAt)
		const captioned = await call('PATCH', `/api/messages/${textOnly.id}`, alice.token, { text: 'captioned' })
		expect(captioned.body.text).toBe('captioned')
		expect(captioned.body.files).toEqual([img2, img1])
		expect((await call('PATCH', `/api/messages/${textOnly.id}`, alice.token, { text: '', files: [] })).status).toBe(422)
		expect((await call('PATCH', `/api/messages/${textOnly.id}`, alice.token, {})).status).toBe(422)
		expect(
			(
				await call('PATCH', `/api/messages/${textOnly.id}`, alice.token, {
					files: [{ file: 'aaaaaaaaaaaaaaaa.png', name: 'x' }],
				})
			).status,
		).toBe(422)
	})
})

describe('client address', () => {
	const signup = (peer: string, forwarded: string) =>
		fetch(
			new Request('http://localhost/api/users', {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-forwarded-for': forwarded },
				body: JSON.stringify({ username: `addr${++n}`, password: 'password1', label: 'test' }),
			}),
			{ requestIP: () => ({ address: peer, family: 'IPv4', port: 1 }) } as never,
		).then((r) => r.status)

	test('a direct client is limited by its own address, whatever header it sends', async () => {
		for (let i = 0; i < 5; i++) expect(await signup('203.0.113.9', `10.9.0.${i}`)).toBe(201)
		expect(await signup('203.0.113.9', '10.9.0.99')).toBe(429)
	})

	test('behind Caddy, each forwarded client has its own limit', async () => {
		for (let i = 0; i < 5; i++) expect(await signup('127.0.0.1', '198.51.100.7')).toBe(201)
		expect(await signup('127.0.0.1', '198.51.100.7')).toBe(429)
		expect(await signup('127.0.0.1', '198.51.100.8')).toBe(201)
	})
})

describe('request log', () => {
	test('never holds passwords, tokens, pairing codes or message text', async () => {
		const lines: string[] = []
		const write = out.write
		out.write = (line) => void lines.push(line)
		try {
			const alice = await account()
			const channel: Channel = (await call('POST', '/api/channels', alice.token, { name: 'logged' })).body
			await call('POST', `/api/channels/${channel.id}/messages`, alice.token, { text: 'meet at noon', nonce: 'n1' })
			await call('GET', '/api/search?q=noon+plans&offset=0', alice.token)
			const { body } = await call('POST', '/api/pairing-codes', alice.token, {})
			await call('POST', '/api/agent-tokens', undefined, { code: body.code, label: 'agent', extra: 'unlisted' }, ip())
			const log = lines.join('\n')
			for (const hidden of ['password1', alice.token, body.code, 'meet at noon', 'unlisted', 'noon+plans'])
				expect(log).not.toContain(hidden)
			expect(log).toContain("text: '<12 chars>'")
			expect(log).toContain('GET /api/search?q=<10 chars>&offset=0')
			expect(log).toContain(`${alice.id} POST /api/channels/${channel.id}/messages`)
		} finally {
			out.write = write
		}
	})
})

describe('pinned messages', () => {
	test('members can pin and unpin messages, with timeline notices, pin counts, live changes, and delete cleanup', async () => {
		const alice = await account()
		const bob = await account()
		const channel: Channel = (await call('POST', '/api/channels', alice.token, { name: 'pin-room' })).body
		expect(channel.pinCount).toBe(0)
		await call('PUT', `/api/channels/${channel.id}/members/me`, bob.token)

		const m1: Message = (
			await call('POST', `/api/channels/${channel.id}/messages`, alice.token, { text: 'first rule', nonce: 'p1' })
		).body
		const m2: Message = (
			await call('POST', `/api/channels/${channel.id}/messages`, bob.token, { text: 'second rule', nonce: 'p2' })
		).body
		expect(m1.pinned).toBeNull()

		const before = (await call('GET', '/api/version')).body.seq

		// Bob pins Alice's message; repeating PUT is idempotent and adds one system message.
		const pin1 = await call('PUT', `/api/messages/${m1.id}/pin`, bob.token)
		expect(pin1.status).toBe(200)
		expect(pin1.body.pinned?.by.id).toBe(bob.id)
		const pin1Again = await call('PUT', `/api/messages/${m1.id}/pin`, bob.token)
		expect(pin1Again.status).toBe(200)

		// Alice pins Bob's message shortly after so newest pin first puts m2 before m1.
		await Bun.sleep(5)
		const pin2 = await call('PUT', `/api/messages/${m2.id}/pin`, alice.token)
		expect(pin2.status).toBe(200)
		expect(pin2.body.pinned?.by.id).toBe(alice.id)

		// Channel pin count and pins list (newest pin first).
		const chAfter = (await call('GET', `/api/channels/${channel.id}`, alice.token)).body as Channel
		expect(chAfter.pinCount).toBe(2)
		const list = await call('GET', `/api/channels/${channel.id}/pins`, alice.token)
		expect(list.status).toBe(200)
		expect(list.body.messages.map((m: Message) => m.id)).toEqual([m2.id, m1.id])

		// Live changes include message, channel, and pinned system messages.
		const feed = (await call('GET', `/api/changes?since=${before}`, alice.token)).body.changes as Change[]
		const pinnedSystem = feed.filter(
			(c): c is Extract<Change, { type: 'message' }> => c.type === 'message' && c.message.kind === 'pinned',
		)
		expect(pinnedSystem.map((c) => c.message.author.id)).toEqual([bob.id, alice.id])
		expect(feed.some((c) => c.type === 'channel' && c.channel.id === channel.id && c.channel.pinCount === 2)).toBe(true)

		// System messages cannot be pinned.
		const sysId = pinnedSystem[0].message.id
		expect((await call('PUT', `/api/messages/${sysId}/pin`, alice.token)).status).toBe(409)

		// Unpinning clears pinned, decrements pinCount, records an unpinned system message, and is idempotent.
		const beforeUnpin = (await call('GET', '/api/version')).body.seq
		const unpin1 = await call('DELETE', `/api/messages/${m1.id}/pin`, alice.token)
		expect(unpin1.status).toBe(200)
		expect(unpin1.body.pinned).toBeNull()
		expect((await call('DELETE', `/api/messages/${m1.id}/pin`, alice.token)).status).toBe(200)
		const unpinFeed = (await call('GET', `/api/changes?since=${beforeUnpin}`, bob.token)).body.changes as Change[]
		const unpinnedSystem = unpinFeed.filter(
			(c): c is Extract<Change, { type: 'message' }> => c.type === 'message' && c.message.kind === 'unpinned',
		)
		expect(unpinnedSystem).toHaveLength(1)
		expect(unpinnedSystem[0].message.author.id).toBe(alice.id)
		expect((await call('GET', `/api/channels/${channel.id}`, bob.token)).body.pinCount).toBe(1)

		// Deleting a pinned message removes its pin, decrements pinCount, and deleted messages cannot be pinned.
		const del = await call('DELETE', `/api/messages/${m2.id}`, bob.token)
		expect(del.status).toBe(200)
		expect(del.body.pinned).toBeNull()
		expect((await call('GET', `/api/channels/${channel.id}`, alice.token)).body.pinCount).toBe(0)
		expect((await call('GET', `/api/channels/${channel.id}/pins`, alice.token)).body.messages).toEqual([])
		expect((await call('PUT', `/api/messages/${m2.id}/pin`, alice.token)).status).toBe(409)
	})

	test('previewers and guests can read open channel pins, cannot pin, and private channel pins stay hidden', async () => {
		const alice = await account()
		const outsider = await account()
		const open: Channel = (await call('POST', '/api/channels', alice.token, { name: 'open-pins' })).body
		const openMsg: Message = (
			await call('POST', `/api/channels/${open.id}/messages`, alice.token, { text: 'public pin', nonce: 'op1' })
		).body
		expect((await call('PUT', `/api/messages/${openMsg.id}/pin`, alice.token)).status).toBe(200)

		// Previewer and guest can list pins on an open channel, but previewer cannot pin or unpin.
		const previewPins = await call('GET', `/api/channels/${open.id}/pins`, outsider.token)
		expect(previewPins.status).toBe(200)
		expect(previewPins.body.messages.map((m: Message) => m.id)).toEqual([openMsg.id])
		const guestPins = await call('GET', `/api/channels/${open.id}/pins`)
		expect(guestPins.status).toBe(200)
		expect(guestPins.body.messages.map((m: Message) => m.id)).toEqual([openMsg.id])
		expect((await call('DELETE', `/api/messages/${openMsg.id}/pin`, outsider.token)).status).toBe(403)

		// Private channel pins are hidden from non-members and guests.
		const priv: Channel = (await call('POST', '/api/channels', alice.token, { name: 'secret-pins', private: true }))
			.body
		const privMsg: Message = (
			await call('POST', `/api/channels/${priv.id}/messages`, alice.token, { text: 'secret pin', nonce: 'sp1' })
		).body
		expect((await call('PUT', `/api/messages/${privMsg.id}/pin`, alice.token)).status).toBe(200)
		expect((await call('GET', `/api/channels/${priv.id}/pins`, outsider.token)).status).toBe(404)
		expect((await call('GET', `/api/channels/${priv.id}/pins`)).status).toBe(404)
		expect((await call('PUT', `/api/messages/${privMsg.id}/pin`, outsider.token)).status).toBe(404)
		expect((await call('DELETE', `/api/messages/${privMsg.id}/pin`, outsider.token)).status).toBe(404)
	})
})

describe('search', () => {
	test('finds word starts without accents, phrase matches first, hides unseen channels, follows edits', async () => {
		const alice = await account()
		const bob = await account('prefixbob')
		const w = `zq${tid('x').slice(-6)}`
		const open: Channel = (await call('POST', '/api/channels', alice.token, { name: `s-${w}` })).body
		const priv: Channel = (await call('POST', '/api/channels', alice.token, { name: `p-${w}`, private: true })).body
		const post = async (c: Channel, text: string) =>
			(await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text, nonce: tid('n', 4) })).body as Message
		const phrase = await post(open, `Pullat ${w}x ovat hyviä`)
		const loose = await post(open, `ovat ${w}x pullat`)
		const hidden = await post(priv, `${w}x secret`)
		const ids = async (q: string, token?: string) =>
			(await call('GET', `/api/search?q=${encodeURIComponent(q)}`, token)).body.results.map(
				(r: { message: Message }) => r.message.id,
			)

		expect(await ids(`pull ${w}`, alice.token)).toEqual([phrase.id, loose.id])
		expect(await ids(`${w} hyvia`, bob.token)).toEqual([phrase.id])
		expect(await ids(w, bob.token)).toEqual([loose.id, phrase.id])
		expect(await ids(w)).toEqual([loose.id, phrase.id])
		const hit = (await call('GET', `/api/search?q=hyvia+${w}`, bob.token)).body.results[0]
		expect(hit.excerpt).toEqual(['Pullat ', `${w}x`, ' ovat ', 'hyviä', ''])

		await call('PATCH', `/api/messages/${loose.id}`, alice.token, { text: 'changed' })
		await call('DELETE', `/api/messages/${phrase.id}`, alice.token)
		expect(await ids(w, alice.token)).toEqual([hidden.id])
		expect((await call('GET', '/api/search?q=', bob.token)).status).toBe(422)
		const people = (await call('GET', `/api/search?q=${bob.username.slice(0, -1)}`, alice.token)).body.people
		expect(people.map((u: { id: string }) => u.id)).toContain(bob.id)
	})

	test('pages history around a message and after it', async () => {
		const alice = await account()
		const c: Channel = (await call('POST', '/api/channels', alice.token, { name: `w-${tid('x').slice(-6)}` })).body
		const sent: Message[] = []
		for (let i = 0; i < 9; i++)
			sent.push(
				(await call('POST', `/api/channels/${c.id}/messages`, alice.token, { text: `m${i}`, nonce: `w${i}` })).body,
			)
		const page = (q: string) => call('GET', `/api/channels/${c.id}/messages?limit=4&${q}`, alice.token)
		const around = (await page(`around=${sent[4].id}`)).body
		expect(around.messages.map((m: Message) => m.text)).toEqual(['m2', 'm3', 'm4', 'm5'])
		expect([around.before, around.after]).toEqual([sent[2].id, sent[5].id])
		const after = (await page(`after=${around.after}`)).body
		expect(after.messages.map((m: Message) => m.text)).toEqual(['m6', 'm7', 'm8'])
		expect(after.after).toBe(null)
		expect((await page('')).body.after).toBe(null)
	})
})

describe('threads', () => {
	test('replies stay out of channel history unless broadcast, normalize to root, update summary, and survive root deletion', async () => {
		const alice = await account()
		const bob = await account()
		const carol = await account()
		const ch: Channel = (await call('POST', '/api/channels', alice.token, { name: `th-${tid('x').slice(-6)}` })).body
		await call('PUT', `/api/channels/${ch.id}/members/me`, bob.token)
		await call('PUT', `/api/channels/${ch.id}/members/me`, carol.token)

		const root: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, alice.token, { text: 'Root post', nonce: 'th1' })
		).body
		const seqBefore = (await call('GET', '/api/version')).body.seq

		// Regular thread reply does not appear in channel history, updates root thread summary, and emits both changes.
		const r1: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
				text: 'First reply',
				threadId: root.id,
				nonce: 'th2',
			})
		).body
		expect(r1.threadId).toBe(root.id)
		expect(r1.alsoSend).toBe(false)
		expect(r1.threadParent?.id).toBe(root.id)

		const chHistory1 = (
			(await call('GET', `/api/channels/${ch.id}/messages`, alice.token)).body.messages as Message[]
		).filter((m) => !m.kind)
		expect(chHistory1.map((m) => m.id)).toEqual([root.id])
		expect(chHistory1[0].thread?.count).toBe(1)
		expect(chHistory1[0].thread?.participants.map((u) => u.id)).toEqual([bob.id])

		// Replying to a thread reply normalizes threadId to the root (one level deep).
		const r2: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, carol.token, {
				text: 'Second reply via r1',
				threadId: r1.id,
				nonce: 'th3',
			})
		).body
		expect(r2.threadId).toBe(root.id)

		// Broadcast reply appears in BOTH channel history and thread replies.
		const r3: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
				text: 'Broadcast reply',
				threadId: root.id,
				alsoSend: true,
				nonce: 'th4',
			})
		).body
		expect(r3.threadId).toBe(root.id)
		expect(r3.alsoSend).toBe(true)

		const chHistory2 = (
			(await call('GET', `/api/channels/${ch.id}/messages`, alice.token)).body.messages as Message[]
		).filter((m) => !m.kind)
		expect(chHistory2.map((m) => m.id)).toEqual([root.id, r3.id])
		// Participants are unique and ordered most recent replier first: bob (r3), carol (r2).
		expect(chHistory2[0].thread?.count).toBe(3)
		expect(chHistory2[0].thread?.participants.map((u) => u.id)).toEqual([bob.id, carol.id])

		// GET /api/messages/:id/replies returns parent + oldest-first replies, and also works when given a reply id.
		const threadRes = await call('GET', `/api/messages/${root.id}/replies`, alice.token)
		expect(threadRes.status).toBe(200)
		expect(threadRes.body.parent.id).toBe(root.id)
		expect(threadRes.body.messages.map((m: Message) => m.id)).toEqual([r1.id, r2.id, r3.id])

		const viaReply = await call('GET', `/api/messages/${r2.id}/replies`, alice.token)
		expect(viaReply.status).toBe(200)
		expect(viaReply.body.parent.id).toBe(root.id)

		// Pagination on /replies supports limit and around.
		const paged = await call('GET', `/api/messages/${root.id}/replies?limit=2&around=${r2.id}`, alice.token)
		expect(paged.body.messages.map((m: Message) => m.id)).toEqual([r1.id, r2.id])
		expect(paged.body.after).toBe(r2.id)

		// Changes feed delivered both reply messages and updated root summaries.
		const feed = (await call('GET', `/api/changes?since=${seqBefore}`, alice.token)).body.changes as Change[]
		const msgChanges = feed.filter((c): c is Extract<Change, { type: 'message' }> => c.type === 'message')
		expect(msgChanges.some((c) => c.message.id === r1.id)).toBe(true)
		expect(msgChanges.some((c) => c.message.id === root.id && c.message.thread?.count === 3)).toBe(true)

		// Search finds thread replies and returns threadId.
		const found = await call('GET', '/api/search?q=Second+reply', alice.token)
		expect(
			found.body.results.some(
				(hit: { message: Message }) => hit.message.id === r2.id && hit.message.threadId === root.id,
			),
		).toBe(true)

		// Deleting a reply lowers the thread count on the root.
		await call('DELETE', `/api/messages/${r2.id}`, carol.token)
		const afterDel = (await call('GET', `/api/messages/${root.id}`, alice.token)).body as Message
		expect(afterDel.thread?.count).toBe(2)
		expect(afterDel.thread?.participants.map((u) => u.id)).toEqual([bob.id])

		// Deleting a root that still has active replies keeps the thread readable and open to follow-up replies.
		await call('DELETE', `/api/messages/${root.id}`, alice.token)
		const afterRootDel = await call('GET', `/api/messages/${root.id}/replies`, alice.token)
		expect(afterRootDel.status).toBe(200)
		expect(afterRootDel.body.parent.deletedAt).toBeTruthy()
		expect(afterRootDel.body.messages.length).toBe(3)
		const continued = await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
			text: 'Still going',
			threadId: root.id,
			nonce: 'th5',
		})
		expect(continued.status).toBe(201)

		// Replying to a deleted message with no active replies returns 409 deleted.
		const lone: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, alice.token, { text: 'Gone soon', nonce: 'th6' })
		).body
		await call('DELETE', `/api/messages/${lone.id}`, alice.token)
		const blocked = await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
			text: 'Too late',
			threadId: lone.id,
			nonce: 'th7',
		})
		expect(blocked.status).toBe(409)
		expect(blocked.body.error).toBe('deleted')

		// Private channel thread replies are hidden from outsiders and guests.
		const priv: Channel = (
			await call('POST', '/api/channels', alice.token, { name: `pth-${tid('x').slice(-6)}`, private: true })
		).body
		const privRoot: Message = (
			await call('POST', `/api/channels/${priv.id}/messages`, alice.token, { text: 'Secret root', nonce: 'pth1' })
		).body
		expect((await call('GET', `/api/messages/${privRoot.id}/replies`, bob.token)).status).toBe(404)
		expect((await call('GET', `/api/messages/${privRoot.id}/replies`)).status).toBe(404)
	})
})

describe('profiles', () => {
	test('users can update their profile, others and guests read it by username, and updates broadcast as user changes', async () => {
		const alice = await account()
		const bob = await account()
		const before = (await call('GET', '/api/version')).body.seq

		const saved = await call('PUT', '/api/me/profile', alice.token, {
			displayName: 'Alice Lind',
			title: 'Enterprise Sales Lead',
			timezone: 'Europe/Helsinki',
			fields: [
				{ label: 'Start Date', value: 'Oct 12, 2026' },
				{ label: 'Location', value: 'Helsinki' },
			],
		})
		expect(saved.status).toBe(200)
		expect(saved.body.user.displayName).toBe('Alice Lind')
		expect(saved.body.user.title).toBe('Enterprise Sales Lead')
		expect(saved.body.user.timezone).toBe('Europe/Helsinki')
		expect(saved.body.user.fields).toEqual([
			{ label: 'Start Date', value: 'Oct 12, 2026' },
			{ label: 'Location', value: 'Helsinki' },
		])

		// Readable by username (case-insensitive) for signed-in users and guests on a crawlable server.
		const asBob = await call('GET', `/api/users/${alice.username.toUpperCase()}`, bob.token)
		expect(asBob.status).toBe(200)
		expect(asBob.body.user.title).toBe('Enterprise Sales Lead')
		expect(asBob.body.user.fields).toHaveLength(2)
		const asGuest = await call('GET', `/api/users/${alice.username}`)
		expect(asGuest.status).toBe(200)
		expect(asGuest.body.user.displayName).toBe('Alice Lind')
		expect((await call('GET', '/api/users/nobody_here', bob.token)).status).toBe(404)

		// Live change reaches other signed-in users.
		const feed = (await call('GET', `/api/changes?since=${before}`, bob.token)).body.changes as Change[]
		const userChange = feed.find(
			(c): c is Extract<Change, { type: 'user' }> => c.type === 'user' && c.user.id === alice.id,
		)
		expect(userChange?.user.title).toBe('Enterprise Sales Lead')
		expect(userChange?.user.timezone).toBe('Europe/Helsinki')
		expect(userChange?.user.fields).toHaveLength(2)

		// Validation rejects an invalid time zone and empty field labels.
		expect((await call('PUT', '/api/me/profile', alice.token, { timezone: 'Mars/Olympus' })).status).toBe(422)
		expect((await call('PUT', '/api/me/profile', alice.token, { fields: [{ label: '', value: 'x' }] })).status).toBe(
			422,
		)

		// Empty strings clear fields cleanly.
		const cleared = await call('PUT', '/api/me/profile', alice.token, {
			displayName: '',
			title: '',
			timezone: '',
			fields: [],
		})
		expect(cleared.status).toBe(200)
		expect(cleared.body.user.displayName).toBeNull()
		expect(cleared.body.user.title).toBeNull()
		expect(cleared.body.user.timezone).toBeNull()
		expect(cleared.body.user.fields).toEqual([])
	})
})

describe('read positions', () => {
	test('tracks channel unreads, mark as unread, watched thread unreads, and user-scoped live sync', async () => {
		const alice = await account()
		const bob = await account()
		const carol = await account()
		const ch: Channel = (await call('POST', '/api/channels', alice.token, { name: `rd-${tid('x').slice(-6)}` })).body
		const m1: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, alice.token, { text: 'First', nonce: 'rd1' })
		).body

		// Joining an existing channel starts caught up (0 unreads).
		const joinedBob = await call('PUT', `/api/channels/${ch.id}/members/me`, bob.token)
		expect(joinedBob.body.unreadCount).toBe(0)
		expect(joinedBob.body.lastReadId).toBe(m1.id)
		await call('PUT', `/api/channels/${ch.id}/members/me`, carol.token)

		// New channel messages from Alice increment Bob's unread count but keep Alice at 0.
		const m2: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, alice.token, { text: 'Second', nonce: 'rd2' })
		).body
		const m3: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, alice.token, { text: 'Third', nonce: 'rd3' })
		).body
		const aliceCh: Channel = (await call('GET', `/api/channels/${ch.id}`, alice.token)).body
		const bobCh: Channel = (await call('GET', `/api/channels/${ch.id}`, bob.token)).body
		expect(aliceCh.unreadCount).toBe(0)
		expect(bobCh.unreadCount).toBe(2)
		expect(bobCh.lastReadId).toBe(m1.id)
		expect(bobCh.markedUnread).toBe(false)

		// Marking read up to m2 leaves m3 unread; marking read with no body clears all unreads.
		const partial = await call('PUT', `/api/channels/${ch.id}/read`, bob.token, { messageId: m2.id })
		expect(partial.status).toBe(200)
		expect(partial.body.channel.unreadCount).toBe(1)
		expect(partial.body.channel.lastReadId).toBe(m2.id)

		const allRead = await call('PUT', `/api/channels/${ch.id}/read`, bob.token, {})
		expect(allRead.body.channel.unreadCount).toBe(0)
		expect(allRead.body.channel.lastReadId).toBe(m3.id)

		// Mark as unread from m2 sets lastReadId to m1 and markedUnread = true (even on own messages).
		const seqBefore = (await call('GET', '/api/version')).body.seq
		const unread = await call('PUT', `/api/channels/${ch.id}/read`, alice.token, { unreadFrom: m2.id })
		expect(unread.status).toBe(200)
		expect(unread.body.channel.lastReadId >= m1.id && unread.body.channel.lastReadId < m2.id).toBe(true)
		expect(unread.body.channel.unreadCount).toBe(2)
		expect(unread.body.channel.markedUnread).toBe(true)

		// Read-position changes reach only the user who changed them, never other members.
		const aliceFeed = (await call('GET', `/api/changes?since=${seqBefore}`, alice.token)).body.changes as Change[]
		const bobFeed = (await call('GET', `/api/changes?since=${seqBefore}`, bob.token)).body.changes as Change[]
		expect(aliceFeed.some((c) => c.type === 'member' && c.channel.id === ch.id && c.channel.markedUnread)).toBe(true)
		expect(bobFeed.some((c) => c.type === 'member' && c.userId === alice.id)).toBe(false)

		// Watched threads: Bob replies to Alice's m1 -> Alice (root author) sees 1 thread unread; Carol (unwatched) sees 0.
		const r1: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
				text: 'Reply one',
				threadId: m1.id,
				nonce: 'rd-r1',
			})
		).body
		const aliceRoot: Message = (await call('GET', `/api/messages/${m1.id}`, alice.token)).body
		const carolRoot: Message = (await call('GET', `/api/messages/${m1.id}`, carol.token)).body
		expect(aliceRoot.thread?.unreadCount).toBe(1)
		expect(aliceRoot.thread?.lastReadId).toBe('')
		expect(carolRoot.thread?.unreadCount).toBe(0)
		expect(carolRoot.thread?.lastReadId).toBeNull()
		expect((await call('GET', `/api/channels/${ch.id}`, alice.token)).body.threadUnreadCount).toBe(1)
		expect((await call('GET', `/api/channels/${ch.id}`, carol.token)).body.threadUnreadCount).toBe(0)

		// Mentioning Carol in a reply starts watching the thread for Carol right before that reply.
		const r2: Message = (
			await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
				text: `Looping in @${carol.username}`,
				threadId: m1.id,
				nonce: 'rd-r2',
			})
		).body
		const carolReplies = await call('GET', `/api/messages/${m1.id}/replies`, carol.token)
		expect(carolReplies.body.read.unreadCount).toBe(1)
		expect(carolReplies.body.read.lastReadId).toBe(r1.id)
		expect((await call('GET', `/api/channels/${ch.id}`, alice.token)).body.threadUnreadCount).toBe(2)

		// Marking the thread read clears Alice's thread unreads and emits thread_read only to Alice.
		const seqThread = (await call('GET', '/api/version')).body.seq
		const readThread = await call('PUT', `/api/messages/${m1.id}/read`, alice.token, {})
		expect(readThread.status).toBe(200)
		expect(readThread.body.read.unreadCount).toBe(0)
		expect(readThread.body.read.lastReadId).toBe(r2.id)
		expect(readThread.body.channel.threadUnreadCount).toBe(0)
		const aliceTFeed = (await call('GET', `/api/changes?since=${seqThread}`, alice.token)).body.changes as Change[]
		const bobTFeed = (await call('GET', `/api/changes?since=${seqThread}`, bob.token)).body.changes as Change[]
		expect(aliceTFeed.some((c) => c.type === 'thread_read' && c.read.threadId === m1.id)).toBe(true)
		expect(bobTFeed.some((c) => c.type === 'thread_read')).toBe(false)

		// Marking a thread reply unread from r1 sets markedUnread = true and unreadCount = 2.
		const unreadThread = await call('PUT', `/api/messages/${m1.id}/read`, alice.token, { unreadFrom: r1.id })
		expect(unreadThread.status).toBe(200)
		expect(unreadThread.body.read.unreadCount).toBe(2)
		expect(unreadThread.body.read.lastReadId).toBe('')
		expect(unreadThread.body.read.markedUnread).toBe(true)
		expect(unreadThread.body.channel.threadUnreadCount).toBe(2)

		// Guests see zero unreads and cannot call PUT /read.
		expect((await call('GET', `/api/channels/${ch.id}`)).body.unreadCount).toBe(0)
		expect((await call('PUT', `/api/channels/${ch.id}/read`, undefined, {})).status).toBe(401)
		expect(
			(await call('PUT', `/api/channels/${ch.id}/read`, alice.token, { messageId: m2.id, unreadFrom: m2.id })).status,
		).toBe(422)
	})
})

describe('custom emoji', () => {
	test('exposes catalog and live changes, validates custom reactions, and gates private files', async () => {
		const { mirror } = await import('./mirror')
		const { db } = await import('./db')
		const alice = await account()
		const ch = (await call('POST', '/api/channels', alice.token, { name: 'em-room' })).body
		const msg = (
			await call('POST', `/api/channels/${ch.id}/messages`, alice.token, { text: 'hello :torille:', nonce: 'em1' })
		).body
		const seq0 = (await call('GET', '/api/version')).body.seq

		const png = new Uint8Array([
			0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
			0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
		])
		const file = mirror('test-emoji').saveEmoji('torille', png, 'https://emoji.slack-edge.com/T1/torille/1.png')!
		expect(file).toBeTruthy()

		// Catalog and live changes expose the custom emoji.
		const list = await call('GET', '/api/emoji', alice.token)
		expect(list.status).toBe(200)
		expect(list.body.emoji).toContainEqual({ name: 'torille', file })
		const feed = (await call('GET', `/api/changes?since=${seq0}`, alice.token)).body.changes as Change[]
		expect(feed).toContainEqual(expect.objectContaining({ type: 'emoji', name: 'torille', file }))

		// Custom emoji reactions validate catalog membership on add, stay removable after catalog deletion, and never enter status.
		const badReact = await call('PUT', `/api/messages/${msg.id}/reactions/${encodeURIComponent(':nope:')}`, alice.token)
		expect(badReact.status).toBe(422)
		const badStatus = await call('PUT', '/api/me/status', alice.token, { text: 'busy', emoji: ':torille:' })
		expect(badStatus.status).toBe(422)
		const added = await call('PUT', `/api/messages/${msg.id}/reactions/${encodeURIComponent(':torille:')}`, alice.token)
		expect(added.status).toBe(200)
		expect(added.body.reactions).toEqual([
			{
				emoji: ':torille:',
				count: 1,
				mine: true,
				users: [{ id: alice.id, username: alice.username, displayName: null }],
			},
		])

		db.query('DELETE FROM custom_emoji WHERE name = ?').run('torille')
		const removed = await call(
			'DELETE',
			`/api/messages/${msg.id}/reactions/${encodeURIComponent(':torille:')}`,
			alice.token,
		)
		expect(removed.status).toBe(200)
		expect(removed.body.reactions).toEqual([])

		// On a private server, /files/<emoji> rejects anonymous reads even after removal, while signed-in viewers succeed.
		const prevCrawlable = config.crawlable
		try {
			;(config as { crawlable: boolean }).crawlable = false
			const anon = await fetch(new Request(`http://localhost/files/${file}`))
			expect(anon.status).toBe(404)
			const authed = await fetch(
				new Request(`http://localhost/files/${file}`, { headers: { authorization: `Bearer ${alice.token}` } }),
			)
			expect(authed.status).toBe(200)
			expect(authed.headers.get('content-type')).toBe('image/png')
		} finally {
			;(config as { crawlable: boolean }).crawlable = prevCrawlable
		}
	})
})

describe('replies-only channels', () => {
	test('lets only the owner post top-level messages, rename, pin, and toggle settings while others reply in threads silently', async () => {
		const alice = await account()
		const bob = await account()

		const created = await call('POST', '/api/channels', alice.token, { name: 'announcements', repliesOnly: true })
		expect(created.status).toBe(201)
		expect(created.body.repliesOnly).toBe(true)
		expect(created.body.owner).toBe(true)
		const ch = created.body

		const root = await call('POST', `/api/channels/${ch.id}/messages`, alice.token, {
			text: 'Welcome everyone',
			nonce: 'ro-root',
		})
		expect(root.status).toBe(201)

		// Bob joins and leaves without adding join/leave system messages, then rejoins.
		const joined = await call('PUT', `/api/channels/${ch.id}/members/me`, bob.token)
		expect(joined.status).toBe(200)
		expect(joined.body.repliesOnly).toBe(true)
		expect(joined.body.owner).toBe(false)
		expect((await call('DELETE', `/api/channels/${ch.id}/members/me`, bob.token)).status).toBe(200)
		expect((await call('PUT', `/api/channels/${ch.id}/members/me`, bob.token)).status).toBe(200)

		const history = (await call('GET', `/api/channels/${ch.id}/messages`, bob.token)).body.messages as Message[]
		expect(history.map((m) => m.kind)).toEqual(['created', null])

		// Non-owner cannot post top-level messages, broadcast replies, rename, pin, or turn off repliesOnly.
		const blockedPost = await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
			text: 'Top level from bob',
			nonce: 'ro-top',
		})
		expect(blockedPost.status).toBe(403)
		expect(blockedPost.body.error).toBe('replies_only')

		const blockedBroadcast = await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
			text: 'Broadcast from bob',
			threadId: root.body.id,
			alsoSend: true,
			nonce: 'ro-bcast',
		})
		expect(blockedBroadcast.status).toBe(403)
		expect(blockedBroadcast.body.error).toBe('replies_only')

		expect((await call('PATCH', `/api/channels/${ch.id}`, bob.token, { name: 'hijacked' })).status).toBe(403)
		expect((await call('PATCH', `/api/channels/${ch.id}`, bob.token, { repliesOnly: false })).status).toBe(403)
		expect((await call('PUT', `/api/messages/${root.body.id}/pin`, bob.token)).status).toBe(403)

		// Validation rejects empty PATCH or empty name.
		expect((await call('PATCH', `/api/channels/${ch.id}`, alice.token, {})).status).toBe(422)
		expect((await call('PATCH', `/api/channels/${ch.id}`, alice.token, { name: '' })).status).toBe(422)

		// Non-owner can reply in threads, edit/delete their own reply, and react.
		const reply = await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
			text: 'Hello in thread',
			threadId: root.body.id,
			nonce: 'ro-reply',
		})
		expect(reply.status).toBe(201)
		expect((await call('PATCH', `/api/messages/${reply.body.id}`, bob.token, { text: 'Edited reply' })).status).toBe(
			200,
		)
		expect((await call('PUT', `/api/messages/${root.body.id}/reactions/%F0%9F%91%8D`, bob.token)).status).toBe(200)
		expect((await call('DELETE', `/api/messages/${reply.body.id}`, bob.token)).status).toBe(200)

		// Owner can pin and rename silently without adding system clutter, and toggle repliesOnly off.
		expect((await call('PUT', `/api/messages/${root.body.id}/pin`, alice.token)).status).toBe(200)
		const renamed = await call('PATCH', `/api/channels/${ch.id}`, alice.token, { name: 'updates' })
		expect(renamed.status).toBe(200)
		expect(renamed.body.name).toBe('updates')
		const stillClean = (await call('GET', `/api/channels/${ch.id}/messages`, bob.token)).body.messages as Message[]
		expect(stillClean.map((m) => m.kind)).toEqual(['created', null])

		const opened = await call('PATCH', `/api/channels/${ch.id}`, alice.token, { repliesOnly: false })
		expect(opened.status).toBe(200)
		expect(opened.body.repliesOnly).toBe(false)

		// Once reopened, Bob can post top-level messages, but still cannot toggle repliesOnly back on.
		expect(
			(
				await call('POST', `/api/channels/${ch.id}/messages`, bob.token, {
					text: 'Now open',
					nonce: 'ro-open',
				})
			).status,
		).toBe(201)
		expect((await call('PATCH', `/api/channels/${ch.id}`, bob.token, { repliesOnly: true })).status).toBe(403)
	})
})
