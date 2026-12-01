import type { NodeHttpRequest, NodeHttpResponse } from './_lib/httpUtils.js';
import { sendJson } from './_lib/httpUtils.js';
import cashfreePaymentsHandler from '../server/api-handlers/admin/cashfree-payments.js';
import cashfreeDiagnosticHandler from '../server/api-handlers/admin/cashfree-diagnostic.js';
import checkinsHandler from '../server/api-handlers/admin/checkins.js';
import staffHandler from '../server/api-handlers/admin/staff.js';

const ROUTES: Record<string, (req: NodeHttpRequest, res: NodeHttpResponse) => Promise<void>> = {
  'cashfree-payments': cashfreePaymentsHandler,
  'cashfree-diagnostic': cashfreeDiagnosticHandler,
  checkins: checkinsHandler,
  staff: staffHandler,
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
    sendJson(res, 404, { error: 'NOT_FOUND', message: 'Admin API route not found.' });
    return;
  }
  await route(req, res);
}
