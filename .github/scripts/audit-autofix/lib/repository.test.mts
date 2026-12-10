import { afterEach, describe, expect, it } from 'vitest';

import { CANONICAL_REPO, currentRepo } from './repository.mts';

describe('currentRepo', () => {
  const original = process.env.GITHUB_REPOSITORY;
  afterEach(() => {
    if (original === undefined) {
      delete process.env.GITHUB_REPOSITORY;
    } else {
      process.env.GITHUB_REPOSITORY = original;
    }
  });

  it('uses the workflow repository, else the canonical one', () => {
    process.env.GITHUB_REPOSITORY = 'someone/fork';
    expect(currentRepo()).toBe('someone/fork');
    process.env.GITHUB_REPOSITORY = '';
    expect(currentRepo()).toBe(CANONICAL_REPO);
    delete process.env.GITHUB_REPOSITORY;
    expect(currentRepo()).toBe(CANONICAL_REPO);
  });
});
