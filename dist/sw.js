// The Pages build embeds a release ID and the exact hashes of the offline files.
const release = /*__POCKET_OFFLINE_RELEASE__*/null;
const scope = self.registration.scope;
const prefix = 'englex-pocket:' + scope + ':shell:';
const snapshot = prefix + (release?.id || 'unbuilt');
const recordings = 'englex-pocket:' + scope + ':ryan';
const assets = new Set((release?.assets || []).map(([path]) => new URL(path, scope).href));
const retiredWordIds = new Set(release?.retiredWordIds || []);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    if (!release) throw new Error('Build the offline worker before installation.');
    const existed = await caches.has(snapshot);
    const cache = await caches.open(snapshot);
    try {
      const requests = release.assets.map(([path, integrity]) => new Request(new URL(path, scope), {
        integrity, cache: 'reload', credentials: 'omit', mode: 'same-origin', redirect: 'error'
      }));
      // addAll is atomic, including when the connection drops halfway through installation.
      await cache.addAll(requests);
    } catch (error) {
      if (!existed) await caches.delete(snapshot);
      throw error;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const older = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== snapshot);
    // Keep one previous complete snapshot. The audio cache is shared across upgrades.
    await Promise.all(older.slice(0, -1).map(key => caches.delete(key)));
  })());
});

const inFlight = new Map();
async function completeRecording(url) {
  if (assets.has(url)) {
    const installed = await caches.match(url,{cacheName:snapshot}).catch(() => null);
    if (installed) return installed;
  }
  const cache = await caches.open(recordings).catch(() => null);
  const stored = await cache?.match(url);
  if (stored) return stored;
  let pending = inFlight.get(url);
  if (!pending) {
    pending = (async () => {
      // Safari may begin with bytes=0-1. Store the complete short MP3 once.
      const response = await fetch(new Request(url, {credentials:'omit', mode:'same-origin', redirect:'error'}));
      if (cache && response.status === 200 && /^(?:audio\/|application\/octet-stream)/i.test(response.headers.get('Content-Type') || '')) {
        await cache.put(url, response.clone()).catch(() => {});
      }
      return response;
    })().finally(() => inFlight.delete(url));
    inFlight.set(url, pending);
  }
  return (await pending).clone();
}

async function audioResponse(url, range) {
  const full = await completeRecording(url);
  const parts = /^bytes=(\d*)-(\d*)$/i.exec(range || '');
  if (full.status !== 200 || !parts || (!parts[1] && !parts[2])) return full;
  const blob = await full.blob();
  const size = blob.size;
  const start = parts[1] ? Number(parts[1]) : Math.max(0, size - Number(parts[2]));
  const end = parts[1] && parts[2] ? Math.min(size - 1, Number(parts[2])) : size - 1;
  if (start >= size || end < start) return new Response(null, {
    status:416, headers:{'Content-Range':'bytes */' + size, 'Accept-Ranges':'bytes'}
  });
  return new Response(blob.slice(start, end + 1), {status:206, headers:{
    'Content-Type':full.headers.get('Content-Type') || 'audio/mpeg',
    'Content-Range':'bytes ' + start + '-' + end + '/' + size,
    'Content-Length':String(end - start + 1), 'Accept-Ranges':'bytes'
  }});
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !release) return;
  const url = new URL(request.url);
  url.search = ''; url.hash = '';
  if (!url.href.startsWith(scope)) return;
  const path = url.href.slice(scope.length);
  if (/^audio\/(?:englex-(?:ai|ryan)\/[0-9a-f]{20}|englex-(?:examples|corrections)-ryan\/[0-9a-f]{20}-[0-9a-f]{20}-ryan-v1)\.mp3$/.test(path)) {
    // A still-open older page may show either wording for the same stable card ID.
    const legacyId = /^audio\/englex-(?:ai|ryan)\/([0-9a-f]{20})\.mp3$/.exec(path)?.[1];
    if (retiredWordIds.has(legacyId)) {
      event.respondWith(new Response(null,{status:410,headers:{'Cache-Control':'no-store'}}));
      return;
    }
    event.respondWith(audioResponse(url.href, request.headers.get('Range')).catch(() => fetch(request)));
    return;
  }
  const key = !path && request.mode === 'navigate' ? new URL('index.html', scope).href : url.href;
  if (assets.has(key)) event.respondWith((async () =>
    (await caches.match(key, {cacheName:snapshot})) || fetch(request))());
});
