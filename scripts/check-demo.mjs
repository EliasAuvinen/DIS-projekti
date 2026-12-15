// Run from the repo root after seeding. Only the temporary profile is changed.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const login = await fetch('http://localhost:8080/realms/nordflix/protocol/openid-connect/token', {
  method: 'POST',
  body: new URLSearchParams({
    grant_type: 'password', client_id: 'nordflix-web',
    username: 'liisa.korhonen@example.com', password: 'Nordflix123!',
  }),
});
assert.ok(login.ok, 'Could not log in as the demo user Liisa');
const token = (await login.json()).access_token;
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };

async function api(path, method = 'GET', body, expected = 200) {
  const response = await fetch('http://localhost:4000/api/' + path, {
    method, headers, body: JSON.stringify(body),
  });
  const result = response.status === 204 ? null : await response.json();
  assert.equal(response.status, expected, method + ' ' + path + ' returned ' + response.status);
  return result;
}

const profile = await api('profiles', 'POST', { name: 'Demo ' + Date.now() }, 201);
headers['X-Profile-Id'] = profile.id;
try {
  const edited = await api('profiles/' + profile.id, 'PATCH', { displayLanguage: 'sv' });
  assert.equal(edited.displayLanguage, 'sv');
  console.log('Profiles OK');

  const result = await api('catalogue?q=tennis&type=series&genre=Sports&lang=sv');
  assert.ok(result.items.some((title) => title.id === 't-000003'));
  await api('watchlist/t-000001', 'PUT', undefined, 204);
  assert.equal((await api('watchlist')).items[0].licensedNow, true);
  headers['X-Demo-Country'] = 'NO';
  assert.equal((await api('watchlist')).items[0].licensedNow, false);
  await api('playback/t-000001/start', 'POST', {}, 451);
  delete headers['X-Demo-Country'];
  console.log('Search, My list and country check OK');

  const start = await api('playback/t-000001/start', 'POST', { episodeId: 't-000001-s1e3' });
  const clip = await fetch(start.videoUrl, { headers: { Range: 'bytes=0-31' } });
  assert.equal(clip.status, 206, 'The sample episode did not load');
  assert.equal((await clip.arrayBuffer()).byteLength, 32);
  await api('playback/progress', 'PUT', {
    titleId: start.titleId, episodeId: start.episodeId, positionSec: 123, durationSec: start.durationSec,
  });
  await wait(1000); // Cassandra uses consistency ONE
  const resume = await api('playback/t-000001/start', 'POST', {});
  assert.equal(resume.episodeId, start.episodeId);
  assert.equal(resume.positionSec, 123);
  assert.equal((await api('history')).entries[0].positionSec, 123);
  console.log('Playback, resume and history OK');

  const { subscription, invoices } = await api('subscription');
  assert.ok(invoices.length > 0);
  // Version 0 only works for new accounts. Liisa already has a subscription.
  assert.ok(subscription.version > 0);
  const stale = await api('subscription/change', 'POST', { planId: 'premium', version: 0 }, 409);
  assert.equal(stale.error.code, 'SUBSCRIPTION_CHANGED');
  assert.equal((await api('subscription')).invoices.length, invoices.length);
  console.log('Billing and conflict check OK');

  const { nodes } = await api('cluster');
  console.table(nodes);
  assert.ok(nodes.length === 11 && nodes.every((node) => node.up), 'Check the cluster before recording');
} finally {
  const result = await api('profiles/' + profile.id, 'DELETE');
  assert.ok(result.viewingDataDeleted, 'Could not clean up the test viewing history');
}
