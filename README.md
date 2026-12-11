# RupaGlow automation

Repo ini menyiapkan dua alur otomatis antara GitHub dan project Supabase `rupaglow`:

1. **Issue GitHub → Supabase** — issue dibuat, diubah, diberi label/assignee/milestone, ditutup, dibuka kembali, atau dihapus akan disinkronkan ke `public.github_issues`. Ada backfill harian dan pemicu manual untuk mengisi ulang issue yang sudah ada.
2. **Migration GitHub → Supabase** — migration SQL yang masuk ke branch `main` diterapkan oleh GitHub Actions ke project Supabase.

Supabase kini juga memiliki skema dasar toko kecantikan (`products`, `customers`, `orders`, `order_items`, dan `store_staff`) dengan RLS. Belum ada data produk, pelanggan, pesanan, atau akun admin yang dibuat. Ikuti bootstrap admin di [`supabase/README.md`](supabase/README.md) sebelum menghubungkan operasi toko nyata.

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

## Dashboard admin

Dashboard sandbox dibuka dengan data demo agar tampilannya bisa dilihat tanpa akun. Tombol **Masuk live** mengautentikasi lewat Supabase Auth dan membaca ringkasan toko dengan publishable key + RLS; tidak ada service-role key di browser. Buat akun Supabase Auth dan tambahkan role di `store_staff` mengikuti [`supabase/README.md`](supabase/README.md) untuk mengaktifkan data live.

```sh
npm run preview
```

Buka `http://localhost:4173`. Status GitHub Actions tetap ditampilkan dari snapshot `preview/status.json`; data toko live dibaca dari RPC `rupaglow_admin_dashboard_summary` setelah login. Ada juga panel katalog perawatan dan jadwal reservasi salon yang responsif untuk desktop maupun ponsel. Panel layanan ini berisi data simulasi yang ditandai jelas dan belum terhubung ke Supabase.

## Validasi lokal

```sh
npm test
```
