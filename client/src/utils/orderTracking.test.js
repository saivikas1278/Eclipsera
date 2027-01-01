import { describe, it, expect } from 'vitest';
import { getOrderTrackingStage, getOrderTrackingProgressPercent } from './orderTracking';

describe('orderTracking utilities', () => {
  it('maps fulfillment statuses to 1-4 tracking stages', () => {
    expect(getOrderTrackingStage('PENDING', false)).toBe(1);
    expect(getOrderTrackingStage('PROCESSING', false)).toBe(2);
    expect(getOrderTrackingStage('SHIPPED', false)).toBe(3);
    expect(getOrderTrackingStage('DELIVERED', false)).toBe(4);
    expect(getOrderTrackingStage('UNKNOWN', false)).toBe(1);
  });

  it('forces stage 4 when isDelivered is true regardless of status string', () => {
    expect(getOrderTrackingStage('PENDING', true)).toBe(4);
    expect(getOrderTrackingProgressPercent('PROCESSING', true)).toBe('100%');
  });

  it('computes accurate progress bar percentage for each stage', () => {
    expect(getOrderTrackingProgressPercent('PENDING', false)).toBe('0%');
    expect(getOrderTrackingProgressPercent('PROCESSING', false)).toMatch(/^33\.33/);
    expect(getOrderTrackingProgressPercent('SHIPPED', false)).toMatch(/^66\.66/);
    expect(getOrderTrackingProgressPercent('DELIVERED', false)).toBe('100%');
  });
});
