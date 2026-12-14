// Builds and serves the web client: Solid's Vite plugin in client start mode, as in Ghost.
import { defineConfig } from 'vite'
import solid from '@solidjs/vite-plugin'

// The commit a build comes from; scripts/build.ts writes the same value to version.txt.
const version = Bun.spawnSync(['git', 'rev-parse', '--short', 'HEAD']).stdout.toString().trim() || 'unknown'

export default defineConfig({
	plugins: [solid({ start: true })],
	define: { BUILD_VERSION: JSON.stringify(version) },
})
