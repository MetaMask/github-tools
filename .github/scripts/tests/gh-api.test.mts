import { describe, expect, it } from 'vitest';

import { headRefFilter } from '../shared/gh-api.mts';

describe('headRefFilter', () => {
  it('selects by head branch and applies the projection', () => {
    expect(headRefFilter('audit-autofix', '{number} | tojson')).toBe(
      '.[] | select(.head.ref == "audit-autofix" and .head.repo.full_name == .base.repo.full_name) | {number} | tojson',
    );
  });
});
