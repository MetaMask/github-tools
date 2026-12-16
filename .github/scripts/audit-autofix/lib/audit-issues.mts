import { jsonLines } from '../../shared/cli.mts';
import { ghApi } from '../../shared/gh-api.mts';
import { auditIssueFilter } from './audit-autofix.mts';

// The open audit bot issues of `repo`, each mapped by the jq `projection`.
export function fetchAuditIssues<Shape>(
  repo: string,
  projection: string,
): Shape[] {
  return jsonLines<Shape>(
    ghApi(`/repos/${repo}/issues?state=open&per_page=100`, {
      paginate: true,
      jq: auditIssueFilter(`${projection} | tojson`),
    }),
  );
}

export function openAuditIssueNumbers(repo: string): Set<number> {
  return new Set(fetchAuditIssues<number>(repo, '.number'));
}
