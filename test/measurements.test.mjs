import test from 'node:test';
import assert from 'node:assert/strict';
import { saveMeasurement } from '../src/measurements.ts';

const today = '2026-06-10';
const history = [{ date: '2026-06-01', waist: 80, arm: 31 }];
function save(values, editing = null) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ date: today, ...values })) data.set(key, value);
  return saveMeasurement(history, editing, data, today);
}

test('saves only filled regions and accepts decimal commas', () => {
  assert.deepEqual(save({ waist: '79,5', calf: '33.2', arm: '' }),
    [...history, { date: today, waist: 79.5, calf: 33.2 }]);
});

test('editing can change date and clear individual measurements', () => {
  assert.deepEqual(save({ waist: '78', arm: '' }, history[0].date), [{ date: today, waist: 78 }]);
  assert.equal(history[0].arm, 31);
});

test('rejects duplicate, future and invalid dates', () => {
  for (const date of [history[0].date, '2026-06-11', '2026-02-30', '2025-13-01', '']) {
    assert.throws(() => save({ date, hip: '95' }), /data/);
  }
});

test('requires at least one measurement and rejects invalid values', () => {
  assert.throws(() => save({ thigh: ' ' }), /ao menos/);
  for (const chest of ['0', '-2', '1e4', '0xff', '90cm', '1,2,3']) {
    assert.throws(() => save({ chest, abdomen: '80' }), /peito/);
  }
});
