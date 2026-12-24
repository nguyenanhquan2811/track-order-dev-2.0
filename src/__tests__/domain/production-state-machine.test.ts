import { describe, expect, it } from 'vitest';
import { decideProductionTransition } from '@/modules/orders/domain/productionStateMachine';

describe('production state machine V2', () => {
  it.each([
    'CUTTING',
    'PULLING',
  ] as const)('AWAITING_CUT_ORDER + CREATE_CUT_ORDER requires explicit nextTrack (%s)', (nextTrack) => {
    expect(decideProductionTransition({
      stage: 'AWAITING_CUT_ORDER',
      action: 'CREATE_CUT_ORDER',
      nextTrack,
    })).toEqual({
      ok: true,
      stage: 'CUT_ORDER_CREATED',
      orderStatus: 'CUT_ORDER_CREATED',
      nextTrack,
    });
  });

  it('rejects CREATE_CUT_ORDER when nextTrack is missing', () => {
    expect(decideProductionTransition({
      stage: 'AWAITING_CUT_ORDER',
      action: 'CREATE_CUT_ORDER',
    })).toEqual({ ok: false, reason: 'TRACK_REQUIRED' });
  });

  it('handles cutting branch CUT_ORDER_CREATED(CUTTING) -> CUTTING -> STOCK_READY', () => {
    expect(decideProductionTransition({
      stage: 'CUT_ORDER_CREATED',
      currentTrack: 'CUTTING',
      action: 'START_CUTTING',
    })).toEqual({ ok: true, stage: 'CUTTING', orderStatus: 'CUTTING', nextTrack: 'CUTTING' });

    expect(decideProductionTransition({
      stage: 'CUTTING',
      action: 'FINISH_CUTTING',
    })).toEqual({ ok: true, stage: 'STOCK_READY', orderStatus: 'STOCK_READY', nextTrack: 'CUTTING' });
  });

  it('handles pulling branch CUT_ORDER_CREATED(PULLING) -> PULLING -> STOCK_READY with supplier and receipt photo', () => {
    expect(decideProductionTransition({
      stage: 'CUT_ORDER_CREATED',
      currentTrack: 'PULLING',
      action: 'START_PULLING',
    })).toEqual({ ok: false, reason: 'SUPPLIER_REQUIRED' });

    expect(decideProductionTransition({
      stage: 'CUT_ORDER_CREATED',
      currentTrack: 'PULLING',
      action: 'START_PULLING',
      supplierId: '   ',
    })).toEqual({ ok: false, reason: 'SUPPLIER_REQUIRED' });

    expect(decideProductionTransition({
      stage: 'CUT_ORDER_CREATED',
      currentTrack: 'PULLING',
      action: 'START_PULLING',
      supplierId: 'c000000000000000000000050',
    })).toEqual({ ok: true, stage: 'PULLING', orderStatus: 'PULLING', nextTrack: 'PULLING' });

    expect(decideProductionTransition({
      stage: 'PULLING',
      action: 'CONFIRM_WAREHOUSE_RECEIPT',
      hasWarehouseReceiptPhoto: false,
    })).toEqual({ ok: false, reason: 'RECEIPT_EVIDENCE_REQUIRED' });

    expect(decideProductionTransition({
      stage: 'PULLING',
      action: 'CONFIRM_WAREHOUSE_RECEIPT',
      hasWarehouseReceiptPhoto: true,
    })).toEqual({ ok: true, stage: 'STOCK_READY', orderStatus: 'STOCK_READY', nextTrack: 'PULLING' });
  });

  it('allows Sales to switch track at CUT_ORDER_CREATED and between CUTTING <-> PULLING', () => {
    expect(decideProductionTransition({
      stage: 'CUT_ORDER_CREATED',
      currentTrack: 'CUTTING',
      action: 'SWITCH_TRACK',
      targetTrack: 'PULLING',
    })).toEqual({ ok: true, stage: 'CUT_ORDER_CREATED', orderStatus: 'CUT_ORDER_CREATED', nextTrack: 'PULLING' });

    expect(decideProductionTransition({
      stage: 'CUT_ORDER_CREATED',
      currentTrack: 'CUTTING',
      action: 'SWITCH_TRACK',
      targetTrack: 'CUTTING',
    })).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });

    expect(decideProductionTransition({
      stage: 'CUTTING',
      action: 'SWITCH_TRACK',
      targetTrack: 'PULLING',
    })).toEqual({ ok: true, stage: 'PULLING', orderStatus: 'PULLING', nextTrack: 'PULLING' });

    expect(decideProductionTransition({
      stage: 'PULLING',
      action: 'SWITCH_TRACK',
      targetTrack: 'CUTTING',
    })).toEqual({ ok: true, stage: 'CUTTING', orderStatus: 'CUTTING', nextTrack: 'CUTTING' });

    expect(decideProductionTransition({
      stage: 'STOCK_READY',
      action: 'SWITCH_TRACK',
      targetTrack: 'CUTTING',
    })).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });
  });

  it.each([
    { stage: 'AWAITING_CUT_ORDER', action: 'START_PULLING' },
    { stage: 'CUT_ORDER_CREATED', nextTrack: 'CUTTING', action: 'START_PULLING' },
    { stage: 'CUT_ORDER_CREATED', nextTrack: 'PULLING', action: 'START_CUTTING' },
    { stage: 'CUT_ORDER_CREATED', nextTrack: 'PULLING', action: 'CREATE_CUT_ORDER' },
    { stage: 'CUTTING', action: 'CONFIRM_WAREHOUSE_RECEIPT', hasWarehouseReceiptPhoto: true },
    { stage: 'PULLING', action: 'FINISH_CUTTING' },
    { stage: 'STOCK_READY', action: 'FINISH_CUTTING' },
    { stage: 'STOCK_READY', action: 'CONFIRM_WAREHOUSE_RECEIPT', hasWarehouseReceiptPhoto: true },
  ] as const)('rejects invalid transition %#', (input) => {
    expect(decideProductionTransition(input)).toEqual({
      ok: false,
      reason: 'INVALID_TRANSITION',
    });
  });
});
