// The full profile of one user: a right-hand panel on desktop and a full screen on phones.
import { For, onSettled, Show } from 'solid-js'
import { nameOf } from '../../shared/chat'
import Avatar from '../components/Avatar'
import ProfileMeta from '../components/ProfileMeta'
import { copy } from '../copy'
import { onHeaderTopTap, topJump } from '../lib/dom'
import { openEditProfile } from '../components/EditProfile'
import { isFullProfile, isOwn, knownUser, quickCardOpen } from '../lib/profile'
import { closeProfile, state } from '../state'
import BackIcon from '../components/BackIcon'
import { openViewer } from '../components/Viewer'
import './Profile.css'

export default function Profile(props: { onSetStatus: () => void }) {
	let head!: HTMLElement
	let body!: HTMLDivElement
	let photo!: HTMLButtonElement
	const user = () => (state.profile ? knownUser(state.profile) : null)
	const full = () => {
		const u = user()
		return isFullProfile(u) ? u : null
	}

	// A tap on the photo opens it full screen, where it zooms.
	function zoom() {
		const u = user()
		const file = u && (full()?.photoLarge ?? u.photo)
		if (!file) return
		const px = photo.querySelector('img')
		openViewer(
			[
				{
					src: `/files/${file}`,
					w: px?.naturalWidth || 1024,
					h: px?.naturalHeight || 1024,
					alt: copy.profilePhoto,
					title: nameOf(u),
					subtitle: '',
				},
			],
			0,
			copy,
		)
	}

	onSettled(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || !state.profile) return
			if (quickCardOpen() || document.querySelector('dialog[open]') || state.editing) return
			if ((document.activeElement as HTMLElement | null)?.closest('.composer, textarea, input')) return
			closeProfile()
		}
		document.addEventListener('keydown', onKey)
		return () => document.removeEventListener('keydown', onKey)
	})

	const view = (
		<aside class="Profile" aria-label={copy.profile} hidden={!state.profile}>
			<header ref={head}>
				<button type="button" class="back quiet" aria-label={copy.back} onClick={closeProfile}>
					<BackIcon />
				</button>
				<h2>{copy.profile}</h2>
				<button type="button" class="quiet close" aria-label={copy.close} title={copy.close} onClick={closeProfile}>
					×
				</button>
			</header>
			<div class="body" ref={body}>
				<Show
					when={user()}
					fallback={
						<p class="empty">
							{state.profile && state.profileErrors[state.profile] ? copy.profileNotFound : copy.loadingProfile}
						</p>
					}
				>
					{(u) => (
						<div class="content">
							<div class="hero">
								<button
									ref={photo}
									type="button"
									class="avatar-button"
									aria-label={copy.profilePhoto}
									disabled={!u().photo}
									onClick={zoom}
								>
									<Avatar user={u()} large />
								</button>
								<h3>{nameOf(u())}</h3>
								{nameOf(u()) !== u().username && <p class="handle">@{u().username}</p>}
								{full()?.title && <p class="title">{full()!.title}</p>}
							</div>
							<ProfileMeta user={u()} expiry />
							{isOwn(u().username) && (
								<div class="actions">
									<button type="button" onClick={openEditProfile}>
										{copy.editProfile}
									</button>
									<button type="button" onClick={props.onSetStatus}>
										{copy.setStatus}
									</button>
								</div>
							)}
							{!!full()?.fields.length && (
								<section class="about">
									<h4>{copy.aboutSection}</h4>
									<dl>
										<For each={full()!.fields}>
											{(f) => (
												<>
													<dt>{f.label}</dt>
													<dd>{f.value}</dd>
												</>
											)}
										</For>
									</dl>
								</section>
							)}
						</div>
					)}
				</Show>
			</div>
		</aside>
	)
	onHeaderTopTap(head, topJump(body))
	return view
}
