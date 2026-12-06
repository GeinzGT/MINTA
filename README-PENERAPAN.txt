MINTA — MOBILE APP / PWA UPDATE

File yang perlu diganti di project asli:
1. index.html
2. public/manifest.webmanifest
3. src/styles.css
4. public/sw.js

Cara menerapkan:
- Backup project terlebih dahulu.
- Salin 4 file dari folder ini ke lokasi yang sama di project MINTA, lalu replace.
- Jangan replace App.jsx, db.js, sync.js, file SQL, atau .env.
- Jalankan npm run build.
- Deploy ke HTTPS.
- Di iPhone: buka MINTA di Safari > Share > Add to Home Screen > Add.
- Buka MINTA dari ikon Home Screen untuk mode standalone.

Catatan:
- Pinch zoom dibatasi melalui meta viewport. Ini mengurangi aksesibilitas bagi pengguna yang perlu memperbesar teks.
- Status bar dan home indicator iOS tetap merupakan elemen sistem; web app tidak bisa menghilangkannya sepenuhnya.
- PWA standalone tidak aktif hanya dengan membuka tab Safari biasa; pengguna perlu menambahkan ke Home Screen.
