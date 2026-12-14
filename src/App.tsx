// Start the live store before showing the workspace or its sign-in screen.
import './global.css'
import Workspace from './routes/Workspace'
import Auth from './routes/Auth'
import { copy } from './copy'
import { start } from './state'

const BUILD_DEV = import.meta.env.DEV

if (BUILD_DEV) {
	document.querySelector('meta[name=theme-color]')!.setAttribute('content', '#f3821d')
	document.documentElement.classList.add('dev')
	document.title = `${copy.dev} - ${document.title}`
}
navigator.serviceWorker?.register('/sw.js')
// iOS Safari applies :active press styles on touch only when the page has a touchstart listener.
document.addEventListener('touchstart', () => {}, { passive: true })
const gallery = BUILD_DEV && location.pathname === '/components' ? (await import('./routes/Components')).default : null
const mode = gallery ? null : await start()
document.getElementById('loading')?.remove()
export default function App() {
	if (gallery) return gallery()
	return (
		<>
			{matchMedia('(display-mode: standalone)').matches && <div class="status-strip" />}
			{mode === 'auth' ? <Auth /> : <Workspace />}
		</>
	)
}
