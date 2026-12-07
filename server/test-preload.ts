// Unit tests never load the checkout's secrets and use an in-memory database.
Bun.argv.push('--test-config')
