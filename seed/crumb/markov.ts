// Pure per-persona order-2 Markov chain with bidirectional keyword steering, TF-IDF vocabulary scoring, and typo injection.

export type Rng = () => number

const START = '\u0002'
const END = '\u0003'

export const STOP_WORDS = new Set([
	'a',
	'about',
	'after',
	'all',
	'also',
	'am',
	'an',
	'and',
	'any',
	'are',
	'as',
	'at',
	'be',
	'been',
	'before',
	'being',
	'but',
	'by',
	'can',
	'could',
	'did',
	'do',
	'does',
	'doing',
	'done',
	'for',
	'from',
	'get',
	'getting',
	'got',
	'had',
	'has',
	'have',
	'having',
	'he',
	'her',
	'here',
	'hers',
	'him',
	'his',
	'how',
	'i',
	'if',
	'in',
	'into',
	'is',
	'it',
	'its',
	'just',
	'like',
	'me',
	'more',
	'most',
	'my',
	'no',
	'not',
	'now',
	'of',
	'off',
	'on',
	'one',
	'only',
	'or',
	'our',
	'out',
	'over',
	'really',
	'right',
	'said',
	'same',
	'see',
	'she',
	'should',
	'so',
	'some',
	'still',
	'than',
	'that',
	'the',
	'their',
	'them',
	'then',
	'there',
	'these',
	'they',
	'this',
	'those',
	'to',
	'too',
	'up',
	'us',
	'very',
	'was',
	'we',
	'well',
	'were',
	'what',
	'when',
	'where',
	'which',
	'who',
	'why',
	'will',
	'with',
	'would',
	'yeah',
	'yes',
	'yet',
	'you',
	'your',
	'im',
	"i'm",
	'dont',
	"don't",
	'cant',
	"can't",
	'didnt',
	"didn't",
	'isnt',
	"isn't",
	'its',
	"it's",
	'ive',
	"i've",
	'thats',
	"that's",
	'weve',
	"we've",
	'youre',
	"you're",
	'hey',
	'hi',
	'hello',
	'anyone',
	'something',
	'thing',
	'things',
	'going',
	'think',
	'good',
	'looks',
	'make',
	'need',
	'want',
])

export function normalizeWord(token: string): string {
	return token.toLowerCase().replace(/^[^\p{L}\p{N}#@]+|[^\p{L}\p{N}]+$/gu, '')
}

export function extractKeywords(text: string): string[] {
	const out: string[] = []
	const seen = new Set<string>()
	for (const raw of text.split(/\s+/)) {
		if (!raw || raw.startsWith('http://') || raw.startsWith('https://')) continue
		const w = normalizeWord(raw)
		if (w.length < 3 || STOP_WORDS.has(w) || seen.has(w)) continue
		seen.add(w)
		out.push(w)
	}
	return out
}

function cleanForTraining(raw: string): string | null {
	let text = raw.replace(/\s+/g, ' ').trim()
	if (!text) return null
	// Strip leading @mentions so learned replies do not randomly ping someone else.
	text = text.replace(/^(?:@[a-z0-9_]+[,:]?\s+)+/i, '').trim()
	if (!text || text.length < 2) return null
	// Skip lines that still contain inline @mentions or URLs to keep generated text clean and self-contained.
	if (/(?:^|\s)@[a-z0-9_]{2,20}\b/i.test(text) || /https?:\/\//i.test(text)) return null
	return text
}

function hasBalancedDelimiters(text: string): boolean {
	let parens = 0
	let quotes = 0
	for (const ch of text) {
		if (ch === '(') parens++
		else if (ch === ')') {
			parens--
			if (parens < 0) return false
		} else if (ch === '"') quotes++
	}
	return parens === 0 && quotes % 2 === 0
}

function pick<T>(items: T[], rng: Rng): T {
	return items[Math.floor(rng() * items.length)]!
}

export class PersonaMarkov {
	readonly username: string
	readonly messageCount: number
	readonly medianWords: number
	readonly maxWords: number
	readonly wordFreq = new Map<string, number>()

	private readonly exactCorpus = new Set<string>()
	private readonly forward2 = new Map<string, string[]>()
	private readonly forward1 = new Map<string, string[]>()
	private readonly backward2 = new Map<string, string[]>()
	private readonly backward1 = new Map<string, string[]>()
	private readonly starts: [string, string][] = []
	private readonly keywordAnchors = new Map<string, [string, string][]>()
	private readonly recent: string[] = []

	constructor(username: string, messages: string[]) {
		this.username = username
		const lengths: number[] = []
		let accepted = 0

		for (const raw of messages) {
			const clean = cleanForTraining(raw)
			if (!clean) continue
			const tokens = clean.split(' ')
			if (tokens.length < 2 || tokens.length > 60) continue
			accepted++
			lengths.push(tokens.length)
			this.exactCorpus.add(clean.toLowerCase())

			// Record content word frequencies for TF-IDF speaker scoring.
			for (const tok of tokens) {
				const w = normalizeWord(tok)
				if (w.length >= 3 && !STOP_WORDS.has(w)) this.wordFreq.set(w, (this.wordFreq.get(w) ?? 0) + 1)
			}

			const seq = [START, START, ...tokens, END, END]
			this.starts.push([tokens[0]!, tokens[1]!])

			for (let i = 2; i < seq.length - 1; i++) {
				const a = seq[i - 2]!
				const b = seq[i - 1]!
				const c = seq[i]!
				const key2 = `${a}\t${b}`
				let f2 = this.forward2.get(key2)
				if (!f2) {
					f2 = []
					this.forward2.set(key2, f2)
				}
				f2.push(c)

				let f1 = this.forward1.get(b)
				if (!f1) {
					f1 = []
					this.forward1.set(b, f1)
				}
				f1.push(c)
			}

			// Reverse transitions for backward walks from a keyword anchor.
			for (let i = 1; i < seq.length - 2; i++) {
				const prev = seq[i - 1]!
				const b = seq[i]!
				const c = seq[i + 1]!
				const rkey2 = `${b}\t${c}`
				let b2 = this.backward2.get(rkey2)
				if (!b2) {
					b2 = []
					this.backward2.set(rkey2, b2)
				}
				b2.push(prev)

				let b1 = this.backward1.get(b)
				if (!b1) {
					b1 = []
					this.backward1.set(b, b1)
				}
				b1.push(prev)
			}

			// Index interior bigrams by normalized content words for bidirectional steering.
			for (let i = 0; i < tokens.length - 1; i++) {
				const a = tokens[i]!
				const b = tokens[i + 1]!
				for (const tok of [a, b]) {
					const w = normalizeWord(tok)
					if (w.length < 3 || STOP_WORDS.has(w)) continue
					let list = this.keywordAnchors.get(w)
					if (!list) {
						list = []
						this.keywordAnchors.set(w, list)
					}
					if (list.length < 64) list.push([a, b])
				}
			}
		}

		this.messageCount = accepted
		lengths.sort((a, b) => a - b)
		this.medianWords = lengths.length ? lengths[Math.floor(lengths.length * 0.5)]! : 8
		const p80 = lengths.length ? lengths[Math.floor(lengths.length * 0.8)]! : 18
		this.maxWords = Math.max(8, Math.min(34, p80 + 4))
	}

	hasKeyword(word: string): boolean {
		return this.keywordAnchors.has(word)
	}

	remember(text: string) {
		this.recent.push(text.toLowerCase())
		if (this.recent.length > 30) this.recent.shift()
	}

	private nextForward(a: string, b: string, rng: Rng): string {
		const f2 = this.forward2.get(`${a}\t${b}`)
		// Prefer order-2 for clean grammar; only dip to order-1 occasionally when order-2 has no branch.
		if (f2 && (f2.length > 1 || rng() < 0.88)) return pick(f2, rng)
		const f1 = this.forward1.get(b)
		if (f1?.length) return pick(f1, rng)
		return f2?.[0] ?? END
	}

	private nextBackward(b: string, c: string, rng: Rng): string {
		const b2 = this.backward2.get(`${b}\t${c}`)
		if (b2 && (b2.length > 1 || rng() < 0.88)) return pick(b2, rng)
		const b1 = this.backward1.get(b)
		if (b1?.length) return pick(b1, rng)
		return b2?.[0] ?? START
	}

	private walkFromStart(rng: Rng, limit: number): string[] {
		if (!this.starts.length) return []
		const [w0, w1] = pick(this.starts, rng)
		const out = [w0, w1]
		while (out.length < limit) {
			const next = this.nextForward(out[out.length - 2]!, out[out.length - 1]!, rng)
			if (next === END) break
			out.push(next)
		}
		return out
	}

	private walkAroundAnchor(anchor: [string, string], rng: Rng, limit: number): string[] {
		const prefix: string[] = []
		let b = anchor[0]
		let c = anchor[1]
		const half = Math.max(4, Math.floor(limit * 0.55))
		while (prefix.length < half) {
			const prev = this.nextBackward(b, c, rng)
			if (prev === START) break
			prefix.unshift(prev)
			c = b
			b = prev
		}

		const out = [...prefix, anchor[0], anchor[1]]
		while (out.length < limit) {
			const next = this.nextForward(out[out.length - 2]!, out[out.length - 1]!, rng)
			if (next === END) break
			out.push(next)
		}
		return out
	}

	// Generate an in-character message steered toward incoming keywords while avoiding verbatim copying.
	generate(
		keywords: string[],
		rng: Rng = Math.random,
		opts: { maxWords?: number; attempts?: number } = {},
	): string | null {
		if (!this.starts.length) return null
		const limit = opts.maxWords ?? this.maxWords
		const attempts = opts.attempts ?? 14
		const matchedKeywords = keywords.filter((k) => this.keywordAnchors.has(k))
		const kwSet = new Set(keywords)

		let best: { text: string; score: number } | null = null

		for (let i = 0; i < attempts; i++) {
			let words: string[]
			if (matchedKeywords.length && i < Math.ceil(attempts * 0.7)) {
				const kw = matchedKeywords[i % matchedKeywords.length]!
				const anchor = pick(this.keywordAnchors.get(kw)!, rng)
				words = this.walkAroundAnchor(anchor, rng, limit)
			} else {
				words = this.walkFromStart(rng, limit)
			}
			if (words.length < 2) continue
			const text = words.join(' ').trim()
			if (!text || !hasBalancedDelimiters(text)) continue
			const lower = text.toLowerCase()
			if (this.recent.includes(lower)) continue

			const verbatim = this.exactCorpus.has(lower)
			// Avoid exact copies of longer historical messages so replies stay recombinant and fresh.
			if (verbatim && words.length > 5) continue

			let score = 0
			let overlap = 0
			for (const tok of words) {
				if (kwSet.has(normalizeWord(tok))) overlap++
			}
			score += overlap * 6
			// Reward staying close to this persona's natural message length.
			score -= Math.abs(words.length - this.medianWords) * 0.35
			// Penalize hitting the hard cutoff mid-thought.
			if (words.length >= limit && !/[.!?…]$/.test(text)) score -= 4
			if (verbatim) score -= 2.5
			score += rng() * 1.2

			if (!best || score > best.score) best = { text, score }
		}

		if (best) this.remember(best.text)
		return best?.text ?? null
	}
}

// Compute inverse-document-frequency weights across all persona corpora so rare domain words
// (like "winpos", "lamination", "kanelbulle", "tosite") strongly surface the right speaker.
export function buildIdf(models: Map<string, PersonaMarkov>): Map<string, number> {
	const df = new Map<string, number>()
	for (const model of models.values()) {
		for (const word of model.wordFreq.keys()) df.set(word, (df.get(word) ?? 0) + 1)
	}
	const total = Math.max(1, models.size)
	const idf = new Map<string, number>()
	for (const [word, count] of df) {
		idf.set(word, Math.log((total + 1) / (count + 1)) + 0.5)
	}
	return idf
}

export function vocabOverlapScore(model: PersonaMarkov, keywords: string[], idf: Map<string, number>): number {
	if (!keywords.length || !model.messageCount) return 0
	let score = 0
	for (const kw of keywords) {
		const count = model.wordFreq.get(kw)
		if (!count) continue
		const tf = Math.log1p(count) / Math.log1p(model.messageCount)
		score += tf * (idf.get(kw) ?? 1)
	}
	return score
}

// Introduce one realistic adjacent-letter transposition typo for personas like Emmi who self-edit.
export function introduceTypo(text: string, rng: Rng = Math.random): { typo: string; clean: string } | null {
	const parts = text.split(/(\s+)/)
	const candidates: number[] = []
	for (let i = 0; i < parts.length; i++) {
		const w = parts[i]!
		if (!/^[a-z]{5,11}$/.test(w)) continue
		let hasSwap = false
		for (let j = 1; j < w.length - 2; j++) {
			if (w[j] !== w[j + 1]) {
				hasSwap = true
				break
			}
		}
		if (hasSwap) candidates.push(i)
	}
	if (!candidates.length) return null
	const idx = pick(candidates, rng)
	const word = parts[idx]!
	const swaps: number[] = []
	for (let j = 1; j < word.length - 2; j++) {
		if (word[j] !== word[j + 1]) swaps.push(j)
	}
	const pos = pick(swaps, rng)
	const mangled = word.slice(0, pos) + word[pos + 1] + word[pos] + word.slice(pos + 2)
	const next = [...parts]
	next[idx] = mangled
	return { typo: next.join(''), clean: text }
}

const COMMON_TYPOS: Record<string, string> = {
	abotu: 'about',
	accomodate: 'accommodate',
	acheive: 'achieve',
	adn: 'and',
	bakrey: 'bakery',
	becasue: 'because',
	becuase: 'because',
	beleive: 'believe',
	bkaery: 'bakery',
	buisness: 'business',
	calender: 'calendar',
	chanel: 'channel',
	channell: 'channel',
	coffe: 'coffee',
	commitee: 'committee',
	consistant: 'consistent',
	coudl: 'could',
	croisant: 'croissant',
	croissnt: 'croissant',
	dashbord: 'dashboard',
	databse: 'database',
	definately: 'definitely',
	definitly: 'definitely',
	delivry: 'delivery',
	depoly: 'deploy',
	differnt: 'different',
	enviroment: 'environment',
	espreso: 'espresso',
	existance: 'existence',
	familar: 'familiar',
	febuary: 'February',
	finaly: 'finally',
	forcast: 'forecast',
	forecst: 'forecast',
	foriegn: 'foreign',
	freind: 'friend',
	goverment: 'government',
	grammer: 'grammar',
	happend: 'happened',
	helsinik: 'Helsinki',
	helisnki: 'Helsinki',
	hte: 'the',
	immediatly: 'immediately',
	independant: 'independent',
	knowlege: 'knowledge',
	konepjaa: 'Konepaja',
	luchn: 'lunch',
	maintenence: 'maintenance',
	meeitng: 'meeting',
	mesage: 'message',
	mesasge: 'message',
	mispell: 'misspell',
	mornign: 'morning',
	neccessary: 'necessary',
	necesary: 'necessary',
	noticable: 'noticeable',
	occured: 'occurred',
	occurence: 'occurrence',
	peopel: 'people',
	persistant: 'persistent',
	pohjloa: 'Pohjola',
	prefered: 'preferred',
	priviledge: 'privilege',
	probelm: 'problem',
	publically: 'publicly',
	realy: 'really',
	recieve: 'receive',
	recomend: 'recommend',
	refered: 'referred',
	relese: 'release',
	relevent: 'relevant',
	rememeber: 'remember',
	restaraunt: 'restaurant',
	resturant: 'restaurant',
	rythm: 'rhythm',
	seperate: 'separate',
	servre: 'server',
	shedule: 'schedule',
	shoudl: 'should',
	similiar: 'similar',
	sourdogh: 'sourdough',
	sourdouh: 'sourdough',
	speach: 'speech',
	succesful: 'successful',
	suposed: 'supposed',
	suprise: 'surprise',
	taht: 'that',
	teh: 'the',
	temperture: 'temperature',
	thier: 'their',
	thigns: 'things',
	tommorow: 'tomorrow',
	tomorow: 'tomorrow',
	tomorrw: 'tomorrow',
	truely: 'truly',
	unfortunatly: 'unfortunately',
	untill: 'until',
	usefull: 'useful',
	wednsday: 'Wednesday',
	wierd: 'weird',
	winpso: 'Winpos',
	woudl: 'would',
	writting: 'writing',
}

const CORE_COMMON_WORDS = [
	'about',
	'account',
	'actually',
	'afternoon',
	'already',
	'always',
	'another',
	'around',
	'bakery',
	'bakeries',
	'baking',
	'before',
	'better',
	'bread',
	'butter',
	'calendar',
	'channel',
	'check',
	'checking',
	'coffee',
	'company',
	'could',
	'croissant',
	'customer',
	'customers',
	'dashboard',
	'database',
	'delivery',
	'deploy',
	'design',
	'different',
	'dough',
	'earlier',
	'email',
	'encoding',
	'english',
	'enough',
	'espresso',
	'evening',
	'everyone',
	'export',
	'feature',
	'feedback',
	'figures',
	'first',
	'flour',
	'forecast',
	'friday',
	'getting',
	'great',
	'hello',
	'helsinki',
	'invoice',
	'issue',
	'kitchen',
	'latest',
	'launch',
	'looking',
	'lunch',
	'maybe',
	'meeting',
	'message',
	'messages',
	'mobile',
	'model',
	'monday',
	'morning',
	'never',
	'night',
	'numbers',
	'office',
	'offline',
	'order',
	'orders',
	'other',
	'pastry',
	'people',
	'pilot',
	'pinned',
	'please',
	'printer',
	'problem',
	'product',
	'project',
	'quick',
	'ready',
	'really',
	'receipt',
	'receipts',
	'release',
	'reminder',
	'report',
	'right',
	'schedule',
	'search',
	'second',
	'server',
	'shift',
	'shipped',
	'should',
	'since',
	'something',
	'sorry',
	'sourdough',
	'staging',
	'start',
	'still',
	'tablet',
	'thanks',
	'their',
	'there',
	'these',
	'thing',
	'things',
	'think',
	'thursday',
	'today',
	'tomorrow',
	'tonight',
	'trays',
	'tuesday',
	'update',
	'version',
	'weather',
	'wednesday',
	'weekend',
	'where',
	'which',
	'whole',
	'working',
	'would',
	'write',
	'yesterday',
]

// Build word sets from all trained persona corpora for low-false-positive typo detection:
// - knownWords: every word seen across multiple personas (never falsely corrected)
// - commonWords: high-frequency words used by many personas (safe correction targets)
export function buildWordSets(models: Map<string, PersonaMarkov>): {
	knownWords: Set<string>
	commonWords: Set<string>
} {
	const df = new Map<string, number>()
	const tf = new Map<string, number>()
	for (const model of models.values()) {
		for (const [word, count] of model.wordFreq) {
			df.set(word, (df.get(word) ?? 0) + 1)
			tf.set(word, (tf.get(word) ?? 0) + count)
		}
	}
	const knownWords = new Set<string>(CORE_COMMON_WORDS)
	const commonWords = new Set<string>(CORE_COMMON_WORDS)
	const commonThreshold = Math.max(2, Math.min(10, Math.ceil(models.size * 0.3)))
	for (const [word, docCount] of df) {
		if (!/^[a-z]+$/.test(word)) continue
		if (docCount >= 2 || (tf.get(word) ?? 0) >= 4) knownWords.add(word)
		if (word.length >= 5 && docCount >= commonThreshold) commonWords.add(word)
	}
	return { knownWords, commonWords }
}

function isOneCharApart(shorter: string, longer: string): boolean {
	if (longer.length - shorter.length !== 1) return false
	let i = 0
	let j = 0
	let skipped = false
	while (i < shorter.length && j < longer.length) {
		if (shorter[i] === longer[j]) {
			i++
			j++
		} else if (!skipped) {
			skipped = true
			j++
		} else {
			return false
		}
	}
	return true
}

function preserveCase(source: string, target: string): string {
	if (/^[A-Z]/.test(target)) return target
	if (/^[A-Z][a-z]+$/.test(source)) return target[0]!.toUpperCase() + target.slice(1)
	return target
}

// Detect one likely misspelling in a chat message (explicit typos, adjacent-letter swaps,
// or single missing/doubled interior letters on common Crumb/English words).
export function findTypo(
	text: string,
	knownWords: ReadonlySet<string>,
	commonWords: ReadonlySet<string>,
): { typo: string; fix: string } | null {
	const rawTokens = text.split(/\s+/)
	for (const rawTok of rawTokens) {
		if (!rawTok || /^[@#]/.test(rawTok) || /^https?:\/\//i.test(rawTok) || rawTok.includes('`')) continue
		const clean = rawTok.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
		if (!clean || !/^[a-zA-Z]+$/.test(clean)) continue
		// Skip ALL CAPS acronyms and short tokens (except explicit typos below).
		if (clean.length > 1 && clean === clean.toUpperCase()) continue
		const lower = clean.toLowerCase()

		const explicit = COMMON_TYPOS[lower]
		if (explicit) return { typo: clean, fix: preserveCase(clean, explicit) }

		if (lower.length < 5 || lower.length > 14) continue
		if (STOP_WORDS.has(lower) || knownWords.has(lower)) continue

		// Pass 2: adjacent-letter transposition (catches natural fast typing & introduceTypo swaps).
		for (let i = 0; i < lower.length - 1; i++) {
			if (lower[i] === lower[i + 1]) continue
			const swapped = lower.slice(0, i) + lower[i + 1] + lower[i] + lower.slice(i + 2)
			if (commonWords.has(swapped)) return { typo: clean, fix: preserveCase(clean, swapped) }
		}

		// Pass 3: single missing or doubled interior letter on longer words with matching boundaries.
		if (lower.length >= 6) {
			const first = lower[0]!
			const last = lower[lower.length - 1]!
			for (const cand of commonWords) {
				if (cand[0] !== first || cand[cand.length - 1] !== last) continue
				if (cand.length === lower.length + 1 && isOneCharApart(lower, cand)) {
					return { typo: clean, fix: preserveCase(clean, cand) }
				}
				if (cand.length === lower.length - 1 && isOneCharApart(cand, lower)) {
					return { typo: clean, fix: preserveCase(clean, cand) }
				}
			}
		}
	}
	return null
}
