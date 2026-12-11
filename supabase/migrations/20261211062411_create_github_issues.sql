create table if not exists public.github_issues (
  repository text not null,
  issue_number bigint not null check (issue_number > 0),
  title text not null,
  body text,
  state text not null check (state in ('open', 'closed')),
  html_url text not null,
  author_login text,
  assignee_logins text[] not null default '{}'::text[],
  labels jsonb not null default '[]'::jsonb,
  milestone jsonb,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  closed_at timestamptz,
  synced_at timestamptz not null default now(),
  primary key (repository, issue_number)
);

create index if not exists github_issues_repository_updated_at_idx
  on public.github_issues (repository, updated_at desc);

create index if not exists github_issues_repository_state_updated_at_idx
  on public.github_issues (repository, state, updated_at desc);

alter table public.github_issues enable row level security;

-- Only the server-side sync job receives a service/secret key; client roles get no access.
revoke all on table public.github_issues from anon, authenticated;
grant select, insert, update, delete on table public.github_issues to service_role;
