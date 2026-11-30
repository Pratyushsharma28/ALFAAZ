import { ApiHttpError } from '../../../../api/_lib/httpUtils.js';

export type CashfreeMode = 'sandbox' | 'production';

export interface CashfreeConfig {
  mode: CashfreeMode;
  baseUrl: string;
  appId: string;
  secretKey: string;
}

export function getCashfreeConfig(): CashfreeConfig {
  const environment = process.env.CASHFREE_ENV?.trim();

  if (environment !== 'TEST' && environment !== 'LIVE') {
    throw new ApiHttpError(
      503,
      'Cashfree payment environment is not configured correctly.',
      'CASHFREE_ENV_INVALID'
    );
  }

  const appId = process.env.CASHFREE_APP_ID?.trim();
  const secretKey = process.env.CASHFREE_SECRET_KEY?.trim();

  if (!appId || !secretKey) {
    throw new ApiHttpError(
      503,
      'Cashfree payment configuration is incomplete.',
      'CASHFREE_NOT_CONFIGURED'
    );
  }

  return environment === 'LIVE'
    ? {
        mode: 'production',
        baseUrl: 'https://' + 'api.cashfree.com/pg',
        appId,
        secretKey,
      }
    : {
        mode: 'sandbox',
        baseUrl: 'https://' + 'sandbox.cashfree.com/pg',
        appId,
        secretKey,
      };
}
