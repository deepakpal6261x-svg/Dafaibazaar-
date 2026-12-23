import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  handlePushNotifyRequest,
  readJsonBody,
  sendJsonResponse,
  type PushNotifyRequestBody,
} from '../../server/fcmServer';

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
