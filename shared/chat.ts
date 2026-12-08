// Keep the chat payloads consistent across HTTP responses and live events.
export type User = { id: string; username: string; displayName: string | null }

// The name shown for a user: the display name, else the username.
export const nameOf = (u: User) => u.displayName ?? u.username

// A system message tells what the author did; text is empty except for renamed, where it is the new name.
export type MessageKind = 'created' | 'joined' | 'left' | 'renamed'

// What a system message says after the author's name.
export function systemText(kind: MessageKind, text: string) {
	if (kind === 'created') return 'created the channel'
	if (kind === 'joined') return 'joined the channel'
	if (kind === 'left') return 'left the channel'
	return `renamed the channel to #${text}`
}

export type Channel = {
	id: string
	name: string
	createdAt: string
	memberCount: number
	joined: boolean
}

export type Message = {
	id: string
	channelId: string
	author: User
	kind: MessageKind | null
	text: string
	createdAt: string
	editedAt: string | null
	deletedAt: string | null
	replyTo: { id: string; author: User; excerpt: string } | null
	reactions: { emoji: string; count: number; mine: boolean }[]
}

export type Session = {
	id: string
	kind: 'device' | 'agent'
	label: string
	createdAt: string
	lastUsedAt: string
	current: boolean
	readOnly: boolean
	expiresAt: string | null
	push: 'web' | 'apns' | null
}

export type Change = { seq: number } & (
	| { type: 'channel'; channel: Channel }
	| { type: 'member'; channel: Channel; userId: string }
	| { type: 'message'; message: Message }
)
