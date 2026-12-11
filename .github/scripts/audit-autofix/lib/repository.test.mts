import { afterEach, describe, expect, it, vi } from 'vitest';

import { canonicalRepo, currentRepo, issuesRepo } from './repository.mts';

describe('currentRepo', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses the workflow repository, else the configured canonical one', () => {
    vi.stubEnv('AUDIT_CANONICAL_REPO', 'owner/canonical');
    vi.stubEnv('GITHUB_REPOSITORY', 'someone/fork');
    expect(currentRepo()).toBe('someone/fork');
    vi.stubEnv('GITHUB_REPOSITORY', '');
    expect(currentRepo()).toBe('owner/canonical');
  });

  it('throws when neither is set', () => {
    vi.stubEnv('AUDIT_CANONICAL_REPO', '');
    vi.stubEnv('GITHUB_REPOSITORY', '');
    expect(canonicalRepo()).toBeUndefined();
    expect(() => currentRepo()).toThrow(
      'Set GITHUB_REPOSITORY or AUDIT_CANONICAL_REPO.',
    );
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
