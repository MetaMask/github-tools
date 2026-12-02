// Comma separated team slugs, or undefined to keep every team.
export function parseOwnerTeams(
  value: string | undefined,
): string[] | undefined {
  const teams = (value ?? '')
    .split(',')
    .map((team) => team.trim())
    .filter(Boolean);
  return teams.length > 0 ? teams : undefined;
}

// A positive whole number, or undefined to use the default.
export function parseSharedTeamThreshold(
  value: string | undefined,
): number | undefined {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return undefined;
  }
  const threshold = Number(trimmed);
  if (!Number.isInteger(threshold) || threshold < 1) {
    throw new Error('SHARED_TEAM_THRESHOLD must be a positive whole number');
  }
  return threshold;
}
