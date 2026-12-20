// Unit tests never load the checkout's secrets, use an in-memory database and keep the log off the output.
import { afterAll } from 'bun:test'

Bun.argv.push('--test-config')
const { removeTestData } = await import('./config')
afterAll(removeTestData)
const { out } = await import('./log')
out.write = () => {}
