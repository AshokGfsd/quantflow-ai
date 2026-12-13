import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {createRedisSessions} from './sessions.mjs';

// Runs its own throwaway Redis (no persistence, loopback, password) so it can be killed and started again.
const PASSWORD = 'ephemeral-outage-test-only';
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const {port} = s.address(); s.close(() => resolve(port)); }); s.on('error', reject); });
function startRedis(port) {
  const child = spawn('redis-server', ['--port', String(port), '--bind', '127.0.0.1', '--requirepass', PASSWORD, '--save', '', '--appendonly', 'no'], {stdio: 'ignore'});
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    const started = Date.now();
    (function probe() {
      const s = net.connect(port, '127.0.0.1');
      s.on('connect', () => { s.destroy(); resolve(child); });
      s.on('error', () => { s.destroy(); Date.now() - started > 10000 ? reject(new Error('redis did not start')) : setTimeout(probe, 50); });
    })();
  });
}
const stop = child => new Promise(resolve => { if (child.exitCode !== null) return resolve(); child.once('exit', resolve); child.kill('SIGKILL'); });
const eventually = async (fn, ms = 10000) => { const t = Date.now(); for (;;) { try { return await fn(); } catch (e) { if (Date.now() - t > ms) throw e; await new Promise(r => setTimeout(r, 100)); } } };

test('when Redis goes away, sign-in state fails closed and recovers after it returns', async () => {
  const port = await freePort();
  let redis = await startRedis(port);
  const env = {QF_REDIS_HOST: '127.0.0.1', QF_REDIS_PORT: String(port), QF_REDIS_PASSWORD: PASSWORD};
  const {client, sessions} = await createRedisSessions(env);
  try {
    await sessions.replace('outage-test-token', 60);
    assert.equal(await sessions.valid('outage-test-token'), true, 'valid while Redis is up');

    await stop(redis);
    await assert.rejects(sessions.valid('outage-test-token'), 'a session check cannot succeed while Redis is down');
    await assert.rejects(sessions.replace('another-token', 60), 'a new session cannot be created while Redis is down');
    await assert.rejects(sessions.recordFailure(), 'failed sign-ins cannot be counted, so sign-in is refused rather than unthrottled');

    redis = await startRedis(port);
    // This Redis keeps nothing on disk, so the old session is gone: the owner signs in again.
    assert.equal(await eventually(() => sessions.valid('outage-test-token')), false, 'reconnects on its own; the old session is gone');
    await sessions.replace('after-outage-token', 60);
    assert.equal(await sessions.valid('after-outage-token'), true, 'new sessions work after recovery');
  } finally {
    client.destroy();
    await stop(redis);
  }
});
