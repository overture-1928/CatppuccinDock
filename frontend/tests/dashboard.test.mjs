import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogSchema, dashboardSchema } from '../src/features/widgets/contracts.ts';

const valid = {
  name: 'Example', module_name: 'Example', module: 'example', version: 1,
  schema_version: 1, size: [4, 3], connections: null, sources: null,
  options: { properties: { refresh_interval: { type: 'integer', default: 60, minimum: 10 } } },
};

test('a broken widget schema cannot hide the rest of the catalog', () => {
  const parsed = catalogSchema.parse({
    'example.status': valid,
    'example.invalid': { ...valid, size: [20, 2] },
    'unrelated.status': valid,
    'example.unknown': { ...valid, options: { properties: { bad: { type: 'script' } } } },
  });
  assert.deepEqual(Object.keys(parsed), ['example.status']);
  assert.equal(parsed['example.status'].options.properties.refresh_interval.default, 60);
});

test('nested settings resolve local Pydantic references and reject recursive and remote references', () => {
  const options = {
    $defs: { Filters: { type: 'object', properties: { names: { type: 'array', items: { type: 'string', enum: ['a', 'b'] } } } } },
    properties: { filters: { $ref: '#/$defs/Filters' } },
  };
  const result = catalogSchema.parse({ 'example.good': { ...valid, options } });
  assert.deepEqual(result['example.good'].options.properties.filters, options.$defs.Filters);
  for (const $ref of ['https://example.invalid/schema', '#/$defs/Recursive']) {
    const invalid = { $defs: { Recursive: { $ref } }, properties: { bad: { $ref } } };
    assert.deepEqual(Object.keys(catalogSchema.parse({ 'example.bad': { ...valid, options: invalid } })), []);
  }
});

test('layouts need a revision, tab contents and structured widget data', () => {
  assert.equal(dashboardSchema.safeParse({ widgets: [] }).success, false);
  assert.equal(dashboardSchema.safeParse({ revision: 'old', widgets: [{}] }).success, false);
  assert.equal(dashboardSchema.safeParse({ revision: 'a'.repeat(64), widgets: [] }).success, true);
});
