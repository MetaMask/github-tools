import { realpathSync } from 'node:fs';
import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fetchTopology } from '../shared/topology.mts';
import type { Topology } from '../shared/topology.mts';
import { classifyPullRequests } from './classify.mts';
import { fetchDependabotPullRequests } from './github-api.mts';
import { buildSlackPayload } from './slack-payload.mts';
import { parseOwnerTeams, parseSharedTeamThreshold } from './teams.mts';

export async function main(environment: NodeJS.ProcessEnv): Promise<void> {
  const repository = environment.GITHUB_REPOSITORY;
  const fallbackTeam = environment.FALLBACK_TEAM;
  const planningToken = environment.PLANNING_TOKEN;
  const outputPath = environment.GITHUB_OUTPUT;
  if (!repository || !fallbackTeam || !planningToken || !outputPath) {
    throw new Error(
      'GITHUB_REPOSITORY, FALLBACK_TEAM, PLANNING_TOKEN and GITHUB_OUTPUT are required',
    );
  }

  const pullRequests = await fetchDependabotPullRequests(repository, {
    environment,
  });
  if (pullRequests.length === 0) {
    console.log('No open Dependabot pull requests to report.');
    await appendFile(outputPath, 'has-prs=false\n');
    return;
  }

  const reminder = classifyPullRequests(pullRequests, {
    ownerTeams: parseOwnerTeams(environment.OWNER_TEAMS),
    sharedTeamThreshold:
      parseSharedTeamThreshold(environment.SHARED_TEAM_THRESHOLD) ?? 5,
  });

  // Tags are optional, so the message still goes out without them.
  let topology: Topology = {};
  try {
    topology = await fetchTopology({
      ref: environment.TOPOLOGY_REF?.trim() ? environment.TOPOLOGY_REF : 'main',
      gh: { environment, token: planningToken },
    });
  } catch (error) {
    console.log(
      `::warning::Could not read topology.json, posting without Slack tags: ${String(error)}`,
    );
  }

  const payload = buildSlackPayload(reminder, topology, {
    fallbackTeam,
    repository,
    guideUrl: environment.GUIDE_URL?.trim(),
  });
  const payloadPath = join(
    environment.RUNNER_TEMP ?? '.',
    'dependabot-reminder-payload.json',
  );
  await writeFile(payloadPath, JSON.stringify(payload));
  await appendFile(outputPath, `has-prs=true\npayload-path=${payloadPath}\n`);
}

// Real paths, so starting it through a symlinked directory still runs it.
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  main(process.env).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
