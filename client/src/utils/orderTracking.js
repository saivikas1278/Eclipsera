/**
 * Pure helper functions for order fulfillment progress and payment labels.
 */

const STAGE_MAP = {
  PENDING: 1,
  PROCESSING: 2,
  SHIPPED: 3,
  DELIVERED: 4,
};

export const getOrderTrackingStage = (status, isDelivered = false) => {
  if (isDelivered) return 4;
  return STAGE_MAP[status] || 1;
};

export const getOrderTrackingProgressPercent = (status, isDelivered = false) => {
  const stage = getOrderTrackingStage(status, isDelivered);
  return `${((stage - 1) / 3) * 100}%`;
};
