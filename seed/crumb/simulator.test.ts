// Tests for the Crumb Oy non-LLM persona bots: Markov isolation, reaction-only safety, cascade ceiling, and quirks.

import { describe, expect, test } from 'bun:test'
import { emojiProblem, messageProblem } from '../../shared/rules'
import { buildWordSets, extractKeywords, findTypo, introduceTypo, PersonaMarkov } from './markov'
import { ACTIVE_BOT_NAMES, createPlannerState, PERSONAS, planResponses, recordBotPost, TIMO_MEMOS } from './personas'

function seededRng(seed: number): () => number {
	let x = seed >>> 0
	return () => {
		x = (x * 1664525 + 1013904223) >>> 0
		return x / 0x100000000
	}
}

function makeTestState() {
	const models = new Map<string, PersonaMarkov>()
	models.set(
		'olli',
		new PersonaMarkov('olli', [
			'We have one SQLite file and it stays fast all day.',
			'Let us keep the server simple and boring.',
			'Zero dependencies means fewer surprises at 04:30 in the morning.',
			'Check the query plan before adding another cache layer.',
			'Boring code stays up during the morning rush.',
			'Keep the server simple and fast on SQLite.',
		]),
	)
	models.set(
		'henri',
		new PersonaMarkov('henri', [
			'winpos exported latin-1 again and broke every scandinavian letter',
			'why does this csv have semicolons inside the croissant name',
			'send help the pos export is cursed again today',
			'looking at the broken csv export before lunch',
			'another bakery pos export with weird encoding bytes',
		]),
	)
	models.set(
		'emmi',
		new PersonaMarkov('emmi', [
			'Quick question about the forecast table layout on mobile.',
			'Sorry if this was already documented in the onboarding guide.',
			'Oh got it, thanks! That makes the tray rounding much clearer.',
			'I updated the tablet forecast button spacing after lunch.',
		]),
	)
	models.set(
		'claire',
		new PersonaMarkov('claire', [
			'The lamination on those butter croissants looks unreal this morning.',
			'Bon, the sourdough crust crackles all the way across the room.',
			'Voila, fresh cardamom buns straight from the deck oven.',
			'Real cultured butter changes the whole honeycomb crumb structure.',
		]),
	)
	models.set('kari_ang', new PersonaMarkov('kari_ang', []))
	models.set('ilkka_adv', new PersonaMarkov('ilkka_adv', []))

	const affinity = new Map<string, Map<string, number>>([
		[
			'olli',
			new Map([
				['eng', 500],
				['hello', 200],
			]),
		],
		[
			'henri',
			new Map([
				['eng', 450],
				['memes', 300],
			]),
		],
		[
			'emmi',
			new Map([
				['eng', 180],
				['design', 120],
			]),
		],
		['claire', new Map([['bread-pics', 80]])],
	])
	const reactions = new Map<string, string[]>([
		['kari_ang', ['👍', '🚀']],
		['ilkka_adv', ['🥐', '👍']],
		['olli', ['👍']],
		['henri', ['💀', '😂']],
	])
	return createPlannerState(models, affinity, reactions)
}

describe('PersonaMarkov', () => {
	test('trains strictly per persona and steers toward matching keywords', () => {
		const henri = new PersonaMarkov('henri', [
			'winpos exported latin-1 again and broke every croissant label',
			'the bakery csv export has semicolons inside the croissant name',
			'looking at the winpos csv export before lunch today',
			'another broken csv export from winpos with cursed bytes',
			'why does every bakery pos export break on croissant names',
		])
		const reply = henri.generate(extractKeywords('winpos broke our croissant csv'), seededRng(42))
		expect(reply).toBeTruthy()
		expect(messageProblem(reply!)).toBe('')
		expect(/winpos|csv|croissant|export/i.test(reply!)).toBe(true)
	})

	test('introduceTypo transposes interior letters and preserves original clean text', () => {
		const res = introduceTypo('Quick question about the forecast layout.', seededRng(7))
		expect(res).not.toBeNull()
		expect(res!.clean).toBe('Quick question about the forecast layout.')
		expect(res!.typo).not.toBe(res!.clean)
		expect(res!.typo.length).toBe(res!.clean.length)
	})
})

describe('Crumb bot planner invariants', () => {
	test('excludes antti, departed roope, contractors, and interview candidates', () => {
		for (const excluded of [
			'antti',
			'roope',
			'petri_acc',
			'laura_law',
			'ville_photo',
			'hanna_copy',
			'markus_cand',
			'katja_cand',
			'samuli_cand',
			'paula_cand',
		]) {
			expect(ACTIVE_BOT_NAMES.has(excluded)).toBe(false)
		}
		expect(PERSONAS.length).toBe(35)
	})

	test('reaction-only accounts (kari_ang, ilkka_adv) NEVER post text even when directly @mentioned', () => {
		const state = makeTestState()
		for (let seed = 1; seed <= 30; seed++) {
			const actions = planResponses(
				{
					messageId: 'm1',
					channelId: 'c1',
					channelName: 'company',
					authorUsername: 'antti',
					text: '@kari_ang @ilkka_adv huge signed deal and croissant celebration!',
					kind: null,
					mentions: ['kari_ang', 'ilkka_adv'],
					observers: ['kari_ang', 'ilkka_adv'],
					hop: 0,
					nowMs: 100_000,
				},
				state,
				seededRng(seed),
			)
			const posts = actions.filter((a) => a.kind === 'post')
			expect(posts.length).toBe(0)
			const reacts = actions.filter((a) => a.kind === 'react')
			expect(reacts.length).toBeGreaterThan(0)
		}
	})

	test('enforces cascade ceiling: hop >= 2 never produces another bot post', () => {
		const state = makeTestState()
		for (let seed = 1; seed <= 40; seed++) {
			const actions = planResponses(
				{
					messageId: 'm2',
					channelId: 'c1',
					channelName: 'eng',
					authorUsername: 'mikko',
					text: 'huge winpos deal signed with kubernetes synergy!',
					kind: null,
					mentions: ['olli', 'henri'],
					observers: ['olli', 'henri', 'mikko', 'noora'],
					hop: 2,
					nowMs: 100_000,
				},
				state,
				seededRng(seed),
			)
			expect(actions.filter((a) => a.kind === 'post')).toEqual([])
		}
	})

	test('forbids self-triggers', () => {
		const state = makeTestState()
		const actions = planResponses(
			{
				messageId: 'm3',
				channelId: 'c1',
				channelName: 'eng',
				authorUsername: 'olli',
				text: '@olli kubernetes synergy',
				kind: null,
				mentions: ['olli'],
				observers: ['olli'],
				hop: 0,
				nowMs: 100_000,
			},
			state,
			seededRng(1),
		)
		expect(actions).toEqual([])
	})

	test('noora copy-edits buzzwords and every planned post/reaction passes shared rules', () => {
		const state = makeTestState()
		const actions = planResponses(
			{
				messageId: 'm4',
				channelId: 'c1',
				channelName: 'marketing',
				authorUsername: 'antti',
				text: 'We should leverage this AI-powered paradigm synergy!',
				kind: null,
				mentions: [],
				observers: ['noora', 'olli', 'mikko', 'kari_ang'],
				hop: 0,
				nowMs: 100_000,
			},
			state,
			seededRng(3),
		)
		const posts = actions.filter((a) => a.kind === 'post')
		expect(posts.length).toBeGreaterThan(0)
		expect(posts.some((p) => p.username === 'noora' || p.username === 'olli')).toBe(true)
		for (const a of actions) {
			if (a.kind === 'post') {
				expect(messageProblem(a.text)).toBe('')
				if (a.editedText) expect(messageProblem(a.editedText)).toBe('')
			} else {
				expect(emojiProblem(a.emoji)).toBe('')
			}
		}
	})

	test('respects per-persona cooldown unless directly addressed', () => {
		const state = makeTestState()
		recordBotPost('olli', 'c1', 100_000, state)
		const skipped = planResponses(
			{
				messageId: 'm5',
				channelId: 'c1',
				channelName: 'eng',
				authorUsername: 'antti',
				text: 'hello there',
				kind: null,
				mentions: [],
				observers: ['olli'],
				hop: 0,
				nowMs: 103_000,
			},
			state,
			seededRng(5),
		)
		expect(skipped.filter((a) => a.kind === 'post')).toEqual([])

		const mentioned = planResponses(
			{
				messageId: 'm6',
				channelId: 'c1',
				channelName: 'eng',
				authorUsername: 'antti',
				text: '@olli what do you think about kubernetes?',
				kind: null,
				mentions: ['olli'],
				observers: ['olli'],
				hop: 0,
				nowMs: 103_000,
			},
			state,
			seededRng(5),
		)
		expect(mentioned.filter((a) => a.kind === 'post' && a.username === 'olli').length).toBe(1)
	})

	test('findTypo catches explicit, transposed, and missing-letter typos without touching valid words', () => {
		const state = makeTestState()
		const { knownWords, commonWords } = buildWordSets(state.models)
		expect(findTypo('can we depoly the forcast tomorrw?', knownWords, commonWords)?.fix).toBe('deploy')
		expect(findTypo('checking the bakrey dashbord', knownWords, commonWords)?.fix).toBe('bakery')
		expect(findTypo('this croisant looks great', knownWords, commonWords)?.fix).toBe('croissant')
		expect(findTypo('checking the bakery forecast tomorrow', knownWords, commonWords)).toBeNull()
		expect(findTypo('ping @noora on https://bakrey.example.com', knownWords, commonWords)).toBeNull()
	})

	test('typo pedant corrects human typos and snipes bot typos at hop 1 (never hop 2)', () => {
		const state = makeTestState()
		const humanActions = planResponses(
			{
				messageId: 'm7',
				channelId: 'c1',
				channelName: 'eng',
				authorUsername: 'antti',
				text: 'can we depoly the forecast after lunch?',
				kind: null,
				mentions: [],
				observers: ['olli', 'noora', 'lauri'],
				hop: 0,
				nowMs: 100_000,
			},
			state,
			seededRng(11),
		)
		const pedant = humanActions.find((a) => a.kind === 'post' && a.username === 'noora')
		expect(pedant?.kind === 'post' && pedant.text.includes('*deploy')).toBe(true)

		// Bot typo at hop 1 gets sniped at hop 2 before self-edit lands.
		let sniped = false
		for (let seed = 1; seed <= 12; seed++) {
			const hop1Actions = planResponses(
				{
					messageId: 'm8',
					channelId: 'c1',
					channelName: 'eng',
					authorUsername: 'emmi',
					text: 'checking the bakrey numbers now',
					kind: null,
					mentions: [],
					observers: ['emmi', 'noora'],
					hop: 1,
					nowMs: 120_000,
				},
				state,
				seededRng(seed),
			)
			const fix = hop1Actions.find((a) => a.kind === 'post' && a.username === 'noora')
			if (fix && fix.kind === 'post') {
				expect(fix.hop).toBe(2)
				expect(fix.text).toContain('*bakery')
				sniped = true
				break
			}
		}
		expect(sniped).toBe(true)
	})

	test('punster and +1 seconder fire on bakery words and proposals', () => {
		const state = makeTestState()
		let gotPun = false
		for (let seed = 1; seed <= 15; seed++) {
			const actions = planResponses(
				{
					messageId: 'm9',
					channelId: 'c1',
					channelName: 'random',
					authorUsername: 'antti',
					text: 'did the rye yeast work today?',
					kind: null,
					mentions: [],
					observers: ['olli', 'kasper'],
					hop: 0,
					nowMs: 200_000,
				},
				state,
				seededRng(seed),
			)
			if (actions.some((a) => a.kind === 'post' && a.username === 'kasper' && a.reason === 'habit:punster')) {
				gotPun = true
				break
			}
		}
		expect(gotPun).toBe(true)

		let gotSecond = false
		for (let seed = 1; seed <= 15; seed++) {
			const actions = planResponses(
				{
					messageId: 'm10',
					channelId: 'c1',
					channelName: 'eng',
					authorUsername: 'antti',
					text: 'should we move standup to 09:15?',
					kind: null,
					mentions: [],
					observers: ['olli', 'daniel'],
					hop: 0,
					nowMs: 300_000,
				},
				state,
				seededRng(seed),
			)
			if (actions.some((a) => a.kind === 'post' && a.username === 'daniel' && a.reason === 'habit:seconder')) {
				gotSecond = true
				break
			}
		}
		expect(gotSecond).toBe(true)
	})

	test('timo writes thoughtful multi-paragraph walls of text under the 4000-char limit', () => {
		for (const memo of TIMO_MEMOS) {
			expect(memo.body.length).toBeGreaterThan(1800)
			expect(messageProblem(`Good afternoon team,\n\n${memo.body}`)).toBe('')
		}

		const state = makeTestState()
		const seen = new Set<string>()
		for (let i = 0; i < TIMO_MEMOS.length + 1; i++) {
			const actions = planResponses(
				{
					messageId: `m-wall-${i}`,
					channelId: 'c1',
					channelName: 'company',
					authorUsername: 'antti',
					text: '@timo could you write a summary memo of our strategy?',
					kind: null,
					mentions: ['timo'],
					observers: ['timo', 'olli', 'kasper'],
					hop: 0,
					nowMs: 1_796_898_000_000 + i * 60_000,
				},
				state,
				seededRng(i + 1),
			)
			const post = actions.find((a) => a.kind === 'post' && a.username === 'timo')
			expect(post?.kind).toBe('post')
			if (post?.kind === 'post') {
				expect(post.reason).toBe('habit:wall-of-text')
				expect(post.text.length).toBeGreaterThan(700)
				expect(messageProblem(post.text)).toBe('')
				expect(post.text).toContain('\n\n')
				expect(post.text).toContain('Best,\nTimo')
				seen.add(post.text)
			}
		}
		expect(seen.size).toBe(TIMO_MEMOS.length + 1)
	})
})
