import { load } from '@cashfreepayments/cashfree-js';

export async function openCashfreeCheckout(
  paymentSessionId: string,
  mode: 'sandbox' | 'production'
): Promise<void> {
  if (!paymentSessionId.trim()) {
    throw new Error('Cashfree did not return a valid payment session.');
  }

  const cashfree = await load({ mode });

  if (!cashfree) {
    throw new Error('Unable to load Cashfree Checkout. Please try again.');
  }

  await cashfree.checkout({
    paymentSessionId,
    redirectTarget: '_self',
  });
}
