import { describe, it, expect } from 'vitest';
import { getOptimizedUrl } from './imageOptimization';

describe('imageOptimization', () => {
  it('injects Cloudinary responsive sizing and auto-format parameters', () => {
    const raw = 'https://res.cloudinary.com/demo/image/upload/v12345/sample.jpg';
    expect(getOptimizedUrl(raw, 800)).toBe(
      'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_800/c_limit/v12345/sample.jpg'
    );
  });

  it('returns non-Cloudinary URLs or empty strings untouched', () => {
    expect(getOptimizedUrl('/images/hero_banner.png', 600)).toBe('/images/hero_banner.png');
    expect(getOptimizedUrl('', 600)).toBe('');
  });
});
