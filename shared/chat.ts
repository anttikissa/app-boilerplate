// Keep the chat payloads consistent across HTTP responses and live events.
// photo is a file name at /files/<photo>; clients show initials without one.
export type User = {
	id: string
	username: string
	displayName: string | null
	photo?: string | null
	status?: Status | null
}

// One arbitrary text row on a profile ("Start Date", "Location", or any bridged Slack field).
export type ProfileField = { label: string; value: string }

// Full user profile: returned by GET /api/users/:username, GET /api/me, PUT /api/me/profile, and user changes.
// photoLarge is the profile photo for the profile page and zoom; photo stays small for avatars beside names.
export type Profile = User & {
	photoLarge?: string | null
	title: string | null
	timezone: string | null
	fields: ProfileField[]
}

// A short note beside a user's name, such as "📍 At booth B12". Clients hide it after expiresAt.
export type Status = { text: string; emoji: string | null; expiresAt: string | null }

// The name shown for a user: the display name, else the username.
export const nameOf = (u: User) => u.displayName ?? u.username

// An @username in message text: not inside a word or an email address, and a period after it ends the sentence.
// Group 1 is the username.
export const mentionPattern =
	/(?<![\p{L}\p{M}\p{N}_@])@([\p{L}\p{M}\p{N}_.-]{1,20}[\p{L}\p{M}\p{N}_-])(?![\p{L}\p{M}\p{N}_-])/gu

// An http(s) URL in message text, before trimming trailing punctuation and unmatched closing brackets.
const urlPattern = /(?<![\w])https?:\/\/[^\s<>"`]+/gi
const trailingUrlPunct = /[.,;:!?'"\u2019\u201d\u00bb\u2026]$/
const bracketPairs: [string, string][] = [
	['(', ')'],
	['[', ']'],
	['{', '}'],
]

function trimUrl(raw: string): { text: string; href: string } | null {
	let s = raw
	for (;;) {
		if (trailingUrlPunct.test(s)) {
			s = s.slice(0, -1)
			continue
		}
		const unmatched = bracketPairs.some(([open, close]) => {
			if (!s.endsWith(close)) return false
			let opens = 0
			let closes = 0
			for (const ch of s) {
				if (ch === open) opens++
				else if (ch === close) closes++
			}
			return closes > opens
		})
		if (unmatched) {
			s = s.slice(0, -1)
			continue
		}
		break
	}
	try {
		const u = new URL(s)
		if (
			(u.protocol === 'http:' || u.protocol === 'https:') &&
			/[a-z0-9]/i.test(u.hostname) &&
			!u.hostname.startsWith('.') &&
			!u.hostname.endsWith('.')
		) {
			return { text: s, href: u.href }
		}
	} catch {}
	return null
}

export function urlSpans(text: string) {
	const spans: { start: number; end: number; text: string; href: string }[] = []
	for (const m of text.matchAll(urlPattern)) {
		const link = trimUrl(m[0])
		if (link) spans.push({ start: m.index, end: m.index + link.text.length, ...link })
	}
	return spans
}

// A custom emoji image served at /files/<file>, referenced in text and reactions as ":<name>:".
export type CustomEmoji = { name: string; file: string }

export type MessagePart =
	| { type: 'text'; text: string }
	| { type: 'link'; text: string; href: string }
	| { type: 'mention'; text: string; user: { id: string; username: string } }
	| { type: 'emoji'; text: string; emoji: CustomEmoji }

// The text with every @from mention (any case, outside HTTP(S) URLs) written as @to.
export function renameMentions(text: string, from: string, to: string) {
	const urls = urlSpans(text)
	const key = from.toLowerCase()
	return text.replace(mentionPattern, (whole: string, name: string, start: number) =>
		name.toLowerCase() === key && !urls.some((u) => start < u.end && start + whole.length > u.start) ? `@${to}` : whole,
	)
}

// Writes user's current username into a held message's @mentions of them, as the server did on the rename.
// Returns false, changing nothing, when another person in the message already has that name (two people
// swapped names while the client was away); then only a fresh copy from the server is right.
export function followRename(
	m: { text: string; mentions: { id: string; username: string }[] },
	user: { id: string; username: string },
) {
	const mine = m.mentions.find((x) => x.id === user.id)
	if (!mine || mine.username === user.username) return true
	const key = user.username.toLowerCase()
	if (m.mentions.some((x) => x.id !== user.id && x.username.toLowerCase() === key)) return false
	m.text = renameMentions(m.text, mine.username, user.username)
	mine.username = user.username
	return true
}
// Usernames mentioned with @username outside HTTP(S) URLs.
export function mentionNames(text: string) {
	const urls = urlSpans(text)
	const names: string[] = []
	for (const m of text.matchAll(mentionPattern)) {
		const start = m.index
		const end = start + m[0].length
		if (urls.some((u) => start < u.end && end > u.start)) continue
		names.push(m[1])
	}
	return names
}

// Splits message text into plain text, safe http(s) links, matched @mentions, and known :custom_emoji:
// without letting mentions or emoji split URLs (such as https://example.com/@alice or https://example.com/:x:).
export function messageParts(
	text: string,
	mentions: { id: string; username: string }[] = [],
	customEmoji: Record<string, string> = {},
): MessagePart[] {
	const urls = urlSpans(text)
	const spans: { start: number; end: number; part: Exclude<MessagePart, { type: 'text' }> }[] = urls.map((u) => ({
		start: u.start,
		end: u.end,
		part: { type: 'link', text: u.text, href: u.href },
	}))
	if (mentions.length) {
		const byLower = new Map(mentions.map((u) => [u.username.toLowerCase(), u]))
		for (const m of text.matchAll(mentionPattern)) {
			const start = m.index
			const end = start + m[0].length
			if (urls.some((u) => start < u.end && end > u.start)) continue
			const user = byLower.get(m[1].toLowerCase())
			if (user) spans.push({ start, end, part: { type: 'mention', text: m[0], user } })
		}
	}
	if (text.includes(':') && Object.keys(customEmoji).length) {
		const pattern = /:([\p{L}\p{M}\p{N}_+-]{1,64}):/gu
		for (let m: RegExpExecArray | null; (m = pattern.exec(text));) {
			const name = m[1].toLowerCase()
			if (!Object.hasOwn(customEmoji, name)) {
				pattern.lastIndex = m.index + 1
				continue
			}
			const start = m.index
			const end = start + m[0].length
			if (spans.some((s) => start < s.end && end > s.start)) {
				pattern.lastIndex = m.index + 1
				continue
			}
			spans.push({ start, end, part: { type: 'emoji', text: m[0], emoji: { name, file: customEmoji[name] } } })
		}
	}
	spans.sort((a, b) => a.start - b.start)
	const out: MessagePart[] = []
	let at = 0
	for (const s of spans) {
		if (s.start > at) out.push({ type: 'text', text: text.slice(at, s.start) })
		out.push(s.part)
		at = s.end
	}
	if (at < text.length || !out.length) out.push({ type: 'text', text: text.slice(at) })
	return out
}

// A system message tells what the author did; text is empty except for renamed, where it is the new name,
// and added, where it is the name of the user the author added.
export type MessageKind = 'created' | 'joined' | 'left' | 'renamed' | 'added' | 'pinned' | 'unpinned'

// What a system message says after the author's name.
export function systemText(kind: MessageKind, text: string) {
	if (kind === 'created') return 'created the channel'
	if (kind === 'joined') return 'joined the channel'
	if (kind === 'left') return 'left the channel'
	if (kind === 'added') return `added ${text}`
	if (kind === 'pinned') return 'pinned a message'
	if (kind === 'unpinned') return 'unpinned a message'
	return `renamed the channel to #${text}`
}

// A file attached to a message, at /files/<file>. Images and videos have their size in pixels.
export type Attachment = { file: string; name: string; size: number; w?: number; h?: number }

// A video plays in the page: the server serves these types inline.
export const isVideo = (f: { file: string }) => /\.(mp4|m4v|mov|webm)$/.test(f.file)
export const isImage = (f: Attachment) => !!(f.w && f.h) && !isVideo(f)

// A card for a link in a message: the page's title, site and summary, with its image saved as a file here.
export type Preview = { url: string; title?: string; site?: string; text?: string; image?: Attachment }

// The text a message stands for where only text fits (a thread excerpt, a push): its text, else its file names.
export const summaryOf = (m: { text: string; files: Attachment[] }) =>
	m.text || m.files.map((f) => `📎 ${f.name}`).join(' ')

export type ActivityItem = {
	id: string
	channelId: string
	threadId: string | null
	firstUnread: string | null
	unreadCount: number
	author: User
	names: string[]
	preview: string
	reaction: string | null
	createdAt: string | null
}

export type Pin = { by: User; at: string }

// Summary attached to a root message that has at least one non-deleted reply.
export type ThreadSummary = {
	count: number
	lastReplyAt: string
	// Unique authors of non-deleted replies, most recent replier first.
	participants: User[]
	// Per-viewer unread state for watched threads (0 / null / false when unwatched or guest).
	unreadCount: number
	lastReadId: string | null
	markedUnread: boolean
}

// Root message preview attached to thread replies (shown on broadcast replies in the channel).
export type ThreadParent = {
	id: string
	author: User
	excerpt: string
}

export type Channel = {
	id: string
	name: string
	createdAt: string
	memberCount: number
	pinCount: number
	joined: boolean
	// Only members see a private channel; it is private from its creation, and members add others.
	private: boolean
	// A mirror of a channel in another service. Rename, leave, add and pin stay there.
	mirror?: boolean
	// The viewer cannot write here: a mirror whose plugin does not send their messages to the outside service.
	readOnly: boolean
	// Only the owner can post top-level messages, rename, pin, or change settings; others reply in threads.
	repliesOnly?: boolean
	// Whether the viewer owns this channel.
	owner?: boolean
	// Per-viewer read position (null / 0 / false for guests and unjoined channels).
	lastReadId: string | null
	unreadCount: number
	threadUnreadCount: number
	markedUnread: boolean
}

// A reaction pill on a message: the emoji (Unicode or :custom_name:), total count, whether the viewer
// reacted, and the people who reacted in chronological order.
export type Reaction = {
	emoji: string
	count: number
	mine: boolean
	users: { id: string; username: string; displayName: string | null }[]
}

export type Message = {
	id: string
	nonce?: string
	channelId: string
	author: User
	kind: MessageKind | null
	text: string
	files: Attachment[]
	previews?: Preview[]
	createdAt: string
	editedAt: string | null
	deletedAt: string | null
	pinned: Pin | null
	// Non-null for a thread reply: always the root message's id.
	threadId: string | null
	// True when a thread reply was also broadcast to the channel timeline.
	alsoSend: boolean
	// Root message preview on thread replies (shown on broadcast replies in the channel).
	threadParent: ThreadParent | null
	// Non-null on root messages that have at least one non-deleted reply.
	thread: ThreadSummary | null
	reactions: Reaction[]
	// The users the text mentions; clients highlight their @username.
	mentions: { id: string; username: string }[]
}

// A search hit: the message, and a short part of its text where even entries are plain text and odd entries
// are the matched words.
export type SearchResult = { message: Message; excerpt: string[] }

export type { Session } from './session'

export type ThreadRead = {
	channelId: string
	threadId: string
	lastReadId: string | null
	unreadCount: number
	markedUnread: boolean
}

export type Change = { seq: number } & (
	| { type: 'channel'; channel: Channel }
	| { type: 'member'; channel: Channel; userId: string }
	// created: this change adds the message, so readers count it as unread once.
	| { type: 'message'; message: Message; created?: boolean }
	// renamed: this change renames the user, so readers reload views that hold names as text.
	| { type: 'user'; user: Profile; renamed?: boolean }
	| { type: 'thread_read'; read: ThreadRead }
	| { type: 'preferences'; preferences: import('./preferences').Preferences }
	| { type: 'emoji'; name: string; file: string | null }
)
