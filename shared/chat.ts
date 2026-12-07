// Keep the chat payloads consistent across HTTP responses and live events.
export type User = { id: string; username: string }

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
