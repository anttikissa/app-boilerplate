// Crumb Oy active bot personas, trigger tables, quirks, reaction habits, and cascade-safe response planner.

import { emojiProblem, messageProblem } from '../../shared/rules'
import {
	buildIdf,
	buildWordSets,
	extractKeywords,
	findTypo,
	introduceTypo,
	type PersonaMarkov,
	type Rng,
	vocabOverlapScore,
} from './markov'

export type TriggerRule = {
	pattern: RegExp
	// Optional channel allowlist (empty/omitted means any channel this persona belongs to).
	channels?: string[]
	replies: (string | ((match: RegExpMatchArray, ctx: TriggerContext) => string))[]
	weight?: number
	react?: string
}

export type ReactionRule = {
	pattern: RegExp
	emoji: string
	chance?: number
	channels?: string[]
}

export type PersonaSpec = {
	username: string
	reactionOnly?: true
	// Base probability weight for speaking (advisors and quiet folks speak less often).
	talkativeness: number
	// Preferred channels for tie-breaking when DB channel counts are small.
	homeChannels: string[]
	defaultReactions: string[]
	triggers: TriggerRule[]
	reactionRules: ReactionRule[]
	quirks?: {
		selfEditTypo?: boolean
		selfEditTypoChance?: number
		burstFollowups?: string[]
		emailSignOff?: boolean
		emailGreeting?: boolean
		bakerCaps?: boolean
	}
	// Personas this bot loves to bounce a 1-hop banter follow-up off of.
	banterAfter?: Record<string, string[]>
}

export type TriggerContext = {
	channelName: string
	authorUsername: string
	text: string
	rng: Rng
}

export type BotAction =
	| {
			kind: 'post'
			username: string
			channelId: string
			text: string
			replyTo?: string
			delayMs: number
			hop: number
			editAfterMs?: number
			editedText?: string
			reason: string
	  }
	| {
			kind: 'react'
			username: string
			channelId: string
			messageId: string
			emoji: string
			delayMs: number
			reason: string
	  }

export type IncomingEvent = {
	messageId: string
	channelId: string
	channelName: string
	authorUsername: string
	text: string
	kind: string | null
	mentions: string[]
	// Active bot usernames who received this event on their own SSE stream (guaranteed members).
	observers: string[]
	// 0 = human message, 1 = bot reply to human, 2 = bot banter reply to bot.
	hop: number
	nowMs: number
}

export type PlannerState = {
	models: Map<string, PersonaMarkov>
	idf: Map<string, number>
	// username -> channelName -> historical message count
	channelAffinity: Map<string, Map<string, number>>
	// username -> top emojis from history
	learnedReactions: Map<string, string[]>
	// Cooldown tracking
	lastBotSpokeAt: Map<string, number>
	channelRecentPosts: Map<string, number[]>
	// Remember recent trigger strings so we don't repeat the same quip back-to-back.
	recentTriggers: string[]
	// Corpus-derived dictionaries for low-false-positive typo detection.
	knownWords: Set<string>
	commonWords: Set<string>
}

const pick = <T>(items: T[], rng: Rng): T => items[Math.floor(rng() * items.length)]!

// Strictly active Crumb staff (31) + active advisors/investors (4).
// Excluded by design: antti (real human), roope (departed Nov 27), finished contractors, and interview candidates.
export const PERSONAS: PersonaSpec[] = [
	{
		username: 'mikko',
		talkativeness: 1.25,
		homeChannels: ['company', 'sales', 'slush-2026', 'random', 'hello', 'pilot-pullapaja'],
		defaultReactions: ['🔥', '🚀', '🥐', '👍'],
		quirks: {
			selfEditTypo: true,
			selfEditTypoChance: 0.25,
			burstFollowups: [
				'wait actually this is huge',
				'let us gooo 🚀',
				'adding this to the friday update',
				'sara did you see this',
				'olli do not say no yet',
				'buying pulla for the office if this lands',
			],
		},
		triggers: [
			{
				pattern: /\b(shipped|deployed|live|launched|released)\b/i,
				channels: ['hello'],
				replies: [
					'yes!! reloading right now 🔥',
					'antti you are a machine, testing it now 🚀',
					'just refreshed and it is already there, love this',
				],
				react: '🚀',
				weight: 9,
			},
			{
				pattern: /\b(signed|closed|deal|pilot|customer|mrr|slush|pohjola|solen|bakery)\b/i,
				replies: [
					'huge!! let us keep the momentum rolling 🚀',
					'YES! pulla run to celebrate?',
					'this is why we built crumb 🥐🔥',
					'sending this straight to the investor update notes',
				],
				react: '🚀',
				weight: 8,
			},
			{
				pattern: /^(hi|hey|hello|moi|moikka|morning|huomenta|yo)\b/i,
				replies: ['hey!! welcome in 🥐', 'moi! good timing, coffee is still warm', 'hey! what is cooking today?'],
				react: '👋',
				weight: 6,
			},
		],
		reactionRules: [
			{ pattern: /\b(signed|won|deal|shipped|live|launch|milestone)\b/i, emoji: '🚀', chance: 0.7 },
			{ pattern: /\b(pulla|croissant|bread|bakery|sourdough)\b/i, emoji: '🥐', chance: 0.5 },
		],
		banterAfter: {
			sara: ['bell rings!! 🔔🚀', 'massive work sara!!', 'pulla on me friday'],
			olli: ['let me have five seconds of optimism olli', 'classic olli 😂'],
			timo: ['love the "Best, Timo" energy 😂', 'pohjola is ours!!'],
		},
	},
	{
		username: 'olli',
		talkativeness: 1.2,
		homeChannels: ['eng', 'ml', 'ops', 'company', 'hello', 'office-move'],
		defaultReactions: ['👍', '👀'],
		triggers: [
			{
				pattern:
					/\b(agi|ai-powered|disrupt\w*|synergy|blockchain|kubernetes|k8s|microservices|scale\s+to\s+millions)\b/i,
				replies: [
					'No.',
					'We have one SQLite file and 40 bakeries. It is fine.',
					'Please do not put that word in the architecture doc.',
					'That sounds like a problem for a company with 500 engineers.',
				],
				weight: 11,
			},
			{
				pattern: /\b(threads?|subchannels?|dm|dms|direct\s+messages?)\b/i,
				channels: ['hello'],
				replies: [
					'Inline reply-to is already enough for 90% of this. Threads hide decisions.',
					'Still voting for keeping channels flat. Subchannels maybe.',
					'No DMs was the right call. Two-person private channels already work.',
				],
				weight: 10,
			},
			{
				pattern: /\b(shipped|deployed|live|fixed|search|pins?|pinned)\b/i,
				channels: ['hello'],
				replies: [
					'Clean. Works on first try.',
					'Tested it. Fast and no bloat.',
					'Nice, that removes two workarounds for us.',
				],
				react: '👍',
				weight: 9,
			},
			{
				pattern: /\b(rewrite|refactor|framework|migrate|espresso|coffee\s+machine)\b/i,
				replies: [
					'Let us measure first before touching it.',
					'Keep it boring. Boring stays up at 04:30.',
					'If it works and has no pager alerts, leave it alone.',
				],
				weight: 7,
			},
		],
		reactionRules: [
			{ pattern: /\b(fixed|merged|deployed|shipped|green|passes|clean)\b/i, emoji: '👍', chance: 0.55 },
			{ pattern: /\b(bug|broken|crash|down|timeout|slow)\b/i, emoji: '👀', chance: 0.45 },
		],
		banterAfter: {
			mikko: [
				'Calm down, it is a demo environment.',
				'We still have to ship the fix first.',
				'Let us not promise that on LinkedIn yet.',
			],
			henri: ['Winpos was a mistake made in 2004.', 'Add a test for the weird bytes and move on.'],
			kasper: ['Did you run the typecheck.', 'Shipped means deployed, not pushed.'],
		},
	},
	{
		username: 'venla',
		talkativeness: 1.1,
		homeChannels: ['design', 'bread-pics', 'product', 'company', 'hello', 'random'],
		defaultReactions: ['👀', '🥐', '👍', '😅'],
		triggers: [
			{
				pattern: /\b(sparkle|sparkles|gradient|glow|neon|modal|popup|clutter|badge)\b/i,
				replies: [
					'Remember someone is looking at this at 05:00 with flour on their thumbs. Keep it calm.',
					'No sparkles. Plain typography beats decoration every time.',
					'Can we remove one element instead of adding one? 👀',
				],
				react: '👀',
				weight: 10,
			},
			{
				pattern: /\b(figma|preview|link\s+preview|who\s+reacted|unread|topic)\b/i,
				channels: ['hello'],
				replies: [
					'Figma link previews would honestly save us ten clicks a day in #design.',
					'Even a tiny title + thumbnail preview without taking over the whole timeline would feel great.',
					'Still loving how quiet Hello feels compared to Slack though.',
				],
				weight: 10,
			},
			{
				pattern: /\b(shipped|deployed|live|fixed)\b/i,
				channels: ['hello'],
				replies: ['Just tried it — feels super calm and native. Thank you!', 'The spacing on that is really nice 👀'],
				react: '👀',
				weight: 8,
			},
		],
		reactionRules: [
			{ pattern: /\b(design|ui|ux|icon|font|layout|figma|color|spacing)\b/i, emoji: '👀', chance: 0.65 },
			{ pattern: /\b(croissant|pulla|bread|loaf|sourdough|bun)\b/i, emoji: '🥐', chance: 0.55 },
		],
		banterAfter: {
			claire: ['Now I need a second coffee and a croissant 🥐', 'That crust color is unreal.'],
			elena: ['Agreed, let us test it on the iPad before deciding.'],
			mikko: ['Please do not show the old mockups on stage 😅'],
		},
	},
	{
		username: 'tomas',
		talkativeness: 1.05,
		homeChannels: ['ml', 'eng', 'pilot-pullapaja', 'pilot-auramaki', 'lunch', 'random'],
		defaultReactions: ['☕', '📈', '👍', '😂'],
		triggers: [
			{
				pattern: /\b(mape|censored|stockout|forecast|weather|snow|rain|model|backtest|chronos)\b/i,
				replies: [
					'Watch out for censored demand — if they sold out at 11:30, raw POS says zero after lunch!',
					'Weather delta matters way more than absolute temperature. First snow day always spikes cinnamon buns.',
					'Let us check the holdout MAPE before celebrating... last time a single holiday skewed the whole week.',
				],
				react: '📈',
				weight: 9,
			},
			{
				pattern: /\b(espresso|coffee|madrid|sun|weather|warm|cold)\b/i,
				replies: [
					'Checking in from Madrid where it is 14 degrees and the espresso actually has crema ☕',
					'Do not remind me how dark Helsinki is at 15:30 right now...',
				],
				react: '☕',
				weight: 7,
			},
		],
		reactionRules: [
			{ pattern: /\b(mape|model|forecast|backtest|data|weather)\b/i, emoji: '📈', chance: 0.55 },
			{ pattern: /\b(coffee|espresso|kahvi|latte)\b/i, emoji: '☕', chance: 0.6 },
		],
		banterAfter: {
			priya: [
				'Clean improvement! Let us check weekend rye separately too.',
				'That matches what Pullapaja saw on Friday.',
			],
			jussi: ['Haha fair, 04:30 ground truth always wins over my notebook!'],
		},
	},
	{
		username: 'tuomas',
		talkativeness: 0.95,
		homeChannels: ['eng', 'product', 'ops', 'company', 'hello'],
		defaultReactions: ['✅', '👍', '👀'],
		triggers: [
			{
				pattern: /\b(deploy|release|migration|sqlite|db|database|backup|sync|pr|merge)\b/i,
				replies: [
					'Looks straightforward. Let us run the migration against a copy of prod data first.',
					'I can review the PR once the tests are green.',
					'Fixed similar behavior last month — make sure the retry path stays idempotent.',
				],
				react: '✅',
				weight: 8,
			},
			{
				pattern: /\b(shipped|deployed|live|fixed)\b/i,
				channels: ['hello'],
				replies: [
					'Verified on desktop and reload. Clean work.',
					'Saw the update bar pop up and reloaded — works smoothly. ✅',
				],
				react: '✅',
				weight: 8,
			},
		],
		reactionRules: [{ pattern: /\b(done|fixed|merged|shipped|resolved|passed|green)\b/i, emoji: '✅', chance: 0.65 }],
		banterAfter: {
			henri: [
				'I will help you write the parser fixture after lunch.',
				'We should really put Winpos behind a quarantine adapter.',
			],
			emmi: ['Good catch, I will update the onboarding doc too.'],
		},
	},
	{
		username: 'sara',
		talkativeness: 1.1,
		homeChannels: ['sales', 'pilot-auramaki', 'bread-pics', 'lunch', 'slush-2026', 'company'],
		defaultReactions: ['🔥', '🥐', '🔔', '❤️'],
		triggers: [
			{
				pattern: /\b(deal|signed|demo|call|bakery|auramäki|auramaki|pullapaja|turku|tampere|sales|lead|pipeline)\b/i,
				replies: [
					'Just came out of a bakery demo and the owner literally held up her paper clipboard and asked how soon we can start! 🔥',
					'Love this! Calling two Tampere leads right after lunch.',
					'Ring the bell!! 🔔🥐',
				],
				react: '🔔',
				weight: 8,
			},
		],
		reactionRules: [
			{ pattern: /\b(signed|closed|won|deal|trial|pilot)\b/i, emoji: '🔔', chance: 0.7 },
			{ pattern: /\b(pulla|croissant|bakery|bread|pastry)\b/i, emoji: '🥐', chance: 0.5 },
		],
		banterAfter: {
			mikko: ['Already have three more bakeries lined up for next week! 🔥'],
			linnea: ['Stockholm is crushing it!! 🇸🇪🥐'],
		},
	},
	{
		username: 'henri',
		talkativeness: 1.15,
		homeChannels: ['eng', 'memes', 'pilot-auramaki', 'random', 'ops'],
		defaultReactions: ['💀', '😂', '🔥'],
		quirks: {
			selfEditTypo: true,
			selfEditTypoChance: 0.15,
			burstFollowups: ['send help', 'i am tired', 'why is it always windows-1252', 'lmao'],
		},
		triggers: [
			{
				pattern: /\b(winpos|csv|excel|utf-?8|encoding|latin-?1|mojibake|xml|soap|bom|semicolon|printer|pos)\b/i,
				replies: [
					'winpos just exported "korvapuusti" as three question marks and a bell character 💀',
					'if i see one more semicolon-delimited csv with windows-1252 encoding i am becoming a farmer',
					'bruh why does every bakery pos think utf-8 is a suggestion',
					'send help, the export has a literal comma inside the product name again',
				],
				react: '💀',
				weight: 11,
			},
			{
				pattern: /\b(bug|broken|crash|error|fail|500|hack|legacy)\b/i,
				replies: [
					'lmao Classic. let me look at the logs before i cry',
					'it worked on my machine 4 minutes ago i swear',
					'bruh 💀',
				],
				react: '💀',
				weight: 7,
			},
		],
		reactionRules: [
			{ pattern: /\b(csv|winpos|excel|encoding|broken|crash|bug|pain|cursed|printer)\b/i, emoji: '💀', chance: 0.7 },
			{ pattern: /\b(lol|lmao|haha|meme|joke)\b/i, emoji: '😂', chance: 0.5 },
		],
		banterAfter: {
			jussi: ['jussi please tell them to stop renaming columns in excel 💀'],
			lauri: ['how do you ALWAYS find the one baker typing emojis into sku codes'],
			timo: ['Best, Henri (sent from my terminal)'],
		},
	},
	{
		username: 'priya',
		talkativeness: 1.0,
		homeChannels: ['ml', 'eng', 'product', 'slush-2026', 'company'],
		defaultReactions: ['📈', '👍', '🎯'],
		triggers: [
			{
				pattern: /\b(mape|backtest|chronos|hallucinat\w*|explain|explanation|ground\w*|metric|accuracy|eval|model)\b/i,
				replies: [
					'Backtest on the last 6 weeks shows MAPE dropping from 8.4% to 6.9% once holiday flags are grounded.',
					'Every explanation sentence has to cite a real feature delta — zero ungrounded adjectives.',
					'Can we split weekday vs weekend error before we ship that? Saturday rye behaves completely differently.',
				],
				react: '📈',
				weight: 10,
			},
		],
		reactionRules: [{ pattern: /\b(mape|metric|accuracy|eval|backtest|benchmark|ms)\b/i, emoji: '📈', chance: 0.6 }],
		banterAfter: {
			tomas: ['Confirmed on the Kuura + Pullapaja slice — variance is down 18% too.'],
			arjun: ['Nice notebook! Let us fold the FMI snow column into the staging eval.'],
		},
	},
	{
		username: 'elena',
		talkativeness: 0.95,
		homeChannels: ['design', 'product', 'eng', 'bread-pics', 'lunch', 'hello'],
		defaultReactions: ['👀', '🙏', '👍'],
		triggers: [
			{
				pattern:
					/\b(design|layout|typography|hierarchy|contrast|accessible|a11y|ipad|tablet|mobile|icon|button|spacing|padding|margin|modal|sidebar|css|figma)\b/i,
				replies: [
					'Let us check touch targets on the kitchen tablet — bakers tap with one hand while carrying a tray.',
					'Happy to pair on the spacing for 10 minutes after standup 👀',
					'Less chrome, clearer numbers. The baker only cares about today vs yesterday.',
					'Did we test this at 125% zoom? That button looks 4px off on the tablet.',
				],
				react: '👀',
				weight: 8,
			},
			{
				pattern: /\b(pinned|pin|search|unread|figma|preview|hello|shipped)\b/i,
				channels: ['hello'],
				replies: [
					'Using this daily now — thank you for keeping the UI so uncluttered 🙏',
					'One tiny wish for the future: seeing who reacted on a message without guessing!',
				],
				weight: 8,
			},
		],
		reactionRules: [{ pattern: /\b(design|figma|mockup|layout|ui|spacing|icon)\b/i, emoji: '👀', chance: 0.6 }],
		banterAfter: {
			venla: ['100%. I already cut the extra border in the new frame.'],
		},
	},
	{
		username: 'jussi',
		talkativeness: 1.05,
		homeChannels: ['pilot-pullapaja', 'pilot-auramaki', 'sales', 'bread-pics', 'product', 'company'],
		defaultReactions: ['🥐', '👍', '☕'],
		quirks: {
			bakerCaps: true,
		},
		triggers: [
			{
				pattern:
					/\b(dough|oven|flour|pulla|rye|tray|trays|bake|bakery|baker|excel|forecast|04:30|05:00|morning|stockout)\b/i,
				replies: [
					'Look, at 04:30 nobody reads a chart. Tell me how many TRAYS of cardamom buns go in the oven.',
					'They still keep three different excels on the back-room PC. One screen, big numbers, no nonsense.',
					'If the rye runs out at 13:00 that is fine, if it runs out at 10:30 the regulars complain for a week.',
					'Cold rain = people buy cinnamon buns on the way to work. Always has been.',
				],
				react: '🥐',
				weight: 10,
			},
		],
		reactionRules: [
			{ pattern: /\b(bread|pulla|rye|croissant|oven|dough|bakery|trays?)\b/i, emoji: '🥐', chance: 0.65 },
		],
		banterAfter: {
			tomas: ['Good math, Tomas, just round it to WHOLE trays. You cannot bake 0.4 of a tray.'],
			priya: ['6.9% is great as long as we do not run out of korvapuusti before 11:00.'],
		},
	},
	{
		username: 'aada',
		talkativeness: 1.05,
		homeChannels: ['office-move', 'lunch', 'company', 'accounting', 'pikkujoulu', 'slush-2026'],
		defaultReactions: ['✅', '📦', '🍽️', '🙃'],
		triggers: [
			{
				pattern: /\b(lunch|lounas|food|eat|hungry|thai|soup|ramen|cafe)\b/i,
				replies: [
					'Lunch poll time! 11:30 or 12:00? Quick options: 1) Konepaja canteen 2) Thai Orchid 3) soup place downstairs 🍽️',
					'Friendly reminder we have leftovers in the fridge labeled with today’s date ✅',
				],
				react: '🍽️',
				weight: 10,
			},
			{
				pattern:
					/\b(office|konepaja|keys?|coffee|milk|oat|printer|pikkujoulu|sauna|party|cleaning|parcel|delivery|mug|sink|fridge|dishes|deadline|rsvp|signup|shift)\b/i,
				replies: [
					'On it! Added to the Konepaja ops checklist ✅',
					'Friendly reminder: oat milk is on the top shelf and the spare key fob is in the blue tin 🙃',
					'Friendly reminder: please rinse your mug and react ✅ once your name is on the list.',
					'Sauna + pikkujoulu checklist is pinned — please add dietary notes before Friday!',
				],
				react: '✅',
				weight: 9,
			},
			{
				pattern: /^(hi|hey|hello|moi|morning|huomenta)\b/i,
				channels: ['company', 'random', 'office-move', 'lunch'],
				replies: [
					'Morning! Fresh coffee is brewed at Konepaja ☕✅',
					'Hey! Let me know if you need a key fob or lunch invite today.',
				],
				react: '👋',
				weight: 5,
			},
		],
		reactionRules: [
			{ pattern: /\b(lunch|lounas|food|ramen|thai|soup|pizza)\b/i, emoji: '🍽️', chance: 0.65 },
			{ pattern: /\b(done|booked|ordered|delivered|cleaned|pinned)\b/i, emoji: '✅', chance: 0.55 },
		],
		banterAfter: {
			matti: ['Receipts are already uploaded to the folder, promise! 🙃'],
		},
	},
	{
		username: 'kasper',
		talkativeness: 1.1,
		homeChannels: ['eng', 'hello', 'random', 'memes', 'lunch', 'product'],
		defaultReactions: ['😂', '🔥', '💀', '⚡'],
		quirks: {
			selfEditTypo: true,
			selfEditTypoChance: 0.15,
			burstFollowups: ['ngl that is pretty clean', 'wait let me check mobile too', 'lol'],
		},
		triggers: [
			{
				pattern: /\b(shipped|deployed|live|fixed|search|pins?|pinned|speed|fast|ms)\b/i,
				channels: ['hello'],
				replies: [
					'wait it is already live?? refreshing rn ⚡',
					'just tried search across 50k messages and it was instant lol 🔥',
					'shipped faster than our own standup ends ngl',
				],
				react: '🔥',
				weight: 10,
			},
			{
				pattern: /\b(threads?|unread|who\s+reacted|forward|topic)\b/i,
				channels: ['hello'],
				replies: [
					'still mildly begging for unread markers ngl 😅',
					'wait if we get subchannels before slack fixes their electron ram usage i am framing it',
				],
				weight: 9,
			},
		],
		reactionRules: [
			{ pattern: /\b(lol|lmao|haha|funny|meme|joke)\b/i, emoji: '😂', chance: 0.65 },
			{ pattern: /\b(shipped|fast|instant|live|clean)\b/i, emoji: '🔥', chance: 0.55 },
		],
		banterAfter: {
			timo: ['Best, Kasper (typing from the sofa)'],
			henri: ['winpos strikes again 💀'],
		},
	},
	{
		username: 'noora',
		talkativeness: 0.95,
		homeChannels: ['marketing', 'company', 'slush-2026', 'design', 'random', 'pikkujoulu'],
		defaultReactions: ['🫠', '🥐', '👀'],
		triggers: [
			{
				pattern:
					/\b(paradigm|disrupt\w*|synergy|leverage|revolutionary|game-?changer|ai-powered|getcrumb\.ai|thought\s+leader\w*)\b/i,
				replies: [
					(m) => `Cutting "${m[1]}" from that sentence on sight. 🫠`,
					(m) => `Please tell me "${m[1]}" is not going on the website.`,
					'We help bakeries bake the right number of buns. No Series B buzzwords allowed.',
				],
				react: '🫠',
				weight: 12,
			},
			{
				pattern: /\b(blog|copy|website|press|slush|booth|deck|headline|linkedin|post|marketing)\b/i,
				replies: [
					'Send me the draft and I will cut it by 40% without losing a single fact.',
					'Short headline, real bakery number, zero exclamation marks. That is the rule.',
				],
				weight: 8,
			},
		],
		reactionRules: [{ pattern: /\b(paradigm|synergy|disrupt|leverage|ai-powered)\b/i, emoji: '🫠', chance: 0.85 }],
		banterAfter: {
			mikko: ['I am already editing the exclamation marks out of your draft, Mikko.'],
			timo: ['Love the polish, Timo — keeping "Best, Timo" strictly out of the landing page though 🫠'],
		},
	},
	{
		username: 'mikko_t',
		talkativeness: 0.75,
		homeChannels: ['ops', 'eng', 'company'],
		defaultReactions: ['👍', '👀'],
		triggers: [
			{
				pattern: /\b(wrong\s+mikko|which\s+mikko|other\s+mikko|mikko_t|@mikko_t)\b/i,
				replies: ['wrong mikko', 'other mikko handles that', 'infra mikko here. checked, fine.', 'not ceo mikko'],
				weight: 12,
			},
			{
				pattern: /\bmikko\b/i,
				channels: ['ops', 'eng', 'company'],
				replies: ['which mikko', 'wrong mikko probably', 'if infra: on it. if sales: other mikko.'],
				weight: 6,
			},
			{
				pattern: /\b(server|deploy|disk|ram|cpu|uptime|backup|ssl|tls|dns|caddy|systemd|alert|down|latency|ops)\b/i,
				replies: ['checked, fine', 'disk is at 34%, calm down', 'restarted, green', 'on it'],
				react: '👍',
				weight: 10,
			},
		],
		reactionRules: [{ pattern: /\b(deployed|fixed|green|uptime|backup|ok)\b/i, emoji: '👍', chance: 0.5 }],
		banterAfter: {
			mikko: ['other mikko agrees'],
		},
	},
	{
		username: 'linnea',
		talkativeness: 0.9,
		homeChannels: ['sales', 'pilot-solen', 'company', 'bread-pics', 'slush-2026', 'random'],
		defaultReactions: ['🇸🇪', '🥐', '🎉'],
		triggers: [
			{
				pattern: /\b(sweden|stockholm|solen|sek|kanelbulle|fika|nordic|swedish|sverige)\b/i,
				replies: [
					'Quick Stockholm update: Solen’s morning crew is loving the forecasts 🇸🇪🥐',
					'Unpopular opinion in Helsinki, but kanelbulle > korvapuusti.',
					'Fika break is non-negotiable over here 🇸🇪',
				],
				react: '🇸🇪',
				weight: 11,
			},
		],
		reactionRules: [
			{ pattern: /\b(sweden|stockholm|solen|sek|kanelbulle|fika|nordic)\b/i, emoji: '🇸🇪', chance: 0.8 },
			{ pattern: /\b(signed|won|milestone|congrats|welcome)\b/i, emoji: '🎉', chance: 0.5 },
		],
		banterAfter: {
			sara: ['Nordic expansion going strong!! 🇸🇪🇫🇮'],
		},
	},
	{
		username: 'daniel',
		talkativeness: 0.9,
		homeChannels: ['eng', 'product', 'hello', 'company', 'ops'],
		defaultReactions: ['👍', '📌'],
		triggers: [
			{
				pattern: /\b(api|contract|schema|type|webhook|sse|sync|event|protocol|client|ios|offline)\b/i,
				replies: [
					'Makes sense. Next step: let us pin down the exact payload shape before both clients diverge.',
					'Clean contract. I can verify the edge cases against the local server after lunch.',
				],
				react: '👍',
				weight: 8,
			},
			{
				pattern: /\b(shipped|search|pins?|threads?|hello)\b/i,
				channels: ['hello'],
				replies: [
					'Tested the new flow on both desktop and mobile — feels rock solid. 👍',
					'Appreciate how clean the API stays as features land.',
				],
				react: '👍',
				weight: 8,
			},
		],
		reactionRules: [{ pattern: /\b(decision|agreed|plan|next\s+step|spec|pinned)\b/i, emoji: '👍', chance: 0.5 }],
	},
	{
		username: 'emmi',
		talkativeness: 0.95,
		homeChannels: ['eng', 'design', 'lunch', 'random', 'company', 'hello'],
		defaultReactions: ['🙏', '😅', '✨'],
		quirks: {
			selfEditTypo: true,
		},
		triggers: [
			{
				pattern: /\b(question|how\s+do|where\s+is|docs?|onboarding|help|confus\w*|which\s+mikko)\b/i,
				replies: [
					'Quick question: is that pinned anywhere or still just in our heads? 😅',
					'Sorry if this was answered already, but I can add a short note to the doc once we confirm 🙏',
					'Oh got it, thanks! That makes way more sense now.',
				],
				react: '🙏',
				weight: 9,
			},
			{
				pattern: /\b(shipped|live|fixed|search|pins?)\b/i,
				channels: ['hello'],
				replies: [
					'Oh awesome, just tested it and it works right away! Thanks Antti 🙏',
					'This already saved me from scrolling back three weeks to find the receipt rules 😅',
				],
				weight: 8,
			},
		],
		reactionRules: [{ pattern: /\b(thanks|thank\s+you|helpful|fixed|answered)\b/i, emoji: '🙏', chance: 0.55 }],
	},
	{
		username: 'timo',
		talkativeness: 0.85,
		homeChannels: ['sales', 'pohjola-enterprise', 'company', 'slush-2026'],
		defaultReactions: ['👍'],
		quirks: {
			emailSignOff: true,
			emailGreeting: true,
		},
		triggers: [
			{
				pattern:
					/\b(pohjola|enterprise|security|questionnaire|nda|procurement|contract|annual|sla|soc2|gdpr|compliance)\b/i,
				replies: [
					'Good morning team. Let us align on next steps for the security review before Friday afternoon. Best, Timo',
					'Thank you for the swift turnaround. Procurement appreciates clear, written answers with dates. Best, Timo',
					'Noted. I will circulate the updated timeline to the steering committee this afternoon. Best, Timo',
				],
				react: '👍',
				weight: 11,
			},
		],
		reactionRules: [{ pattern: /\b(pohjola|enterprise|contract|nda|approved|signed)\b/i, emoji: '👍', chance: 0.6 }],
	},
	{
		username: 'mei',
		talkativeness: 0.9,
		homeChannels: ['product', 'design', 'eng', 'ml', 'company'],
		defaultReactions: ['🎯', '📌', '👍'],
		triggers: [
			{
				pattern: /\b(priority|priorities|roadmap|scope|feature|ship|backlog|decision|tradeoff|mvp)\b/i,
				replies: [
					'Quick check: what problem does this solve for a baker at 05:00? 🎯',
					'Decision: 1) ship the simplest version that helps pilots this week, 2) park the fancy extras for January.',
					'Let us keep scope tight — two shipped improvements beat five half-finished specs. 📌',
				],
				react: '🎯',
				weight: 10,
			},
		],
		reactionRules: [{ pattern: /\b(decision|agreed|priority|pinned|scope|shipped)\b/i, emoji: '📌', chance: 0.55 }],
	},
	{
		username: 'lauri',
		talkativeness: 0.9,
		homeChannels: ['eng', 'ml', 'ops', 'product', 'random'],
		defaultReactions: ['🐛', '🫠', '👍'],
		triggers: [
			{
				pattern:
					/\b(repro|edge\s+case|dst|timezone|utc|utf-?8|mämmi|laskiaispulla|ä|ö|duplicate|leap|bug|test|qa|crash)\b/i,
				replies: [
					'repro steps: try a product name with ä, ö, and a trailing space at 03:00 on DST night 🐛',
					'found a fun edge case where two shifts overlap at midnight and the total doubles. logging it now.',
					'it only breaks on Finnish umlauts and leap hours, which is basically all of our customers 🫠',
				],
				react: '🐛',
				weight: 11,
			},
		],
		reactionRules: [{ pattern: /\b(bug|broken|crash|edge\s+case|repro|duplicate|error)\b/i, emoji: '🐛', chance: 0.7 }],
	},
	{
		username: 'lukas',
		talkativeness: 0.85,
		homeChannels: ['eng', 'ops', 'product', 'office-move', 'random'],
		defaultReactions: ['☕', '👍'],
		triggers: [
			{
				pattern: /\b(offline|tablet|mobile|ios|safari|cache|reconnect|lte|wifi|basement|grinder|coffee)\b/i,
				replies: [
					'Bakery basements have zero LTE. Offline cache has to hold up for at least an hour.',
					'Tested on airplane mode and reconnect. Queue flushed cleanly.',
					'The office grinder needs cleaning again before anyone blames the beans. ☕',
				],
				react: '👍',
				weight: 10,
			},
		],
		reactionRules: [{ pattern: /\b(offline|ios|mobile|tablet|coffee|espresso)\b/i, emoji: '☕', chance: 0.45 }],
	},
	{
		username: 'iida',
		talkativeness: 0.85,
		homeChannels: ['sales', 'company', 'lunch', 'pikkujoulu', 'random', 'bread-pics'],
		defaultReactions: ['❤️', '🙌', '🥐', '☀️'],
		triggers: [
			{
				pattern: /\b(win|congrats|welcome|thank|great|awesome|love|celebrate|milestone|shipped)\b/i,
				replies: [
					'Huge win!! Love seeing this come together 🙌🥐',
					'So good!! Just checked in with two shops today and they are thrilled too ❤️',
				],
				react: '🙌',
				weight: 7,
			},
		],
		reactionRules: [
			{ pattern: /\b(win|congrats|welcome|shipped|signed|milestone|love)\b/i, emoji: '🙌', chance: 0.65 },
			{ pattern: /\b(pulla|croissant|bread|cake|coffee)\b/i, emoji: '❤️', chance: 0.45 },
		],
	},
	{
		username: 'sofia',
		talkativeness: 0.85,
		homeChannels: ['design', 'marketing', 'slush-2026', 'pikkujoulu', 'random', 'memes'],
		defaultReactions: ['🎨', '😂', '🥐'],
		triggers: [
			{
				pattern: /\b(print|printer|beige|sand|banner|poster|merch|tote|booth|sticker|color|palette|slush)\b/i,
				replies: [
					'if the printer calls one more time to say warm sand looks "basically beige" i am walking into the sea 🎨',
					'just exported v7_final_ACTUALLY_FINAL.pdf, please do not change a single word 😭',
				],
				react: '🎨',
				weight: 10,
			},
		],
		reactionRules: [{ pattern: /\b(design|color|print|booth|poster|photo|brand)\b/i, emoji: '🎨', chance: 0.55 }],
	},
	{
		username: 'matti',
		talkativeness: 0.85,
		homeChannels: ['accounting', 'company', 'pohjola-enterprise', 'sales', 'office-move'],
		defaultReactions: ['🧾', '☕', '👍'],
		triggers: [
			{
				pattern:
					/\b(receipt|receipts|vat|alv|expense|invoice|eur|€|cost|budget|paid|card|reimburse|accounting|tosite)\b/i,
				replies: [
					'Missing receipt for the EUR 42.80 bakery purchase — please upload it to the folder before Friday 12:00. 🧾',
					'Noted. As long as the VAT breakdown is visible on the receipt, accounting stays calm.',
					'Friendly reminder that a blurred photo of a croissant does not count as a valid tosite. 🧾',
				],
				react: '🧾',
				weight: 12,
			},
		],
		reactionRules: [
			{ pattern: /\b(receipt|vat|alv|invoice|expense|eur|€|budget|paid|cost)\b/i, emoji: '🧾', chance: 0.8 },
		],
	},
	{
		username: 'kaisa',
		talkativeness: 0.85,
		homeChannels: ['eng', 'ml', 'ops', 'lunch', 'company', 'pohjola-enterprise'],
		defaultReactions: ['👍', '🍜', '🔧'],
		triggers: [
			{
				pattern: /\b(retry|queue|worker|pipeline|pr|review|test|ci|build|thai|noodles|lunch)\b/i,
				replies: [
					'Looks clean — I can give the PR a pass right after Thai Orchid at 11:30 🍜',
					'Just watch the retry backoff so a flaky POS endpoint does not hammer the queue. 🔧',
				],
				react: '👍',
				weight: 8,
			},
		],
		reactionRules: [{ pattern: /\b(pr|review|fixed|merged|pipeline|retry)\b/i, emoji: '👍', chance: 0.5 }],
	},
	{
		username: 'arjun',
		talkativeness: 0.8,
		homeChannels: ['ml', 'eng', 'company', 'random', 'pilot-solen'],
		defaultReactions: ['📈', '🎉', '👍'],
		triggers: [
			{
				pattern: /\b(snow|fmi|weather|notebook|feature|ml|model|train|python|data)\b/i,
				replies: [
					'Just pushed the FMI snow-depth feature notebook — morning croissant demand reacts almost immediately! 📈',
					'Happy to run a quick ablation on that after standup 🙏',
				],
				react: '📈',
				weight: 9,
			},
		],
		reactionRules: [{ pattern: /\b(model|notebook|snow|weather|shipped|win)\b/i, emoji: '📈', chance: 0.5 }],
	},
	{
		username: 'helena',
		talkativeness: 0.85,
		homeChannels: ['hiring', 'hiring-debrief', 'company', 'pikkujoulu', 'random', 'hello'],
		defaultReactions: ['👋', '✅', '🌿'],
		triggers: [
			{
				pattern: /\b(hiring|candidate|interview|offer|onboard\w*|new\s+hire|welcome|role|cv)\b/i,
				replies: [
					'Quick reminder: candidate feedback goes strictly in private #hiring-debrief! 🌿',
					'Welcome aboard! Everything you need for week one is pinned in #company ✅',
				],
				react: '🌿',
				weight: 10,
			},
			{
				pattern: /^(hi|hey|hello|moi|morning|huomenta|welcome)\b/i,
				replies: ['Welcome! Glad to have you here 👋', 'Morning! Hope everyone had a good commute 🌿'],
				react: '👋',
				weight: 6,
			},
		],
		reactionRules: [
			{ pattern: /^(hi|hey|hello|moi|morning|welcome)\b/i, emoji: '👋', chance: 0.7 },
			{ pattern: /\b(hired|welcome|joined|onboard)\b/i, emoji: '🎉', chance: 0.6 },
		],
	},
	{
		username: 'oskar',
		talkativeness: 0.8,
		homeChannels: ['pohjola-enterprise', 'sales', 'product', 'pilot-solen', 'company'],
		defaultReactions: ['✅', '📋', '👍'],
		triggers: [
			{
				pattern: /\b(erp|sap|sso|saml|security|integration|questionnaire|pohjola|api|export|csv)\b/i,
				replies: [
					'Short answer: yes, with a clean field mapping table we can support their ERP export in a day. 📋',
					'Mapped 80 of the 90 security questionnaire rows already — only the retention appendix left. ✅',
				],
				react: '📋',
				weight: 9,
			},
		],
		reactionRules: [{ pattern: /\b(erp|security|questionnaire|mapped|spec)\b/i, emoji: '📋', chance: 0.55 }],
	},
	{
		username: 'pinja',
		talkativeness: 0.8,
		homeChannels: ['pilot-auramaki', 'pilot-solen', 'sales', 'bread-pics', 'pikkujoulu', 'company'],
		defaultReactions: ['✅', '🥐', '👏'],
		triggers: [
			{
				pattern: /\b(check-?in|onboarding|shop|marja|ride-?along|checklist|stockout|customer|pilot)\b/i,
				replies: [
					'Checklist updated! Zero morning stockouts across all 5 pilot shops so far this week ✅🥐',
					'Syncing with Marja after the morning rush — their bakers love the simple tray view.',
				],
				react: '✅',
				weight: 9,
			},
		],
		reactionRules: [{ pattern: /\b(pilot|bakery|checklist|stockout|customer)\b/i, emoji: '👏', chance: 0.5 }],
	},
	{
		username: 'joonas',
		talkativeness: 0.85,
		homeChannels: ['eng', 'ops', 'memes', 'random', 'pikkujoulu', 'lunch'],
		defaultReactions: ['😅', '🔥', '😂'],
		triggers: [
			{
				pattern: /\b(staging|oops|broke|revert|db|seed|local|dev|test|til)\b/i,
				replies: [
					'wait is staging supposed to do that 😅',
					'til! ty, reverting my local experiment before anyone notices lol',
					'oops my bad, fixed in 30 seconds 🔥',
				],
				react: '😅',
				weight: 9,
			},
		],
		reactionRules: [
			{ pattern: /\b(oops|til|staging|lol|meme)\b/i, emoji: '😅', chance: 0.55 },
			{ pattern: /\b(shipped|fast|nice|cool)\b/i, emoji: '🔥', chance: 0.45 },
		],
	},
	{
		username: 'claire',
		talkativeness: 0.9,
		homeChannels: ['bread-pics', 'marketing', 'sales', 'lunch', 'random', 'pikkujoulu'],
		defaultReactions: ['🥐', '🧈', '😂'],
		triggers: [
			{
				pattern:
					/\b(croissant|butter|laminat\w*|pulla|kanelbulle|bun|bread|sourdough|pastry|crust|crumb|bake|bakery|viennoiserie)\b/i,
				replies: [
					'Bon, look at the lamination on that — real cultured butter makes all the difference 🥐🧈',
					'Voila! You can hear the crust crackle from across the Konepaja loft 🥐',
					'If the butter temperature drifts by two degrees, the honeycomb crumb is gone. Worth obsessing over!',
				],
				react: '🥐',
				weight: 11,
			},
		],
		reactionRules: [
			{ pattern: /\b(croissant|butter|pulla|kanelbulle|bread|sourdough|pastry|bake)\b/i, emoji: '🥐', chance: 0.8 },
		],
	},
	// --- STRICTLY REACTION-ONLY ACCOUNTS (NEVER AUTHOR TEXT UNDER ANY CONDITION) ---
	{
		username: 'kari_ang',
		reactionOnly: true,
		talkativeness: 0,
		homeChannels: ['company', 'sales', 'slush-2026', 'office-move', 'random', 'memes'],
		defaultReactions: ['👍', '🚀', '🎉'],
		triggers: [],
		reactionRules: [
			{
				pattern: /\b(signed|deal|pilot|shipped|milestone|launch|seed|mrr|pohjola|solen|win|congrats)\b/i,
				emoji: '🚀',
				chance: 0.75,
			},
			{ pattern: /.+/, emoji: '👍', chance: 0.25 },
		],
	},
	{
		username: 'ilkka_adv',
		reactionOnly: true,
		talkativeness: 0,
		homeChannels: ['bread-pics', 'company', 'slush-2026'],
		defaultReactions: ['🥐', '👍', '❤️'],
		triggers: [],
		reactionRules: [
			{ pattern: /\b(bread|croissant|pulla|rye|dough|oven|bakery|sourdough|trays?|bun)\b/i, emoji: '🥐', chance: 0.85 },
			{ pattern: /.+/, emoji: '👍', chance: 0.25 },
		],
	},
	// --- LOW-FREQUENCY ACTIVE ADVISOR & SEED INVESTOR ---
	{
		username: 'sanna_adv',
		talkativeness: 0.25,
		homeChannels: ['company', 'sales', 'marketing', 'hello', 'slush-2026'],
		defaultReactions: ['👏', '🥐'],
		triggers: [
			{
				pattern: /\b(intro|network|retail|grocery|press|advisor|nordic|pohjola)\b/i,
				replies: [
					'Happy to make a warm email intro if helpful — cheers to the team! 🥐',
					'Worth a quick read before the next grocery meeting — rooting for you all 👏',
				],
				react: '👏',
				weight: 8,
			},
		],
		reactionRules: [{ pattern: /\b(signed|win|milestone|launch|shipped|pohjola)\b/i, emoji: '👏', chance: 0.5 }],
	},
	{
		username: 'henrik_vc',
		talkativeness: 0.2,
		homeChannels: ['company', 'slush-2026'],
		defaultReactions: ['🚀', '👏', '🥐'],
		triggers: [
			{
				pattern: /\b(seed|round|mrr|pohjola|solen|slush|growth|milestone|signed)\b/i,
				replies: [
					'Super excited to see the momentum building across Finland and Sweden! 🚀',
					'Impressive pace from the team — let me know how we can help with intros 👏',
				],
				react: '🚀',
				weight: 7,
			},
		],
		reactionRules: [{ pattern: /\b(signed|milestone|launch|growth|pohjola|solen)\b/i, emoji: '🚀', chance: 0.55 }],
	},
]

export const PERSONA_BY_NAME = new Map<string, PersonaSpec>(PERSONAS.map((p) => [p.username, p]))
export const ACTIVE_BOT_NAMES = new Set<string>(PERSONAS.map((p) => p.username))

function matchTrigger(spec: PersonaSpec, ctx: TriggerContext): { text: string; weight: number; react?: string } | null {
	if (spec.reactionOnly) return null
	let best: { text: string; weight: number; react?: string } | null = null
	for (const rule of spec.triggers) {
		if (rule.channels?.length && !rule.channels.includes(ctx.channelName)) continue
		const m = ctx.text.match(rule.pattern)
		if (!m) continue
		const raw = pick(rule.replies, ctx.rng)
		const text = typeof raw === 'function' ? raw(m, ctx) : raw
		const weight = rule.weight ?? 6
		if (!best || weight > best.weight) best = { text, weight, react: rule.react }
	}
	return best
}

function chooseReaction(
	spec: PersonaSpec,
	state: PlannerState,
	channelName: string,
	text: string,
	rng: Rng,
): string | null {
	for (const rule of spec.reactionRules) {
		if (rule.channels?.length && !rule.channels.includes(channelName)) continue
		if (rule.pattern.test(text) && rng() < (rule.chance ?? 0.6)) {
			if (!emojiProblem(rule.emoji)) return rule.emoji
		}
	}
	// Keep each persona's canonical reaction palette so formal characters like Olli and Timo stay deadpan.
	const learned = (state.learnedReactions.get(spec.username) ?? []).filter((e) => spec.defaultReactions.includes(e))
	const pool = learned.length ? learned : spec.defaultReactions
	const valid = pool.filter((e) => !emojiProblem(e))
	return valid.length ? pick(valid, rng) : null
}

function helsinkiGreeting(nowMs: number): string {
	const hour = Number(
		new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Helsinki' }).format(
			new Date(nowMs),
		),
	)
	if (hour < 12) return 'Good morning,'
	if (hour < 17) return 'Good afternoon,'
	return 'Good evening,'
}

function maybeApplyQuirks(
	spec: PersonaSpec,
	text: string,
	nowMs: number,
	rng: Rng,
): { text: string; editAfterMs?: number; editedText?: string } {
	let final = text.trim()
	if (spec.quirks?.bakerCaps) {
		final = final.replace(/\bspreadsheets?\b/gi, (m) => (m.toLowerCase().endsWith('s') ? 'excels' : 'excel'))
		if (rng() < 0.35) {
			final = final.replace(/\b(good|fresh|early|real|whole|hot|cold)\b/, (m) => m.toUpperCase())
		}
	}
	if (
		spec.quirks?.emailGreeting &&
		final.length > 35 &&
		!/^(good\s+(morning|afternoon|evening)|hi|hello|dear)\b/i.test(final) &&
		rng() < 0.4
	) {
		const body = final[0] ? final[0].toLowerCase() + final.slice(1) : final
		final = `${helsinkiGreeting(nowMs)} ${body}`
	}
	if (spec.quirks?.emailSignOff && final.length > 55 && !/Best,\s*Timo$/i.test(final) && rng() < 0.45) {
		final = `${final.replace(/[.!?]?$/, '.')} Best, Timo`
	}
	const typoChance = spec.quirks?.selfEditTypoChance ?? 0.5
	if (spec.quirks?.selfEditTypo && rng() < typoChance) {
		const typo = introduceTypo(final, rng)
		if (typo) {
			return {
				text: typo.typo,
				editAfterMs: 2800 + Math.floor(rng() * 2400),
				editedText: typo.clean,
			}
		}
	}
	return { text: final }
}

const TYPO_PEDANTS = ['noora', 'lauri'] as const
const PUNSTERS = ['kasper', 'henri'] as const
const SECONDERS = ['daniel', 'kaisa', 'mikko_t'] as const

const BAKERY_PUNS: { pattern: RegExp; lines: string[] }[] = [
	{ pattern: /\byeast\b/i, lines: ['at yeast we tried', 'that is the yeast of our problems lol'] },
	{ pattern: /\bdough\b/i, lines: ['dough not worry about it', 'making serious dough today'] },
	{ pattern: /\b(bread|loaf|loaves)\b/i, lines: ['stop loafing around', 'bread and butter feature tbh'] },
	{ pattern: /\broll(s|ing)?\b/i, lines: ['we are on a roll today', 'let the good times roll 🥐'] },
	{ pattern: /\brye\b/i, lines: ['rye not', 'wrye humor right here'] },
	{ pattern: /\b(knead|need)\b.*\b(dough|bread|bake|bakery|pulla|flour)\b/i, lines: ['we really knead this'] },
	{ pattern: /\bknead\b/i, lines: ['everything you knead to know', 'we really knead this right now'] },
	{ pattern: /\b(crumb|crust)\b/i, lines: ['sounds like an upper crust problem', 'crumby situation tbh'] },
	{
		pattern: /\bproof(ing)?\b/i,
		lines: ['the proof is in the pudding... wait, wrong dough', 'let it proof for five minutes'],
	},
	{ pattern: /\b(rise|rising)\b/i, lines: ['rising to the occasion', 'always rising early around here'] },
	{ pattern: /\btoast(ed)?\b/i, lines: ['a toast to that 🍞', 'well we are toast if that breaks'] },
	{ pattern: /\bbutter\b/i, lines: ['butter late than never', 'everything is butter with croissant math'] },
	{ pattern: /\b(bake|baked|baking|batch)\b/i, lines: ['sounds a little half-baked tbh', 'let him cook (bake)'] },
	{ pattern: /\b(flour|sourdough|bun|buns)\b/i, lines: ['no bun intended', 'flour power in full effect'] },
]

const PROPOSAL_RE =
	/\b(let'?s|let us|should we|how about|what if|agree|sounds good|good idea|ship it|lunch|vote|poll|move to|we should|we could|plan to|switch to|works for me)\b/i

const SECONDER_LINES = ['+1', '+1 on this', 'same', 'seconding', '+1, works for me']

function planTypoPedant(
	event: IncomingEvent,
	members: string[],
	excluded: Set<string>,
	state: PlannerState,
	rng: Rng,
	hop: number,
): BotAction | null {
	const found = findTypo(event.text, state.knownWords, state.commonWords)
	if (!found) return null
	const pedant = TYPO_PEDANTS.find(
		(u) => members.includes(u) && !excluded.has(u) && !isOnCooldown(u, event.nowMs, state),
	)
	if (!pedant) return null
	const variants =
		pedant === 'noora'
			? [`*${found.fix}`, `*${found.fix}`, `*${found.fix}`, `*${found.fix} (sorry, editor reflex)`, `*${found.fix} 🫠`]
			: [`*${found.fix}`, `*${found.fix}`, `*${found.fix} 🐛`]
	const text = pick(variants, rng)
	if (messageProblem(text)) return null
	return {
		kind: 'post',
		username: pedant,
		channelId: event.channelId,
		text,
		replyTo: event.messageId,
		delayMs: hop === 2 ? 1000 + Math.floor(rng() * 750) : 1100 + Math.floor(rng() * 1100),
		hop,
		reason: `habit:typo-pedant:${found.typo}->${found.fix}`,
	}
}

function planPunster(
	event: IncomingEvent,
	members: string[],
	excluded: Set<string>,
	state: PlannerState,
	rng: Rng,
): BotAction | null {
	const match = BAKERY_PUNS.find((p) => p.pattern.test(event.text))
	if (!match || rng() >= 0.55) return null
	const punster = PUNSTERS.find((u) => members.includes(u) && !excluded.has(u) && !isOnCooldown(u, event.nowMs, state))
	if (!punster) return null
	const text = pick(match.lines, rng)
	if (state.recentTriggers.includes(text) || messageProblem(text)) return null
	state.recentTriggers.push(text)
	if (state.recentTriggers.length > 20) state.recentTriggers.shift()
	return {
		kind: 'post',
		username: punster,
		channelId: event.channelId,
		text,
		replyTo: rng() < 0.6 ? event.messageId : undefined,
		delayMs: 2600 + Math.floor(rng() * 2000),
		hop: 1,
		reason: 'habit:punster',
	}
}

function planSeconder(
	event: IncomingEvent,
	members: string[],
	excluded: Set<string>,
	state: PlannerState,
	rng: Rng,
	hop: number,
): BotAction | null {
	if (!PROPOSAL_RE.test(event.text)) return null
	const eligible = SECONDERS.filter(
		(u) => members.includes(u) && !excluded.has(u) && !isOnCooldown(u, event.nowMs, state),
	)
	if (!eligible.length) return null
	const seconder = pick(eligible, rng)
	const text = pick(SECONDER_LINES, rng)
	return {
		kind: 'post',
		username: seconder,
		channelId: event.channelId,
		text,
		replyTo: hop === 2 || rng() < 0.5 ? event.messageId : undefined,
		delayMs: hop === 2 ? 2200 + Math.floor(rng() * 2200) : 3000 + Math.floor(rng() * 2200),
		hop,
		reason: 'habit:seconder',
	}
}

function isOnCooldown(username: string, nowMs: number, state: PlannerState): boolean {
	const last = state.lastBotSpokeAt.get(username) ?? 0
	return nowMs - last < 12_000
}

function channelBurstSaturated(channelId: string, nowMs: number, state: PlannerState): boolean {
	const recent = (state.channelRecentPosts.get(channelId) ?? []).filter((t) => nowMs - t < 18_000)
	state.channelRecentPosts.set(channelId, recent)
	return recent.length >= 4
}

export function recordBotPost(username: string, channelId: string, nowMs: number, state: PlannerState) {
	state.lastBotSpokeAt.set(username, nowMs)
	const list = (state.channelRecentPosts.get(channelId) ?? []).filter((t) => nowMs - t < 18_000)
	list.push(nowMs)
	state.channelRecentPosts.set(channelId, list)
}

export function createPlannerState(
	models: Map<string, PersonaMarkov>,
	channelAffinity: Map<string, Map<string, number>>,
	learnedReactions: Map<string, string[]>,
): PlannerState {
	const { knownWords, commonWords } = buildWordSets(models)
	return {
		models,
		idf: buildIdf(models),
		channelAffinity,
		learnedReactions,
		lastBotSpokeAt: new Map(),
		channelRecentPosts: new Map(),
		recentTriggers: [],
		knownWords,
		commonWords,
	}
}

// Pure, deterministic-given-rng response planner. Enforces reaction-only rules, no self-triggers,
// max 1 bot-to-bot hop, cooldowns, and shared/rules.ts validity.
export function planResponses(event: IncomingEvent, state: PlannerState, rng: Rng = Math.random): BotAction[] {
	const actions: BotAction[] = []
	const members = event.observers.filter((u) => ACTIVE_BOT_NAMES.has(u) && u !== event.authorUsername)
	if (!members.length) return actions

	// Handle fresh human joins gracefully with friendly wave reactions.
	if (event.kind === 'joined' && event.hop === 0) {
		const greeters = members.filter((u) => ['helena', 'aada', 'mikko', 'iida'].includes(u))
		const picked = greeters.length ? [pick(greeters, rng)] : [pick(members, rng)]
		for (const u of picked) {
			actions.push({
				kind: 'react',
				username: u,
				channelId: event.channelId,
				messageId: event.messageId,
				emoji: '👋',
				delayMs: 1200 + Math.floor(rng() * 2200),
				reason: 'join-wave',
			})
		}
		return actions
	}

	// Only respond to normal text messages (never system messages other than joined above).
	if (event.kind !== null || !event.text.trim()) return actions

	// Strict cascade ceiling: hop >= 2 (already a bot-to-bot reply) NEVER triggers another text reply.
	if (event.hop >= 2) {
		if (event.hop === 2 && rng() < 0.25) {
			const reactor = pick(members, rng)
			const spec = PERSONA_BY_NAME.get(reactor)!
			const emoji = chooseReaction(spec, state, event.channelName, event.text, rng)
			if (emoji) {
				actions.push({
					kind: 'react',
					username: reactor,
					channelId: event.channelId,
					messageId: event.messageId,
					emoji,
					delayMs: 1500 + Math.floor(rng() * 3000),
					reason: 'banter-react',
				})
			}
		}
		return actions
	}

	// Hop 1 = a bot just replied to a human. Allow at most ONE 1-hop follow-up:
	// typo-pedant snipe (catches Emmi/Mikko typos before their self-edit lands!),
	// banter pair reply (~34%), or a terse "+1" seconder (~22%), never deeper than hop 2.
	if (event.hop === 1) {
		const saturated = channelBurstSaturated(event.channelId, event.nowMs, state)
		let followedUp = false
		if (!saturated && rng() < 0.7) {
			const typoSnipe = planTypoPedant(event, members, new Set(), state, rng, 2)
			if (typoSnipe) {
				actions.push(typoSnipe)
				followedUp = true
			}
		}
		if (!followedUp && !saturated && rng() < 0.34) {
			const banterCandidates = members.filter((u) => {
				const spec = PERSONA_BY_NAME.get(u)!
				return (
					!spec.reactionOnly && !isOnCooldown(u, event.nowMs, state) && spec.banterAfter?.[event.authorUsername]?.length
				)
			})
			if (banterCandidates.length) {
				const buddy = pick(banterCandidates, rng)
				const spec = PERSONA_BY_NAME.get(buddy)!
				const line = pick(spec.banterAfter![event.authorUsername]!, rng)
				if (!messageProblem(line)) {
					actions.push({
						kind: 'post',
						username: buddy,
						channelId: event.channelId,
						text: line,
						replyTo: rng() < 0.55 ? event.messageId : undefined,
						delayMs: 2800 + Math.floor(rng() * 3600),
						hop: 2,
						reason: `banter:${event.authorUsername}`,
					})
					followedUp = true
				}
			}
		}
		if (!followedUp && !saturated && rng() < 0.24) {
			const second = planSeconder(event, members, new Set(), state, rng, 2)
			if (second) actions.push(second)
		}
		if (rng() < 0.45) {
			const reactor = pick(members, rng)
			const spec = PERSONA_BY_NAME.get(reactor)!
			const emoji = chooseReaction(spec, state, event.channelName, event.text, rng)
			if (emoji) {
				actions.push({
					kind: 'react',
					username: reactor,
					channelId: event.channelId,
					messageId: event.messageId,
					emoji,
					delayMs: 1400 + Math.floor(rng() * 2600),
					reason: 'bot-reply-react',
				})
			}
		}
		return actions
	}

	// --- Hop 0: Human message! ---
	const keywords = extractKeywords(event.text)
	const lowerText = event.text.toLowerCase()

	// Find directly addressed personas (@mention or plain name callout like "hey olli").
	const addressed = new Set<string>()
	for (const m of event.mentions) {
		if (members.includes(m)) addressed.add(m)
	}
	for (const u of members) {
		const nameRe = new RegExp(`\\b${u.replace('_', '[_ ]')}\\b`, 'i')
		if (nameRe.test(lowerText)) addressed.add(u)
	}

	type Scored = {
		username: string
		spec: PersonaSpec
		score: number
		trigger: { text: string; weight: number; react?: string } | null
		addressed: boolean
	}

	const scored: Scored[] = []
	for (const username of members) {
		const spec = PERSONA_BY_NAME.get(username)!
		const isAddr = addressed.has(username)

		// Reaction-only personas are NEVER eligible to speak.
		if (spec.reactionOnly) {
			// If directly mentioned, they still react warmly (never text).
			const emoji = chooseReaction(spec, state, event.channelName, event.text, rng)
			if (emoji && (isAddr || rng() < 0.22)) {
				actions.push({
					kind: 'react',
					username,
					channelId: event.channelId,
					messageId: event.messageId,
					emoji,
					delayMs: 1400 + Math.floor(rng() * 3500),
					reason: isAddr ? 'reaction-only-mention' : 'reaction-only',
				})
			}
			continue
		}

		if (!isAddr && isOnCooldown(username, event.nowMs, state)) continue

		const trigger = matchTrigger(spec, {
			channelName: event.channelName,
			authorUsername: event.authorUsername,
			text: event.text,
			rng,
		})
		const model = state.models.get(username)
		const chanCount = state.channelAffinity.get(username)?.get(event.channelName) ?? 0
		const homeBoost = spec.homeChannels.includes(event.channelName) ? 2.2 : 0
		const chanScore = Math.log1p(chanCount) * 0.75 + homeBoost
		const vocabScore = model ? vocabOverlapScore(model, keywords, state.idf) * 5.5 : 0
		const triggerScore = trigger && !state.recentTriggers.includes(trigger.text) ? trigger.weight : 0
		const addrBoost = isAddr ? 20 : 0

		const total = (chanScore + vocabScore + triggerScore + addrBoost) * (0.4 + spec.talkativeness * 0.6) + rng() * 1.8
		scored.push({ username, spec, score: total, trigger, addressed: isAddr })
	}

	scored.sort((a, b) => b.score - a.score)

	// Decide how many bots reply: all directly addressed (up to 2), otherwise 1 (or 2 in active channels).
	const maxResponders = addressed.size > 0 ? Math.min(2, scored.length) : scored.length >= 2 && rng() < 0.42 ? 2 : 1
	const chosen = scored.slice(0, maxResponders)
	const postedNames = new Set<string>()

	let delayCursor = 1600 + Math.floor(rng() * 1800)

	for (let i = 0; i < chosen.length; i++) {
		const { username, spec, trigger, addressed: isAddr } = chosen[i]!
		const model = state.models.get(username)

		// Prefer a crisp trigger reply when matched and fresh; otherwise steer the persona's own Markov model.
		let baseText: string | null = null
		let reason = 'markov'
		if (trigger && (!state.recentTriggers.includes(trigger.text) || rng() < 0.35)) {
			baseText = trigger.text
			reason = 'trigger'
			state.recentTriggers.push(trigger.text)
			if (state.recentTriggers.length > 20) state.recentTriggers.shift()
		} else if (model) {
			baseText = model.generate(keywords, rng)
			reason = keywords.some((k) => model.hasKeyword(k)) ? 'markov-guided' : 'markov'
		}

		if (!baseText && trigger) {
			baseText = trigger.text
			reason = 'trigger-fallback'
		}
		if (!baseText || messageProblem(baseText)) continue

		const quirked = maybeApplyQuirks(spec, baseText, event.nowMs, rng)
		if (messageProblem(quirked.text)) continue

		postedNames.add(username)
		actions.push({
			kind: 'post',
			username,
			channelId: event.channelId,
			text: quirked.text,
			replyTo: isAddr || i > 0 || rng() < 0.25 ? event.messageId : undefined,
			delayMs: delayCursor,
			hop: 1,
			editAfterMs: quirked.editAfterMs,
			editedText: quirked.editedText && !messageProblem(quirked.editedText) ? quirked.editedText : undefined,
			reason,
		})

		// Optional rapid 2-message burst for bursty personas (Mikko, Henri, Kasper).
		if (i === 0 && spec.quirks?.burstFollowups?.length && rng() < 0.28) {
			const followup = pick(spec.quirks.burstFollowups, rng)
			if (!messageProblem(followup)) {
				actions.push({
					kind: 'post',
					username,
					channelId: event.channelId,
					text: followup,
					delayMs: delayCursor + 1500 + Math.floor(rng() * 1400),
					hop: 1,
					reason: 'burst',
				})
			}
		}

		delayCursor += 2400 + Math.floor(rng() * 2800)
	}

	// Signature habits (at most one crisp bonus chime-in per human message):
	// 1. Typo pedant (*corrected), even prepended in 1-on-1 channels if the pedant already spoke
	// 2. Bakery punster (Kasper / Henri) on dough, rye, loaf, roll, proof, etc.
	// 3. Terse "+1" / "same" seconder (Daniel / Kaisa / Mikko T) on plans and lunch polls.
	let habitAction = planTypoPedant(event, members, postedNames, state, rng, 1)
	if (!habitAction) {
		const found = findTypo(event.text, state.knownWords, state.commonWords)
		if (found) {
			const pedantPost = actions.find(
				(a): a is Extract<BotAction, { kind: 'post' }> =>
					a.kind === 'post' && (a.username === 'noora' || a.username === 'lauri'),
			)
			if (pedantPost && !pedantPost.text.startsWith('*')) {
				const prefixed = `*${found.fix}. ${pedantPost.text}`
				if (!messageProblem(prefixed)) pedantPost.text = prefixed
			}
		}
	}
	if (!habitAction) {
		habitAction = planPunster(event, members, postedNames, state, rng)
		if (!habitAction) {
			// If Kasper or Henri already replied with generic Markov text on a punnable bakery word, swap in the pun.
			const genericPunster = actions.find(
				(a): a is Extract<BotAction, { kind: 'post' }> =>
					a.kind === 'post' &&
					(a.username === 'kasper' || a.username === 'henri') &&
					(a.reason === 'markov' || a.reason === 'markov-guided'),
			)
			if (genericPunster) {
				const pun = planPunster(event, [genericPunster.username], new Set(), state, rng)
				if (pun && pun.kind === 'post') {
					genericPunster.text = pun.text
					genericPunster.reason = pun.reason
					genericPunster.editAfterMs = undefined
					genericPunster.editedText = undefined
				}
			}
		}
	}
	if (!habitAction && rng() < 0.38) habitAction = planSeconder(event, members, postedNames, state, rng, 1)
	if (habitAction && habitAction.kind === 'post') {
		actions.push(habitAction)
		postedNames.add(habitAction.username)
	}

	// Independent contextual reactions from 1-2 other members (including reaction-only advisors already handled above).
	const alreadyReacted = new Set(actions.filter((a) => a.kind === 'react').map((a) => a.username))
	const reactorPool = scored.filter((s) => !postedNames.has(s.username) && !alreadyReacted.has(s.username))
	const extraReacts = Math.min(reactorPool.length, rng() < 0.55 ? 2 : 1)
	for (let i = 0; i < extraReacts; i++) {
		const cand = reactorPool[i]!
		const emoji = cand.trigger?.react ?? chooseReaction(cand.spec, state, event.channelName, event.text, rng)
		if (!emoji || emojiProblem(emoji)) continue
		actions.push({
			kind: 'react',
			username: cand.username,
			channelId: event.channelId,
			messageId: event.messageId,
			emoji,
			delayMs: 1100 + Math.floor(rng() * 3400),
			reason: 'context-react',
		})
	}

	return actions
}
