// Imports a written company history (users, channels, messages, reactions) into an empty database with
// its original timestamps, so a demo can open on months of realistic chat. It checks the whole history
// first and lists every problem with its file and line.
//
// A history directory holds users.ason, a list of { username, name, status? }, and chat/<channel>/*.txt, one
// folder per channel named as it was created; files are read in name order. Times are local to
// Europe/Helsinki. A channel file looks like this:
//
//   # 2026-06-15                          a date; times below are on this day
//   09:00 mikko created                   creates the channel; the first line of its first file
//   09:00 mikko created private           or creates a private channel, which only its members see
//   09:05 sanna joined                    also: left, renamed <new-name>; never in a private channel
//   09:06 sanna added anna                adds anna: the only way into a private channel
//   09:12 mikko: Huomenta!                a message; HH:MM:SS also works
//     second line of the same message     indented lines continue the message above (a blank line
//                                         before an indented text line starts a new paragraph)
//     + 👍 sanna anna 😂 mikko             reactions to the message above: an emoji, then who reacted
//     📌 sanna                            pins the message above (as sanna)
//     📎 menu.pdf                         attaches files/menu.pdf from the history directory; a
//                                         message with files may leave its text empty ("09:12 mikko:")
//   09:13 sanna > mikko 09:12: joo        a reply to mikko's message at 09:12 in this channel
//   09:14 anna (edited 09:20): text       edited at 09:20 the same day
//   09:15 anna (deleted)                  a deleted message
//
// Blank lines between messages are skipped. Messages in the same minute get ascending random seconds.
//
// A user's optional status is their status at import: { emoji: '📍', text: 'At booth B12', until: '2026-11-20 18:00' },
// where emoji and until are optional; a status whose until has passed is gone. A user's optional photo is
// the path of an image in the history directory, such as photo: 'photos/anna.png'; it is saved in both photo sizes.
import { parse, stringify } from '../shared/ason'
import { tidAt } from '../shared/tid'
import {
	emojiProblem,
	maxProfileFields,
	profileFieldLabelProblem,
	profileFieldValueProblem,
	statusTextProblem,
	timezoneProblem,
	titleProblem,
	usernameKey,
} from '../shared/rules'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { saveMentions } from './chat'
import { db } from './db'
import { imageInfo, photoSizes, saveFile, savePhoto } from './files'

type Event = {
	where: string
	ms: number
	seconds: boolean
	user: string
	kind: 'message' | 'created' | 'joined' | 'left' | 'renamed' | 'added'
	text: string
	private?: boolean
	reply?: { user: string; minute: number }
	edited?: number
	deleted?: boolean
	pinnedBy?: string
	reactions: { emoji: string; user: string }[]
	files: string[]
}

// Milliseconds since the epoch for a wall-clock time in Helsinki.
function helsinki(date: string, h: number, m: number, s: number) {
	const guess = Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`) + s * 1000
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'Europe/Helsinki',
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).formatToParts(guess)
	const p = Object.fromEntries(parts.map((x) => [x.type, x.value]))
	const shown = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`)
	return guess - (shown - guess)
}

function parseChannel(dir: string, files: string[], problems: string[]) {
	const events: Event[] = []
	let date = ''
	for (const file of files) {
		const lines = readFileSync(join(dir, file), 'utf8').split('\n')
		let hadBlank = false
		lines.forEach((line, i) => {
			const where = `${join(dir, file)}:${i + 1}`
			const bad = (why: string) => problems.push(`${where}: ${why}`)
			if (!line.trim()) return void (hadBlank = true)
			const blank = hadBlank
			hadBlank = false
			const day = /^# (\d{4}-\d\d-\d\d)\b/.exec(line)
			if (day) return void (date = day[1])
			if (/^\s/.test(line)) {
				const last = events.at(-1)
				if (!last || last.kind !== 'message') return bad('an indented line must follow a message')
				const body = line.trim()
				if (body.startsWith('📎 ')) return void last.files.push(body.slice(3).trim())
				if (body === '📌' || body.startsWith('📌 ')) {
					const who = body.slice('📌'.length).trim()
					if (!/^\w+$/.test(who)) return bad('write a pin as "📌 username"')
					if (last.pinnedBy !== undefined) return bad('a message can only be pinned once')
					last.pinnedBy = who
					return
				}
				if (!body.startsWith('+ ')) {
					const gap = last.text ? (blank ? '\n\n' : '\n') : ''
					return void (last.text += gap + line.replace(/^ {1,2}/, ''))
				}
				let emoji = ''
				for (const token of body.slice(2).trim().split(/\s+/)) {
					if (!emojiProblem(token)) emoji = token
					else if (!emoji) return bad(`a reaction needs an emoji before ${token}`)
					else last.reactions.push({ emoji, user: token })
				}
				return
			}
			const m = /^(\d\d):(\d\d)(?::(\d\d))? (\w+)(.*)$/.exec(line)
			if (!m) return bad('expected "HH:MM user: text", a system line or "# YYYY-MM-DD"')
			if (!date) return bad('a time needs a "# YYYY-MM-DD" line above it')
			const [, hh, mm, ss, user, rest] = m
			const event: Event = {
				where,
				ms: helsinki(date, +hh, +mm, +(ss ?? 0)),
				seconds: ss !== undefined,
				user,
				kind: 'message',
				text: '',
				reactions: [],
				files: [],
			}
			const system =
				/^ (created|joined|left)( private)?$|^ (renamed|added) ([\p{Ll}\p{Lo}\p{Lm}\p{M}\p{N}_-]{1,80})$/u.exec(rest)
			if (system && system[2] && system[1] !== 'created') return bad('only "created" can be private')
			if (system) {
				event.kind = (system[1] ?? system[3]) as Event['kind']
				event.text = system[4] ?? ''
				event.private = !!system[2]
				return void events.push(event)
			}
			const msg = /^(?: > (\w+) (\d\d):(\d\d))?(?: \((?:edited (\d\d):(\d\d)|(deleted))\))?(?:: ?(.*))?$/.exec(rest)
			if (!msg) return bad('expected ": text", " > user HH:MM: text", "(edited HH:MM)" or "(deleted)"')
			const [, replyUser, rh, rm, eh, em, deleted, text] = msg
			if (replyUser) event.reply = { user: replyUser, minute: helsinki(date, +rh, +rm, 0) }
			if (eh) {
				event.edited = helsinki(date, +eh, +em, 0)
				if (event.edited < event.ms) return bad('an edit must come after the message')
			}
			event.deleted = !!deleted
			event.text = text ?? ''
			events.push(event)
		})
	}
	// Same-minute events without seconds get ascending random seconds, in their written order.
	for (let i = 0; i < events.length;) {
		let j = i
		while (j < events.length && events[j].ms === events[i].ms && !events[j].seconds) j++
		const offsets = Array.from({ length: j - i }, () => Math.floor(Math.random() * 60_000)).sort((a, b) => a - b)
		offsets.forEach((o, k) => (events[i + k].ms += o))
		i = Math.max(j, i + 1)
	}
	return events
}

export async function importHistory(dir: string) {
	const problems: string[] = []
	const users = parse(readFileSync(join(dir, 'users.ason'), 'utf8')) as {
		username: string
		name: string
		photo?: string
		title?: string
		timezone?: string
		fields?: { label: string; value: string }[]
		status?: { text: string; emoji?: string; until?: string }
	}[]
	const known = new Set(users.map((u) => u.username))
	const statusUntil = new Map<string, number>()
	for (const { username, status, photo, title, timezone, fields } of users) {
		const bad = (why: string) => problems.push(`users.ason: ${username}: ${why}`)
		if (photo !== undefined && !(existsSync(join(dir, photo)) && imageInfo(readFileSync(join(dir, photo)))))
			bad(`${photo} is not a PNG, GIF, JPEG or WebP image`)
		if (title !== undefined) {
			const p = titleProblem(title)
			if (p) bad(p)
		}
		if (timezone !== undefined) {
			const p = timezoneProblem(timezone)
			if (p) bad(p)
		}
		if (fields !== undefined) {
			if (!Array.isArray(fields)) bad('fields must be an array of { label, value }')
			else {
				if (fields.length > maxProfileFields) bad(`keep at most ${maxProfileFields} profile fields`)
				for (const f of fields) {
					const lp = profileFieldLabelProblem(f?.label ?? '')
					if (lp) bad(lp)
					const vp = profileFieldValueProblem(f?.value ?? '')
					if (vp) bad(vp)
				}
			}
		}
		if (!status) continue
		const problem = statusTextProblem(status.text ?? '')
		if (problem) bad(problem)
		if (status.emoji !== undefined && emojiProblem(status.emoji)) bad('a status emoji must be one emoji')
		if (status.until === undefined) continue
		const t = /^(\d{4}-\d\d-\d\d) (\d\d):(\d\d)$/.exec(status.until)
		if (!t) bad('write a status until as "YYYY-MM-DD HH:MM"')
		else statusUntil.set(username, helsinki(t[1], +t[2], +t[3], 0))
	}
	const userIds = new Map<string, string>()
	const firstSeen = new Map<string, number>()
	const channels: {
		id: string
		name: string
		private: boolean
		createdAt: number
		members: Map<string, number>
		messages: (Event & { id: string; threadId: string | null })[]
	}[] = []
	const chatDir = join(dir, 'chat')
	for (const folder of readdirSync(chatDir).sort()) {
		const files = readdirSync(join(chatDir, folder))
			.filter((f) => f.endsWith('.txt'))
			.sort()
		const events = parseChannel(join(chatDir, folder), files, problems)
		const members = new Map<string, number>()
		const messages: (typeof channels)[number]['messages'] = []
		let name = folder
		let last = 0
		events.forEach((e, i) => {
			const bad = (why: string) => problems.push(`${e.where}: ${why}`)
			if (!known.has(e.user)) return bad(`${e.user} is not in users.ason`)
			if (e.ms < last) return bad('this line is earlier than the line before it')
			last = e.ms = Math.max(e.ms, last + 1)
			if (!firstSeen.has(e.user) || firstSeen.get(e.user)! > e.ms) firstSeen.set(e.user, e.ms)
			if ((i === 0) !== (e.kind === 'created')) return bad('"created" must be the channel\'s first line, once')
			if (e.kind === 'joined' && events[0].private) return bad('nobody joins a private channel; a member adds them')
			if (e.kind === 'created' || e.kind === 'joined') {
				if (members.has(e.user)) return bad(`${e.user} is already a member`)
				members.set(e.user, e.ms)
			} else if (!members.has(e.user)) return bad(`${e.user} must join before this`)
			if (e.kind === 'added') {
				if (!known.has(e.text)) return bad(`${e.text} is not in users.ason`)
				if (members.has(e.text)) return bad(`${e.text} is already a member`)
				members.set(e.text, e.ms)
				if (!firstSeen.has(e.text) || firstSeen.get(e.text)! > e.ms) firstSeen.set(e.text, e.ms)
			}
			if (e.kind === 'left') members.delete(e.user)
			if (e.kind === 'renamed') name = e.text
			if (e.kind === 'message' && !e.deleted && !e.text.trim() && !e.files.length)
				return bad('a message needs text or a file')
			for (const f of e.files) if (!existsSync(join(dir, 'files', f))) bad(`files/${f} does not exist`)
			let threadId: string | null = null
			if (e.reply) {
				const { user, minute } = e.reply
				const target = messages.findLast(
					(m) => m.kind === 'message' && m.user === user && m.ms >= minute && m.ms < minute + 60_000,
				)
				if (!target) return bad(`no message from ${user} at that minute to reply to`)
				if (target.deleted) return bad('a deleted message cannot be replied to')
				threadId = target.threadId ?? target.id
			}
			for (const r of e.reactions) {
				if (!known.has(r.user)) bad(`${r.user} is not in users.ason`)
				else if (!members.has(r.user)) bad(`${r.user} must join before reacting`)
			}
			if (new Set(e.reactions.map((r) => r.emoji + ' ' + r.user)).size < e.reactions.length)
				bad('the same person reacts twice with the same emoji')
			if (e.pinnedBy !== undefined) {
				if (e.deleted) bad('a deleted message cannot be pinned')
				if (!known.has(e.pinnedBy)) bad(`${e.pinnedBy} is not in users.ason`)
				else if (!members.has(e.pinnedBy)) bad(`${e.pinnedBy} must join before pinning`)
			}
			messages.push({ ...e, id: tidAt('m', e.ms), threadId })
		})
		if (events.length)
			channels.push({
				id: tidAt('c', events[0].ms),
				name,
				private: !!events[0].private,
				createdAt: events[0].ms,
				members,
				messages,
			})
	}
	const names = new Set<string>()
	for (const c of channels) {
		if (names.has(c.name.toLowerCase())) problems.push(`${chatDir}: two channels end up named #${c.name}`)
		names.add(c.name.toLowerCase())
	}
	if (problems.length) throw new Error(`${problems.length} problems:\n${problems.slice(0, 100).join('\n')}`)

	const photos = new Map<string, Awaited<ReturnType<typeof photoSizes>>>()
	for (const u of users)
		if (u.photo !== undefined) photos.set(u.username, await photoSizes(readFileSync(join(dir, u.photo))))
	db.transaction(() => {
		if (db.query('SELECT 1 FROM users LIMIT 1').get())
			throw new Error('This database already has users. Choose an empty directory with --data.')
		const user = db.query(
			`INSERT INTO users (id, username, username_key, display_name, password_hash, created_at, status_text, status_emoji, status_expires_at, photo, photo_large, title, timezone, profile_fields)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		for (const u of users) {
			const at = firstSeen.get(u.username)
			if (at === undefined) continue
			const id = tidAt('u', at - 60_000)
			userIds.set(u.username, id)
			const s = u.status
			const sizes = photos.get(u.username)
			const photo = sizes ? savePhoto(sizes, id) : null
			const cleanedFields = (u.fields ?? []).map((f) => ({ label: f.label.trim(), value: f.value.trim() }))
			user.run(
				id,
				u.username,
				usernameKey(u.username),
				u.name,
				'',
				at - 60_000,
				s?.text.trim() ?? null,
				s?.emoji ?? null,
				statusUntil.get(u.username) ?? null,
				photo?.photo ?? null,
				photo?.photoLarge ?? null,
				u.title?.trim() || null,
				u.timezone?.trim() || null,
				stringify(cleanedFields, 'short'),
			)
		}
		const channel = db.query('INSERT INTO channels (id, name, private, created_at) VALUES (?, ?, ?, ?)')
		const names = new Map(users.map((u) => [u.username, u.name]))
		const member = db.query('INSERT INTO members (channel_id, user_id, joined_at, last_read_id) VALUES (?, ?, ?, ?)')
		const message = db.query(
			`INSERT INTO messages (id, channel_id, user_id, kind, text, files, thread_id, also_send, nonce, created_at, edited_at, deleted_at, pinned_at, pinned_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		const reaction = db.query('INSERT INTO reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)')
		for (const c of channels) {
			channel.run(c.id, c.name, c.private ? 1 : 0, c.createdAt)
			const latestId =
				c.messages
					.filter((m) => m.kind === 'message' && !m.deleted && !m.threadId)
					.map((m) => m.id)
					.sort()
					.at(-1) ?? ''
			for (const [u, at] of c.members) member.run(c.id, userIds.get(u)!, at, latestId)
			for (const m of c.messages) {
				const deletedAt = m.deleted ? m.ms + 30_000 + Math.floor(Math.random() * 600_000) : null
				const pinnedAt = !m.deleted && m.pinnedBy ? m.ms + 30_000 + Math.floor(Math.random() * 180_000) : null
				const pinnedBy = !m.deleted && m.pinnedBy ? userIds.get(m.pinnedBy)! : null
				message.run(
					m.id,
					c.id,
					userIds.get(m.user)!,
					m.kind === 'message' ? null : m.kind,
					m.kind === 'added' ? names.get(m.text)! : m.deleted ? '' : m.text,
					m.deleted || !m.files.length
						? null
						: stringify(
								m.files.map((f) =>
									saveFile(readFileSync(join(dir, 'files', f)), basename(f), userIds.get(m.user)!, c.id),
								),
								'short',
							),
					m.threadId,
					0,
					m.id,
					m.ms,
					m.edited === undefined ? null : Math.max(m.edited, m.ms + 60_000),
					deletedAt,
					pinnedAt,
					pinnedBy,
				)
				if (m.deleted) continue
				if (pinnedAt && pinnedBy) {
					const pinMsgId = tidAt('m', pinnedAt)
					message.run(pinMsgId, c.id, pinnedBy, 'pinned', '', null, null, 0, pinMsgId, pinnedAt, null, null, null, null)
				}
				saveMentions(m.id, m.text)
				for (const r of m.reactions) {
					const delay = 5_000 + Math.floor(Math.random() * Math.random() * 3_600_000)
					reaction.run(m.id, userIds.get(r.user)!, r.emoji, m.ms + delay)
				}
			}
		}
	}).immediate()
	const count = channels.reduce((n, c) => n + c.messages.length, 0)
	return `Imported ${firstSeen.size} users, ${channels.length} channels and ${count} messages.`
}
