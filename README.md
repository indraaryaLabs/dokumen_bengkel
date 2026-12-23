# Bengkel Las Bubut Ilham

Ruang kerja privat untuk menyiapkan estimasi, invoice, nota, tagihan sisa, dan bukti pelunasan. Saya membuatnya untuk mencatat pekerjaan fabrikasi dan perawatan bengkel tanpa memisahkan dokumen dari riwayat pembayarannya.

## Cara kerja

- Terbitkan dokumen A4, lalu ekspor sebagai PDF atau pilih halaman untuk PNG dan JPG.
- Catat DP, pembayaran penuh, atau koreksi pada transaksi yang sama. Nominal tagihan sisa berasal dari saldo invoice.
- Surat Resmi adalah template bawaan. Pilih tanda tangan dan stempel per dokumen, tinjau hasil A4, lalu terbitkan. Dokumen terbit mempertahankan template dan pilihan gambar saat penerbitan.
- Simpan draf antarperangkat, ekspor arsip ke Excel atau CSV, atau unduh cadangan JSON dari Pengaturan.
- Kunci layar dengan PIN atau keluar untuk mengakhiri sesi pada perangkat yang digunakan.

## Pengembangan

Gunakan Node.js 24 dan jalankan:

```sh
npm ci
npm run check
npm run dev
```

Preview lokal menggunakan SQLite dalam memori dengan identitas pengujian. Setiap restart membuat workspace uji baru. Tes mencakup penghitungan DP, penerbitan dokumen, PDF banyak halaman, proteksi akses, penukaran sesi satu kali, dan logout.

## Struktur

| Direktori | Isi |
| --- | --- |
| `src/` | React, editor dokumen, arsip, pembayaran, dan PDF |
| `worker/` | API, validasi akses, dan transaksi Cloudflare D1 |
| `drizzle/` | Migrasi SQL D1 |
| `api/` dan `shared/` | Gateway Vercel dan utilitas sesi |
| `tests/` | Tes alur dokumen dan autentikasi |

## Deploy

`npm run build` menghasilkan frontend di `build-client/`. Konfigurasi Vercel terdapat di `vercel.json`. Backend Cloudflare memakai hasil `npm run build:worker` dan migrasi SQL sesuai urutan.

Pada deployment privat, gateway Vercel meneruskan permintaan ke backend yang sama setelah identitas pemilik diverifikasi. Kode penukaran sesi hanya bisa dipakai sekali, dan akses data tetap membutuhkan PIN. Konfigurasikan `BENGKEL_SITE_ORIGIN`, `BENGKEL_SITE_SERVICE_TOKEN`, `BENGKEL_BRIDGE_SECRET`, dan `BENGKEL_BRIDGE_ORIGINS` melalui environment hosting. Backend memerlukan `BENGKEL_BRIDGE_SECRET` dan daftar origin yang sama. Gunakan alamat HTTPS yang persis, dipisahkan koma. Konfigurasi akun dan database tersimpan di layanan hosting.

Deployment Preview dengan Vercel Authentication dapat menjalankan mode uji nonkomersial di domain `vercel.app`. Build ini memerlukan `VERCEL_ENV=preview` dari Vercel. Build Vercel mengemas model dokumen ke modul backend sebelum Function dipublikasikan. Mode uji menyimpan data contoh di IndexedDB pada browser pengguna. Workspace privat menjalankan akses akun, PIN, dan API seperti biasa.

Deployment produksi di `bengkel.satuarah.click` dan domain bawaan Vercel memakai private Vercel Blob. Aplikasi mengikat arsip portofolio pada cookie browser per alamat dan meminta PIN untuk membuka atau mengubahnya. PIN dan token sesi tersimpan dalam bentuk hash. Fungsi Vercel memakai kredensial dari koneksi Blob dan menulis bersyarat dengan ETag. Workspace privat pada Cloudflare D1 mempunyai database dan akun sendiri.
