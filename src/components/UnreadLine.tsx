// The unread line and its pill, shared by channel and thread timelines. The pill lives in a zero-height sticky
// dock right after the line, so the browser moves it with no script.
import './UnreadLine.css'
import { copy } from '../copy'
export default function UnreadLine(props: { onGo: () => void; onRead: () => void }) {
	const line = (<div class="unread-line" role="separator" />) as HTMLDivElement
	const dock = (
		<div class="unread-dock">
			<span class="unread-pill">
				<button type="button" class="unread-go" onClick={props.onGo}>
					{copy.newMessages}
				</button>
				<button type="button" class="unread-read" onClick={props.onRead}>
					{copy.markRead}
				</button>
			</span>
		</div>
	) as HTMLDivElement
	return { line, dock }
}
