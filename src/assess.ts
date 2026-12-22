// Turn code, CV and signals into a structured assessment, validated against the schema.

import type { Repo } from './github.ts';
import type { Signals } from './signals.ts';

export type Level = 'basic' | 'working' | 'strong';
export type Assessment = {
  summary: string;
  skills: { name: string; level: Level; evidence: string[] }[];
  strengths: string[];
  gaps: string[];
  questions: { question: string; why: string }[];
};
export type Model = (system: string, prompt: string) => Promise<string>;

const SYSTEM = `You are a senior engineer assessing a candidate for a technical role.
Judge from the code first and the CV second. Every skill must cite evidence as "repo/path" from the excerpts.
If the CV lists a skill the code does not show, mention it under gaps rather than skills.
Questions must probe specific things you saw (or did not see) in the code.
Reply with one JSON object only, matching:
{"summary": string, "skills": [{"name": string, "level": "basic"|"working"|"strong", "evidence": [string]}],
 "strengths": [string], "gaps": [string], "questions": [{"question": string, "why": string}]}`;

export function buildPrompt(role: string, cv: string, repos: Repo[], s: Signals, budget = 60_000): string {
  const head = [
    `# Role\n${role}`,
    `# CV\n${cv.slice(0, 8_000)}`,
    `# Measured signals\n${JSON.stringify(s, null, 2)}`,
    '# Code excerpts',
  ].join('\n\n');
  let body = '';
  for (const r of repos) {
    for (const f of r.files) {
      const part = `\n\n## ${r.name}/${f.path}\n\`\`\`\n${f.text}\n\`\`\``;
      if (head.length + body.length + part.length > budget) return head + body;   // stay inside the context budget
      body += part;
    }
  }
  return head + body;
}

/** Returns a list of problems; empty means the object matches the assessment schema. */
export function validate(a: unknown, knownPaths: Set<string>): string[] {
  const errors: string[] = [];
  const x = a as Assessment;
  if (!x || typeof x !== 'object') return ['not an object'];
  if (typeof x.summary !== 'string' || !x.summary.trim()) errors.push('summary must be a non-empty string');
  for (const key of ['skills', 'strengths', 'gaps', 'questions'] as const) {
    if (!Array.isArray(x[key])) errors.push(`${key} must be an array`);
  }
  if (errors.length) return errors;
  x.skills.forEach((s, i) => {
    if (typeof s.name !== 'string') errors.push(`skills[${i}].name must be a string`);
    if (!['basic', 'working', 'strong'].includes(s.level)) errors.push(`skills[${i}].level must be basic, working or strong`);
    if (!Array.isArray(s.evidence) || !s.evidence.length) errors.push(`skills[${i}] needs evidence`);
    else for (const e of s.evidence) if (!knownPaths.has(e)) errors.push(`skills[${i}] cites ${e}, which was not in the excerpts`);
  });
  x.questions.forEach((q, i) => {
    if (typeof q.question !== 'string' || typeof q.why !== 'string') errors.push(`questions[${i}] needs question and why`);
  });
  return errors;
}

export function parseJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('model reply had no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

/** Ask the model; if the reply breaks the schema or cites files it never saw, show it the errors once. */
export async function assess(model: Model, role: string, cv: string, repos: Repo[], s: Signals): Promise<Assessment> {
  const known = new Set(repos.flatMap((r) => r.files.map((f) => `${r.name}/${f.path}`)));
  let prompt = buildPrompt(role, cv, repos, s);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const reply = await model(SYSTEM, prompt);
    let parsed: unknown;
    let errors: string[];
    try {
      parsed = parseJson(reply);
      errors = validate(parsed, known);
    } catch (e) {
      errors = [(e as Error).message];
    }
    if (!errors.length) return parsed as Assessment;
    prompt += `\n\n# Your previous reply was rejected\n${errors.map((e) => `- ${e}`).join('\n')}\nReply again with corrected JSON only.`;
  }
  throw new Error('the model did not produce a valid assessment');
}

export function claude(apiKey: string, model = 'claude-sonnet-4-5'): Model {
  return async (system, prompt) => {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 4000, system, messages: [{ role: 'user', content: prompt }] }),
    });
    if (!res.ok) throw new Error(`Claude API answered ${res.status}`);
    const data = await res.json() as { content: { text?: string }[] };
    return data.content.map((b) => b.text ?? '').join('');
  };
}
