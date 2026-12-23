import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'node:http';
import handler from '../../api/index.js';
import { closeDb, initDatabase, setDb } from '../src/db/database.js';

let server;
let baseUrl;

async function jsonRequest(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  setDb(initDatabase(':memory:'));
  server = createServer(handler);
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  closeDb();
});

describe('Vercel Express adapter', () => {
  it('forwards health requests to the existing Express route', async () => {
    const { status, body } = await jsonRequest('/api/index?__api_path=health');

    assert.equal(status, 200);
    assert.equal(body.status, 'ok');
    assert.equal(body.database, 'connected');
  });

  it('preserves query parameters and forwards non-GET requests', async () => {
    const filtered = await jsonRequest(
      '/api/index?__api_path=simulations&mode=FIXED&limit=1'
    );
    assert.equal(filtered.status, 200);
    assert.deepEqual(filtered.body.simulations, []);

    const created = await jsonRequest('/api/index?__api_path=configs', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Adapter Config',
        timing: {
          fixedGreenDuration: 15,
          yellowDuration: 3,
          allRedDuration: 1,
          dynamicMinGreen: 8,
          dynamicMaxGreen: 35,
          starvationThreshold: 38,
        },
      }),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.config.name, 'Adapter Config');
  });

  it('leaves unknown API paths to Express error handling', async () => {
    const { status } = await jsonRequest('/api/index?__api_path=missing-route');

    assert.equal(status, 404);
  });
});
