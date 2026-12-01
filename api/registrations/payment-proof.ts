import {
  handleCorsAndMethod,
  type NodeHttpRequest,
  type NodeHttpResponse,
  sendJson,
} from '../_lib/httpUtils.js';

export default async function handler(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (!handleCorsAndMethod(req, res, ['POST'])) {
    return;
  }

  sendJson(res, 410, {
    error: 'MANUAL_PAYMENT_DISABLED',
    message:
      'Manual UPI payment proof submission has been disabled. Please pay securely via Cashfree Checkout.',
  });
}
