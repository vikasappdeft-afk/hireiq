// Fetch what a candidate has actually built: their own public repositories and a sample of the code.

export type RepoFile = { path: string; text: string };
export type Repo = {
  name: string; description: string | null; language: string | null; stars: number;
  pushedAt: string; languages: Record<string, number>; files: RepoFile[]; paths: string[];
};
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const API = 'https://api.github.com';
const MAX_REPOS = 6;
const MAX_FILES_PER_REPO = 8;
const MAX_FILE_BYTES = 12_000;
const SOURCE = /\.(ts|tsx|js|jsx|mjs|py|go|rs|java|kt|php|rb|cs|swift|dart)$/;
const SKIP = /(^|\/)(node_modules|vendor|dist|build|\.next|coverage|__pycache__|migrations)\//;
const MANIFESTS = ['package.json', 'pyproject.toml', 'requirements.txt', 'composer.json', 'go.mod', 'Cargo.toml', 'pubspec.yaml'];

export class GitHub {
  fetchImpl: Fetch;
  token?: string;

  constructor(fetchImpl: Fetch = fetch, token = process.env.GITHUB_TOKEN) {
    this.fetchImpl = fetchImpl;
    this.token = token;
  }

  private async get<T>(path: string): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    const res = await this.fetchImpl(`${API}${path}`, { headers });
    if (!res.ok) throw new Error(`GitHub ${path} answered ${res.status}`);
    return res.json() as Promise<T>;
  }

  /** The candidate's own work: not forks, not archived, most recently pushed first. */
  async repos(user: string): Promise<Repo[]> {
    type Raw = { name: string; description: string | null; language: string | null; stargazers_count: number;
      pushed_at: string; fork: boolean; archived: boolean; default_branch: string };
    const raw = await this.get<Raw[]>(`/users/${encodeURIComponent(user)}/repos?per_page=100&sort=pushed`);
    const own = raw.filter((r) => !r.fork && !r.archived).slice(0, MAX_REPOS);
    return Promise.all(own.map(async (r) => {
      const [languages, tree] = await Promise.all([
        this.get<Record<string, number>>(`/repos/${user}/${r.name}/languages`),
        this.get<{ tree: { path: string; type: string; size?: number }[] }>(`/repos/${user}/${r.name}/git/trees/${r.default_branch}?recursive=1`),
      ]);
      const paths = tree.tree.filter((n) => n.type === 'blob' && !SKIP.test(n.path)).map((n) => n.path);
      const files = await Promise.all(pickFiles(tree.tree).map(async (path) => ({
        path,
        text: (await this.raw(user, r.name, r.default_branch, path)).slice(0, MAX_FILE_BYTES),
      })));
      return { name: r.name, description: r.description, language: r.language, stars: r.stargazers_count,
        pushedAt: r.pushed_at, languages, files, paths };
    }));
  }

  private async raw(user: string, repo: string, ref: string, path: string): Promise<string> {
    const res = await this.fetchImpl(`https://raw.githubusercontent.com/${user}/${repo}/${ref}/${path}`);
    return res.ok ? res.text() : '';
  }
}

/** Pick what shows how someone works: the README, manifests, tests and the largest source files. */
export function pickFiles(tree: { path: string; type: string; size?: number }[]): string[] {
  const blobs = tree.filter((n) => n.type === 'blob' && !SKIP.test(n.path));
  const picked = new Set<string>();
  const add = (p?: string) => p && picked.size < MAX_FILES_PER_REPO && picked.add(p);
  add(blobs.find((n) => /^readme\.md$/i.test(n.path))?.path);
  for (const m of MANIFESTS) add(blobs.find((n) => n.path === m)?.path);
  add(blobs.find((n) => /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\./.test(n.path) && SOURCE.test(n.path))?.path);
  const source = blobs.filter((n) => SOURCE.test(n.path) && (n.size ?? 0) < 40_000).sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
  for (const s of source) add(s.path);
  return [...picked];
}
