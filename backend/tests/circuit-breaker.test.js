const test = require('node:test');
const assert = require('node:assert/strict');
const { CircuitBreakerRegistry } = require('../services/circuitBreaker');
const app = require('../server');

test('CircuitBreakerRegistry trips CLOSED -> OPEN -> HALF_OPEN -> CLOSED', async () => {
  let clock = 1_000;
  const registry = new CircuitBreakerRegistry({
    failureThreshold: 3,
    cooldownMs: 5_000,
    now: () => clock
  });

  // 2 failures keep it CLOSED
  assert.equal(await registry.execute('gemini', async () => null), null);
  assert.equal(await registry.execute('gemini', async () => null), null);
  assert.equal(registry.getSnapshot().gemini.state, 'CLOSED');
  assert.equal(registry.getSnapshot().gemini.failures, 2);

  // 3rd failure trips to OPEN
  await assert.rejects(() =>
    registry.execute('gemini', async () => {
      throw new Error('503 unavailable');
    })
  );
  let snap = registry.getSnapshot().gemini;
  assert.equal(snap.state, 'OPEN');
  assert.equal(snap.trips, 1);

  // Requests while OPEN are skipped without calling fn
  let called = false;
  const skippedResult = await registry.execute('gemini', async () => {
    called = true;
    return 'ok';
  });
  assert.equal(skippedResult, null);
  assert.equal(called, false);
  assert.equal(registry.getSnapshot().gemini.skipped, 1);

  // After cooldown, ONE probe is allowed (HALF_OPEN)
  clock += 5_001;
  assert.equal(registry.canRequest('gemini'), true);
  assert.equal(registry.getSnapshot().gemini.state, 'HALF_OPEN');
  // Concurrent second probe while first is in flight is skipped
  assert.equal(registry.canRequest('gemini'), false);

  // Probe failure re-opens immediately
  registry.recordFailure('gemini');
  snap = registry.getSnapshot().gemini;
  assert.equal(snap.state, 'OPEN');
  assert.equal(snap.trips, 2);

  // Next cooldown + probe success closes breaker
  clock += 5_001;
  const recovered = await registry.execute('gemini', async () => 'healthy');
  assert.equal(recovered, 'healthy');
  snap = registry.getSnapshot().gemini;
  assert.equal(snap.state, 'CLOSED');
  assert.equal(snap.consecutiveFailures, 0);
  assert.equal(snap.successes, 1);
});

test('CircuitBreakerRegistry isolates providers independently', async () => {
  const registry = new CircuitBreakerRegistry({ failureThreshold: 2, cooldownMs: 10_000 });
  await registry.execute('google_translate', async () => null);
  await registry.execute('google_translate', async () => null);

  assert.equal(registry.getSnapshot().google_translate.state, 'OPEN');
  assert.equal(registry.canRequest('gemini'), true);
  assert.equal(registry.getSnapshot().gemini.state, 'CLOSED');
});

test('/api/health exposes provider circuit breaker metrics', async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(typeof body.providers, 'object');
    assert.ok(body.providers !== null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
