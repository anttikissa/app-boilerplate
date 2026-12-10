// Repairs channel membership seams in generated Crumb history. Weeks are written by parallel jobs that cannot see each other's
// "joined" lines, so this drops repeated joins and adds a join right before a person's first post or reaction in a channel.
// Private channels have no joins: there the creator adds the missing person instead.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

const root = `${process.argv[2] ?? 'seed/crumb/out/history'}/chat`
let added = 0
let dropped = 0
for (const channel of readdirSync(root)) {
	const members = new Set<string>()
	let creator = ''
	let private_ = false
	for (const file of readdirSync(`${root}/${channel}`)
		.filter((f) => f.endsWith('.txt'))
		.sort()) {
		const path = `${root}/${channel}/${file}`
		const lines = readFileSync(path, 'utf8').split('\n')
		const out: string[] = []
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i]!
			const system = line.match(/^(\d\d:\d\d) ([a-z0-9_]+) (created|joined|left|renamed|added)\b(?: (\S+))?/)
			if (system) {
				const [, , user, kind, arg] = system
				const who = kind === 'added' ? arg! : user!
				if ((kind === 'joined' || kind === 'added') && members.has(who)) {
					dropped++
					continue
				}
				if (kind === 'joined' && private_) {
					dropped++
					continue
				}
				if (kind === 'created') {
					creator = user!
					private_ = arg === 'private'
				}
				if (kind === 'left') members.delete(who)
				else members.add(who)
				out.push(line)
				continue
			}
			const post = line.match(/^(\d\d:\d\d) ([a-z0-9_]+)[ :]/)
			if (post) {
				const [, time, author] = post
				const people = [author!]
				for (let j = i + 1; j < lines.length && /^\s/.test(lines[j]!); j++) {
					const reaction = lines[j]!.match(/^\s+\+ \S+ (.+)$/)
					if (reaction) people.push(...reaction[1]!.trim().split(/\s+/))
					const pin = lines[j]!.match(/^\s+📌 ([a-z0-9_]+)$/)
					if (pin) people.push(pin[1]!)
				}
				for (const person of people) {
					if (members.has(person)) continue
					out.push(private_ ? `${time} ${creator} added ${person}` : `${time} ${person} joined`)
					members.add(person)
					added++
				}
			}
			out.push(line)
		}
		writeFileSync(path, out.join('\n'))
	}
}
console.log(`Added ${added} joins, dropped ${dropped} repeated joins.`)
