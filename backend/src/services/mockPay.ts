import { HttpError } from '../errors.js';
import type { PaymentMethod } from '../types/api.js';

/** Test cards only. The demo never asks for a full card number. */
export function testCard(card: PaymentMethod) {
  if ((card.brand === 'Visa' && card.last4 === '4242') ||
      (card.brand === 'Mastercard' && card.last4 === '5454')) {
    return { ...card, expMonth: 12, expYear: new Date().getFullYear() + 3 };
  }
  throw new HttpError(400, 'INVALID_TEST_CARD', 'Choose one of the two test cards.');
}

/** Simulate a successful monthly payment with the saved card. */
export function mockCharge(customerId: string | undefined, priceCents: number) {
  if (!customerId) throw new HttpError(400, 'NO_CARD', 'Add a test card first.');
  return { amountCents: priceCents, status: 'paid' };
}
