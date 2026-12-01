import type { NodeHttpRequest, NodeHttpResponse } from './_lib/httpUtils.js';
import { sendJson } from './_lib/httpUtils.js';
import cashfreeCreateOrderHandler from '../server/api-handlers/payments/cashfree/create-order.js';
import cashfreeStatusHandler from '../server/api-handlers/payments/cashfree/status.js';
import cashfreeWebhookHandler from '../server/api-handlers/payments/cashfree/webhook.js';
import razorpayStatusHandler from '../server/api-handlers/payments/razorpay/status.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

const ROUTES: Record<string, (req: NodeHttpRequest, res: NodeHttpResponse) => Promise<void>> = {
  'cashfree/create-order': cashfreeCreateOrderHandler,
  'cashfree/status': cashfreeStatusHandler,
  'cashfree/webhook': cashfreeWebhookHandler,
  'razorpay/status': razorpayStatusHandler,
};

function getRoute(req: NodeHttpRequest): string {
  const queryValue = req.query?.__route;
  if (Array.isArray(queryValue)) return queryValue.join('/').replace(/^\/+|\/+$/g, '');
  if (typeof queryValue === 'string' && queryValue) {
    return queryValue.replace(/^\/+|\/+$/g, '');
  }

  try {
    return new URL(req.url || '/', 'http://localhost').searchParams
      .get('__route')?.replace(/^\/+|\/+$/g, '') ?? '';
  } catch {
    return '';
  }
}

export default async function handler(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  const route = ROUTES[getRoute(req)];
  if (!route) {
    sendJson(res, 404, { error: 'NOT_FOUND', message: 'Payments API route not found.' });
    return;
  }
  await route(req, res);
}
