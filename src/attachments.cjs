'use strict';
const { isServiceURL } = require('./policy.cjs');

function isAttachmentURL(value, service = 'max') {
  try {
    const url = new URL(value);
    return !url.username && !url.password && (url.protocol === 'https:' ||
      url.protocol === 'blob:' && isServiceURL(url.origin, service));
  } catch { return false; }
}

function attachmentFilename(value) {
  if (typeof value !== 'string') return '';
  // Suggested names are untrusted; never let them supply directories or ADS.
  return value.split(/[\\/]/).pop().replace(/[<>:"|?*\x00-\x1f\x7f]/g, '_')
    .replace(/[. ]+$/g, '').slice(0, 180);
}

module.exports = { isAttachmentURL, attachmentFilename };
