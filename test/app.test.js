import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const appScript = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function harness(initBootstrap) {
  const elements = new Map();
  function element() {
    const listeners = new Map();
    return {
      listeners, hidden: true, textContent: '', value: '',
      addEventListener(name, callback) { listeners.set(name, callback); },
      setAttribute() {}, append() {}, remove() {}, focus() {}
    };
  }
  const document = {
    activeElement: undefined,
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, element());
      return elements.get(selector);
    }
  };
  const destinations = [];
  const controller = {
    frames: [],
    async wait() {},
    createFrame() {
      const frame = {
        controller, element: element(), prefix: '/~/sj/test/frame/',
        go(url) { destinations.push(url); }
      };
      controller.frames.push(frame);
      return frame;
    }
  };
  vm.runInNewContext(appScript, { document, URL, initBootstrap });
  return {
    controller, destinations,
    status: elements.get('#status'),
    submit(value) {
      elements.get('#address').value = value;
      elements.get('#address-form').listeners.get('submit')({ preventDefault() {} });
    },
    close() { elements.get('#close').listeners.get('click')(); }
  };
}

test('only the latest address opens after slow startup', async () => {
  let release;
  const ready = new Promise(resolve => { release = resolve; });
  const page = harness(() => ready);
  page.submit('example.com');
  page.submit('wikipedia.org');
  release(page.controller);
  await new Promise(setImmediate);
  assert.deepEqual(page.destinations, ['https://wikipedia.org/']);
  assert.equal(page.controller.frames.length, 1);
});

test('a failed startup can be retried and closing cancels pending navigation', async () => {
  let attempts = 0;
  let release;
  const ready = new Promise(resolve => { release = resolve; });
  const page = harness(() => ++attempts === 1 ? Promise.reject(new Error('Startup failed')) : ready);
  page.submit('example.com');
  await new Promise(setImmediate);
  assert.equal(page.status.textContent, 'Startup failed');
  page.submit('example.com');
  page.close();
  release(page.controller);
  await new Promise(setImmediate);
  assert.equal(attempts, 2);
  assert.deepEqual(page.destinations, []);
  assert.equal(page.status.textContent, 'Ready');
});
