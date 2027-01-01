const { describe, it } = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const generateToken = require('../utils/generateToken');
const { recordAuditLog } = require('../services/auditService');
const { generateOrderAccessToken, verifyOrderAccessToken } = require('../utils/orderToken');
const { escapeRegex } = require('../utils/regex');
const { cacheMiddleware, clearCache } = require('../services/cacheService');

describe('Server Security & Utilities', () => {
  it('should generate a valid signed JWT for user ID', () => {
    const mockUserId = '64b1f2e3d4c5a6b7c8d9e0f1';
    const token = generateToken(mockUserId);
    assert.ok(token, 'Token should be defined');

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    assert.strictEqual(decoded.id, mockUserId, 'Decoded ID must match original user ID');
  });

  it('should fail token verification with wrong secret key', () => {
    const mockUserId = '64b1f2e3d4c5a6b7c8d9e0f1';
    const token = generateToken(mockUserId);

    assert.throws(() => {
      jwt.verify(token, 'wrong-secret-key');
    }, /invalid signature/);
  });

  it('should record audit log safely', async () => {
    await assert.doesNotReject(async () => {
      await recordAuditLog('Order #123 created', 'TEST');
    });
  });

  it('should generate and verify guest order HMAC tokens safely', () => {
    const orderId = '66a1b2c3d4e5f6a7b8c9d0e1';
    const token = generateOrderAccessToken(orderId);
    assert.ok(token && token.length === 64);

    assert.strictEqual(verifyOrderAccessToken(orderId, token), true);
    assert.strictEqual(verifyOrderAccessToken('66a1b2c3d4e5f6a7b8c9d0e2', token), false);
    assert.strictEqual(verifyOrderAccessToken(orderId, 'short-invalid'), false);
    assert.strictEqual(verifyOrderAccessToken(orderId, ''), false);
    assert.strictEqual(verifyOrderAccessToken(orderId, null), false);
  });

  it('should escape special regex characters safely', () => {
    const malicious = 'gold ring (24k) [sale]*+?^$.|\\';
    const escaped = escapeRegex(malicious);
    const rx = new RegExp(escaped, 'i');
    assert.strictEqual(rx.test(malicious), true);
    assert.strictEqual(rx.test('gold ring 24k sale'), false);
  });

  it('should cache 2xx responses and skip caching error responses', async () => {
    await clearCache('test_cache');
    const middleware = cacheMiddleware('test_cache', 60);

    const createMockRes = (statusCode) => ({
      statusCode,
      headers: {},
      body: null,
      setHeader(k, v) { this.headers[k] = v; },
      json(data) { this.body = data; return data; },
    });

    // 1. Error response (404) should NOT be cached
    const reqErr = { query: { page: 'err' } };
    const resErr = createMockRes(404);
    let nextCount = 0;
    await middleware(reqErr, resErr, () => {
      nextCount += 1;
      resErr.json({ message: 'Not Found' });
    });
    assert.strictEqual(nextCount, 1);

    const resErr2 = createMockRes(200);
    await middleware(reqErr, resErr2, () => { nextCount += 1; });
    assert.strictEqual(nextCount, 2, 'Error response must not be served from cache');

    // 2. Success response (200) should be cached on second call
    const reqOk = { query: { page: '1' } };
    const resOk1 = createMockRes(200);
    let okNextCount = 0;
    await middleware(reqOk, resOk1, () => {
      okNextCount += 1;
      resOk1.json({ items: ['ring'] });
    });
    assert.strictEqual(okNextCount, 1);
    assert.strictEqual(resOk1.headers['X-Cache'], 'MISS');

    const resOk2 = createMockRes(200);
    await middleware(reqOk, resOk2, () => { okNextCount += 1; });
    assert.strictEqual(okNextCount, 1, 'Cached 200 response should short-circuit next()');
    assert.strictEqual(resOk2.headers['X-Cache'], 'HIT-MEMORY');
    assert.deepStrictEqual(resOk2.body, { items: ['ring'] });

    await clearCache('test_cache');
  });
});
