# preloved — login, daftar, dan berjualan

## Cara menjalankan

1. Pasang Node.js versi 18 atau lebih baru (https://nodejs.org).
2. Buka terminal di folder ini, lalu jalankan:

       node server.js

3. Buka http://localhost:3000

Tidak perlu `npm install`. Jangan membuka file HTML dengan klik dua kali atau
lewat Live Server, karena login memerlukan `server.js`.

## Isi folder

    server.js          server, login, dan file statis
    products.js        API barang jualan
    public/index.html  halaman utama (dari preloved-mockup.html)
    public/login.html  halaman log in
    public/daftar.html halaman daftar
    public/style.css   CSS asli Anda (tidak diubah)
    public/auth.css    gaya untuk login, daftar, dan header
    public/auth.js     login, daftar, dan header
    public/jual.html   form pasang / edit barang (jual.js)
    public/barang.html detail barang
    public/barang-saya.html  kelola barang sendiri
    public/produk.js   menampilkan barang
    public/jual.css    gaya fitur berjualan
    data/db.json       akun, sesi, dan barang (dibuat otomatis)
    data/uploads/      foto barang (dibuat otomatis)

Cadangkan folder `data/` sebelum memperbarui proyek.

## API

| Metode | Alamat        | Isi (JSON)                         |
| ------ | ------------- | ---------------------------------- |
| POST   | /api/register | username, email, password, confirm |
| POST   | /api/login    | identifier, password               |
| POST   | /api/logout   | {}                                 |
| GET    | /api/me       | (tidak ada)                        |

| Metode | Alamat                    | Keterangan                 |
| ------ | ------------------------- | -------------------------- |
| GET    | /api/products             | barang tersedia (publik)   |
| GET    | /api/products/:id         | detail barang (publik)     |
| GET    | /api/my-products          | barang milik sendiri       |
| POST   | /api/products             | pasang barang (perlu login)|
| PUT    | /api/products/:id         | edit (pemilik)             |
| POST   | /api/products/:id/status  | tersedia / terjual         |
| DELETE | /api/products/:id         | hapus (pemilik)            |

## Berjualan

Foto diperkecil di browser (maks. 1200 px) sebelum diunggah, maksimal 4 per
barang. Barang contoh dari mockup ada di `public/index.html` (`const products`);
kosongkan daftar itu jika hanya ingin menampilkan barang asli.

Belum ada: chat dengan penjual, keranjang, dan pembayaran. Pencarian dan menu
kategori juga belum berfungsi.

## Keamanan yang sudah ada

- Kata sandi di-hash dengan scrypt dan salt acak.
- Sesi 7 hari lewat cookie HttpOnly dan SameSite=Lax.
- Login dibatasi 5 percobaan per akun per 15 menit.
- Pemeriksaan Origin untuk menolak permintaan dari situs lain.

## Sebelum dipakai online

- Wajib HTTPS, lalu jalankan dengan `NODE_ENV=production` (cookie jadi Secure).
- Atur `HOST=0.0.0.0` jika hosting memerlukannya.
- Ganti `data/db.json` dengan database (PostgreSQL, MySQL, atau SQLite).
- Jika memakai reverse proxy, sesuaikan pembatasan per IP (semua pengunjung
  akan terlihat berasal dari IP proxy) dan teruskan header Host asli.
- Tambahkan moderasi barang dan ganti penyimpanan foto ke layanan khusus.
- Belum ada: lupa kata sandi dan verifikasi email (perlu layanan email).
- Jangan unggah folder `data/` ke GitHub (sudah ada di `.gitignore`).
