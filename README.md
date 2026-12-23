# Bengkel Las Bubut Ilham

Aplikasi dokumen untuk bengkel las, bubut, fabrikasi, dan perawatan mesin. Dari satu ruang kerja, pemilik bisa menyiapkan estimasi, membuat invoice atau nota, dan menerbitkan tagihan sisa serta bukti pelunasan.

**[Buka aplikasi](https://bengkel.satuarah.click/)**

## Dokumen dan pembayaran

- Draf terbuka kembali dari daftar dan tersimpan otomatis saat diedit. Dokumen terbit dapat direvisi atau diarsipkan. Dokumen tanpa pembayaran atau tautan transaksi bisa dihapus permanen setelah diarsipkan. Invoice bawaan dari versi lama punya aksi Hapus data contoh jika transaksi contohnya masih utuh.
- Pilih template dan lihat perubahan pada pratinjau A4. Surat Resmi dipilih secara default. Tanda tangan, stempel, dan ruang meterai dapat diatur per dokumen.
- Invoice dicatat lunas saat diterbitkan secara default. Matikan opsi ini untuk menerima DP atau menagih sisa pembayaran. Nota dicatat lunas saat diterbitkan.
- Unduh PDF A4, PNG, atau JPG dari dokumen terbit. Excel menyediakan ringkasan dan tabel berfilter. CSV tersedia dengan pemisah koma atau titik koma. Cadangan data JSON tersedia di Pengaturan.

Simpan rekening di Pengaturan. Untuk dokumen lama yang kolom rekeningnya kosong, gunakan Aksi lainnya → Tambahkan rekening sebelum mengunduh ulang.

## Penyimpanan produksi

Deployment produksi menyimpan draf, dokumen, riwayat pembayaran, profil, dan gambar pengesahan di **Vercel Blob privat**. PDF dan gambar ekspor dibuat saat diminta. Satu ruang portofolio memakai satu arsip JSON dengan batas 1.200.000 karakter. Panjang rincian, jumlah item, dan ukuran gambar menentukan berapa banyak dokumen yang muat.

Produksi memakai satu arsip utama untuk laptop dan ponsel setelah ID ruang kerja ditautkan. Pemilik masuk dengan PIN yang sama di setiap perangkat. Setiap perangkat memegang sesi sendiri. Untuk menautkan data dari versi lama, masuk melalui browser yang menyimpan arsip, lalu salin ID dari Pengaturan → Akses perangkat. Administrator memasukkan ID itu sebagai `BENGKEL_OWNER_WORKSPACE_ID` di environment Production dan menerbitkan ulang deployment. ID tersebut menunjuk arsip yang sudah ada. PIN dan kode pemulihan tetap dikelola pemilik.

Ruang kerja terkunci setelah sekitar 30 menit tanpa aktivitas. Peringatan muncul pada dua menit terakhir. Editor menyimpan perubahan otomatis dan mencoba menyelesaikan penyimpanan ketika peringatan muncul. Sesi aktif berlaku maksimal 12 jam, lalu perlu PIN lagi.

## Menjalankan secara lokal

Gunakan Node.js 24.

```sh
npm ci
npm run check
npm run dev
```

Buka `http://localhost:5173`. Server pengembangan memakai SQLite dalam memori dan identitas lokal. Data uji dimulai ulang saat server dihentikan. `npm run check` membangun aplikasi, memeriksa TypeScript, dan menjalankan tes model dokumen, ekspor, serta akses API.

## Struktur repositori

| Jalur | Isi |
| --- | --- |
| `src/` | Antarmuka React, editor, model dokumen, dan ekspor |
| `api/`, `shared/` | Vercel Function, sesi PIN, dan adapter Blob |
| `worker/`, `drizzle/` | Backend Cloudflare D1 dan migrasi SQL untuk deployment privat |
| `tests/` | Tes dokumen, sesi, dan penyimpanan |

## Deployment

Hubungkan repositori ke Vercel dan gunakan Node.js 24. `vercel.json` menjalankan `npm run build:vercel`, yang membangun frontend ke `build-client/` dan mengemas modul untuk Vercel Function. Produksi membutuhkan private Blob store yang terhubung ke project atau `BLOB_READ_WRITE_TOKEN` pada environment Production. Pemeriksaan awal backend tersedia di `/api/ready`.

Deployment Preview di domain bawaan Vercel memakai data contoh dan menyimpan perubahan di IndexedDB. Jalankan migrasi dalam `drizzle/` berurutan untuk deployment privat berbasis D1. Cloudflare D1 dan akses melalui akun ChatGPT digunakan oleh deployment privat yang terpisah. Adapter tersebut memakai `BENGKEL_SITE_ORIGIN`, `BENGKEL_SITE_SERVICE_TOKEN`, `BENGKEL_BRIDGE_SECRET`, dan `BENGKEL_BRIDGE_ORIGINS`. Simpan nilainya di environment hosting.
