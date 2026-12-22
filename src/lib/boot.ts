// Inline boot guard for Document.tsx plus client helpers to confirm mount and report startup errors.

export type BootGuardOptions = {
	version: string
	title: string
	text: string
	reloadLabel: string
	timeoutMs?: number
}

declare global {
	interface Window {
		__bootOk?: () => void
		__bootReport?: (kind: string, detail?: string) => void
	}
}

// Self-contained ES2020 script embedded in <head> so it runs before the main module bundle loads.
export function bootGuardScript(options: BootGuardOptions): string {
	const cfg = JSON.stringify({
		v: options.version,
		title: options.title,
		text: options.text,
		reload: options.reloadLabel,
		timeout: options.timeoutMs ?? 8000,
	}).replaceAll('</', '<\\/')
	return `(() => {
const C = ${cfg};
const RK = '__bootReload';
let booted = false, sent = 0, shown = false, timer = 0;
const trim = (s, n) => String(s || '').replace(/[\\r\\n\\t]+/g, ' ').trim().slice(0, n);
const report = (kind, detail) => {
	if (sent >= 3) return;
	sent++;
	const body = JSON.stringify({
		kind: trim(kind, 40),
		detail: trim(detail, 400),
		path: trim(location.pathname, 200),
		version: trim(C.v, 40),
		vis: document.visibilityState || '',
		online: navigator.onLine,
	});
	try {
		const blob = new Blob([body], { type: 'application/json' });
		if (navigator.sendBeacon && navigator.sendBeacon('/api/client-log', blob)) return;
	} catch {}
	try { fetch('/api/client-log', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {}); } catch {}
};
const show = (kind, detail) => {
	if (booted || shown) return;
	shown = true;
	const mount = () => {
		if (booted || document.getElementById('boot-fallback')) return;
		const el = document.createElement('div');
		el.id = 'boot-fallback';
		el.setAttribute('role', 'alert');
		el.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:max(24px,env(safe-area-inset-top)) 24px 24px;color-scheme:light dark;background:var(--bg,Canvas);color:var(--fg,CanvasText);font:16px/1.5 system-ui,-apple-system,sans-serif;';
		const card = document.createElement('div');
		card.style.cssText = 'max-width:360px;width:100%;display:grid;gap:12px;justify-items:start;';
		const h = document.createElement('h1');
		h.textContent = C.title;
		h.style.cssText = 'margin:0;font-size:20px;line-height:1.25;font-weight:600;';
		const p = document.createElement('p');
		p.textContent = C.text;
		p.style.cssText = 'margin:0;color:var(--muted,var(--fg-muted,GrayText));';
		const meta = document.createElement('p');
		meta.textContent = [kind, trim(detail, 120), C.v].filter(Boolean).join(' · ');
		meta.style.cssText = 'margin:0;font:12px/1.4 ui-monospace,SFMono-Regular,monospace;color:var(--muted,var(--fg-muted,GrayText));word-break:break-word;';
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.textContent = C.reload;
		btn.style.cssText = 'min-height:44px;padding:0 18px;border:0;border-radius:var(--radius-md,8px);background:var(--accent-bg,#0a5ec2);color:#fff;font:500 15px/1 system-ui,-apple-system,sans-serif;cursor:pointer;';
		btn.onclick = () => location.reload();
		card.append(h, p, meta, btn);
		el.append(card);
		document.body.append(el);
	};
	if (document.body) mount();
	else document.addEventListener('DOMContentLoaded', mount, { once: true });
};
const fail = (kind, detail, allowReload) => {
	report(kind, detail);
	if (booted) return;
	if (allowReload) {
		try {
			const prev = Number(sessionStorage.getItem(RK) || 0);
			if (!prev || Date.now() - prev > 15000) {
				sessionStorage.setItem(RK, String(Date.now()));
				location.reload();
				return;
			}
		} catch {}
	}
	show(kind, detail);
};
const arm = () => {
	if (booted || timer || document.visibilityState === 'hidden') return;
	timer = setTimeout(() => {
		if (!booted) fail('boot_timeout', 'ready=' + document.readyState + ' app=' + (document.querySelector('.App,.app,.Workspace') ? 1 : 0), false);
	}, C.timeout);
};
window.__bootOk = () => {
	booted = true;
	clearTimeout(timer);
	const el = document.getElementById('boot-fallback');
	if (el) el.remove();
};
window.__bootReport = report;
addEventListener('error', (e) => {
	const t = e.target;
	if (t && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) {
		const raw = t.src || t.href || '';
		let p = raw;
		try { const u = new URL(raw, location.href); if (u.origin !== location.origin) return; p = u.pathname; } catch {}
		if (t.tagName === 'SCRIPT' || p.startsWith('/assets/')) fail('asset_error', p, true);
		return;
	}
	const msg = [e.message, e.filename && (e.filename.replace(location.origin, '') + ':' + e.lineno)].filter(Boolean).join(' ');
	if (booted) report('runtime_error', msg);
	else fail('boot_error', msg, false);
}, true);
addEventListener('unhandledrejection', (e) => {
	const r = e.reason;
	const msg = r && typeof r === 'object' && 'message' in r ? r.message : String(r);
	if (booted) report('rejection', msg);
	else fail('boot_rejection', msg, false);
});
document.addEventListener('visibilitychange', arm);
arm();
})();`
}

export function markAppBooted() {
	if (typeof window !== 'undefined') window.__bootOk?.()
}

export function reportClientError(kind: string, detail = '') {
	if (typeof window === 'undefined') return
	if (window.__bootReport) {
		window.__bootReport(kind, detail)
		return
	}
	try {
		const body = JSON.stringify({
			kind: kind.slice(0, 40),
			detail: detail.slice(0, 400),
			path: location.pathname.slice(0, 200),
			vis: document.visibilityState,
			online: navigator.onLine,
		})
		if (navigator.sendBeacon?.('/api/client-log', new Blob([body], { type: 'application/json' }))) return
		void fetch('/api/client-log', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body,
			keepalive: true,
		}).catch(() => {})
	} catch {}
}
