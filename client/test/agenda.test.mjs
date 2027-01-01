import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inLanes, weekStart } from '../src/modules/booking/agenda.ts';
import { minuteOn } from '../src/modules/booking/timezone.ts';

test('weeks start on Monday, across month and year ends', () => {
  assert.equal(weekStart('2027-01-04'), '2027-01-04');
  assert.equal(weekStart('2027-01-10'), '2027-01-04');
  assert.equal(weekStart('2027-01-01'), '2026-12-28');
});

test('minuteOn places an appointment on its business-zone day, including one that crosses midnight', () => {
  const start = Date.parse('2027-01-04T18:00:00Z'), end = Date.parse('2027-01-04T19:00:00Z'); // 23:30 to 00:30 IST
  const on = date => [minuteOn(date, start, 'Asia/Kolkata'), minuteOn(date, end, 'Asia/Kolkata')];
  assert.deepEqual(on('2027-01-04'), [1410, 1440]);
  assert.deepEqual(on('2027-01-05'), [0, 30]);
  assert.deepEqual(on('2027-01-06'), [0, 0]);
});

test('only overlapping appointments share the width of a slot', () => {
  const lanes = inLanes([{ from: 0, to: 60 }, { from: 30, to: 90 }, { from: 60, to: 120 }, { from: 120, to: 180 }]);
  assert.deepEqual(lanes.map(({ lane, lanes }) => [lane, lanes]), [[0, 2], [1, 2], [0, 2], [0, 1]]);
});
