import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createOctokit } from '../shared/octokit.mts';
import { fetchTopology } from '../shared/topology.mts';
import type { Topology } from '../shared/topology.mts';
import { classifyPullRequests } from './classify.mts';
import { fetchDependabotPullRequests } from './github-api.mts';
import { buildSlackPayload } from './slack-payload.mts';
import { parseOwnerTeams, parseSharedTeamThreshold } from './teams.mts';

async function main(environment: NodeJS.ProcessEnv): Promise<void> {
  const repository = environment.GITHUB_REPOSITORY;
  const maintainerTeam = environment.MAINTAINER_TEAM;
  const githubToken = environment.GH_TOKEN;
  const planningToken = environment.PLANNING_TOKEN;
  const outputPath = environment.GITHUB_OUTPUT;
  if (
    !repository ||
    !maintainerTeam ||
    !githubToken ||
    !planningToken ||
    !outputPath
  ) {
    throw new Error(
      'GITHUB_REPOSITORY, MAINTAINER_TEAM, GH_TOKEN, PLANNING_TOKEN and GITHUB_OUTPUT are required',
    );
  }

  const pullRequests = await fetchDependabotPullRequests(
    createOctokit(githubToken),
    repository,
  );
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
    topology = await fetchTopology(createOctokit(planningToken));
  } catch (error) {
    console.log(
      `::warning::Could not read topology.json, posting without Slack tags: ${String(error)}`,
    );
  }

  const payload = buildSlackPayload(reminder, topology, {
    maintainerTeam,
    repository,
    guideUrl: environment.GUIDE_URL?.trim(),
    note: environment.REMINDER_NOTE?.trim(),
  });
  const payloadPath = join(
    environment.RUNNER_TEMP ?? '.',
    'dependabot-reminder-payload.json',
  );
  await writeFile(payloadPath, JSON.stringify(payload));
  await appendFile(outputPath, `has-prs=true\npayload-path=${payloadPath}\n`);
}

main(process.env).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
