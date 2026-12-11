const GITHUB_API_VERSION = '2022-11-28';
const ISSUE_TABLE = 'github_issues';

export function validateRepository(repository) {
  if (
    typeof repository !== 'string' ||
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)
  ) {
    throw new TypeError('Expected a GitHub repository in owner/name format.');
  }

  return repository;
}

function isoTimestamp(value, field, { nullable = false } = {}) {
  if (nullable && (value === null || value === undefined)) return null;

  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) {
    throw new TypeError(`Issue has an invalid ${field} timestamp.`);
  }

  return parsed.toISOString();
}

function normalizeLabel(label) {
  if (typeof label === 'string') {
    return { name: label, color: null, description: null };
  }

  if (!label || typeof label.name !== 'string') return null;

  return {
    name: label.name,
    color: typeof label.color === 'string' ? label.color : null,
    description: typeof label.description === 'string' ? label.description : null,
  };
}

function normalizeMilestone(milestone) {
  if (!milestone || typeof milestone !== 'object') return null;

  return {
    number: Number.isSafeInteger(milestone.number) ? milestone.number : null,
    title: typeof milestone.title === 'string' ? milestone.title : null,
    state: typeof milestone.state === 'string' ? milestone.state : null,
    html_url: typeof milestone.html_url === 'string' ? milestone.html_url : null,
    due_on: isoTimestamp(milestone.due_on, 'milestone due_on', { nullable: true }),
    closed_at: isoTimestamp(milestone.closed_at, 'milestone closed_at', { nullable: true }),
  };
}

/** Convert a GitHub issue webhook/API object into the database row shape. */
export function issueToRow(issue, repository, now = new Date()) {
  validateRepository(repository);

  if (!issue || typeof issue !== 'object') {
    throw new TypeError('GitHub issue payload is missing.');
  }

  // The GitHub Issues API also returns pull requests; this table is issue-only.
  if (issue.pull_request) return null;

  if (!Number.isSafeInteger(issue.number) || issue.number < 1) {
    throw new TypeError('Issue number must be a positive integer.');
  }
  if (typeof issue.title !== 'string' || issue.title.length === 0) {
    throw new TypeError('Issue title is missing.');
  }
  if (issue.state !== 'open' && issue.state !== 'closed') {
    throw new TypeError('Issue state must be open or closed.');
  }
  if (typeof issue.html_url !== 'string' || issue.html_url.length === 0) {
    throw new TypeError('Issue HTML URL is missing.');
  }

  const labels = Array.isArray(issue.labels)
    ? issue.labels.map(normalizeLabel).filter(Boolean)
    : [];
  const assigneeLogins = Array.isArray(issue.assignees)
    ? issue.assignees
        .map((assignee) => assignee?.login)
        .filter((login) => typeof login === 'string' && login.length > 0)
    : [];

  return {
    repository,
    issue_number: issue.number,
    title: issue.title,
    body: typeof issue.body === 'string' ? issue.body : null,
    state: issue.state,
    html_url: issue.html_url,
    author_login: typeof issue.user?.login === 'string' ? issue.user.login : null,
    assignee_logins: assigneeLogins,
    labels,
    milestone: normalizeMilestone(issue.milestone),
    created_at: isoTimestamp(issue.created_at, 'created_at'),
    updated_at: isoTimestamp(issue.updated_at, 'updated_at'),
    closed_at: isoTimestamp(issue.closed_at, 'closed_at', { nullable: true }),
    synced_at: isoTimestamp(now, 'synced_at'),
  };
}

function supabaseHeaders(apiKey, extra = {}) {
  const headers = {
    Accept: 'application/json',
    apikey: apiKey,
    ...extra,
  };

  // Legacy service_role keys are JWTs and need the Authorization header too.
  // New sb_secret_* keys are supplied as apikey only.
  if (apiKey.split('.').length === 3) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  return headers;
}

function supabaseTableUrl(supabaseUrl) {
  if (typeof supabaseUrl !== 'string' || supabaseUrl.length === 0) {
    throw new TypeError('SUPABASE_URL is required.');
  }

  const base = new URL(supabaseUrl);
  if (base.protocol !== 'https:' && base.hostname !== 'localhost') {
    throw new TypeError('SUPABASE_URL must use HTTPS (localhost is allowed for tests).');
  }

  return new URL(`/rest/v1/${ISSUE_TABLE}`, base);
}

async function assertSuccessful(response, operation) {
  if (response.ok) return;

  let detail = '';
  try {
    detail = (await response.text()).slice(0, 1000);
  } catch {
    // Keep the status-only error if the response body cannot be read.
  }

  throw new Error(
    `Supabase ${operation} failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
  );
}

export async function upsertIssue(row, { supabaseUrl, apiKey, fetchImpl = fetch }) {
  if (typeof apiKey !== 'string' || apiKey.length === 0) {
    throw new TypeError('SUPABASE_SERVICE_ROLE_KEY is required.');
  }

  const url = supabaseTableUrl(supabaseUrl);
  url.searchParams.set('on_conflict', 'repository,issue_number');

  const response = await fetchImpl(url, {
    method: 'POST',
    headers: supabaseHeaders(apiKey, {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    }),
    body: JSON.stringify(row),
  });

  await assertSuccessful(response, 'upsert');
}

export async function deleteIssue(repository, issueNumber, { supabaseUrl, apiKey, fetchImpl = fetch }) {
  validateRepository(repository);
  if (!Number.isSafeInteger(issueNumber) || issueNumber < 1) {
    throw new TypeError('Issue number must be a positive integer.');
  }
  if (typeof apiKey !== 'string' || apiKey.length === 0) {
    throw new TypeError('SUPABASE_SERVICE_ROLE_KEY is required.');
  }

  const url = supabaseTableUrl(supabaseUrl);
  url.searchParams.set('repository', `eq.${repository}`);
  url.searchParams.set('issue_number', `eq.${issueNumber}`);

  const response = await fetchImpl(url, {
    method: 'DELETE',
    headers: supabaseHeaders(apiKey, { Prefer: 'return=minimal' }),
  });

  await assertSuccessful(response, 'delete');
}

export async function fetchAllIssues({
  repository,
  token,
  fetchImpl = fetch,
  apiUrl = 'https://api.github.com',
  perPage = 100,
}) {
  validateRepository(repository);
  if (typeof token !== 'string' || token.length === 0) {
    throw new TypeError('GITHUB_TOKEN is required for a full issue sync.');
  }
  if (!Number.isSafeInteger(perPage) || perPage < 1 || perPage > 100) {
    throw new TypeError('perPage must be an integer between 1 and 100.');
  }

  const issues = [];
  for (let page = 1; ; page += 1) {
    const url = new URL(`${apiUrl.replace(/\/+$/, '')}/repos/${repository}/issues`);
    url.searchParams.set('state', 'all');
    url.searchParams.set('per_page', String(perPage));
    url.searchParams.set('page', String(page));

    const response = await fetchImpl(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
        'User-Agent': 'RupaGlow-issue-sync',
      },
    });

    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.text()).slice(0, 1000);
      } catch {
        // Keep the status-only error if the response body cannot be read.
      }
      throw new Error(
        `GitHub issue listing failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      );
    }

    const batch = await response.json();
    if (!Array.isArray(batch)) {
      throw new TypeError('GitHub issue listing returned an unexpected response.');
    }

    issues.push(...batch.filter((issue) => !issue.pull_request));
    if (batch.length < perPage) break;
  }

  return issues;
}
