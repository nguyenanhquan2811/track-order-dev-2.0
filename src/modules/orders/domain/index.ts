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
  OrderOperationError,
  orderErrors,
} from './types';
