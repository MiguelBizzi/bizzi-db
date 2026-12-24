import { expect, test } from 'bun:test';
import { environmentBadge } from './environmentBadge';

test('production is a rose PROD badge; the others keep their look', () => {
  expect(environmentBadge('production')).toEqual({ label: 'PROD', className: 'bg-rose-500/10 text-rose-400 border-rose-500/30' });
  expect(environmentBadge('staging')).toEqual({ label: 'staging', className: 'bg-amber-500/10 text-amber-400 border-amber-500/30' });
  expect(environmentBadge('development')).toEqual({ label: 'development', className: 'bg-blue-500/10 text-blue-400 border-blue-500/30' });
});
