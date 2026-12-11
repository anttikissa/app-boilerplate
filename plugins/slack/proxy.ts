// Local relay that adds the upstream proxy login, because Chromium cannot take proxy credentials on its command line.
import { createConnection, createServer, type Server } from 'node:net'

// Listens on 127.0.0.1 and forwards each connection to the upstream proxy, adding Proxy-Authorization to its first request.
export async function startProxyRelay(
	upstream: string,
	user: string,
	password: string,
): Promise<{ url: string; stop: () => void }> {
	const [host, port] = [
		upstream.slice(0, upstream.lastIndexOf(':')),
		Number(upstream.slice(upstream.lastIndexOf(':') + 1)),
	]
	const auth = `Proxy-Authorization: Basic ${Buffer.from(`${user}:${password}`).toString('base64')}\r\n`
	const server: Server = createServer((client) => {
		let head = Buffer.alloc(0)
		const onData = (chunk: Buffer) => {
			head = Buffer.concat([head, chunk])
			const lineEnd = head.indexOf('\r\n')
			if (lineEnd < 0) return
			client.off('data', onData)
			client.pause()
			const out = createConnection({ host, port }, () => {
				out.write(Buffer.concat([head.subarray(0, lineEnd + 2), Buffer.from(auth), head.subarray(lineEnd + 2)]))
				client.pipe(out)
				out.pipe(client)
				client.resume()
			})
			out.on('error', () => client.destroy())
			client.on('error', () => out.destroy())
		}
		client.on('data', onData)
	})
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
	const address = server.address()
	if (!address || typeof address === 'string') throw new Error('Proxy relay did not get a port.')
	return { url: `http://127.0.0.1:${address.port}`, stop: () => server.close() }
}
