// Facts we can establish from the code without a model. They anchor the assessment and
// let reviewers check its claims.

import type { Repo } from './github.ts';

export type Signals = {
  languages: { name: string; share: number }[];
  repos: number;
  withTests: string[];
  withCI: string[];
  withTypes: string[];
  lastActive: string | null;
  cvClaimsWithoutEvidence: string[];
};

const KNOWN_SKILLS = ['python', 'typescript', 'javascript', 'go', 'rust', 'java', 'kotlin', 'php', 'ruby', 'swift', 'dart',
  'react', 'next.js', 'vue', 'angular', 'django', 'fastapi', 'flask', 'laravel', 'express', 'nestjs', 'flutter',
  'postgresql', 'mysql', 'mongodb', 'redis', 'docker', 'kubernetes', 'terraform', 'graphql'];

export function signals(repos: Repo[], cv: string): Signals {
  const bytes: Record<string, number> = {};
  for (const r of repos) for (const [lang, n] of Object.entries(r.languages)) bytes[lang] = (bytes[lang] ?? 0) + n;
  const total = Object.values(bytes).reduce((a, b) => a + b, 0) || 1;
  const languages = Object.entries(bytes).sort((a, b) => b[1] - a[1])
    .map(([name, n]) => ({ name, share: Math.round((n / total) * 100) / 100 }));

  const has = (r: Repo, re: RegExp) => r.paths.some((p) => re.test(p));
  const corpus = repos.flatMap((r) => [r.name, r.description ?? '', r.language ?? '', ...Object.keys(r.languages), ...r.paths, ...r.files.map((f) => f.text)])
    .join('\n').toLowerCase();
  const claimed = KNOWN_SKILLS.filter((s) => new RegExp(`(^|[^a-z])${s.replace('.', '\\.')}([^a-z]|$)`, 'i').test(cv));

  return {
    languages,
    repos: repos.length,
    withTests: repos.filter((r) => has(r, /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$|_test\.(go|py)$/)).map((r) => r.name),
    withCI: repos.filter((r) => has(r, /^\.github\/workflows\/|^\.gitlab-ci\.yml$|^\.circleci\//)).map((r) => r.name),
    withTypes: repos.filter((r) => has(r, /tsconfig\.json$|\.tsx?$|py\.typed$|mypy\.ini$/)).map((r) => r.name),
    lastActive: repos.map((r) => r.pushedAt).sort().at(-1) ?? null,
    cvClaimsWithoutEvidence: claimed.filter((s) => !corpus.includes(s.replace('next.js', 'next'))),
  };
}
