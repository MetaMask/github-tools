import * as core from '@actions/core';
import { writeFile } from 'node:fs/promises';
import * as path from 'node:path';

import { createOctokit } from '../shared/octokit.mts';
import { fetchTopology } from '../shared/topology.mts';
import type { Topology } from '../shared/topology.mts';
import { classifyPullRequests } from './classify-pull-requests.mts';
import { fetchDependabotPullRequests } from './github-api.mts';
import { buildSlackPayload } from './slack-payload.mts';
import { parseOwnerTeams, parseSharedTeamThreshold } from './teams.mts';

/**
 * Builds the Slack payload for the open Dependabot PRs and writes it, with the
 * step outputs, for the workflow to post.
 */
async function main(): Promise<void> {
  const environment = process.env;
  const repository = environment.GITHUB_REPOSITORY;
  const maintainerTeam = environment.MAINTAINER_TEAM;
  const githubToken = environment.GH_TOKEN;
  const planningToken = environment.PLANNING_TOKEN;
  if (!repository || !maintainerTeam || !githubToken || !planningToken) {
    throw new Error(
      'GITHUB_REPOSITORY, MAINTAINER_TEAM, GH_TOKEN and PLANNING_TOKEN are required',
    );
  }

  const pullRequests = await fetchDependabotPullRequests(
    createOctokit(githubToken),
    repository,
  );
  if (pullRequests.length === 0) {
    core.info('No open Dependabot pull requests to report.');
    core.setOutput('has-prs', false);
    return;
  }

  const grouped = classifyPullRequests(pullRequests, {
    ownerTeams: parseOwnerTeams(environment.OWNER_TEAMS),
    sharedTeamThreshold:
      parseSharedTeamThreshold(environment.SHARED_TEAM_THRESHOLD) ?? 5,
  });

  let topology: Topology = {};
  try {
    topology = await fetchTopology(createOctokit(planningToken));
  } catch (error) {
    core.warning(
      `Could not read topology.json, posting without Slack tags: ${String(error)}`,
    );
  }

  const payload = buildSlackPayload(grouped, topology, {
    maintainerTeam,
    repository,
    guideUrl: environment.GUIDE_URL?.trim(),
    note: environment.REMINDER_NOTE?.trim(),
  });
  const payloadPath = path.join(
    environment.RUNNER_TEMP ?? '.',
    'dependabot-reminder-payload.json',
  );
  await writeFile(payloadPath, JSON.stringify(payload));
  core.setOutput('has-prs', true);
  core.setOutput('payload-path', payloadPath);
}

try {
  await main();
} catch (error) {
  core.setFailed(error instanceof Error ? error.message : String(error));
}
