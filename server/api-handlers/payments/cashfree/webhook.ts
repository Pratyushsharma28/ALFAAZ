import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  ApiHttpError,
  type NodeHttpRequest,
  type NodeHttpResponse,
  sendErrorResponse,
  sendJson,
} from '../../../../api/_lib/httpUtils.js';
import { deriveRequestOrigin } from '../../../../api/_lib/participantService.js';
import { getCashfreeConfig } from './config.js';
import { verifyAndSyncCashfreeOrder } from './status.js';

const MAX_WEBHOOK_BYTES = 128 * 1024;

function readHeader(req: NodeHttpRequest, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return (val[0] ?? '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

async function readRawWebhookBody(req: NodeHttpRequest): Promise<string> {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > MAX_WEBHOOK_BYTES) {
      throw new ApiHttpError(413, 'Webhook payload is too large.', 'PAYLOAD_TOO_LARGE');
    }
    return req.body.toString('utf8');
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_WEBHOOK_BYTES) {
      throw new ApiHttpError(413, 'Webhook payload is too large.', 'PAYLOAD_TOO_LARGE');
    }
    return req.body;
  }
  if (req.body && typeof req.body === 'object') {
    throw new ApiHttpError(
      500,
      'Webhook raw body verification requires unparsed request bytes.',
      'WEBHOOK_RAW_BODY_UNAVAILABLE'
    );
  }

  return await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.length;
      if (totalBytes > MAX_WEBHOOK_BYTES) {
        reject(new ApiHttpError(413, 'Webhook payload is too large.', 'PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () =>
      reject(new ApiHttpError(400, 'Unable to read webhook request body.', 'INVALID_BODY'))
    );
  });
}

export function verifyCashfreeWebhookSignature(params: {
  rawBody: string;
  timestamp: string;
  signature: string;
  secretKey: string;
}): boolean {
  const { rawBody, timestamp, signature, secretKey } = params;
  if (!rawBody || !timestamp || !signature || !secretKey) {
    return false;
  }
  if (!/^\d{10,16}$/.test(timestamp.trim())) {
    return false;
  }

  const expectedSignature = createHmac('sha256', secretKey)
    .update(`${timestamp.trim()}${rawBody}`)
    .digest('base64');

  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  const providedBuf = Buffer.from(signature.trim(), 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, providedBuf);
}

export default async function handler(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if ((req.method || '').toUpperCase() !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, {
      error: 'METHOD_NOT_ALLOWED',
      message: 'Method not allowed on webhook endpoint.',
    });
    return;
  }

  try {
    const { secretKey } = getCashfreeConfig();
    const rawBody = await readRawWebhookBody(req);
    const signature = readHeader(req, 'x-webhook-signature');
    const timestamp = readHeader(req, 'x-webhook-timestamp');

    if (
      !verifyCashfreeWebhookSignature({
        rawBody,
        timestamp,
        signature,
        secretKey,
      })
    ) {
      throw new ApiHttpError(
        401,
        'Invalid or missing Cashfree webhook signature.',
        'INVALID_WEBHOOK_SIGNATURE'
      );
    }

    let parsed: Record<string, unknown>;
    try {
      const json = JSON.parse(rawBody) as unknown;
      if (!json || typeof json !== 'object' || Array.isArray(json)) {
        throw new Error('Expected JSON object');
      }
      parsed = json as Record<string, unknown>;
    } catch {
      throw new ApiHttpError(400, 'Invalid JSON webhook payload.', 'INVALID_JSON');
    }

    const dataObj =
      parsed.data && typeof parsed.data === 'object'
        ? (parsed.data as Record<string, unknown>)
        : null;
    const orderObj =
      dataObj?.order && typeof dataObj.order === 'object'
        ? (dataObj.order as Record<string, unknown>)
        : null;
    const orderId = typeof orderObj?.order_id === 'string' ? orderObj.order_id.trim() : '';

    if (!/^alfaaz_[0-9a-f]{32}$/i.test(orderId)) {
      throw new ApiHttpError(
        400,
        'Webhook payload is missing a valid ALFAAZ order_id.',
        'INVALID_ORDER_ID'
      );
    }

    try {
      const verification = await verifyAndSyncCashfreeOrder({
        orderId,
        requestOrigin: deriveRequestOrigin(req),
      });

      sendJson(res, 200, {
        received: true,
        orderId,
        status: verification.status,
      });
    } catch (err) {
      if (err instanceof ApiHttpError && err.code === 'ORDER_NOT_FOUND') {
        sendJson(res, 200, {
          received: true,
          ignored: true,
          orderId,
          reason: 'ORDER_NOT_FOUND',
        });
        return;
      }
      throw err;
    }
  } catch (err) {
    sendErrorResponse(res, err);
  }
}
