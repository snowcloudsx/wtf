import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createTrafficLimiter } from '../src/traffic-limit.js';

function socket() {
  const value = new EventEmitter();
  value.bytesWritten = 0;
  value.destroyed = false;
  value.destroy = () => { value.destroyed = true; value.emit('close'); };
  return value;
}

test('Wisp connection and outgoing byte limits close excessive traffic', () => {
  const limiter = createTrafficLimiter({ perIpConnections: 1, totalConnections: 2, bytesPerIpHour: 10 });
  try {
    const first = socket();
    assert.equal(limiter.accept(first, 'client-a'), true);
    assert.equal(limiter.accept(socket(), 'client-a'), false);
    first.bytesWritten = 11;
    limiter.sample();
    assert.equal(first.destroyed, true);
    assert.equal(limiter.accept(socket(), 'client-a'), false);
    assert.equal(limiter.accept(socket(), 'client-b'), true);
  } finally {
    limiter.stop();
  }
});
