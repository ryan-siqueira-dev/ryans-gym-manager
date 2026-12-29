import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('ativa a atualização com abas abertas somente após baixar todos os arquivos', async () => {
  const events = {};
  let ready = false;
  let activations = 0;
  runInNewContext(await readFile('src/worker.js', 'utf8'), {
    importScripts() {},
    self: {
      addEventListener(name, handler) { events[name] = handler; },
      skipWaiting() { activations++; },
    },
    shell: ['https://example.org/index.html'], version: 'test', Request,
    caches: { async open() {
      return { async addAll() { if (!ready) throw new Error('offline'); } };
    } },
  });
  const install = () => new Promise(resolve => events.install({ waitUntil: resolve }));
  await assert.rejects(install(), /offline/);
  assert.equal(activations, 0);
  ready = true;
  await install();
  assert.equal(activations, 1);
});
