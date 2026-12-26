import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

// Self-contained Vercel Node ESM serverless function (no relative ../../server/fcmServer import)
// to prevent ERR_MODULE_NOT_FOUND under package.json "type": "module".

export type PushNotificationEventType =
  | 'new_order'
  | 'order_completed'
  | 'new_booking'
  | 'booking_completed';

export interface PushNotifyRequestBody {
  event?: PushNotificationEventType;
  orderId?: string;
  bookingId?: string;
  actorId?: string;
}

export interface PushNotifyResult {
  status: number;
  body: {
    ok: boolean;
    configured: boolean;
    event?: PushNotificationEventType;
    recipientId?: string;
    recipients?: string[];
    sentCount?: number;
    failedCount?: number;
    removedStaleCount?: number;
    platforms?: {
      android: number;
      web: number;
    };
    reason?: string;
    message?: string;
  };
}

interface ServiceAccountCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

interface CachedAccessToken {
  token: string;
  expiresAtMs: number;
  cacheKey: string;
}

let cachedAccessToken: CachedAccessToken | null = null;

const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/firebase.messaging',
  'https://www.googleapis.com/auth/datastore',
].join(' ');

const RECENT_EVENT_CACHE = new Map<string, number>();
const DEDUP_WINDOW_MS = 60_000;

function cleanupDedupCache(now: number) {
  if (RECENT_EVENT_CACHE.size < 200) return;
  for (const [key, expiresAt] of RECENT_EVENT_CACHE.entries()) {
    if (expiresAt <= now) RECENT_EVENT_CACHE.delete(key);
  }
}

function normalizePrivateKey(raw: string): string {
  let key = raw.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1).trim();
  }
  return key.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();
}

function getServiceAccountCredentials(): ServiceAccountCredentials | null {
  const defaultProjectId = (process.env.FIREBASE_PROJECT_ID || 'dafaibazaar').trim() || 'dafaibazaar';

  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      let decoded = rawJson;
      if (!decoded.startsWith('{')) {
        decoded = Buffer.from(rawJson, 'base64').toString('utf-8').trim();
      }
      const parsed = JSON.parse(decoded) as Record<string, unknown>;
      const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
      const privateKey =
        typeof parsed.private_key === 'string' ? normalizePrivateKey(parsed.private_key) : '';
      const projectId =
        typeof parsed.project_id === 'string' && parsed.project_id.trim()
          ? parsed.project_id.trim()
          : defaultProjectId;
      if (clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
    } catch {
      // Fall through to individual env vars
    }
  }

  const clientEmail = (process.env.FCM_CLIENT_EMAIL || process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const rawPrivateKey = process.env.FCM_PRIVATE_KEY || process.env.FIREBASE_PRIVATE_KEY || '';
  const privateKey = normalizePrivateKey(rawPrivateKey);
  if (clientEmail && privateKey) {
    return {
      projectId: defaultProjectId,
      clientEmail,
      privateKey,
    };
  }

  return null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getGoogleAccessToken(creds: ServiceAccountCredentials): Promise<string> {
  const now = Date.now();
  const cacheKey = `${creds.projectId}:${creds.clientEmail}`;
  if (
    cachedAccessToken &&
    cachedAccessToken.cacheKey === cacheKey &&
    cachedAccessToken.expiresAtMs - 60_000 > now
  ) {
    return cachedAccessToken.token;
  }

  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: OAUTH_SCOPES,
      aud: GOOGLE_OAUTH_TOKEN_URL,
      iat,
      exp,
    })
  );
  const signingInput = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.privateKey));
  const assertion = `${signingInput}.${signature}`;

  const res = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OAuth token exchange failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('OAuth token response missing access_token');
  }

  cachedAccessToken = {
    token: data.access_token,
    expiresAtMs: now + Math.max(300, Number(data.expires_in) || 3500) * 1000,
    cacheKey,
  };
  return data.access_token;
}

type FirestoreValue = Record<string, any>;

function fromFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map((item: FirestoreValue) => fromFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v as FirestoreValue);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDocument(doc: {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}): Record<string, any> | null {
  if (!doc || !doc.fields) return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = fromFirestoreValue(v);
  }
  if (!out.id && typeof doc.name === 'string') {
    const parts = doc.name.split('/');
    out.id = parts[parts.length - 1];
  }
  return out;
}

async function fetchFirestoreDocument(
  projectId: string,
  accessToken: string,
  collectionName: string,
  docId: string
): Promise<Record<string, any> | null> {
  const safeCollection = encodeURIComponent(collectionName);
  const safeId = encodeURIComponent(docId);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/${safeCollection}/${safeId}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore read failed (${res.status}): ${errText.slice(0, 180)}`);
  }
  const data = (await res.json()) as { name?: string; fields?: Record<string, FirestoreValue> };
  return decodeFirestoreDocument(data);
}

interface StoredTokenRecord {
  docName: string;
  token: string;
  platform: string;
}

async function fetchUserFcmTokens(
  projectId: string,
  accessToken: string,
  userId: string
): Promise<StoredTokenRecord[]> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents:runQuery`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'fcmTokens' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'userId' },
            op: 'EQUAL',
            value: { stringValue: userId },
          },
        },
        limit: 25,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore query fcmTokens failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreValue> };
  }>;

  const uniqueByToken = new Map<string, StoredTokenRecord>();
  for (const row of rows) {
    if (!row.document?.name) continue;
    const decoded = decodeFirestoreDocument(row.document);
    if (!decoded) continue;
    const token = typeof decoded.token === 'string' ? decoded.token.trim() : '';
    if (!token || token.length < 20) continue;
    if (decoded.enabled === false) continue;
    uniqueByToken.set(token, {
      docName: row.document.name,
      token,
      platform: typeof decoded.platform === 'string' ? decoded.platform : 'web',
    });
  }

  return Array.from(uniqueByToken.values());
}

async function deleteFirestoreDocumentByName(accessToken: string, docName: string): Promise<void> {
  if (!docName.startsWith('projects/')) return;
  await fetch(`https://firestore.googleapis.com/v1/${docName}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => undefined);
}

interface FcmSendResponse {
  ok: boolean;
  unregistered: boolean;
  errorCode?: string;
}

async function sendFcmV1Message(
  projectId: string,
  accessToken: string,
  targetToken: string,
  platform: string,
  payload: {
    title: string;
    body: string;
    url: string;
    tag: string;
    eventType: PushNotificationEventType;
    orderId?: string;
    bookingId?: string;
    receiptNo?: string;
  }
): Promise<FcmSendResponse> {
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/messages:send`;

  const isUrgent = payload.eventType === 'new_order' || payload.eventType === 'new_booking';
  const channelId = isUrgent ? 'dafaibazaar_orders' : 'dafaibazaar_updates';
  const isNativeAndroid = String(platform || '').toLowerCase() === 'android';

  const message: Record<string, unknown> = {
    token: targetToken,
    notification: {
      title: payload.title,
      body: payload.body,
    },
    data: {
      title: payload.title,
      body: payload.body,
      url: payload.url,
      tag: payload.tag,
      eventType: payload.eventType,
      channelId,
      orderId: payload.orderId || '',
      bookingId: payload.bookingId || '',
      receiptNo: payload.receiptNo || '',
    },
    android: {
      priority: isUrgent ? 'HIGH' : 'NORMAL',
      ttl: '86400s',
      notification: {
        channel_id: channelId,
        title: payload.title,
        body: payload.body,
        icon: 'ic_notification_icon',
        color: '#047857',
        sound: 'default',
        default_sound: true,
        default_vibrate_timings: isUrgent,
        visibility: 'PUBLIC',
        tag: payload.tag,
        notification_priority: isUrgent ? 'PRIORITY_HIGH' : 'PRIORITY_DEFAULT',
        click_action: 'OPEN_ORDER_NOTIFICATION',
      },
    },
  };

  if (!isNativeAndroid) {
    message.webpush = {
      headers: {
        Urgency: isUrgent ? 'normal' : 'low',
      },
      notification: {
        title: payload.title,
        body: payload.body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: payload.tag,
        renotify: false,
        requireInteraction: false,
      },
      fcm_options: {
        link: payload.url,
      },
    };
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message }),
  });

  if (res.ok) {
    return { ok: true, unregistered: false };
  }

  const errBody = await res.json().catch(() => ({} as Record<string, any>));
  const fcmErrorCode = String(
    errBody?.error?.details?.[0]?.errorCode ||
      errBody?.error?.status ||
      errBody?.error?.message ||
      ''
  );
  console.warn('[DafaiBazaar FCM] Send failed:', {
    platform: isNativeAndroid ? 'android' : platform || 'web',
    status: res.status,
    eventType: payload.eventType,
    channelId,
    bookingId: payload.bookingId || '',
    orderId: payload.orderId || '',
    errorCode: fcmErrorCode.slice(0, 120),
  });
  const unregistered =
    fcmErrorCode.includes('UNREGISTERED') ||
    fcmErrorCode.includes('INVALID_ARGUMENT') ||
    fcmErrorCode.includes('NOT_FOUND') ||
    res.status === 404;

  return { ok: false, unregistered, errorCode: fcmErrorCode.slice(0, 120) };
}

async function handlePushNotifyRequest(rawBody: PushNotifyRequestBody): Promise<PushNotifyResult> {
  const event = rawBody?.event;
  const orderId = typeof rawBody?.orderId === 'string' ? rawBody.orderId.trim() : '';
  const bookingId = typeof rawBody?.bookingId === 'string' ? rawBody.bookingId.trim() : '';

  if (
    event !== 'new_order' &&
    event !== 'order_completed' &&
    event !== 'new_booking' &&
    event !== 'booking_completed'
  ) {
    return {
      status: 400,
      body: { ok: false, configured: true, reason: 'invalid_event', message: 'Invalid notification event type.' },
    };
  }

  if ((event === 'new_order' || event === 'order_completed') && !orderId) {
    return {
      status: 400,
      body: { ok: false, configured: true, reason: 'missing_order_id', message: 'orderId is required.' },
    };
  }

  if ((event === 'new_booking' || event === 'booking_completed') && !bookingId) {
    return {
      status: 400,
      body: { ok: false, configured: true, reason: 'missing_booking_id', message: 'bookingId is required.' },
    };
  }

  const creds = getServiceAccountCredentials();
  if (!creds) {
    console.warn('[DafaiBazaar FCM] Missing Firebase service account env vars for event:', event);
    return {
      status: 200,
      body: {
        ok: false,
        configured: false,
        event,
        reason: 'missing_fcm_service_account',
        message: 'FCM server credentials are not configured in server environment variables.',
      },
    };
  }

  const now = Date.now();
  cleanupDedupCache(now);
  const dedupKey = `${event}:${orderId || bookingId}`;
  const prevSentAt = RECENT_EVENT_CACHE.get(dedupKey);
  if (prevSentAt && prevSentAt > now) {
    return {
      status: 200,
      body: {
        ok: true,
        configured: true,
        event,
        sentCount: 0,
        reason: 'deduplicated_recent_event',
      },
    };
  }
  RECENT_EVENT_CACHE.set(dedupKey, now + DEDUP_WINDOW_MS);

  try {
    const accessToken = await getGoogleAccessToken(creds);
    const deliveries: Array<{
      recipientId: string;
      title: string;
      body: string;
      targetUrl: string;
      tag: string;
    }> = [];
    let receiptNo = '';

    if (event === 'new_order' || event === 'order_completed') {
      const order = await fetchFirestoreDocument(creds.projectId, accessToken, 'orders', orderId);
      if (!order) {
        return {
          status: 404,
          body: { ok: false, configured: true, event, reason: 'order_not_found' },
        };
      }
      receiptNo = String(order.receiptNo || orderId);
      const shopName = String(order.shopName || 'दफ़ाई बाज़ार दुकान');
      const customerName = String(order.customerName || 'ग्राहक');
      const totalAmount = Number(order.totalAmount || 0);
      const items = Array.isArray(order.items) ? order.items : [];
      const itemCount = items.reduce((sum, item: any) => sum + (Number(item?.qty) || 1), 0) || 1;

      if (event === 'new_order') {
        const shopkeeperId = String(order.shopkeeperId || '').trim();
        if (shopkeeperId) {
          deliveries.push({
            recipientId: shopkeeperId,
            title: `नया ऑर्डर प्राप्त · ${receiptNo}`,
            body: `${shopName} पर ${customerName} का नया ऑर्डर (${itemCount} आइटम · ₹${totalAmount})`,
            targetUrl: '/?tab=dashboard',
            tag: `new-order-${orderId}`,
          });
        }

        const deliveryMethod = String(order.deliveryMethod || '').trim();
        const deliveryPartnerId = String(order.deliveryPartnerId || '').trim();
        if (
          deliveryMethod === 'delivery_partner' &&
          deliveryPartnerId &&
          deliveryPartnerId !== shopkeeperId
        ) {
          deliveries.push({
            recipientId: deliveryPartnerId,
            title: `नई डिलीवरी · ${receiptNo}`,
            body: `${shopName} से ${customerName} के लिए ₹${totalAmount} का ऑर्डर डिलीवर करना है।`,
            targetUrl: '/?tab=dashboard',
            tag: `new-delivery-${orderId}`,
          });
        }
      } else {
        if (order.status !== 'delivered') {
          return {
            status: 200,
            body: {
              ok: false,
              configured: true,
              event,
              reason: 'order_not_completed_yet',
            },
          };
        }
        const customerId = String(order.customerId || '').trim();
        if (customerId) {
          deliveries.push({
            recipientId: customerId,
            title: `ऑर्डर पूरा हो गया · ${receiptNo}`,
            body: `${shopName} से आपका ₹${totalAmount} का ऑर्डर डिलीवर/पूरा हो गया है।`,
            targetUrl: '/?tab=orders',
            tag: `completed-order-${orderId}`,
          });
        }
      }
    } else {
      const booking = await fetchFirestoreDocument(creds.projectId, accessToken, 'bookings', bookingId);
      if (!booking) {
        console.warn('[DafaiBazaar FCM] Booking document not found:', bookingId);
        return {
          status: 404,
          body: { ok: false, configured: true, event, reason: 'booking_not_found' },
        };
      }
      receiptNo = String(booking.bookingNo || bookingId);
      const customerId = String(booking.customerId || '').trim();
      const providerId = String(booking.providerId || '').trim();
      const customerName = String(booking.customerName || 'ग्राहक');
      const providerName = String(booking.providerName || booking.shopName || 'सेवा प्रदाता');
      const summary = String(booking.serviceSummary || 'सेवा बुकिंग');
      const quotedFee = Number(booking.quotedFee || 0);

      if (event === 'new_booking') {
        if (providerId) {
          deliveries.push({
            recipientId: providerId,
            title: `नई बुकिंग प्राप्त · ${receiptNo}`,
            body: `${customerName} ने "${summary}" बुक किया है${quotedFee > 0 ? ` (₹${quotedFee})` : ''}।`,
            targetUrl: '/?tab=dashboard',
            tag: `new-booking-${bookingId}`,
          });
        }
      } else {
        if (booking.status !== 'completed') {
          return {
            status: 200,
            body: {
              ok: false,
              configured: true,
              event,
              reason: 'booking_not_completed_yet',
            },
          };
        }
        const seenRecipients = new Set<string>();
        if (customerId) {
          seenRecipients.add(customerId);
          deliveries.push({
            recipientId: customerId,
            title: `बुकिंग पूरी हो गई · ${receiptNo}`,
            body: `${providerName} की "${summary}" सेवा बुकिंग पूरी हो गई है।`,
            targetUrl: '/?tab=orders',
            tag: `completed-booking-${bookingId}`,
          });
        }
        if (providerId && !seenRecipients.has(providerId)) {
          seenRecipients.add(providerId);
          deliveries.push({
            recipientId: providerId,
            title: `बुकिंग पूरी हो गई · ${receiptNo}`,
            body: `${customerName} की "${summary}" सेवा बुकिंग पूरी हो गई है।`,
            targetUrl: '/?tab=dashboard',
            tag: `completed-booking-${bookingId}`,
          });
        }
      }
    }

    if (deliveries.length === 0) {
      return {
        status: 200,
        body: { ok: false, configured: true, event, reason: 'missing_recipient' },
      };
    }

    const recipients = deliveries.map((d) => d.recipientId);
    const seenTokens = new Set<string>();
    const sendTasks: Array<
      Promise<{ record: StoredTokenRecord; result: FcmSendResponse }>
    > = [];

    for (const delivery of deliveries) {
      const tokens = await fetchUserFcmTokens(creds.projectId, accessToken, delivery.recipientId);
      for (const record of tokens) {
        if (seenTokens.has(record.token)) continue;
        seenTokens.add(record.token);
        sendTasks.push(
          sendFcmV1Message(creds.projectId, accessToken, record.token, record.platform, {
            title: delivery.title,
            body: delivery.body,
            url: delivery.targetUrl,
            tag: delivery.tag,
            eventType: event,
            orderId: orderId || undefined,
            bookingId: bookingId || undefined,
            receiptNo,
          }).then((result) => ({ record, result }))
        );
      }
    }

    if (sendTasks.length === 0) {
      return {
        status: 200,
        body: {
          ok: true,
          configured: true,
          event,
          recipientId: recipients[0],
          recipients,
          sentCount: 0,
          failedCount: 0,
          platforms: { android: 0, web: 0 },
          reason: 'no_registered_tokens',
        },
      };
    }

    const sendResults = await Promise.all(sendTasks);

    let sentCount = 0;
    let failedCount = 0;
    let removedStaleCount = 0;
    let androidSentCount = 0;
    let webSentCount = 0;

    const cleanupJobs: Promise<void>[] = [];
    for (const item of sendResults) {
      if (item.result.ok) {
        sentCount += 1;
        if (String(item.record.platform || '').toLowerCase() === 'android') {
          androidSentCount += 1;
        } else {
          webSentCount += 1;
        }
      } else {
        failedCount += 1;
        if (item.result.unregistered) {
          removedStaleCount += 1;
          cleanupJobs.push(deleteFirestoreDocumentByName(accessToken, item.record.docName));
        }
      }
    }
    if (cleanupJobs.length > 0) {
      await Promise.allSettled(cleanupJobs);
    }

    console.info('[DafaiBazaar FCM] Push summary:', {
      event,
      receiptNo,
      recipients,
      sentCount,
      androidSentCount,
      webSentCount,
      failedCount,
      removedStaleCount,
    });

    return {
      status: 200,
      body: {
        ok: true,
        configured: true,
        event,
        recipientId: recipients[0],
        recipients,
        sentCount,
        failedCount,
        removedStaleCount,
        platforms: {
          android: androidSentCount,
          web: webSentCount,
        },
      },
    };
  } catch (err) {
    RECENT_EVENT_CACHE.delete(dedupKey);
    const msg = err instanceof Error ? err.message.slice(0, 180) : 'Push notification delivery failed';
    console.warn('[DafaiBazaar FCM] Delivery error:', { event, orderId, bookingId, message: msg });
    return {
      status: 500,
      body: {
        ok: false,
        configured: true,
        event,
        reason: 'fcm_delivery_error',
        message: msg,
      },
    };
  }
}

async function readJsonBody(req: IncomingMessage & { body?: any }): Promise<Record<string, any>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, any>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body) as Record<string, any>;
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += buf.length;
      if (totalBytes <= 32_768) {
        chunks.push(buf);
      }
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8').trim();
        resolve(raw ? (JSON.parse(raw) as Record<string, any>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function sendJsonResponse(
  res: ServerResponse & { status?: (code: number) => any; json?: (data: any) => any },
  statusCode: number,
  data: unknown
) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(statusCode).json(data);
    return;
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

export default async function handler(
  req: IncomingMessage & { method?: string; body?: any },
  res: ServerResponse & { status?: (code: number) => any; json?: (data: any) => any }
) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJsonResponse(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const body = (await readJsonBody(req)) as PushNotifyRequestBody;
    const result = await handlePushNotifyRequest(body);
    sendJsonResponse(res, result.status, result.body);
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 180) : 'Unexpected push handler error';
    console.warn('[DafaiBazaar Push] /api/push/notify unhandled error:', message);
    sendJsonResponse(res, 500, {
      ok: false,
      configured: true,
      reason: 'unhandled_push_error',
      message,
    });
  }
}
