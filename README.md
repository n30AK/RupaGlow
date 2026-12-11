# RupaGlow automation

Repo ini menyiapkan dua alur otomatis antara GitHub dan project Supabase `rupaglow`:

1. **Issue GitHub → Supabase** — issue dibuat, diubah, diberi label/assignee/milestone, ditutup, dibuka kembali, atau dihapus akan disinkronkan ke `public.github_issues`. Ada backfill harian dan pemicu manual untuk mengisi ulang issue yang sudah ada.
2. **Migration GitHub → Supabase** — migration SQL yang masuk ke branch `main` diterapkan oleh GitHub Actions ke project Supabase.

Repo awal belum berisi aplikasi atau spesifikasi fitur RupaGlow; integrasi ini sengaja hanya menyimpan metadata issue GitHub dan tidak mengasumsikan model bisnis aplikasi.

## Setup satu kali di GitHub

Buka **Settings → Secrets and variables → Actions → Secrets**, lalu tambahkan:

- `SUPABASE_SERVICE_ROLE_KEY` — kunci server-only Supabase untuk project `rupaglow` (legacy `service_role` atau project secret key). **Jangan gunakan publishable/anon key, jangan commit kunci ini, dan jangan menaruhnya di kode frontend.** Kunci ini memberi akses tulis ke database.
- `SUPABASE_ACCESS_TOKEN` — access token Supabase untuk Supabase CLI di workflow migration.
- `SUPABASE_DB_PASSWORD` — password database project untuk Supabase CLI.

URL dan project ref sudah ditetapkan di workflow berdasarkan project `rupaglow` yang ditemukan. Jangan membuat key atau password baru hanya untuk mengisi secret; gunakan nilai server-side yang memang sudah dimiliki pemilik project.

### Menjalankan sinkronisasi issue

Workflow `Sync GitHub issues to Supabase` berjalan pada event issue dan melakukan backfill harian. Untuk backfill segera, buka **Actions → Sync GitHub issues to Supabase → Run workflow**. Workflow memerlukan `SUPABASE_SERVICE_ROLE_KEY`.

Data yang disimpan: repository, nomor, judul, body, status, URL, author, assignees, labels, milestone, waktu GitHub, dan waktu sinkronisasi. Pull request dikecualikan. Penghapusan issue menghapus baris terkait.

### Menerapkan migration

Workflow `Deploy Supabase migrations` hanya berjalan dari `main` (atau manual dispatch dari `main`) ketika `supabase/migrations/` berubah. Pekerjaan pada branch aktif harus di-merge ke `main` sebelum workflow production menjalankan `supabase db push`.

## Validasi lokal

```sh
npm test
```
