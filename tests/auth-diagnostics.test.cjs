'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { maxAuthError } = require('../src/auth-diagnostics.cjs');

test('MAX auth diagnostics whitelist login rejection codes and discard free text', () => {
  for (const code of ['login.token', 'login.blocked', 'login.flood', 'user.not.found']) {
    assert.equal(maxAuthError(`[0] cmd errored [0x13 ${code}] arbitrary private text`), code);
  }
  for (const message of ['private message with login.token', '[0] cmd errored [0x13 unknown.code] phone',
    '[0] cmd errored [0x22 login.token] data', '[0] cmd errored [0x13 login.token.extra] data']) {
    assert.equal(maxAuthError(message), undefined);
  }
});
