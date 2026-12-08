export type ProductionStage =
  | 'AWAITING_CUT_ORDER'
  | 'CUT_ORDER_CREATED'
  | 'SUPPLIER_ORDERED'
  | 'PULLING'
  | 'WAREHOUSE_RECEIVED'
  | 'CUTTING'
  | 'CUT';

export type ProductionAction =
  | 'CREATE_CUT_ORDER'
  | 'CONFIRM_SUPPLIER_ORDER'
  | 'START_PULLING'
  | 'CONFIRM_WAREHOUSE_RECEIPT'
  | 'START_CUTTING'
  | 'FINISH_CUTTING';

export type ProductionReceiptKind = 'GOODS' | 'DELIVERY_NOTE';

export type ProductionTransitionInput = {
  stage: ProductionStage;
  action: ProductionAction;
  supplierId?: string;
  /** Evidence kinds verified by a trusted server-side adapter. */
  verifiedReceiptKinds?: readonly ProductionReceiptKind[];
};

export type ProductionTransitionResult =
  | { ok: true; stage: ProductionStage }
  | {
      ok: false;
      reason: 'INVALID_TRANSITION' | 'SUPPLIER_REQUIRED' | 'RECEIPT_EVIDENCE_REQUIRED';
    };

const NEXT_STAGE: Readonly<Partial<Record<ProductionStage, ProductionStage>>> = {
  AWAITING_CUT_ORDER: 'CUT_ORDER_CREATED',
  CUT_ORDER_CREATED: 'SUPPLIER_ORDERED',
  SUPPLIER_ORDERED: 'PULLING',
  PULLING: 'WAREHOUSE_RECEIVED',
  WAREHOUSE_RECEIVED: 'CUTTING',
  CUTTING: 'CUT',
};

const REQUIRED_ACTION: Readonly<Partial<Record<ProductionStage, ProductionAction>>> = {
  AWAITING_CUT_ORDER: 'CREATE_CUT_ORDER',
  CUT_ORDER_CREATED: 'CONFIRM_SUPPLIER_ORDER',
  SUPPLIER_ORDERED: 'START_PULLING',
  PULLING: 'CONFIRM_WAREHOUSE_RECEIPT',
  WAREHOUSE_RECEIVED: 'START_CUTTING',
  CUTTING: 'FINISH_CUTTING',
};

export function decideProductionTransition(input: ProductionTransitionInput): ProductionTransitionResult {
  if (REQUIRED_ACTION[input.stage] !== input.action) {
    return { ok: false, reason: 'INVALID_TRANSITION' };
  }

  if (input.action === 'CONFIRM_SUPPLIER_ORDER' && !input.supplierId?.trim()) {
    return { ok: false, reason: 'SUPPLIER_REQUIRED' };
  }

  if (input.action === 'CONFIRM_WAREHOUSE_RECEIPT') {
    const kinds = new Set(input.verifiedReceiptKinds ?? []);
    if (!kinds.has('GOODS') || !kinds.has('DELIVERY_NOTE')) {
      return { ok: false, reason: 'RECEIPT_EVIDENCE_REQUIRED' };
    }
  }

  const nextStage = NEXT_STAGE[input.stage];
  if (!nextStage) return { ok: false, reason: 'INVALID_TRANSITION' };
  return { ok: true, stage: nextStage };
}
