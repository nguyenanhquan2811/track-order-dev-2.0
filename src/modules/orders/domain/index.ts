// Order domain exports
export {
  getAllowedStatusTransitions,
  isValidStatusTransition,
  isTerminalStatus,
} from './orderStateMachine';

export {
  getAllowedPaymentTransitions,
  isValidPaymentTransition,
  isPaymentApprovalTransition,
  isTerminalPaymentStatus,
} from './paymentStateMachine';

export {
  type OrderAggregate,
  type OrderOperationFailure,
  type OrderOperationResult,
  isOrderOperationFailure,
  orderResult,
  orderErrors,
} from './types';
