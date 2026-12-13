// Preview the account's chat typography for channels and threads.
import { defaults, faces, limits, messageGaps } from '../shared/preferences'
import { savePreferences } from './state'
import { h, onHeaderTopTap, topJump } from './dom'
import { rangeControl } from './range'
import { chevronLeftIcon } from './threads'

const labels = {
	System: 'It came with your device. Boring but good.',
	Inter: 'A trusted workhorse.',
	Geist: 'Another take on Swiss type.',
	'Plus Jakarta Sans': "Let's get geometric.",
	Lato: 'Polish for "summer". You may have seen it before.',
	'Atkinson Hyperlegible Next': "It's all in the name.",
	'IBM Plex Sans': 'Industrial through and through.',
	'DM Sans': 'Small talk is its specialty.',
	'Hanken Grotesk': 'The free font discord.css picked for the Discord look.',
	'Work Sans': 'A wider alternative.',
}

const samples = [
	[
		['venla', 'Venla Mäkinen', 'Coffee at ten?'],
		['olli', 'Olli Korhonen', 'See you there!'],
		['sara', 'Sara Niskanen', "I'll bring the buns."],
	],
	[
		[
			'venla',
			'Venla Mäkinen',
			'Good morning! I kept losing my place when I read the chat on the train.',
			'I spaced the lines a little farther apart. Is this easier to read?',
		],
		['olli', 'Olli Korhonen', "Yes! Let's try it on a smaller screen too."],
	],
	[
		[
			'sara',
			'Sara Niskanen',
			'The rye sold out by 9:15. I thought the new sign had done the trick, but it turns out a walking group came in on their way to the ferry. They bought a loaf each and asked if we could have another dozen ready next Saturday.',
			'Could we bake another tray tomorrow? A few people came back at lunch to see if we had any left.',
		],
		['jussi', 'Jussi Koskela', "I'll ask the morning crew."],
	],
	[
		[
			'priya',
			'Priya Subramanian',
			'I found the missing orders. The café closes at six, but the till sends the totals at midnight.',
			'I moved those orders back to the day the bread was sold. If you compare the last two Fridays, the spike at midnight is gone and you can see the lunch rush just before noon.',
		],
		['henri', 'Henri Järvinen', 'That explains Monday! 👍'],
	],
	[
		['aada', 'Aada Rantanen', 'Anyone still at the office?', 'I left a blue notebook by the window.'],
		['mikko', 'Mikko Virtanen', 'Got it.', 'I put it on your desk under the little ceramic fox.'],
	],
	[
		[
			'elena',
			'Elena Novak',
			'Which photo do you prefer for the front page?',
			'I like the one with flour on the counter. It feels like a real kitchen. On a narrow screen, though, the crop cuts off the hands and all you see is a rolling pin. I could ask the photographer for a wider shot while everyone is still there.',
		],
		['kasper', 'Kasper Lindqvist', 'Same. You can almost smell the bread.'],
	],
	[
		['tomas', 'Tomas Herrera', 'Train is late again.', 'Start without me!'],
		[
			'tuomas',
			'Tuomas Laine',
			"We'll save you a seat.",
			"We're upstairs this time, past the big green doors at the end of the hall.",
		],
	],
] as const
const presets: Record<string, typeof defaults> = {
	'Hello default': defaults,
	'Like Slack': { ...defaults, face: 'Lato', size: 17, leading: 20, paragraph: 1, dark: 400 },
	'Like Discord (almost)': { ...defaults, face: 'Hanken Grotesk', leading: 20, name: 1, dark: 400 },
	'Element (Matrix)': { ...defaults, face: 'Inter', leading: 24, name: 1, paragraph: 1, dark: 400 },
}
const family = (face: string) => (face === 'System' ? 'system-ui' : '"' + face + '", system-ui')
const style = { ...defaults }
export function applyChatStyle(value: typeof defaults) {
	Object.assign(style, defaults, value)
	const { face, size, leading, name, paragraph, light, dark } = style
	const root = document.documentElement.style
	root.setProperty('--chat-face', family(face))
	root.setProperty('--chat-size', size + 'px')
	root.setProperty('--chat-leading', leading + 'px')
	root.setProperty('--chat-name-gap', (name - 1) * leading + 'px')
	root.setProperty('--chat-paragraph', paragraph * leading + 'px')
	root.setProperty('--chat-detail', Math.ceil(leading / 4) + 'px')
	root.setProperty('--chat-message-gap', style.messageGap + 'px')
	root.setProperty('--chat-light', String(light))
	root.setProperty('--chat-dark', String(dark))
}

export function chatStyleView() {
	let dark = matchMedia('(prefers-color-scheme: dark)').matches
	const theme = h('button', {
		onclick: () => {
			dark = !dark
			render()
		},
	})
	const messages = h('div')
	const summary = h('div', { class: 'meta', 'aria-live': 'polite' })
	const preview = h('div', { class: 'style-preview' }, messages, summary)
	let sample = 0
	function show() {
		const pair = samples[sample]!
		const photo = (id: string, size?: number) =>
			h('img', { src: '/chat-style/' + id + '.webp', alt: '', width: size, height: size })
		messages.replaceChildren(
			...pair.map(([id, name, ...paragraphs], i) =>
				h(
					'div',
					{ class: 'message' },
					h(
						'div',
						{ class: 'message-row' },
						photo(id, 32),
						h(
							'div',
							{ class: 'message-main' },
							h('header', {}, h('span', { class: 'nick' }, name), h('time', {}, ['10:24', '10:26', '10:27'][i])),
							h(
								'p',
								{ class: 'text' },
								paragraphs.map((p) => h('span', { class: 'para' }, p)),
							),
							i === 2
								? null
								: i
									? h(
											'div',
											{ class: 'reactions' },
											['👍 3', '👀 2'].map((r) => h('span', { class: 'reaction' }, r)),
										)
									: h(
											'div',
											{ class: 'thread-strip' },
											photo(pair[1][0]),
											photo(id),
											h('strong', {}, '4 replies'),
											h('time', {}, 'Last reply at 10:32'),
										),
						),
					),
				),
			),
		)
	}
	show()
	const shuffle = h(
		'button',
		{
			onclick: () => {
				sample = (sample + 1 + Math.floor(Math.random() * (samples.length - 1))) % samples.length
				show()
			},
		},
		'Shuffle',
	)
	const preset = h(
		'select',
		{ id: 'chat-preset' },
		h('option', { value: '', hidden: true, disabled: true }, 'Custom'),
		Object.keys(presets).map((label) => h('option', {}, label)),
	)
	preset.onchange = () => {
		Object.assign(style, presets[preset.value])
		save()
	}
	const measure = h('output')

	const slider = rangeControl('Leading', ...limits(style.size), style.leading, (value) => {
		style.leading = value
		save()
	})
	const note = h('small', {}, 'Lato is available in Light and Regular.')
	const buttons: Array<() => void> = []
	function choices(
		key: Exclude<keyof typeof defaults, 'leading'>,
		title: string,
		values: (number | string)[],
		names?: string[],
		hints?: string[],
	) {
		const weight = key === 'light' || key === 'dark'
		return h(
			'fieldset',
			{},
			h('legend', {}, title),
			h(
				'div',
				{ class: 'style-options ' + key },
				values.map((v, i) => {
					const b = h('button', {}, names?.[i] ?? String(v), hints && h('small', {}, hints[i]))
					if (key === 'face') b.style.fontFamily = family(String(v))
					if (key === 'size') b.style.fontSize = v + 'px'
					if (weight) b.style.fontWeight = String(v)
					b.onclick = () => {
						if (key === 'size') {
							const [min, max] = limits(Number(v))
							style.leading = Math.max(min, Math.min(max, Math.round((style.leading * Number(v)) / style.size)))
						}
						if (weight) dark = key === 'dark'
						Object.assign(style, { [key]: v })
						save()
					}
					buttons.push(() => {
						b.setAttribute('aria-pressed', String(style[key] === v))
						b.disabled = weight && style.face === 'Lato' && Number(v) > 400
					})
					return b
				}),
			),
		)
	}
	function save() {
		if (style.face === 'Lato') {
			style.light = Math.min(style.light, 400)
			style.dark = Math.min(style.dark, 400)
		}
		void savePreferences({ chatStyle: { ...style } })
	}
	function render() {
		const { face, size, leading } = style
		const weight = dark ? style.dark : style.light
		preview.style.colorScheme = dark ? 'dark' : 'light'
		preview.style.setProperty('--chat-weight', String(weight))
		theme.textContent = dark ? 'Light theme' : 'Dark theme'
		summary.textContent = face + ' · ' + size + '/' + leading + ' px · ' + weight
		slider.set(...limits(size), leading)
		measure.textContent = leading + ' px · ' + (leading / size).toFixed(2) + '×'
		preset.value =
			Object.keys(presets).find((k) =>
				Object.entries(presets[k]!).every(([key, v]) => style[key as keyof typeof style] === v),
			) ?? ''
		note.hidden = face !== 'Lato'
		for (const sync of buttons) sync()
	}
	const weights = [300, 400, 500, 600],
		hints = ['Light', 'Regular', 'Medium', 'Semibold']
	const controls = h(
		'div',
		{ class: 'style-controls' },
		h('div', { class: 'style-line' }, h('label', { for: 'chat-preset' }, 'Preset'), preset),
		h('h2', {}, 'Spacing'),
		choices('size', 'Font size', [14, 15, 16, 17], ['14 px', '15 px', '16 px', '17 px']),
		h('div', {}, h('div', { class: 'style-line' }, 'Leading', measure), slider.el),
		choices('name', 'Leading after the name', [1, 1.25, 1.5, 2], ['1×', '1.25×', '1.5×', '2×']),
		choices('paragraph', 'Paragraph spacing', [0.25, 0.5, 0.75, 1], ['¼ line', '½ line', '¾ line', '1 line']),
		choices(
			'messageGap',
			'Message spacing',
			messageGaps,
			messageGaps.map((n) => n + ' px'),
		),
		h('h2', {}, 'Typeface'),
		choices(
			'face',
			'Font family',
			[...faces],
			undefined,
			faces.map((face) => labels[face]),
		),
		choices('light', 'Light theme weight', weights, undefined, hints),
		choices('dark', 'Dark theme weight', weights, undefined, hints),
		note,
	)
	render()
	const head = h(
		'header',
		{},
		h('a', { href: '/settings', class: 'back', 'aria-label': 'Back to Settings' }, chevronLeftIcon()),
		h('h1', {}, 'Chat style'),
		shuffle,
		theme,
	)
	onHeaderTopTap(head, topJump(controls))
	return {
		el: h('section', { class: 'settings chat-style' }, head, h('div', { class: 'style-layout' }, preview, controls)),
		render,
	}
}
