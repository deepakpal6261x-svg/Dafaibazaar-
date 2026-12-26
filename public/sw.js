const CACHE_NAME = 'dafaibazaar-v4';
const APP_SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/pwa-192x192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept large binary downloads (.apk / .aab) — let the browser download manager handle them directly
  if (
    url.pathname.startsWith('/downloads/') ||
    url.pathname.endsWith('.apk') ||
    url.pathname.endsWith('.aab')
  ) {
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(() => caches.match(request))
    );
    return;
  }

  // Network-first for HTML navigations so Android APK / browsers always get the latest deployed UI
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

const RECENT_PUSH_TAGS = new Map();
const PUSH_DEDUP_WINDOW_MS = 60 * 1000;

function shouldSuppressDuplicatePush(tag, eventType) {
  const normalizedEvent = String(eventType || '').toLowerCase();
  if (
    normalizedEvent === 'promotional' ||
    normalizedEvent === 'promo' ||
    normalizedEvent === 'marketing'
  ) {
    return true;
  }
  const now = Date.now();
  if (RECENT_PUSH_TAGS.size > 100) {
    for (const [k, expiresAt] of RECENT_PUSH_TAGS.entries()) {
      if (expiresAt <= now) RECENT_PUSH_TAGS.delete(k);
    }
  }
  const key = String(tag || 'dafaibazaar-order');
  const prevExpires = RECENT_PUSH_TAGS.get(key);
  if (prevExpires && prevExpires > now) {
    return true;
  }
  RECENT_PUSH_TAGS.set(key, now + PUSH_DEDUP_WINDOW_MS);
  return false;
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'दफ़ाई बाज़ार · ऑर्डर अपडेट',
    body: 'आपके ऑर्डर या बुकिंग का नया अपडेट आया है।',
    url: '/',
    tag: 'dafaibazaar-order',
    orderId: '',
    bookingId: '',
    eventType: '',
    receiptNo: '',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      const notifBlock = parsed && typeof parsed.notification === 'object' ? parsed.notification : {};
      const dataBlock = parsed && typeof parsed.data === 'object' ? parsed.data : {};
      const fcmLink = parsed?.fcmOptions?.link || parsed?.fcm_options?.link || '';
      const resolvedUrl = dataBlock.url || fcmLink || parsed.url || '/';
      const orderId = dataBlock.orderId || parsed.orderId || '';
      const bookingId = dataBlock.bookingId || parsed.bookingId || '';
      const eventType = dataBlock.eventType || parsed.eventType || '';
      const receiptNo = dataBlock.receiptNo || parsed.receiptNo || '';
      const defaultTag = orderId
        ? `${eventType || 'order'}-${orderId}`
        : bookingId
        ? `${eventType || 'booking'}-${bookingId}`
        : payload.tag;
      payload = {
        title: notifBlock.title || dataBlock.title || parsed.title || payload.title,
        body: notifBlock.body || dataBlock.body || parsed.body || payload.body,
        url: resolvedUrl,
        tag: dataBlock.tag || notifBlock.tag || parsed.tag || defaultTag,
        orderId,
        bookingId,
        eventType,
        receiptNo,
      };
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text() || payload.body;
    }
  }

  if (shouldSuppressDuplicatePush(payload.tag, payload.eventType)) {
    return;
  }

  const pushMessage = {
    type: 'FCM_PUSH_RECEIVED',
    payload: {
      title: payload.title,
      body: payload.body,
      url: payload.url,
      tag: payload.tag,
      orderId: payload.orderId,
      bookingId: payload.bookingId,
      eventType: payload.eventType,
      receiptNo: payload.receiptNo,
      createdAt: new Date().toISOString(),
    },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: payload.tag,
        renotify: false,
        requireInteraction: false,
        data: {
          url: payload.url,
          orderId: payload.orderId,
          bookingId: payload.bookingId,
          eventType: payload.eventType,
          receiptNo: payload.receiptNo,
        },
      }).catch(() => undefined),
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clientList) => {
          for (const client of clientList) {
            if (typeof client.postMessage === 'function') {
              client.postMessage(pushMessage);
            }
          }
        })
        .catch(() => undefined),
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = event.notification?.data || {};
  const targetUrl = typeof notifData.url === 'string' && notifData.url.startsWith('/') ? notifData.url : '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if (typeof client.postMessage === 'function') {
            client.postMessage({
              type: 'FCM_NOTIFICATION_CLICK',
              url: targetUrl,
              title: event.notification?.title || '',
              body: event.notification?.body || '',
              orderId: notifData.orderId || '',
              bookingId: notifData.bookingId || '',
              eventType: notifData.eventType || '',
              receiptNo: notifData.receiptNo || '',
            });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});


