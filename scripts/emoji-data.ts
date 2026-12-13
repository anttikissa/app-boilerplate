// Writes public/emoji.txt, the emoji picker's list, from Unicode's emoji-test.txt. Run it when Unicode adds
// emoji. Each group starts with a line "<icon> <group name>"; each emoji line is
// "<emoji> <name>\t<shortcode1> <shortcode2>..."; a blank line ends a group. Skin tone variants, components
// and emoji newer than maxVersion are left out; raise maxVersion when Apple's and Google's emoji fonts draw
// the next version (macOS 27 draws 17.0, not 18.0).
const maxVersion = 17
const norm = (s: string) => s.replace(/\ufe0f/g, '')
const codesByGlyph = new Map<string, string[]>()
const slackFile = Bun.file(new URL('../plugins/slack/emoji.txt', import.meta.url))
if (await slackFile.exists()) {
	for (const line of (await slackFile.text()).trim().split('\n')) {
		const i = line.indexOf(' ')
		if (i < 0) continue
		const code = line.slice(0, i)
		const glyph = norm(line.slice(i + 1))
		const list = codesByGlyph.get(glyph)
		if (list) list.push(code)
		else codesByGlyph.set(glyph, [code])
	}
}
const src = await (await fetch('https://unicode.org/Public/emoji/latest/emoji-test.txt')).text()
const groups: string[][] = []
let group = ''
for (const line of src.split('\n')) {
	const g = line.match(/^# group: (.+)/)
	if (g) group = g[1]
	if (g && group !== 'Component') groups.push([group])
	const m = line.match(/; fully-qualified\s+# (\S+) E([\d.]+) (.+)$/)
	if (m && group !== 'Component' && +m[2] <= maxVersion && !m[3].includes('skin tone')) {
		const codes = codesByGlyph.get(norm(m[1]))
		groups.at(-1)!.push(codes?.length ? `${m[1]} ${m[3]}\t${codes.join(' ')}` : `${m[1]} ${m[3]}`)
	}
}
const icons: Record<string, string> = {
	'Smileys & Emotion': '😀',
	'People & Body': '👋',
	'Animals & Nature': '🐶',
	'Food & Drink': '🍔',
	'Travel & Places': '✈️',
	Activities: '⚽',
	Objects: '💡',
	Symbols: '🔣',
	Flags: '🏁',
}
await Bun.write(
	new URL('../public/emoji.txt', import.meta.url),
	groups
		.map(([name, ...lines]) => [`${icons[name] ?? lines[0].split(' ')[0]} ${name}`, ...lines].join('\n'))
		.join('\n\n') + '\n',
)
