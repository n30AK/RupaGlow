import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deleteIssue,
  fetchAllIssues,
  issueToRow,
  upsertIssue,
  validateRepository,
} from '../scripts/lib/github-issues.mjs';

const sampleIssue = {
  number: 17,
  title: 'Add a product reminder',
  body: 'Send a reminder when a product is running low.',
  state: 'open',
  html_url: 'https://github.com/n30AK/RupaGlow/issues/17',
  user: { login: 'rupaglow-user' },
  assignees: [{ login: 'developer-one' }],
  labels: [{ name: 'automation', color: 'd4c5f9', description: 'Automation work' }],
  milestone: {
    number: 3,
    title: 'First release',
    state: 'open',
    html_url: 'https://github.com/n30AK/RupaGlow/milestone/3',
    due_on: '2026-12-20T00:00:00Z',
    closed_at: null,
  },
  created_at: '2026-12-10T08:00:00Z',
  updated_at: '2026-12-11T09:30:00Z',
  closed_at: null,
};

test('validates canonical owner/repository names', () => {
  assert.equal(validateRepository('n30AK/RupaGlow'), 'n30AK/RupaGlow');
  assert.throws(() => validateRepository('not-a-repository'), /owner\/name/);
});

test('maps GitHub issue data into the Supabase row shape', () => {
  const row = issueToRow(sampleIssue, 'n30AK/RupaGlow', new Date('2026-12-11T10:00:00Z'));

  assert.deepEqual(row, {
    repository: 'n30AK/RupaGlow',
    issue_number: 17,
    title: 'Add a product reminder',
    body: 'Send a reminder when a product is running low.',
    state: 'open',
    html_url: 'https://github.com/n30AK/RupaGlow/issues/17',
    author_login: 'rupaglow-user',
    assignee_logins: ['developer-one'],
    labels: [{ name: 'automation', color: 'd4c5f9', description: 'Automation work' }],
    milestone: {
      number: 3,
      title: 'First release',
      state: 'open',
      html_url: 'https://github.com/n30AK/RupaGlow/milestone/3',
      due_on: '2026-12-20T00:00:00.000Z',
      closed_at: null,
    },
    created_at: '2026-12-10T08:00:00.000Z',
    updated_at: '2026-12-11T09:30:00.000Z',
    closed_at: null,
    synced_at: '2026-12-11T10:00:00.000Z',
  });
});

test('excludes pull requests and rejects invalid issue fields', () => {
  assert.equal(issueToRow({ ...sampleIssue, pull_request: { url: 'https://api.github.com/pulls/17' } }, 'n30AK/RupaGlow'), null);
  assert.throws(() => issueToRow({ ...sampleIssue, number: 0 }, 'n30AK/RupaGlow'), /positive integer/);
  assert.throws(() => issueToRow({ ...sampleIssue, state: 'draft' }, 'n30AK/RupaGlow'), /state/);
});

test('upserts rows using the repository and issue number conflict key', async () => {
  let captured;
  await upsertIssue(
    { repository: 'n30AK/RupaGlow', issue_number: 17 },
    {
      supabaseUrl: 'https://sstwngchopzxxzimtolt.supabase.co',
      apiKey: 'header.payload.signature',
      fetchImpl: async (url, init) => {
        captured = { url: new URL(url), init };
        return new Response(null, { status: 204 });
      },
    },
  );

  assert.equal(captured.url.pathname, '/rest/v1/github_issues');
  assert.equal(captured.url.searchParams.get('on_conflict'), 'repository,issue_number');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, 'Bearer header.payload.signature');
  assert.equal(JSON.parse(captured.init.body).issue_number, 17);
});

test('deletes a specific issue using safely encoded PostgREST filters', async () => {
  let captured;
  await deleteIssue('n30AK/RupaGlow', 17, {
    supabaseUrl: 'https://sstwngchopzxxzimtolt.supabase.co',
    apiKey: 'sb_secret_test_key',
    fetchImpl: async (url, init) => {
      captured = { url: new URL(url), init };
      return new Response(null, { status: 204 });
    },
  });

  assert.equal(captured.init.method, 'DELETE');
  assert.equal(captured.url.searchParams.get('repository'), 'eq.n30AK/RupaGlow');
  assert.equal(captured.url.searchParams.get('issue_number'), 'eq.17');
  assert.equal(captured.init.headers.apikey, 'sb_secret_test_key');
  assert.equal(captured.init.headers.Authorization, undefined);
});

test('backfill fetches every page and excludes pull requests', async () => {
  const calls = [];
  const pages = [
    [sampleIssue, { ...sampleIssue, number: 18, pull_request: { url: 'https://api.github.com/pulls/18' } }],
    [{ ...sampleIssue, number: 19 }],
  ];

  const issues = await fetchAllIssues({
    repository: 'n30AK/RupaGlow',
    token: 'github-test-token',
    perPage: 2,
    fetchImpl: async (url, init) => {
      calls.push({ url: new URL(url), init });
      return new Response(JSON.stringify(pages[calls.length - 1]), { status: 200 });
    },
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.searchParams.get('page'), '1');
  assert.equal(calls[1].url.searchParams.get('page'), '2');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer github-test-token');
  assert.deepEqual(issues.map((issue) => issue.number), [17, 19]);
});
