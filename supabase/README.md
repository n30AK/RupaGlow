# Supabase

`config.toml` links the local CLI configuration to the existing `rupaglow` project. Database schema changes live in `migrations/` and are deployed from GitHub Actions after they reach `main`.

`20261211062411_create_github_issues.sql` creates the private `public.github_issues` sync table. Row-level security is enabled; `anon` and `authenticated` have no table privileges. The sync job must use a server-side secret/service-role key.
