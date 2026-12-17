import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

// Value after `name` in the command line (`--out file`), or undefined when the flag is absent.
export function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

// Like `argValue`, but a missing flag is an error.
export function requiredArg(name: string): string {
  const value = argValue(name);
  if (!value) {
    throw new Error(`Missing ${name}`);
  }
  return value;
}

// The text of a file, or an empty string when it does not exist.
export function readTextIfExists(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

// Parses a JSON file; a missing or malformed file throws.
export function readJsonFile<Shape>(path: string): Shape {
  return JSON.parse(readFileSync(path, 'utf8')) as Shape;
}

// Parses newline-delimited JSON (one `| tojson` value per line).
export function jsonLines<Shape>(text: string): Shape[] {
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Shape);
}

// Output of `git <args>`; a failing command throws.
export function git(...args: string[]): string {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
}
