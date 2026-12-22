import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GitHub, pickFiles } from '../src/github.ts';
import type { Repo } from '../src/github.ts';
import { signals } from '../src/signals.ts';
import { assess, buildPrompt, validate } from '../src/assess.ts';

const repo = (over: Partial<Repo> = {}): Repo => ({
  name: 'orders-api', description: 'Order service', language: 'TypeScript', stars: 3, pushedAt: '2026-12-01T10:00:00Z',
  languages: { TypeScript: 9000, Shell: 1000 },
  paths: ['README.md', 'package.json', 'tsconfig.json', 'src/orders.ts', 'test/orders.test.ts', '.github/workflows/ci.yml'],
  files: [{ path: 'src/orders.ts', text: 'export async function createOrder() { /* uses redis */ }' }],
  ...over,
});

test('pickFiles favours README, manifests, a test and the largest source files', () => {
  const tree = [
    { path: 'README.md', type: 'blob', size: 900 },
    { path: 'package.json', type: 'blob', size: 400 },
    { path: 'node_modules/x/index.js', type: 'blob', size: 90_000 },
    { path: 'src/big.ts', type: 'blob', size: 9_000 },
    { path: 'src/small.ts', type: 'blob', size: 200 },
    { path: 'test/big.test.ts', type: 'blob', size: 3_000 },
    { path: 'src', type: 'tree' },
  ];
  const picked = pickFiles(tree);
  assert.deepEqual(picked.slice(0, 3), ['README.md', 'package.json', 'test/big.test.ts']);
  assert.ok(picked.indexOf('src/big.ts') < picked.indexOf('src/small.ts'));
  assert.ok(!picked.some((p) => p.includes('node_modules')));
});

test('GitHub client skips forks and archived repos', async () => {
  const responses: Record<string, unknown> = {
    '/users/dev/repos?per_page=100&sort=pushed': [
      { name: 'mine', description: null, language: 'Go', stargazers_count: 1, pushed_at: '2026-12-01', fork: false, archived: false, default_branch: 'main' },
      { name: 'forked', description: null, language: 'Go', stargazers_count: 0, pushed_at: '2026-12-02', fork: true, archived: false, default_branch: 'main' },
      { name: 'old', description: null, language: 'Go', stargazers_count: 0, pushed_at: '2020-01-01', fork: false, archived: true, default_branch: 'main' },
    ],
    '/repos/dev/mine/languages': { Go: 5000 },
    '/repos/dev/mine/git/trees/main?recursive=1': { tree: [{ path: 'main.go', type: 'blob', size: 100 }] },
  };
  const fake = async (url: string) => {
    const key = url.replace('https://api.github.com', '');
    if (url.startsWith('https://raw.githubusercontent.com/')) return new Response('package main');
    return key in responses ? Response.json(responses[key]) : new Response('', { status: 404 });
  };
  const repos = await new GitHub(fake, undefined).repos('dev');
  assert.deepEqual(repos.map((r) => r.name), ['mine']);
  assert.equal(repos[0].files[0].text, 'package main');
});

test('signals measure languages, tests, CI and CV skills not seen in the code', () => {
  const s = signals([repo(), repo({ name: 'scripts', languages: { Python: 10000 }, paths: ['run.py'], files: [] })],
    'Skills: TypeScript, Python, Kubernetes, Redis');
  assert.deepEqual(s.languages.map((l) => l.name), ['Python', 'TypeScript', 'Shell']);
  assert.deepEqual(s.withTests, ['orders-api']);
  assert.deepEqual(s.withCI, ['orders-api']);
  assert.deepEqual(s.cvSkillsNotSeenInCode, ['kubernetes']);
});

test('prompt stays inside its budget', () => {
  const big = repo({ files: Array.from({ length: 50 }, (_, i) => ({ path: `src/f${i}.ts`, text: 'x'.repeat(5000) })) });
  const p = buildPrompt('Backend engineer', 'cv', [big], signals([big], 'cv'), 30_000);
  assert.ok(p.length <= 30_000);
  assert.match(p, /## orders-api\/src\/f0\.ts/);
});

const good = {
  summary: 'Solid TypeScript backend work with tests and CI.',
  skills: [{ name: 'TypeScript', level: 'strong', evidence: ['orders-api/src/orders.ts'] }],
  strengths: ['Tests and CI on the main service'],
  gaps: ['Kubernetes is on the CV but not in the code'],
  questions: [{ question: 'How would you make createOrder idempotent?', why: 'No idempotency key in src/orders.ts' }],
};

test('validate rejects bad levels and evidence the model never saw', () => {
  const known = new Set(['orders-api/src/orders.ts']);
  assert.deepEqual(validate(good, known), []);
  const bad = { ...good, skills: [{ name: 'Go', level: 'expert', evidence: ['other/main.go'] }] };
  assert.deepEqual(validate(bad, known), [
    'skills[0].level must be basic, working or strong',
    'skills[0] cites other/main.go, which was not in the excerpts',
  ]);
});

test('assess retries once with the errors, then succeeds', async () => {
  const prompts: string[] = [];
  const replies = ['Here you go: {"summary": ""}', `Sure.\n${JSON.stringify(good)}`];
  const model = async (_s: string, p: string) => { prompts.push(p); return replies.shift() ?? ''; };
  const r = repo();
  const result = await assess(model, 'Backend engineer', 'cv', [r], signals([r], 'cv'));
  assert.equal(result.skills[0].level, 'strong');
  assert.match(prompts[1], /previous reply was rejected[\s\S]*summary must be a non-empty string/);
});

test('assess gives up after two invalid replies', async () => {
  const r = repo();
  await assert.rejects(assess(async () => 'not json', 'role', 'cv', [r], signals([r], 'cv')), /valid assessment/);
});
