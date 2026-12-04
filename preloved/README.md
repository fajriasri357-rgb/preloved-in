# preloved — login, daftar, berjualan, dan membeli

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
    orders.js          API pesanan (beli)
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
    public/checkout.html      form checkout (beli.js)
    public/pesanan-saya.html  pesanan sebagai pembeli (beli.js)
    public/pesanan-masuk.html pesanan sebagai penjual (beli.js)
    public/beli.js     checkout dan daftar pesanan
    public/beli.css    gaya fitur beli
    data/db.json       akun, sesi, barang, dan pesanan (dibuat otomatis)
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

| Metode | Alamat                     | Keterangan                                   |
| ------ | -------------------------- | -------------------------------------------- |
| POST   | /api/orders                | buat pesanan (perlu login)                   |
| GET    | /api/my-orders             | pesanan sebagai pembeli                      |
| GET    | /api/incoming-orders       | pesanan sebagai penjual (ada alamat pembeli) |
| GET    | /api/orders/:id            | detail (hanya pembeli atau penjualnya)       |
| POST   | /api/orders/:id/status     | ubah status (aturan per peran, lihat bawah)  |

`POST /api/orders` menerima productId, name, phone, address, city, postalCode,
dan note (opsional). Judul dan harga selalu diambil dari server.

## Berjualan

Foto diperkecil di browser (maks. 1200 px) sebelum diunggah, maksimal 4 per
barang. Barang contoh dari mockup ada di `public/index.html` (`const products`);
kosongkan daftar itu jika hanya ingin menampilkan barang asli.

## Membeli

Alur: barang.html → "Beli sekarang" → checkout.html (ongkir tetap Rp 15.000,
isi data penerima) → pesanan-saya.html. Penjual mengurusnya di
pesanan-masuk.html. Tautan keduanya ada di header setelah login.

**Pembayaran hanya simulasi.** Tombol "Bayar" cuma mengubah status; tidak ada
uang yang bergerak. Untuk dipakai sungguhan, pasang payment gateway.

Status: `menunggu_pembayaran` → `dibayar` → `dikirim` → `selesai`, atau
`dibatalkan`.

| Dari                | Ke         | Siapa              |
| ------------------- | ---------- | ------------------ |
| menunggu_pembayaran | dibayar    | pembeli            |
| menunggu_pembayaran | dibatalkan | pembeli atau penjual |
| dibayar             | dikirim    | penjual (isi resi) |
| dibayar             | dibatalkan | penjual            |
| dikirim             | selesai    | pembeli            |

Aturan lain:

- Pesanan dibuat → barang jadi "terjual". Pesanan batal → barang kembali
  "tersedia".
- Tidak bisa membeli barang sendiri atau barang yang sudah terjual.
- Satu akun maksimal 5 pesanan yang menunggu pembayaran, supaya tidak
  "mengunci" banyak barang. Belum ada batas waktu otomatis: pesanan yang tidak
  dibayar tetap menahan barang sampai dibatalkan pembeli atau penjual.
- Barang yang punya pesanan (termasuk riwayat) tidak bisa dihapus. Selama ada
  pesanan aktif, "Tandai tersedia" ditolak.
- Alamat hanya terlihat oleh pembeli dan penjual pesanan itu, dan tidak pernah
  ada di `/api/products`. Setelah pesanan dibatalkan, alamat disembunyikan dari
  penjual. Orang lain yang membuka pesanan mendapat 404.
- Pembeli yang sudah membayar tidak bisa membatalkan sendiri; penjual yang
  membatalkan (pengembalian dana belum ada karena pembayaran masih simulasi).
- Cadangkan `data/` sebelum memperbarui: `db.json` lama otomatis mendapat
  daftar `orders` kosong.

Belum ada: chat dengan penjual, keranjang, pembayaran sungguhan, ulasan, dan
email pemberitahuan. Pencarian dan menu kategori juga belum berfungsi.

## Keamanan yang sudah ada

- Kata sandi di-hash dengan scrypt dan salt acak.
- Sesi 7 hari lewat cookie HttpOnly dan SameSite=Lax.
- Login dibatasi 5 percobaan per akun per 15 menit.
- Pembuatan pesanan dibatasi 20 percobaan, dan perubahan status 60, per akun
  per 15 menit.
- Cek "barang tersedia" dan perubahannya ke "terjual" berjalan dalam satu blok
  sinkron (tanpa await), jadi dua pembeli bersamaan tidak bisa sama-sama
  berhasil. Jika nanti memakai database, ganti dengan transaksi atau kunci baris.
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
