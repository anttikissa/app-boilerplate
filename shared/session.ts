// Device and agent access shared by the server and clients.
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
