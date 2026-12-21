import { describe, expect, it } from 'vitest';
import { decideProductionTransition } from '@/modules/orders/domain/productionStateMachine';

const chain = [
  ['AWAITING_CUT_ORDER', 'CREATE_CUT_ORDER', 'CUT_ORDER_CREATED', 'CUT_ORDER_CREATED'],
  ['CUT_ORDER_CREATED', 'CONFIRM_SUPPLIER_ORDER', 'SUPPLIER_ORDERED', 'SUPPLIER_ORDERED'],
  ['SUPPLIER_ORDERED', 'START_PULLING', 'PULLING', 'PULLING'],
  ['PULLING', 'CONFIRM_WAREHOUSE_RECEIPT', 'WAREHOUSE_RECEIVED', 'WAREHOUSE_RECEIVED'],
  ['WAREHOUSE_RECEIVED', 'CONFIRM_STOCK_READY', 'STOCK_READY', 'STOCK_READY'],
] as const;

describe('production state machine', () => {
  it.each(chain)('%s + %s advances to %s (%s)', (stage, action, nextStage, orderStatus) => {
    const extras = action === 'CONFIRM_SUPPLIER_ORDER'
      ? { supplierId: 'supplier-1' }
      : action === 'CONFIRM_WAREHOUSE_RECEIPT'
        ? { verifiedReceiptKinds: ['GOODS'] as const }
        : {};

    expect(decideProductionTransition({ stage, action, ...extras })).toEqual({
      ok: true,
      stage: nextStage,
      orderStatus,
    });
  });

  it.each([
    { stage: 'AWAITING_CUT_ORDER', action: 'START_PULLING' },
    { stage: 'CUT_ORDER_CREATED', action: 'CREATE_CUT_ORDER' },
    { stage: 'SUPPLIER_ORDERED', action: 'CONFIRM_SUPPLIER_ORDER' },
    { stage: 'PULLING', action: 'CONFIRM_STOCK_READY' },
    { stage: 'WAREHOUSE_RECEIVED', action: 'CONFIRM_WAREHOUSE_RECEIPT' },
    { stage: 'STOCK_READY', action: 'CONFIRM_STOCK_READY' },
  ] as const)('rejects invalid, skipped, backward, repeated, or terminal action %#', (input) => {
    expect(decideProductionTransition(input)).toEqual({
      ok: false,
      reason: 'INVALID_TRANSITION',
    });
  });

  it.each([undefined, '', '   '])('requires non-blank supplier id (%s)', (supplierId) => {
    expect(decideProductionTransition({
      stage: 'CUT_ORDER_CREATED',
      action: 'CONFIRM_SUPPLIER_ORDER',
      supplierId,
    })).toEqual({ ok: false, reason: 'SUPPLIER_REQUIRED' });
  });

  it.each([undefined, []] as const)('requires at least 1 verified receipt photo (%j)', (verifiedReceiptKinds) => {
    expect(decideProductionTransition({
      stage: 'PULLING',
      action: 'CONFIRM_WAREHOUSE_RECEIPT',
      verifiedReceiptKinds,
    })).toEqual({ ok: false, reason: 'RECEIPT_EVIDENCE_REQUIRED' });
  });

  it.each([
    { verifiedReceiptKinds: ['GOODS'] as const },
    { verifiedReceiptKinds: ['DELIVERY_NOTE'] as const },
    { verifiedReceiptKinds: ['GOODS', 'DELIVERY_NOTE'] as const },
  ])('accepts 1 or more verified receipt photos (%j)', ({ verifiedReceiptKinds }) => {
    expect(decideProductionTransition({
      stage: 'PULLING',
      action: 'CONFIRM_WAREHOUSE_RECEIPT',
      verifiedReceiptKinds,
    })).toEqual({
      ok: true,
      stage: 'WAREHOUSE_RECEIVED',
      orderStatus: 'WAREHOUSE_RECEIVED',
    });
  });
});
