# MINTA — setup fitur tambahan

## Yang sudah ditambahkan ke project

1. **MINTA Intelligence lokal** — `src/lib/intelligence.js`; App tidak lagi memanggil `/api/ai` untuk menjawab pertanyaan. Jawaban dihitung dari transaksi, saldo wallet, dan budget yang ada di IndexedDB. Tidak memerlukan Gemini/OpenAI API dan bisa bekerja offline.
2. **Uang Batasan** — halaman baru di navigasi keuangan. User memilih salah satu periode mingguan atau bulanan, menentukan hari/tanggal awal, batas nominal, dan opsi rollover. Pengaturan disimpan di IndexedDB.
3. **Patungan + QRIS** — upload gambar QRIS tersimpan di IndexedDB dan dipakai kembali setelah aplikasi dibuka ulang pada perangkat yang sama. Tombol berbagi mencoba mengirim teks + gambar melalui Web Share API. Jika browser tidak mendukung file sharing, WhatsApp dibuka dengan teks dan QRIS harus dilampirkan manual.
4. Modul fondasi login Google/Apple: `src/lib/auth.js`.
5. Modul migrasi awal guest ke akun: `src/lib/guestMigration.js`.
6. SQL tambahan: `supabase-additions.sql`.

## Setup lokal

1. Extract ZIP project.
2. Jalankan `npm install`.
3. Salin `.env.example` menjadi `.env.local`.
4. Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` jika ingin mengaktifkan Supabase OAuth.
5. Jalankan `npm run dev`.

## Setup OAuth Supabase

1. Buat project di Supabase.
2. Buka Authentication → URL Configuration. Tambahkan URL lokal dan domain Vercel ke Site URL / Redirect URLs, termasuk `/auth/callback`.
3. Buka Authentication → Providers → Google, lalu masukkan OAuth Client ID dan Client Secret dari Google Cloud Console.
4. Untuk Apple, konfigurasi provider Apple dengan Services ID, Team ID, Key ID, dan private key dari Apple Developer. Ini membutuhkan akun/program Apple Developer yang sesuai.
5. Jalankan `supabase-schema.sql`, kemudian `supabase-additions.sql` di SQL Editor.
6. Buat private Storage bucket bernama `minta-private` dan pasang policy agar user hanya dapat mengakses folder UID miliknya.

## Catatan penting sebelum produksi

- OAuth helper dan guest migration sudah disediakan sebagai fondasi, tetapi belum dihubungkan ke UI login / callback dan belum menggantikan `src/lib/sync.js` placeholder. Jangan menganggap cloud sync multi-device sudah aktif.
- Migrasi saat ini mempertahankan data lokal dan menandai cloud IDs, tetapi wallet references pada transaksi belum direkonsiliasi ke UUID cloud. Sebelum memakai migrasi untuk data nyata, perlu implementasi pemetaan wallet ID dan validasi konflik/duplikasi.
- QRIS saat ini disimpan lokal di perangkat, belum diunggah ke Supabase Storage. Jadi QRIS tidak otomatis berpindah perangkat.
- Web Share API untuk gambar bergantung pada dukungan browser/OS. WhatsApp share URL sendiri tidak bisa otomatis menyisipkan file gambar.
- MINTA Intelligence merupakan rules engine lokal, bukan model bahasa generatif. Ia menjawab pertanyaan yang dikenali dan dapat dikembangkan dengan aturan tambahan.
- Jangan memasukkan data keuangan asli saat menguji di deployment publik sebelum auth, RLS, backup, dan sync selesai diuji.
