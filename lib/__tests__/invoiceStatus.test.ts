import { invoiceStatus } from '../invoiceStatus';

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString();
};

describe('whether an invoice is late', () => {
  it('calls an unpaid invoice past its due date overdue, whatever the column says', () => {
    expect(invoiceStatus({ status: 'SENT', dueDate: day(-1) })).toBe('OVERDUE');
    expect(invoiceStatus({ status: 'SENT', dueDate: day(-90) })).toBe('OVERDUE');
  });

  it('does not call one overdue on the day it is due', () => {
    expect(invoiceStatus({ status: 'SENT', dueDate: day(0) })).toBe('SENT');
  });

  /* The demo row: OVERDUE in the column, due date three weeks out. */
  it('refuses a stored OVERDUE whose due date has not arrived', () => {
    expect(invoiceStatus({ status: 'OVERDUE', dueDate: day(21) })).toBe('SENT');
  });

  it('keeps a stored OVERDUE that the date agrees with', () => {
    expect(invoiceStatus({ status: 'OVERDUE', dueDate: day(-3) })).toBe('OVERDUE');
  });

  it('leaves paid, draft and cancelled alone even when the date has passed', () => {
    for (const status of ['PAID', 'DRAFT', 'CANCELLED'] as const) {
      expect(invoiceStatus({ status, dueDate: day(-30) })).toBe(status);
    }
  });

  it('cannot make an invoice with no due date overdue', () => {
    expect(invoiceStatus({ status: 'SENT', dueDate: null })).toBe('SENT');
  });

  it('falls back to DRAFT when the server sends no status at all', () => {
    expect(invoiceStatus({})).toBe('DRAFT');
  });
});
