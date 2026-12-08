// Let a builder seed and inspect the same database the app opens.
import { createInterface } from 'node:readline/promises'
import { config } from './config'

const commands = ['seed', 'import', 'password', 'sqlite', 'logs', 'help', 'exit']
const args = Bun.argv
	.slice(2)
	.filter((arg, i, all) => !['--prod', '--test-config', '--data'].includes(arg) && all[i - 1] !== '--data')

async function run(command: string, args: string[] = []) {
	if (command === 'help') return console.log(commands.join('\n'))
	if (command === 'logs') {
		const file = Bun.file(`${config.logs}/${new Date().toISOString().slice(0, 10)}.log`)
		if (await file.exists()) process.stdout.write(await file.text())
		return
	}
	if (command === 'sqlite') {
		const status = Bun.spawnSync(['sqlite3', '-cmd', '.timeout 5000', config.db, ...args], {
			stdin: 'inherit',
			stdout: 'inherit',
			stderr: 'inherit',
		})
		if (status.exitCode) throw new Error(`sqlite3 exited with status ${status.exitCode}`)
		return
	}
	if (command === 'import') {
		if (!args[0]) throw new Error('Usage: import <history directory>, such as seed/crumb')
		const { importHistory } = await import('./import')
		return console.log(importHistory(args[0]))
	}
	if (command === 'password') {
		if (!args[0]) throw new Error('Usage: password <username>')
		const { userByName, setPassword } = await import('./auth')
		const user = userByName(args[0])
		if (!user) throw new Error(`No user ${args[0]}`)
		Bun.spawnSync(['stty', '-echo'], { stdin: 'inherit' })
		const password = prompt('New password:')
		Bun.spawnSync(['stty', 'echo'], { stdin: 'inherit' })
		if (!password) throw new Error('No password given.')
		await setPassword(user.id, password)
		return console.log(`\nSet the password for ${user.username}.`)
	}
	if (command !== 'seed') throw new Error(`Unknown command: ${command}`)
	if (config.prod) throw new Error('Seed only a disposable development database.')
	const { db } = await import('./db')
	const { signup } = await import('./auth')
	const { createChannel, post } = await import('./chat')
	const { tid } = await import('../shared/tid')
	const { default: fixture } = await import('../shared/fixtures/conversation.json')
	db.exec('BEGIN IMMEDIATE')
	try {
		if (db.query('SELECT 1 FROM users LIMIT 1').get())
			throw new Error('This database already has users. Choose an empty directory with --data.')
		const alice = await signup('alice', 'local-chat-demo')
		await signup('bob', 'local-chat-demo')
		const channel = createChannel(alice.id, 'builds')
		post(channel.id, alice.id, fixture.history.messages[0].text, [], null, tid('n', 4))
		db.exec('COMMIT')
	} catch (error) {
		db.exec('ROLLBACK')
		throw error
	}
	console.log('Seeded #builds. Local demo login: alice or bob / local-chat-demo')
}

if (args.length) {
	try {
		await run(args[0], args.slice(1))
	} catch (error) {
		console.error(error instanceof Error ? error.message : error)
		process.exit(1)
	}
} else {
	const prompt = createInterface({
		input: process.stdin,
		output: process.stdout,
		completer: (line) => [commands.filter((c) => c.startsWith(line)), line],
	})
	console.log(commands.join(' | '))
	prompt.setPrompt('chat> ')
	prompt.prompt()
	for await (const line of prompt) {
		const [command, rest] = line.trim().split(/\s(.*)/s)
		if (command === 'exit') break
		try {
			if (command) await run(command, rest ? [rest] : [])
		} catch (error) {
			console.error(error instanceof Error ? error.message : error)
		}
		prompt.prompt()
	}
	prompt.close()
}
