import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';

import { WalletController } from '../wallet.controller';

/**
 * The wallet's route table, pinned.
 *
 * `POST /wallet/payout` was deleted by accident while the onboarding routes
 * were being added, and every test still passed: the service specs call
 * `requestPayout` directly, so they never touch the routing layer. The app
 * simply lost the ability to withdraw, and only a request against a running
 * server showed it.
 *
 * Reflecting over the decorators is enough to catch a route disappearing,
 * without standing up a Nest application.
 */
function routesOf(controller: new (...args: never[]) => unknown): string[] {
  const proto = controller.prototype as Record<string, object>;
  const verb = (m: number) => RequestMethod[m];
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== 'constructor' && Reflect.hasMetadata(PATH_METADATA, proto[name]))
    .map((name) => {
      const path = Reflect.getMetadata(PATH_METADATA, proto[name]);
      const method = Reflect.getMetadata(METHOD_METADATA, proto[name]);
      return `${verb(method)} ${path}`;
    })
    .sort();
}

describe('wallet routes', () => {
  it('exposes exactly the endpoints the app calls', () => {
    expect(routesOf(WalletController)).toEqual([
      'GET balance',
      // Tells the app exactly what a release will accept, so the fee split is
      // not reimplemented on the client.
      'GET escrow/:escrowId/releasable',
      // Polled after checkout: the payer returning proves they came back, not
      // that the payment settled.
      'GET escrow/:escrowId/status',
      // Asked before the Fund button is shown, so the button and the guard
      // cannot disagree.
      'GET escrow/ready',
      'GET escrows',
      // Where payouts are set to go. Thin on purpose — the bank details live
      // with the payment provider, so there is nothing else we could honestly
      // return.
      'GET payment-methods',
      'GET payout/status',
      // The double-entry record under the balance, scoped to the caller.
      // `LedgerService.statement` takes an account id and cannot be exposed
      // directly; this resolves the account from the signed-in user instead.
      'GET statement',
      'GET transactions',
      'POST escrow/fund',
      'POST escrow/release',
      'POST payout',
      'POST payout/account',
    ]);
  });

  it('still has the one that pays creators out', () => {
    // Spelled out separately: the assertion above can be updated wholesale by
    // someone adding a route, and this is the one whose absence is silent.
    expect(routesOf(WalletController)).toContain('POST payout');
  });
});
