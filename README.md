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

Buka `http://localhost:4173` untuk dashboard admin. Status GitHub Actions tetap ditampilkan dari snapshot `preview/status.json`; data toko live dibaca dari RPC `rupaglow_admin_dashboard_summary` setelah login. Panel katalog perawatan dan jadwal reservasi di dashboard masih simulasi.

### Website publik salon (demo)

Buka `/salon-site/` pada preview dashboard untuk situs pelanggan yang berdiri sendiri—tanpa tombol login/admin dan tanpa direktori salon bersama. Situs dapat dijalankan sebagai preview terpisah di port 4174:

```sh
PORT=4174 PREVIEW_ROOT=preview/salon-site npm run preview
```

`preview/salon-site/site-config.json` menunjukkan identitas, tema, katalog, dan pilihan simulasi milik satu contoh tenant. Pengunjung dapat menjelajahi layanan, mencoba *Ritual Finder*, memilih contoh tanggal/waktu/terapis, lalu melihat pratinjau reservasi. Di browser yang mendukungnya, website dapat dipasang seperti aplikasi (PWA) dan konten publik dapat dibuka offline. Formulir demo tidak mengirim atau menyimpan data dan bukan booking yang terkonfirmasi.

Buat satu bundle situs demo terpisah per konfigurasi salon. Contoh demo yang sudah ada dapat dibangun berulang kali dengan:

```sh
npm run build:salon-demo
```

Untuk konfigurasi salon lain, jalankan builder dari **root repositori** dan ganti contoh path dengan lokasi file JSON yang benar:

```sh
node scripts/build-salon-site.mjs --config path/to/public-tenant.json --out dist/salon-sites/<tenantSlug> --force
```

Output default adalah `dist/salon-sites/<tenantSlug>`; `--force` mengganti hanya bundle hasil build yang dituju, sementara tanpa flag itu builder menolak menimpa output lama. Di Windows PowerShell, perintah contoh demo yang setara adalah:

```powershell
# Pastikan sedang berada di root repositori; hasilnya harus True.
Test-Path .\scripts\build-salon-site.mjs
# Gunakan npm.cmd agar tidak diblokir policy untuk skrip PowerShell npm.ps1.
npm.cmd run build:salon-demo
# Alternatif tanpa npm:
node .\scripts\build-salon-site.mjs --config .\preview\salon-site\site-config.json --force
```

`heroImage` dapat berupa URL HTTPS publik atau path `./...` relatif ke folder file konfigurasi; aset gambar lokal itu ikut disalin dan di-cache untuk akses offline PWA. Gambar dari URL eksternal memerlukan koneksi. Judul dan metadata berbagi halaman juga diberi brand salon saat build, sebelum JavaScript berjalan. Builder hanya menerima field yang aman untuk publik dan saat ini menolak konfigurasi live karena backend reservasi belum tersedia.

Fondasi database tenant dan permintaan reservasi yang terisolasi per salon sudah ditambahkan di migration, tetapi masih di branch pengembangan dan belum diterapkan atau dihubungkan ke situs. Permintaan (jika kelak diaktifkan) berstatus `pending_confirmation`, tidak menahan slot, dan tidak mengirim notifikasi; demo ini tetap tidak menyimpan atau mengirim formulir.

Sebelum siap komersial masih diperlukan integrasi booking end-to-end, proteksi spam/rate limit, notifikasi dan alur konfirmasi, kebijakan privasi/retensi data, keputusan dan konfigurasi domain atau subdomain tiap salon, serta paket langganan dan penagihannya. Rekomendasi rollout dan blocker tercatat di [`docs/commercial-readiness.md`](docs/commercial-readiness.md).

## Validasi lokal

```sh
npm ci
npm test
```

Di Windows PowerShell, gunakan `npm.cmd ci` lalu `npm.cmd test` jika Execution Policy memblokir `npm.ps1`. Build situs demo sendiri tetap bisa dijalankan langsung dengan Node dan tidak memerlukan dependensi test.
