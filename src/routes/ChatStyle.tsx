// Preview the account's chat typography for channels and threads.
import { createSignal, For, onSettled, Show } from 'solid-js'
import { defaults, faces, limits, messageGaps } from '../../shared/preferences'
import Range from '../components/Range'
import { onHeaderTopTap, topJump } from '../lib/dom'
import { family } from '../lib/chatStyle'
import { savePreferences, state } from '../state'
import BackIcon from '../components/BackIcon'
import './ChatStyle.css'

type Style = typeof defaults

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

// The store owns the style; every pick saves a new one.
const current = (): Style => ({ ...defaults, ...state.chatStyle })
function save(change: Partial<Style>) {
	const style = { ...current(), ...change }
	if (style.face === 'Lato') {
		style.light = Math.min(style.light, 400)
		style.dark = Math.min(style.dark, 400)
	}
	void savePreferences({ chatStyle: style })
}

const weights = [300, 400, 500, 600]
const hints = ['Light', 'Regular', 'Medium', 'Semibold']

export default function ChatStyle() {
	let head!: HTMLElement
	let controls!: HTMLDivElement
	const [dark, setDark] = createSignal(matchMedia('(prefers-color-scheme: dark)').matches)
	const [sample, setSample] = createSignal(0)
	onSettled(() => onHeaderTopTap(head, topJump(controls)))

	const weight = () => (dark() ? current().dark : current().light)
	const preset = () =>
		Object.keys(presets).find((k) =>
			Object.entries(presets[k]!).every(([key, v]) => current()[key as keyof Style] === v),
		) ?? ''
	const photo = (id: string, size?: number) => (
		<img src={'/chat-style/' + id + '.webp'} alt="" width={size} height={size} />
	)

	function Choices(props: {
		key: Exclude<keyof Style, 'leading'>
		title: string
		values: (number | string)[]
		names?: string[]
		hints?: string[]
	}) {
		const isWeight = props.key === 'light' || props.key === 'dark'
		return (
			<fieldset>
				<legend>{props.title}</legend>
				<div class={['options', props.key]}>
					<For each={props.values}>
						{(v, i) => (
							<button
								type="button"
								aria-pressed={current()[props.key] === v ? 'true' : 'false'}
								disabled={isWeight && current().face === 'Lato' && Number(v) > 400}
								style={{
									'font-family': props.key === 'face' ? family(String(v)) : undefined,
									'font-size': props.key === 'size' ? v + 'px' : undefined,
									'font-weight': isWeight ? String(v) : undefined,
								}}
								onClick={() => {
									const change: Partial<Style> = { [props.key]: v }
									if (props.key === 'size') {
										const [min, max] = limits(Number(v))
										const s = current()
										change.leading = Math.max(min, Math.min(max, Math.round((s.leading * Number(v)) / s.size)))
									}
									if (isWeight) setDark(props.key === 'dark')
									save(change)
								}}
							>
								{props.names?.[i()] ?? String(v)}
								{props.hints && <small>{props.hints[i()]}</small>}
							</button>
						)}
					</For>
				</div>
			</fieldset>
		)
	}

	return (
		<section class="ChatStyle">
			<header ref={head}>
				<a href="/settings" class="back" aria-label="Back to Settings">
					<BackIcon />
				</a>
				<h1>Chat style</h1>
				<button
					type="button"
					onClick={() => setSample((n) => (n + 1 + Math.floor(Math.random() * (samples.length - 1))) % samples.length)}
				>
					Shuffle
				</button>
				<button type="button" onClick={() => setDark((d) => !d)}>
					{dark() ? 'Light theme' : 'Dark theme'}
				</button>
			</header>
			<div class="layout">
				<div class="preview" style={{ 'color-scheme': dark() ? 'dark' : 'light', '--chat-weight': String(weight()) }}>
					<div>
						<For each={samples[sample()]!}>
							{([id, name, ...paragraphs], i) => (
								<div class="MessageRow message">
									<div class="message-row">
										{photo(id, 32)}
										<div class="message-main">
											<header>
												<span class="nick">{name}</span>
												<time>{['10:24', '10:26', '10:27'][i()]}</time>
											</header>
											<p class="text">
												<For each={paragraphs}>{(p) => <span class="para">{p}</span>}</For>
											</p>
											{i() === 2 ? null : i() ? (
												<div class="reactions">
													<For each={['👍 3', '👀 2']}>{(r) => <span class="reaction">{r}</span>}</For>
												</div>
											) : (
												<div class="ThreadStrip">
													{photo(samples[sample()]![1][0])}
													{photo(id)}
													<strong>4 replies</strong>
													<time>Last reply at 10:32</time>
												</div>
											)}
										</div>
									</div>
								</div>
							)}
						</For>
					</div>
					<div class="meta" aria-live="polite">
						{current().face + ' · ' + current().size + '/' + current().leading + ' px · ' + weight()}
					</div>
				</div>
				<div class="controls" ref={controls}>
					<div class="line">
						<label for="chat-preset">Preset</label>
						<select id="chat-preset" value={preset()} onChange={(e) => save(presets[e.currentTarget.value]!)}>
							<option value="" hidden disabled selected={preset() === ''}>
								Custom
							</option>
							<For each={Object.keys(presets)}>{(label) => <option selected={preset() === label}>{label}</option>}</For>
						</select>
					</div>
					<h2>Spacing</h2>
					<Choices
						key="size"
						title="Font size"
						values={[14, 15, 16, 17]}
						names={['14 px', '15 px', '16 px', '17 px']}
					/>
					<div>
						<div class="line">
							Leading
							<output>{current().leading + ' px · ' + (current().leading / current().size).toFixed(2) + '×'}</output>
						</div>
						<Range
							label="Leading"
							min={limits(current().size)[0]}
							max={limits(current().size)[1]}
							value={current().leading}
							onChange={(leading) => save({ leading })}
						/>
					</div>
					<Choices
						key="name"
						title="Leading after the name"
						values={[1, 1.25, 1.5, 2]}
						names={['1×', '1.25×', '1.5×', '2×']}
					/>
					<Choices
						key="paragraph"
						title="Paragraph spacing"
						values={[0.25, 0.5, 0.75, 1]}
						names={['¼ line', '½ line', '¾ line', '1 line']}
					/>
					<Choices
						key="messageGap"
						title="Message spacing"
						values={[...messageGaps]}
						names={messageGaps.map((n) => n + ' px')}
					/>
					<h2>Typeface</h2>
					<Choices key="face" title="Font family" values={[...faces]} hints={faces.map((face) => labels[face])} />
					<Choices key="light" title="Light theme weight" values={weights} hints={hints} />
					<Choices key="dark" title="Dark theme weight" values={weights} hints={hints} />
					<Show when={current().face === 'Lato'}>
						<small>Lato is available in Light and Regular.</small>
					</Show>
				</div>
			</div>
		</section>
	)
}
