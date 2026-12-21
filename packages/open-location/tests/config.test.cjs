const test = require('node:test');
const assert = require('node:assert/strict');
const { defaultConfig, resolveConfig, mergeConfig } = require('../build/src/config.js');
const { LocorayError } = require('../build/src/types.js');

const invalid = (fn, match) =>
  assert.throws(fn, (e) => {
    assert.ok(e instanceof LocorayError);
    assert.equal(e.code, 'invalid-argument');
    if (match) assert.match(e.message, match);
    return true;
  });

test('defaults match the docs', () => {
  assert.deepEqual(defaultConfig, {
    desiredAccuracy: 'high', distanceFilter: 50, stopTimeout: 5, stationaryRadius: 150,
    heartbeatInterval: 900, preventSuspend: false, stopOnTerminate: false, startOnBoot: true,
    maxRecords: 1000, maxDaysToPersist: 3, logLevel: 'off', debug: false,
  });
  assert.ok(!('notification' in defaultConfig));
  assert.ok(!('backgroundPermissionRationale' in defaultConfig));
});

test('resolveConfig fills defaults and keeps given values', () => {
  const c = resolveConfig({ distanceFilter: 10, logLevel: 'info' });
  assert.equal(c.distanceFilter, 10);
  assert.equal(c.logLevel, 'info');
  assert.equal(c.stopTimeout, 5);
  assert.deepEqual(resolveConfig({}), defaultConfig);
});

test('undefined counts as not given', () => {
  const c = resolveConfig({ distanceFilter: undefined, notification: undefined });
  assert.equal(c.distanceFilter, 50);
  assert.ok(!('notification' in c));
  const m = mergeConfig(resolveConfig({ distanceFilter: 7 }), { distanceFilter: undefined });
  assert.equal(m.distanceFilter, 7);
});

test('results are deep copies and inputs are not mutated', () => {
  const input = { notification: { title: 'a', text: 'b' } };
  const frozen = JSON.stringify(input);
  const c = resolveConfig(input);
  assert.notEqual(c.notification, input.notification);
  c.notification.title = 'changed';
  assert.equal(JSON.stringify(input), frozen);
  c.distanceFilter = 999;
  assert.equal(defaultConfig.distanceFilter, 50);
  assert.notEqual(resolveConfig({}), defaultConfig);
  const base = resolveConfig(input);
  const merged = mergeConfig(base, { distanceFilter: 1 });
  merged.notification.title = 'x';
  assert.equal(base.notification.title, 'a');
});

test('mergeConfig keeps others and replaces objects as a whole', () => {
  const rationale = { title: 't', message: 'm', positiveAction: 'p', negativeAction: 'n' };
  const base = resolveConfig({ distanceFilter: 20, notification: { title: 'a', text: 'b' }, backgroundPermissionRationale: rationale });
  const m = mergeConfig(base, { notification: { title: 'c', text: 'd' }, stopTimeout: 9 });
  assert.deepEqual(m.notification, { title: 'c', text: 'd' });
  assert.equal(m.distanceFilter, 20);
  assert.equal(m.stopTimeout, 9);
  assert.deepEqual(m.backgroundPermissionRationale, rationale);
});

test('unknown options are errors naming the option', () => {
  invalid(() => resolveConfig({ distanceFilterr: 5 }), /distanceFilterr/);
  invalid(() => mergeConfig(resolveConfig({}), { nope: 1 }), /nope/);
  invalid(() => resolveConfig({ notification: { title: 'a', text: 'b', icon: 'x' } }), /icon/);
  invalid(() => resolveConfig({ backgroundPermissionRationale: { title: 't', message: 'm', positiveAction: 'p', negativeAction: 'n', extra: 1 } }), /extra/);
});

test('input must be a plain object', () => {
  for (const bad of [null, undefined, 5, 'x', [], () => {}]) invalid(() => resolveConfig(bad));
  invalid(() => mergeConfig(resolveConfig({}), null));
  invalid(() => resolveConfig({ notification: 'x' }), /notification/);
  invalid(() => resolveConfig({ notification: null }), /notification/);
});

test('enums and booleans', () => {
  invalid(() => resolveConfig({ desiredAccuracy: 'low' }), /desiredAccuracy.*high.*balanced/);
  invalid(() => resolveConfig({ logLevel: 'debug' }), /logLevel/);
  invalid(() => resolveConfig({ preventSuspend: 1 }), /preventSuspend/);
  invalid(() => resolveConfig({ startOnBoot: null }), /startOnBoot/);
  assert.equal(resolveConfig({ desiredAccuracy: 'balanced' }).desiredAccuracy, 'balanced');
});

test('debug is false, true or always', () => {
  for (const debug of [false, true, 'always']) assert.equal(resolveConfig({ debug }).debug, debug);
  assert.equal(mergeConfig(resolveConfig({ debug: 'always' }), { stopTimeout: 9 }).debug, 'always');
  for (const debug of ['true', 'never', 1, null, {}]) invalid(() => resolveConfig({ debug }), /debug.*true.*false.*'always'/);
});

const ranges = {
  distanceFilter: [0, 10000], stopTimeout: [1, 1440], stationaryRadius: [50, 5000],
  heartbeatInterval: [60, 86400], maxRecords: [1, 100000], maxDaysToPersist: [1, 365],
};
for (const [name, [lo, hi]] of Object.entries(ranges)) {
  test(`range of ${name}`, () => {
    assert.equal(resolveConfig({ [name]: lo })[name], lo);
    assert.equal(resolveConfig({ [name]: hi })[name], hi);
    for (const bad of [lo - 1, hi + 1, NaN, Infinity, -Infinity, null, '5', true])
      invalid(() => resolveConfig({ [name]: bad }), new RegExp(name));
    invalid(() => mergeConfig(resolveConfig({}), { [name]: hi + 1 }), new RegExp(name));
  });
}

test('non-integers allowed except maxRecords', () => {
  assert.equal(resolveConfig({ distanceFilter: 12.5 }).distanceFilter, 12.5);
  assert.equal(resolveConfig({ maxDaysToPersist: 1.5 }).maxDaysToPersist, 1.5);
  invalid(() => resolveConfig({ maxRecords: 10.5 }), /maxRecords/);
});

test('notification and rationale strings', () => {
  invalid(() => resolveConfig({ notification: { title: '  ', text: 'b' } }), /title/);
  invalid(() => resolveConfig({ notification: { title: 'a' } }), /text/);
  invalid(() => resolveConfig({ notification: { title: 'a', text: 5 } }), /text/);
  const full = { title: 't', message: 'm', positiveAction: 'p', negativeAction: 'n' };
  for (const k of Object.keys(full)) {
    invalid(() => resolveConfig({ backgroundPermissionRationale: { ...full, [k]: ' ' } }), new RegExp(k));
    const { [k]: _omit, ...rest } = full;
    invalid(() => resolveConfig({ backgroundPermissionRationale: rest }), new RegExp(k));
  }
});
