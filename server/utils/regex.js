/**
 * Escape special regular expression characters in untrusted user input
 * so MongoDB $regex and RegExp constructors cannot throw or ReDoS.
 *
 * @param {string} value
 * @returns {string}
 */
const escapeRegex = (value = '') => {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

module.exports = {
  escapeRegex,
};
