import type { OrderStatus } from '@prisma/client';

export type ProductionTrack = 'CUTTING' | 'PULLING';

export type ProductionStage =
  | 'AWAITING_CUT_ORDER'
  | 'CUT_ORDER_CREATED'
  | 'CUTTING'
  | 'PULLING'
  | 'STOCK_READY';

export type ProductionAction =
  | 'CREATE_CUT_ORDER'
  | 'START_CUTTING'
  | 'FINISH_CUTTING'
  | 'START_PULLING'
  | 'CONFIRM_WAREHOUSE_RECEIPT'
  | 'SWITCH_TRACK';

export const PRODUCTION_STAGE_ORDER_STATUS: Readonly<Record<ProductionStage, OrderStatus>> = {
  AWAITING_CUT_ORDER: 'NO_STOCK',
  CUT_ORDER_CREATED: 'CUT_ORDER_CREATED',
  CUTTING: 'CUTTING',
  PULLING: 'PULLING',
  STOCK_READY: 'STOCK_READY',
};

export type ProductionTransitionInput = {
  stage: ProductionStage;
  currentTrack?: ProductionTrack | null;
  action: ProductionAction;
  nextTrack?: ProductionTrack;
  targetTrack?: ProductionTrack;
  supplierId?: string;
  /** Verified server-side against DeliveryPhoto (PhotoType.WAREHOUSE_RECEIPT). */
  hasWarehouseReceiptPhoto?: boolean;
};

export type ProductionTransitionResult =
  | {
      ok: true;
      stage: ProductionStage;
      orderStatus: OrderStatus;
      nextTrack: ProductionTrack;
    }
  | {
      ok: false;
      reason: 'INVALID_TRANSITION' | 'TRACK_REQUIRED' | 'SUPPLIER_REQUIRED' | 'RECEIPT_EVIDENCE_REQUIRED';
    };

export function decideProductionTransition(input: ProductionTransitionInput): ProductionTransitionResult {
  if (input.action === 'CREATE_CUT_ORDER') {
    if (input.stage !== 'AWAITING_CUT_ORDER') {
      return { ok: false, reason: 'INVALID_TRANSITION' };
    }
    if (!input.nextTrack) {
      return { ok: false, reason: 'TRACK_REQUIRED' };
    }
    return {
      ok: true,
      stage: 'CUT_ORDER_CREATED',
      orderStatus: PRODUCTION_STAGE_ORDER_STATUS.CUT_ORDER_CREATED,
      nextTrack: input.nextTrack,
    };
  }

  if (input.action === 'START_CUTTING') {
    if (input.stage !== 'CUT_ORDER_CREATED' || input.currentTrack !== 'CUTTING') {
      return { ok: false, reason: 'INVALID_TRANSITION' };
    }
    return {
      ok: true,
      stage: 'CUTTING',
      orderStatus: PRODUCTION_STAGE_ORDER_STATUS.CUTTING,
      nextTrack: 'CUTTING',
    };
  }

  if (input.action === 'FINISH_CUTTING') {
    if (input.stage !== 'CUTTING') {
      return { ok: false, reason: 'INVALID_TRANSITION' };
    }
    return {
      ok: true,
      stage: 'STOCK_READY',
      orderStatus: PRODUCTION_STAGE_ORDER_STATUS.STOCK_READY,
      nextTrack: 'CUTTING',
    };
  }

  if (input.action === 'START_PULLING') {
    if (input.stage !== 'CUT_ORDER_CREATED' || input.currentTrack !== 'PULLING') {
      return { ok: false, reason: 'INVALID_TRANSITION' };
    }
    if (!input.supplierId || !input.supplierId.trim()) {
      return { ok: false, reason: 'SUPPLIER_REQUIRED' };
    }
    return {
      ok: true,
      stage: 'PULLING',
      orderStatus: PRODUCTION_STAGE_ORDER_STATUS.PULLING,
      nextTrack: 'PULLING',
    };
  }

  if (input.action === 'CONFIRM_WAREHOUSE_RECEIPT') {
    if (input.stage !== 'PULLING') {
      return { ok: false, reason: 'INVALID_TRANSITION' };
    }
    if (!input.hasWarehouseReceiptPhoto) {
      return { ok: false, reason: 'RECEIPT_EVIDENCE_REQUIRED' };
    }
    return {
      ok: true,
      stage: 'STOCK_READY',
      orderStatus: PRODUCTION_STAGE_ORDER_STATUS.STOCK_READY,
      nextTrack: 'PULLING',
    };
  }

  if (input.action === 'SWITCH_TRACK') {
    if (!input.targetTrack) {
      return { ok: false, reason: 'TRACK_REQUIRED' };
    }
    if (input.stage === 'CUT_ORDER_CREATED') {
      if (!input.currentTrack || input.currentTrack === input.targetTrack) {
        return { ok: false, reason: 'INVALID_TRANSITION' };
      }
      return {
        ok: true,
        stage: 'CUT_ORDER_CREATED',
        orderStatus: PRODUCTION_STAGE_ORDER_STATUS.CUT_ORDER_CREATED,
        nextTrack: input.targetTrack,
      };
    }
    if (input.stage === 'CUTTING' && input.targetTrack === 'PULLING') {
      return {
        ok: true,
        stage: 'PULLING',
        orderStatus: PRODUCTION_STAGE_ORDER_STATUS.PULLING,
        nextTrack: 'PULLING',
      };
    }
    if (input.stage === 'PULLING' && input.targetTrack === 'CUTTING') {
      return {
        ok: true,
        stage: 'CUTTING',
        orderStatus: PRODUCTION_STAGE_ORDER_STATUS.CUTTING,
        nextTrack: 'CUTTING',
      };
    }
    return { ok: false, reason: 'INVALID_TRANSITION' };
  }

  return { ok: false, reason: 'INVALID_TRANSITION' };
}
