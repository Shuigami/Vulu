/// <reference lib="webworker" />
// App shell only: built code and static files are cached, pages and data never are (they are
// personal). A page that cannot load offline gets static/offline.html.
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';

const CACHE = `vulu-${version}`;
const OFFLINE = 'offline.html';
// Manifest paths are relative to the base path, which is the worker's scope
const url = (path: string) => new URL(path, self.registration.scope).href;
const shell = new Set([...immutable, ...assets].map(({ path }) => url(path)));

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll([...shell]))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const href = request.url.split('#')[0];
	if (shell.has(href)) {
		event.respondWith(caches.match(href).then((hit) => hit ?? fetch(request)));
	} else if (request.mode === 'navigate') {
		event.respondWith(
			fetch(request).catch(async () => (await caches.match(url(OFFLINE))) ?? Response.error())
		);
	}
});

// Release notifications (src/lib/server/notifications.ts, PushMessage): `url` is relative to the app
self.addEventListener('push', (event) => {
	const message = (event.data?.json() ?? {}) as {
		title?: string;
		body?: string;
		url?: string;
		tag?: string;
		seen?: { label: string; entryId: number; to: number | null; count: number };
	};
	// `actions` is missing from TypeScript's NotificationOptions
	const actions = message.seen ? [{ action: 'seen', title: message.seen.label }] : [];
	const options: NotificationOptions & { actions: typeof actions } = {
		body: message.body,
		tag: message.tag,
		icon: url('icons/icon-192.png'),
		data: { url: url(message.url ?? ''), seen: message.seen },
		actions
	};
	event.waitUntil(self.registration.showNotification(message.title ?? 'Vulu', options));
});

// "Seen" marks it without opening anything; when it cannot (signed out, behind), the page opens
async function markSeen(seen: object) {
	const res = await fetch(url('entry/seen'), {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(seen)
	}).catch(() => null);
	return !!res?.ok;
}

// Opens the page in an open Vulu window if there is one, otherwise in a new one
self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const target: string = event.notification.data?.url ?? url('');
	event.waitUntil(
		(async () => {
			const seen = event.notification.data?.seen;
			if (event.action === 'seen' && seen && (await markSeen(seen))) return;
			const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
			const open = windows.find((w) => w.url.startsWith(self.registration.scope));
			if (open) {
				await open.focus();
				await open.navigate(target);
			} else await self.clients.openWindow(target);
		})()
	);
});
