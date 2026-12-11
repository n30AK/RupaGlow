import { readFile } from 'node:fs/promises';
import {
  deleteIssue,
  fetchAllIssues,
  issueToRow,
  upsertIssue,
  validateRepository,
} from './lib/github-issues.mjs';

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function syncOneIssue(issue, repository, config) {
  const row = issueToRow(issue, repository);
  if (!row) return false;

  await upsertIssue(row, config);
  return true;
}

async function syncWebhookEvent(config) {
  const eventPath = requiredEnv('GITHUB_EVENT_PATH');
  const payload = JSON.parse(await readFile(eventPath, 'utf8'));
  const repository = validateRepository(
    payload.repository?.full_name ?? requiredEnv('GITHUB_REPOSITORY'),
  );
  const issue = payload.issue;

  if (!issue) throw new Error('GitHub issues event did not include an issue payload.');

  if (payload.action === 'deleted') {
    await deleteIssue(repository, issue.number, config);
    console.log(`Deleted ${repository}#${issue.number} from Supabase.`);
    return;
  }

  const synced = await syncOneIssue(issue, repository, config);
  if (synced) {
    console.log(`Synced ${repository}#${issue.number} (${issue.state}).`);
  } else {
    console.log(`Skipped pull request ${repository}#${issue.number}.`);
  }
}

async function syncAllIssues(config) {
  const repository = validateRepository(requiredEnv('GITHUB_REPOSITORY'));
  const issues = await fetchAllIssues({
    repository,
    token: requiredEnv('GITHUB_TOKEN'),
  });

  let syncedCount = 0;
  const batchSize = 10;
  for (let start = 0; start < issues.length; start += batchSize) {
    const batch = issues.slice(start, start + batchSize);
    const results = await Promise.all(
      batch.map((issue) => syncOneIssue(issue, repository, config)),
    );
    syncedCount += results.filter(Boolean).length;
  }

  console.log(`Synced ${syncedCount} GitHub issues from ${repository} to Supabase.`);
}

async function main() {
  const config = {
    supabaseUrl: requiredEnv('SUPABASE_URL'),
    apiKey: requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
  };

  if (process.env.GITHUB_EVENT_NAME === 'issues') {
    await syncWebhookEvent(config);
  } else {
    // Scheduled and manually dispatched runs perform a complete, paginated backfill.
    await syncAllIssues(config);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Issue sync failed.');
  process.exitCode = 1;
});
