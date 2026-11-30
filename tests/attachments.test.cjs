'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isAttachmentURL, attachmentFilename } = require('../src/attachments.cjs');

test('attachments allow HTTPS and own-origin blobs, never native schemes or credentials', () => {
  for (const value of ['https://files.example.test/signed?token=fixture', 'blob:https://web.max.ru/fixture']) assert(isAttachmentURL(value));
  for (const value of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/plain,x', 'http://files.example.test/file', 'https://user:password@files.example.test/', 'blob:https://evil.test/id', 'blob:null/id']) assert.equal(isAttachmentURL(value), false, value);
});

test('suggested attachment names cannot contain directories or Windows alternate streams', () => {
  assert.equal(attachmentFilename('Отчёт за ноябрь.pdf'), 'Отчёт за ноябрь.pdf');
  assert.equal(attachmentFilename('../../folder/report.pdf'), 'report.pdf');
  assert.equal(attachmentFilename('C:\\folder\\report.txt:stream'), 'report.txt_stream');
  assert.equal(attachmentFilename('..'), '');
});
