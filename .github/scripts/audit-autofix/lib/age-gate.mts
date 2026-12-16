// Package names Yarn reported as quarantined by `npmMinimalAgeGate` (YN0016), in first-seen order.
export function parseQuarantined(output: string): string[] {
  const names = new Set<string>();
  for (const match of output.matchAll(
    /YN0016:\s*│?\s*(@?[^@\s]+(?:\/[^@\s]+)?)@npm:\S+: All versions satisfying/gu,
  )) {
    if (match[1] !== undefined) {
      names.add(match[1]);
    }
  }
  return [...names];
}

// A list item: bare, or in single or double quotes, with an optional trailing comment.
function listItem(text: string): string | undefined {
  const item = /^(?:'([^']*)'|"([^"]*)"|([^\s#,]+))/u.exec(text.trim());
  return item ? (item[1] ?? item[2] ?? item[3]) : undefined;
}

// Entries of the `npmPreapprovedPackages` list in a `.yarnrc.yml`: a block list (indented or
// not) or a flow list (`[a, b]`, possibly over several lines).
export function parsePreapproved(yarnrc: string): string[] {
  const lines = yarnrc.split(/\r?\n/u);
  const start = lines.findIndex((line) =>
    line.startsWith('npmPreapprovedPackages:'),
  );
  if (start === -1) {
    return [];
  }

  const inline = (lines[start] ?? '')
    .slice('npmPreapprovedPackages:'.length)
    .replace(/\s+#.*$/u, '')
    .trim();
  if (inline.startsWith('[')) {
    // Flow list: gather text up to the closing bracket.
    let text = inline;
    for (
      let next = start + 1;
      !text.includes(']') && next < lines.length;
      next++
    ) {
      text += ` ${(lines[next] ?? '').replace(/\s+#.*$/u, '')}`;
    }
    return text
      .slice(1, text.includes(']') ? text.indexOf(']') : undefined)
      .split(',')
      .map(listItem)
      .filter((entry): entry is string => entry !== undefined);
  }

  const entries: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const item = /^\s*-\s+(.*)$/u.exec(line);
    if (item) {
      const entry = listItem(item[1] ?? '');
      if (entry !== undefined) {
        entries.push(entry);
      }
    } else if (!/^\s*(#.*)?$/u.test(line)) {
      break;
    }
  }
  return entries;
}

// Value for `YARN_NPM_PREAPPROVED_PACKAGES`. The variable replaces the
// `.yarnrc.yml` list instead of extending it, so the existing entries are
// repeated. Yarn reads it as a comma-separated list.
export function buildPreapprovedEnv(
  existing: string[],
  extra: string[],
): string {
  return [...new Set([...existing, ...extra])].join(',');
}

export type CommandResult = {
  status: number | null;
  stdout: string;
  stderr: string;
};

export type BypassOptions = {
  /** Runs the command once; `preapproved` is the `YARN_NPM_PREAPPROVED_PACKAGES` value, or undefined for none. */
  run: (preapproved: string | undefined) => CommandResult;
  existing: string[];
  /** Packages allowed to be bypassed; any other quarantined package stops the run. */
  allowed?: string[] | undefined;
  /** Packages approved from the first run. */
  preapprove?: string[] | undefined;
  maxRounds: number;
  info: (message: string) => void;
  warn: (message: string) => void;
};

export type BypassOutcome = {
  exitCode: number;
  bypassed: string[];
  /** True when the command succeeded, so `bypassed` really was needed. */
  succeeded: boolean;
};

// Runs a command and, while Yarn reports quarantined packages, preapproves
// them and retries. Exit codes: the command's own, 1 when quarantine persists,
// 2 when a quarantined package is not in `allowed`.
export function runWithBypass({
  run,
  existing,
  allowed,
  preapprove = [],
  maxRounds,
  info,
  warn,
}: BypassOptions): BypassOutcome {
  const bypassed = [...preapprove];

  for (let round = 0; round <= maxRounds; round++) {
    const result = run(
      bypassed.length > 0 ? buildPreapprovedEnv(existing, bypassed) : undefined,
    );
    const quarantined = parseQuarantined(`${result.stdout}\n${result.stderr}`);

    if (result.status === 0 || quarantined.length === 0) {
      if (bypassed.length > 0) {
        info(`\nAge gate bypassed for: ${bypassed.join(', ')}`);
      }
      return {
        exitCode: result.status ?? 1,
        bypassed,
        succeeded: result.status === 0,
      };
    }

    const refused = allowed
      ? quarantined.filter((name) => !allowed.includes(name))
      : [];
    if (refused.length > 0) {
      warn(`\nQuarantined but not allowed to bypass: ${refused.join(', ')}`);
      return { exitCode: 2, bypassed, succeeded: false };
    }

    const added = quarantined.filter((name) => !bypassed.includes(name));
    if (added.length === 0) {
      warn('\nStill quarantined after preapproval; stopping.');
      return { exitCode: 1, bypassed, succeeded: false };
    }
    bypassed.push(...added);
    info(`\nRetrying with age gate bypassed for: ${added.join(', ')}`);
  }

  warn(`\nStill quarantined after ${maxRounds} rounds.`);
  return { exitCode: 1, bypassed, succeeded: false };
}
