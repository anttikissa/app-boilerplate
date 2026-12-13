// Field rules shared by the server and the web client, so both give the same answer. Each returns a problem
// to show under the field, or '' when the value is fine.
// Usernames follow Slack handles, so a Slack mirror can keep them: letters in any script, digits, underscores,
// periods and dashes, not ending with a period. `deleted-` names mark deleted accounts.
export const usernameProblem = (s: string) =>
	!s
		? 'Enter a username.'
		: !/^[\p{L}\p{M}\p{N}_.-]{1,20}[\p{L}\p{M}\p{N}_-]$/u.test(s)
			? 'Use 2 to 21 letters, digits, underscores, periods or dashes, not ending with a period.'
			: /^deleted-/i.test(s)
				? 'This username is reserved.'
				: ''

// The case-free form of a username, for lookups and uniqueness.
export const usernameKey = (s: string) => s.toLowerCase()

export const passwordProblem = (s: string) =>
	!s
		? 'Enter a password.'
		: s.length < 8
			? 'Use at least 8 characters.'
			: s.length > 200
				? 'Use at most 200 characters.'
				: ''

export const channelNameProblem = (s: string) =>
	!s
		? 'Enter a channel name.'
		: !/^[\p{Ll}\p{Lo}\p{Lm}\p{M}\p{N}_-]{1,80}$/u.test(s)
			? 'Use up to 80 lowercase letters, digits, dashes or underscores.'
			: ''

export const messageProblem = (s: string) =>
	!s.trim() ? 'Write a message.' : s.length > 4000 ? 'Keep messages under 4000 characters.' : ''

export const statusTextProblem = (s: string) =>
	!s.trim() ? 'Write a status.' : s.length > 100 ? 'Keep the status under 100 characters.' : ''

export const displayNameProblem = (s: string) => (s.length > 60 ? 'Keep the display name under 60 characters.' : '')

export const titleProblem = (s: string) => (s.length > 100 ? 'Keep the title under 100 characters.' : '')

export function timezoneProblem(s: string) {
	if (!s) return ''
	if (s.length > 64) return 'Choose a valid IANA time zone, such as Europe/Helsinki.'
	try {
		new Intl.DateTimeFormat(undefined, { timeZone: s })
		return ''
	} catch {
		return 'Choose a valid IANA time zone, such as Europe/Helsinki.'
	}
}

export const maxProfileFields = 20

export const profileFieldLabelProblem = (s: string) =>
	!s.trim() ? 'Add a field label.' : s.length > 60 ? 'Keep labels under 60 characters.' : ''

export const profileFieldValueProblem = (s: string) =>
	!s.trim() ? 'Add a field value.' : s.length > 300 ? 'Keep values under 300 characters.' : ''

export const labelProblem = (s: string) =>
	!s.trim() ? 'Add a label.' : s.length > 100 ? 'Keep the label under 100 characters.' : ''

// One emoji: a pictograph with optional modifiers and joins, or a flag.
export const emojiProblem = (s: string) =>
	/^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:[\p{Emoji_Modifier}\u200d\ufe0f]|\p{Extended_Pictographic})*)$/u.test(
		s,
	) && s.length <= 32
		? ''
		: 'Use one emoji, URL-encoded, such as %F0%9F%91%8D for 👍.'

// A custom emoji shortcode name without colons (lowercase letters, digits, _, +, -).
export const customEmojiNamePattern = /^[a-z0-9_+-]{1,64}$/

// Extracts the lowercase custom emoji name from ":name:", or null if not a custom emoji reaction code.
export const customEmojiNameOf = (s: string) => /^:([a-z0-9_+-]{1,64}):$/.exec(s)?.[1] ?? null

// One reaction emoji: either a Unicode emoji or a lowercase custom emoji code such as ":torille:".
export const reactionEmojiProblem = (s: string) =>
	!emojiProblem(s) || customEmojiNameOf(s)
		? ''
		: 'Use one emoji or custom emoji code, URL-encoded, such as %F0%9F%91%8D for 👍 or %3Atorille%3A for :torille:.'

export const nonceProblem = (s: string) =>
	/^[A-Za-z0-9_-]{1,32}$/.test(s) ? '' : 'Send a nonce of 1 to 32 letters, digits, dashes or underscores.'
