// Decides whether a Dependabot pull request may be merged automatically.
// Uses only Node built-ins so it can run without installing dependencies.
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ECOSYSTEM = 'npm_and_yarn';
const REQUIRED_CHECK = 'ci-gate';
const ACCEPTED_AUTHORS = new Set(['dependabot[bot]', 'app/dependabot']);
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

function parse(version) {
  const match = typeof version === 'string' ? VERSION.exec(version) : null;
  return match ? match.slice(1).map(Number) : null;
}

export function classify(prev, next) {
  const from = parse(prev);
  const to = parse(next);
  if (!from || !to) return null;
  if (to[0] !== from[0]) return to[0] > from[0] ? 'major' : null;
  if (to[1] !== from[1]) return to[1] > from[1] ? 'minor' : null;
  return to[2] > from[2] ? 'patch' : null;
}

function dependencyReason(dependency) {
  if (dependency === null || typeof dependency !== 'object') return 'invalid dependency entry';
  const { dependencyName: name, prevVersion, newVersion } = dependency;
  const change = `${prevVersion} -> ${newVersion}`;
  const kind = classify(prevVersion, newVersion);
  if (kind === null) return `${name}: unreadable or non-increasing version change ${change}`;
  if (kind === 'major') return `${name}: major update ${change}`;
  const [major, minor] = parse(prevVersion);
  if (major === 0 && minor === 0) return `${name}: 0.0.x update ${change}`;
  if (major === 0 && kind === 'minor') return `${name}: minor update on 0.x ${change}`;
  return null;
}

export function evaluate({ ecosystem, dependencies, commitAuthors, requiredChecks } = {}) {
  const reasons = [];
  if (ecosystem !== ECOSYSTEM) reasons.push(`ecosystem is ${ecosystem}, expected ${ECOSYSTEM}`);

  if (!Array.isArray(dependencies) || dependencies.length === 0) {
    reasons.push('no updated dependencies listed');
  } else {
    for (const dependency of dependencies) {
      const reason = dependencyReason(dependency);
      if (reason) reasons.push(reason);
    }
  }

  if (!Array.isArray(commitAuthors) || commitAuthors.length === 0) {
    reasons.push('no commit authors listed');
  } else {
    for (const author of commitAuthors) {
      if (!ACCEPTED_AUTHORS.has(author)) reasons.push(`commit author ${author} is not Dependabot`);
    }
  }

  if (!Array.isArray(requiredChecks) || !requiredChecks.includes(REQUIRED_CHECK)) {
    reasons.push(`base branch does not require the ${REQUIRED_CHECK} check`);
  }

  return { eligible: reasons.length === 0, reasons };
}

function readJson(name) {
  try {
    return { value: JSON.parse(process.env[name] ?? '') };
  } catch (error) {
    return { error: `${name} is not valid JSON: ${error.message}` };
  }
}

function main() {
  const dependencies = readJson('UPDATED_DEPENDENCIES_JSON');
  const authors = readJson('COMMIT_AUTHORS_JSON');
  const requiredChecks = readJson('REQUIRED_CHECKS_JSON');
  const inputErrors = [dependencies.error, authors.error, requiredChecks.error].filter(Boolean);
  const { eligible, reasons } = inputErrors.length
    ? { eligible: false, reasons: inputErrors }
    : evaluate({
        ecosystem: process.env.PACKAGE_ECOSYSTEM,
        dependencies: dependencies.value,
        commitAuthors: authors.value,
        requiredChecks: requiredChecks.value,
      });

  for (const reason of reasons) console.log(reason);
  const line = `eligible=${eligible}`;
  console.log(line);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
