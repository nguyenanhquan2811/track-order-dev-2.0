import { describe, expect, it } from 'vitest';
import { decideProductionTransition } from '@/modules/orders/domain/productionStateMachine';

const chain = [
  ['AWAITING_CUT_ORDER', 'CREATE_CUT_ORDER', 'CUT_ORDER_CREATED'],
  ['CUT_ORDER_CREATED', 'CONFIRM_SUPPLIER_ORDER', 'SUPPLIER_ORDERED'],
  ['SUPPLIER_ORDERED', 'START_PULLING', 'PULLING'],
  ['PULLING', 'CONFIRM_WAREHOUSE_RECEIPT', 'WAREHOUSE_RECEIVED'],
  ['WAREHOUSE_RECEIVED', 'START_CUTTING', 'CUTTING'],
  ['CUTTING', 'FINISH_CUTTING', 'CUT'],
] as const;

describe('production state machine', () => {
  it.each(chain)('%s + %s advances to %s', (stage, action, nextStage) => {
    const extras = action === 'CONFIRM_SUPPLIER_ORDER'
      ? { supplierId: 'supplier-1' }
      : action === 'CONFIRM_WAREHOUSE_RECEIPT'
        ? { verifiedReceiptKinds: ['GOODS', 'DELIVERY_NOTE'] as const }
        : {};

    expect(decideProductionTransition({ stage, action, ...extras })).toEqual({
      ok: true,
      stage: nextStage,
    });
  });

  it.each([
    { stage: 'AWAITING_CUT_ORDER', action: 'START_PULLING' },
    { stage: 'CUT_ORDER_CREATED', action: 'CREATE_CUT_ORDER' },
    { stage: 'SUPPLIER_ORDERED', action: 'CONFIRM_SUPPLIER_ORDER' },
    { stage: 'PULLING', action: 'START_CUTTING' },
    { stage: 'WAREHOUSE_RECEIVED', action: 'CONFIRM_WAREHOUSE_RECEIPT' },
    { stage: 'CUTTING', action: 'START_CUTTING' },
    { stage: 'CUT', action: 'FINISH_CUTTING' },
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

  it.each([
    undefined,
    [],
    ['GOODS'],
    ['DELIVERY_NOTE'],
    ['GOODS', 'GOODS'],
    ['DELIVERY_NOTE', 'DELIVERY_NOTE'],
  ] as const)('requires both distinct verified receipt kinds (%j)', (verifiedReceiptKinds) => {
    expect(decideProductionTransition({
      stage: 'PULLING',
      action: 'CONFIRM_WAREHOUSE_RECEIPT',
      verifiedReceiptKinds,
    })).toEqual({ ok: false, reason: 'RECEIPT_EVIDENCE_REQUIRED' });
  });
});
