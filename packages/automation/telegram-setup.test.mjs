import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TOKEN, cleanName, findLink, newCode, telegramCall} from './telegram-setup.mjs';

const reply = (status, json) => async () => new Response(typeof json === 'string' ? json : JSON.stringify(json), {status});

test('one-time codes are 8 characters without look-alike letters', () => {
  const codes = new Set(Array.from({length: 200}, newCode));
  assert.ok(codes.size > 195);
  for (const c of codes) assert.match(c, /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{8}$/);
});

test('the link message is found only with the exact code, from a private chat or group', () => {
  const updates = [
    {update_id: 1, message: {text: '/start WRONG123', chat: {id: 5, type: 'private', username: 'someone'}}},
    {update_id: 2, channel_post: {text: 'ABCD2345', chat: {id: -100, type: 'channel', title: 'News'}}},
    {update_id: 3, message: {text: 'ABCD2345 please', chat: {id: 6, type: 'private', first_name: 'Ravi'}}},
    {update_id: 4, message: {text: '/start@QuantFlowAlertsBot ABCD2345', chat: {id: -1001234, type: 'supergroup', title: 'Desk‮ alerts\u0007'}}},
  ];
  assert.deepEqual(findLink(updates, 'ABCD2345'), {chatId: '-1001234', type: 'supergroup', title: 'Desk alerts'});
  assert.deepEqual(findLink([{update_id: 9, message: {text: ' /start ABCD2345 ', chat: {id: 42, type: 'private', username: 'ashok'}}}], 'ABCD2345'), {chatId: '42', type: 'private', title: '@ashok'});
  assert.equal(findLink(updates.slice(0, 3), 'ABCD2345'), null);
  assert.equal(findLink('not a list', 'ABCD2345'), null);
  assert.equal(cleanName('x'.repeat(100)).length, 64);
});

test('bot tokens are checked for shape before any request', () => {
  assert.match('123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw', TOKEN);
  for (const bad of ['', 'abc', '123:short', '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw/../x']) assert.doesNotMatch(bad, TOKEN);
});

test('Telegram errors become owner-readable messages', async () => {
  assert.deepEqual(await telegramCall(reply(200, {ok: true, result: {id: 1}}), 't', 'getMe'), {id: 1});
  await assert.rejects(telegramCall(reply(401, {ok: false}), 't', 'getMe'), /Invalid Telegram bot token/);
  await assert.rejects(telegramCall(reply(409, {ok: false}), 't', 'getUpdates'), /webhook set/);
  await assert.rejects(telegramCall(reply(429, {ok: false}), 't', 'getUpdates'), /rate limiting/);
  await assert.rejects(telegramCall(reply(200, 'not json'), 't', 'getMe'), /refused the request \(200\)/);
  await assert.rejects(telegramCall(reply(200, {ok: true, result: 'x'.repeat(70_000)}), 't', 'getMe'), /unexpected reply/);
  await assert.rejects(telegramCall(async () => { throw Error('ENOTFOUND api.telegram.org'); }, 't', 'getMe'), /could not be reached/);
  const seen = [];
  await telegramCall(async (url, init) => { seen.push([url, init.redirect, JSON.parse(init.body)]); return new Response('{"ok":true,"result":true}'); }, '1:x', 'sendMessage', {chat_id: '5'});
  assert.deepEqual(seen, [['https://api.telegram.org/bot1:x/sendMessage', 'error', {chat_id: '5'}]]);
});
