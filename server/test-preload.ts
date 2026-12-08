// Unit tests never load the checkout's secrets, use an in-memory database and keep the log off the output.
Bun.argv.push('--test-config')
const { out } = await import('./log')
out.write = () => {}
export {}
