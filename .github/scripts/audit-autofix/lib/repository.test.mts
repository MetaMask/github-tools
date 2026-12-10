import { afterEach, describe, expect, it } from 'vitest';

import { CANONICAL_REPO, currentRepo, issuesRepo } from './repository.mts';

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

describe('issuesRepo', () => {
  const original = process.env.ISSUES_REPO;
  afterEach(() => {
    if (original === undefined) {
      delete process.env.ISSUES_REPO;
    } else {
      process.env.ISSUES_REPO = original;
    }
  });

  it('uses ISSUES_REPO when it is set, else the fallback', () => {
    process.env.ISSUES_REPO = 'upstream/repo';
    expect(issuesRepo('fork/repo')).toBe('upstream/repo');
    process.env.ISSUES_REPO = '';
    expect(issuesRepo('fork/repo')).toBe('fork/repo');
    delete process.env.ISSUES_REPO;
    expect(issuesRepo('fork/repo')).toBe('fork/repo');
  });
});
