// Shared emoji catalog for the picker, composer autocomplete, and preview card: loads public/emoji.txt on demand,
// caches custom emoji aliases from state.customEmoji, and stores recently used standard and custom emoji.
import { customEmojiNameOf } from '../shared/rules'
import { state } from './state'

export type StandardEmoji = {
	glyph: string
	name: string
	codes: string[]
	search: string
}

export type StandardGroup = {
	icon: string
	name: string
	items: StandardEmoji[]
}

export type CustomEmojiEntry = {
	name: string
	file: string
	aliases: string[]
	// Name and aliases folded for search, as fold() gives.
	keys: string[]
	search: string
}

// Lowercases and drops accents so ":taa" finds ":tää:", as Slack's emoji search does.
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export type EmojiInfo =
	| { kind: 'custom'; key: string; code: string; name: string; file: string; aliases: string[] }
	| { kind: 'unicode'; key: string; code: string; name: string; glyph: string; aliases: string[] }

const recentKey = 'recent-emoji'
const recentMax = 24
const norm = (s: string) => s.replace(/\ufe0f/g, '')
const slug = (name: string) =>
	name
		.toLowerCase()
		.replace(/[^a-z0-9+]+/g, '_')
		.replace(/^_|_$/g, '')

let standardPromise: Promise<StandardGroup[]> | undefined
let standardGroups: StandardGroup[] | null = null
let standardAll: StandardEmoji[] = []
const standardByGlyph = new Map<string, StandardEmoji>()

function parseStandard(text: string): StandardGroup[] {
	standardByGlyph.clear()
	const all: StandardEmoji[] = []
	const groups = text
		.trim()
		.split('\n\n')
		.map((block) => {
			const [head, ...lines] = block.split('\n')
			const hi = head.indexOf(' ')
			const icon = head.slice(0, hi)
			const name = head.slice(hi + 1)
			const items = lines.map((raw) => {
				const [left, codePart] = raw.split('\t')
				const i = left.indexOf(' ')
				const glyph = left.slice(0, i)
				const label = left.slice(i + 1)
				const codes = codePart ? codePart.split(' ').filter(Boolean) : [slug(label)]
				const item: StandardEmoji = {
					glyph,
					name: label,
					codes,
					search: fold(`${label} ${codes.join(' ')}`),
				}
				standardByGlyph.set(glyph, item)
				standardByGlyph.set(norm(glyph), item)
				all.push(item)
				return item
			})
			return { icon, name, items }
		})
	standardGroups = groups
	standardAll = all
	return groups
}

// Loads /emoji.txt once on first demand; retries on a later call if the network request failed.
export function loadStandardEmoji(): Promise<StandardGroup[]> {
	standardPromise ??= fetch('/emoji.txt')
		.then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
		.then(parseStandard)
	standardPromise.catch(() => (standardPromise = undefined))
	return standardPromise
}

export function loadedStandardEmoji(): StandardEmoji[] {
	return standardAll
}

export function standardEmojiReady(): boolean {
	return standardGroups !== null
}

// Memoized custom emoji catalog and file-based alias table, rebuilt only when state.customEmojiVersion changes.
let customVersion = -1
let customEntries: CustomEmojiEntry[] = []
let customByName = new Map<string, CustomEmojiEntry>()

function syncCustom() {
	if (customVersion === state.customEmojiVersion) return
	customVersion = state.customEmojiVersion
	const byFile = new Map<string, string[]>()
	const raw = Object.entries(state.customEmoji).sort(([a], [b]) => a.localeCompare(b))
	for (const [name, file] of raw) {
		const list = byFile.get(file)
		if (list) list.push(name)
		else byFile.set(file, [name])
	}
	customByName = new Map()
	customEntries = raw.map(([name, file]) => {
		const aliases = (byFile.get(file) ?? []).filter((n) => n !== name)
		const keys = [name, ...aliases].map(fold)
		const entry: CustomEmojiEntry = { name, file, aliases, keys, search: keys.join(' ') }
		customByName.set(name, entry)
		return entry
	})
}

export function customEmojiList(): CustomEmojiEntry[] {
	syncCustom()
	return customEntries
}

export function customEmojiEntry(name: string): CustomEmojiEntry | undefined {
	syncCustom()
	return customByName.get(name.toLowerCase())
}

// Resolves display metadata for any emoji key (":custom_name:" or Unicode glyph).
export function emojiInfo(key: string): EmojiInfo {
	const customName = customEmojiNameOf(key)
	if (customName) {
		const entry = customEmojiEntry(customName)
		if (entry) {
			return {
				kind: 'custom',
				key: `:${entry.name}:`,
				code: `:${entry.name}:`,
				name: entry.name.replace(/[-_]+/g, ' '),
				file: entry.file,
				aliases: entry.aliases,
			}
		}
	}
	const std = standardByGlyph.get(key) ?? standardByGlyph.get(norm(key))
	if (std) {
		return {
			kind: 'unicode',
			key: std.glyph,
			code: `:${std.codes[0]}:`,
			name: std.name,
			glyph: std.glyph,
			aliases: std.codes.slice(1),
		}
	}
	return { kind: 'unicode', key, code: key, name: key, glyph: key, aliases: [] }
}

// Recently used emoji keys (Unicode glyphs and ":custom_name:" codes), filtered by allowCustom and live catalog.
export function recentEmoji(allowCustom = true): string[] {
	let saved: string[] = []
	try {
		const parsed = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
		if (Array.isArray(parsed)) saved = parsed.filter((x): x is string => typeof x === 'string')
	} catch {}
	syncCustom()
	return saved.filter((key) => {
		const custom = customEmojiNameOf(key)
		if (!custom) return true
		return allowCustom && customByName.has(custom)
	})
}

export function rememberEmoji(key: string) {
	try {
		const next = [key, ...recentEmoji(true).filter((e) => e !== key)].slice(0, recentMax)
		localStorage.setItem(recentKey, JSON.stringify(next))
	} catch {}
}

export type SuggestItem =
	| { kind: 'custom'; key: string; code: string; file: string; sub: string; rank: number }
	| { kind: 'unicode'; key: string; code: string; glyph: string; sub: string; rank: number }

// Searches both custom and standard emoji for :shortcode autocomplete, ranking exact/prefix and recent hits first.
export function searchEmojiSuggest(query: string, limit = 8): SuggestItem[] {
	const q = fold(query)
	if (!q) return []
	syncCustom()
	const recents = new Map(recentEmoji(true).map((k, i) => [k, i]))
	const hits: SuggestItem[] = []
	for (const c of customEntries) {
		const exact = c.keys[0] === q
		const prefix = c.keys.some((k) => k.startsWith(q))
		if (!exact && !prefix && !c.search.includes(q)) continue
		const key = `:${c.name}:`
		const recentBonus = recents.has(key) ? -0.5 + recents.get(key)! * 0.01 : 0
		hits.push({
			kind: 'custom',
			key,
			code: key,
			file: c.file,
			sub: c.aliases[0] ? `:${c.aliases[0]}:` : copyCustomLabel,
			rank: (exact ? 0 : prefix ? 1 : 3) + recentBonus,
		})
	}
	for (const s of standardAll) {
		const exact = s.codes.includes(q)
		const codePrefix = s.codes.some((c) => c.startsWith(q))
		const codeMatch = !codePrefix && s.codes.some((c) => c.includes(q))
		const nameMatch = !codePrefix && !codeMatch && s.search.includes(q)
		if (!exact && !codePrefix && !codeMatch && !nameMatch) continue
		const recentBonus = recents.has(s.glyph) ? -0.5 + recents.get(s.glyph)! * 0.01 : 0
		hits.push({
			kind: 'unicode',
			key: s.glyph,
			code: `:${s.codes[0]}:`,
			glyph: s.glyph,
			sub: s.name,
			rank: (exact ? 0 : codePrefix ? 2 : codeMatch ? 4 : 5) + recentBonus,
		})
	}
	hits.sort((a, b) => a.rank - b.rank || a.code.localeCompare(b.code))
	return hits.slice(0, limit)
}

const copyCustomLabel = 'custom'
