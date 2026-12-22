// Let a builder seed and inspect the same database the app opens.
import { createInterface } from 'node:readline/promises'
import { config } from './config'

const commands = ['seed', 'import', 'password', 'channel', 'sqlite', 'logs', 'help', 'exit']
const args = Bun.argv
	.slice(2)
	.filter((arg, i, all) => !['--prod', '--test-config', '--data'].includes(arg) && all[i - 1] !== '--data')

async function readSecret(label: string): Promise<string | null> {
	if (!process.stdin.isTTY) {
		const rl = createInterface({ input: process.stdin })
		try {
			return await rl.question('')
		} catch {
			return null
		} finally {
			rl.close()
		}
	}
	process.stdout.write(`${label} `)
	const stdin = process.stdin
	const wasRaw = stdin.isRaw
	stdin.setRawMode(true)
	stdin.resume()
	return await new Promise<string | null>((resolve) => {
		let value = ''
		const finish = (result: string | null) => {
			stdin.off('data', onData)
			stdin.setRawMode(wasRaw)
			stdin.pause()
			process.stdout.write('\n')
			resolve(result)
		}
		const onData = (chunk: Buffer | string) => {
			const str = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
			for (let i = 0; i < str.length; i++) {
				const ch = str[i]!
				if (ch === '\r' || ch === '\n') return finish(value)
				if (ch === '\x03') return finish(null)
				if (ch === '\x04') {
					if (!value) return finish(null)
					continue
				}
				if (ch === '\x15') {
					value = ''
					continue
				}
				if (ch === '\x7f' || ch === '\x08') {
					value = [...value].slice(0, -1).join('')
					continue
				}
				if (ch === '\x1b') {
					if (str[i + 1] === '[' || str[i + 1] === 'O') {
						i += 2
						while (i < str.length && str.charCodeAt(i) >= 0x20 && str.charCodeAt(i) < 0x40) i++
					}
					continue
				}
				if (ch < ' ') continue
				value += ch
			}
		}
		stdin.on('data', onData)
	})
}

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
		return console.log(await importHistory(args[0]))
	}
	if (command === 'password') {
		if (!args[0]) throw new Error('Usage: password <username>')
		const { userByName, setPassword } = await import('./auth')
		const user = userByName(args[0])
		if (!user) throw new Error(`No user ${args[0]}`)
		const password = await readSecret('New password:')
		if (password === null) throw new Error('Cancelled.')
		if (!password) throw new Error('No password given.')
		await setPassword(user.id, password)
		return console.log(`Set the password for ${user.username}.`)
	}
	if (command === 'channel') {
		const name = args[0]
		if (!name) throw new Error('Usage: channel <name> [--owner <username>] [--replies-only|--open]')
		const { db } = await import('./db')
		const { userByName } = await import('./auth')
		const { configureChannel } = await import('./chat')
		const ch = db
			.query<{ id: string; name: string }, [string]>('SELECT id, name FROM channels WHERE name = ?')
			.get(name)
		if (!ch) throw new Error(`No channel #${name}`)
		const patch: { ownerId?: string | null; repliesOnly?: boolean } = {}
		for (let i = 1; i < args.length; i++) {
			if (args[i] === '--owner') {
				const username = args[++i]
				if (!username) throw new Error('Pass a username after --owner.')
				const user = userByName(username)
				if (!user) throw new Error(`No user ${username}`)
				patch.ownerId = user.id
			} else if (args[i] === '--replies-only') patch.repliesOnly = true
			else if (args[i] === '--open') patch.repliesOnly = false
			else throw new Error(`Unknown option: ${args[i]}`)
		}
		if (patch.ownerId === undefined && patch.repliesOnly === undefined)
			throw new Error('Pass --owner <username>, --replies-only, or --open.')
		configureChannel(ch.id, patch)
		return console.log(`Updated #${ch.name}.`)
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
		await post(channel.id, alice.id, fixture.history.messages[0].text, [], null, tid('n', 4))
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
	let history: string[] = []
	console.log(commands.join(' | '))
	while (true) {
		const rl = createInterface({
			input: process.stdin,
			output: process.stdout,
			history,
			completer: (line) => [commands.filter((c) => c.startsWith(line)), line],
		})
		let line: string
		try {
			line = await rl.question('chat> ')
		} catch {
			break
		} finally {
			history = (rl as unknown as { history: string[] }).history
			rl.close()
		}
		const [command, rest] = line.trim().split(/\s(.*)/s)
		if (command === 'exit') break
		try {
			if (command) await run(command, rest ? [rest] : [])
		} catch (error) {
			console.error(error instanceof Error ? error.message : error)
		}
	}
}
