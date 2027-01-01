const crypto = require('crypto');

/**
 * Generate a deterministic HMAC-SHA256 access token for guest orders.
 * Keeps guest orders private without requiring an extra database field.
 *
 * @param {string|Object} orderId - MongoDB Order ID
 * @returns {string} Hexadecimal HMAC token
 */
const generateOrderAccessToken = (orderId) => {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET must be defined to generate order access tokens');
  }
  return crypto
    .createHmac('sha256', process.env.JWT_SECRET)
    .update(String(orderId))
    .digest('hex');
};

/**
 * Verify a guest order access token in constant time.
 *
 * @param {string|Object} orderId - MongoDB Order ID
 * @param {string} candidateToken - Token provided via header or query string
 * @returns {boolean}
 */
const verifyOrderAccessToken = (orderId, candidateToken) => {
  if (!orderId || typeof candidateToken !== 'string' || !candidateToken) {
    return false;
  }
  const expected = generateOrderAccessToken(orderId);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const candidateBuf = Buffer.from(candidateToken.trim(), 'utf8');
  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
};

module.exports = {
  generateOrderAccessToken,
  verifyOrderAccessToken,
};
