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

  const body = (await readJsonBody(req)) as PushNotifyRequestBody;
  const result = await handlePushNotifyRequest(body);
  sendJsonResponse(res, result.status, result.body);
}
