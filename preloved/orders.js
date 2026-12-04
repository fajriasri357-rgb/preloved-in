// API pesanan (fitur BELI). Pembayaran hanya simulasi: tidak ada uang sungguhan.
const crypto = require("node:crypto");

// Ongkir tetap. Angka ini yang berlaku; tampilan di browser hanya salinan.
const SHIPPING_FEE = 15000;
const MAX_UNPAID_PER_USER = 5; // mencegah satu akun "mengunci" banyak barang

// Siapa boleh memindahkan status apa: { dari: { ke: [peran] } }
const TRANSITIONS = {
  menunggu_pembayaran: { dibayar: ["buyer"], dibatalkan: ["buyer", "seller"] },
  dibayar: { dikirim: ["seller"], dibatalkan: ["seller"] },
  dikirim: { selesai: ["buyer"] },
};
const STATUSES = [
  "menunggu_pembayaran",
  "dibayar",
  "dikirim",
  "selesai",
  "dibatalkan",
];

module.exports = function orderRoutes({
  db,
  saveDb,
  currentUser,
  readJson,
  sendJson,
  allow,
  HttpError,
}) {
  db.orders ||= []; // db.json versi lama belum punya daftar pesanan

  function requireUser(req) {
    const user = currentUser(req);
    if (!user) throw new HttpError(401, "Silakan log in dulu.");
    return user;
  }

  // Hanya pembeli atau penjual yang boleh melihat pesanan. Orang lain
  // mendapat 404 yang sama dengan pesanan yang tidak ada.
  function findOrder(id, user) {
    const order = db.orders.find((o) => o.id === id);
    if (!order || (order.buyerId !== user.id && order.sellerId !== user.id)) {
      throw new HttpError(404, "Pesanan tidak ditemukan.");
    }
    return order;
  }

  const roleOf = (order, user) =>
    order.buyerId === user.id ? "buyer" : "seller";

  const usernameOf = (id) => {
    const found = db.users.find((u) => u.id === id);
    return found ? found.username : "pengguna";
  };

  // Bentuk data yang dikirim ke browser. Tidak ada email atau id pengguna.
  function publicOrder(order, viewer) {
    const role = roleOf(order, viewer);
    const product = db.products.find((p) => p.id === order.productId);
    const photo = product && product.photos[0];
    // Setelah dibatalkan, penjual tidak perlu lagi melihat alamat pembeli.
    const hideAddress = role === "seller" && order.status === "dibatalkan";
    return {
      id: order.id,
      productId: order.productId,
      title: order.title, // salinan saat pembelian
      price: order.price,
      shipping: order.shipping,
      total: order.total,
      photo: photo ? `/uploads/${photo}` : null,
      status: order.status,
      resi: order.resi || null,
      recipient: hideAddress ? null : order.recipient,
      buyer: usernameOf(order.buyerId),
      seller: usernameOf(order.sellerId),
      role,
      cancelledBy: order.cancelledBy || null,
      createdAt: order.createdAt,
      paidAt: order.paidAt || null,
      shippedAt: order.shippedAt || null,
      completedAt: order.completedAt || null,
      cancelledAt: order.cancelledAt || null,
    };
  }

  /* ---------- validasi ---------- */

  const text = (value) => (typeof value === "string" ? value.trim() : "");

  function validateRecipient(body) {
    const data = {
      name: text(body.name),
      phone: text(body.phone).replace(/[\s().-]/g, ""),
      address: text(body.address),
      city: text(body.city),
      postalCode: text(body.postalCode),
      note: text(body.note),
    };
    const fields = {};
    if (data.name.length < 2 || data.name.length > 60) {
      fields.name = "Nama penerima harus 2–60 karakter.";
    }
    if (!/^\+?\d{9,15}$/.test(data.phone)) {
      fields.phone = "Masukkan nomor telepon yang valid (9–15 angka).";
    }
    if (data.address.length < 10 || data.address.length > 200) {
      fields.address = "Alamat harus 10–200 karakter.";
    }
    if (data.city.length < 2 || data.city.length > 50) {
      fields.city = "Isi kota atau kabupaten (2–50 karakter).";
    }
    if (!/^\d{5}$/.test(data.postalCode)) {
      fields.postalCode = "Kode pos harus 5 angka.";
    }
    if (data.note.length > 200) fields.note = "Maksimal 200 karakter.";
    if (Object.keys(fields).length) {
      throw new HttpError(400, "Periksa kembali isian Anda.", fields);
    }
    return data;
  }

  /* ---------- handler ---------- */

  async function create(req, res) {
    requireUser(req); // cek dulu sebelum membaca isi permintaan
    const body = await readJson(req);
    const user = requireUser(req);
    if (!allow(`order:${user.id}`, 20)) {
      throw new HttpError(429, "Terlalu banyak percobaan. Coba lagi nanti.");
    }
    const recipient = validateRecipient(body);

    // Dari sini sampai saveDb() TIDAK boleh ada await. Node menjalankan
    // blok sinkron tanpa terpotong, jadi dua pembeli yang menekan tombol
    // bersamaan tidak mungkin sama-sama lolos cek "tersedia".
    const productId = text(body.productId);
    const product = db.products.find((p) => p.id === productId);
    if (!product) throw new HttpError(404, "Barang tidak ditemukan.");
    if (product.sellerId === user.id) {
      throw new HttpError(403, "Anda tidak bisa membeli barang sendiri.");
    }
    if (product.status !== "tersedia") {
      throw new HttpError(409, "Maaf, barang ini sudah terjual.");
    }
    const unpaid = db.orders.filter(
      (o) => o.buyerId === user.id && o.status === "menunggu_pembayaran",
    ).length;
    if (unpaid >= MAX_UNPAID_PER_USER) {
      throw new HttpError(
        409,
        "Selesaikan atau batalkan dulu pesanan yang menunggu pembayaran.",
      );
    }

    // Judul dan harga selalu dari server, bukan dari browser.
    const order = {
      id: crypto.randomUUID(),
      productId: product.id,
      buyerId: user.id,
      sellerId: product.sellerId,
      title: product.title,
      price: product.price,
      shipping: SHIPPING_FEE,
      total: product.price + SHIPPING_FEE,
      recipient,
      status: "menunggu_pembayaran",
      createdAt: new Date().toISOString(),
    };
    product.status = "terjual";
    db.orders.unshift(order);
    saveDb();
    sendJson(res, 201, { order: publicOrder(order, user) });
  }

  function listBuying(req, res) {
    const user = requireUser(req);
    const own = db.orders.filter((o) => o.buyerId === user.id);
    sendJson(res, 200, { orders: own.map((o) => publicOrder(o, user)) });
  }

  function listSelling(req, res) {
    const user = requireUser(req);
    const incoming = db.orders.filter((o) => o.sellerId === user.id);
    sendJson(res, 200, { orders: incoming.map((o) => publicOrder(o, user)) });
  }

  function detail(req, res, id) {
    const user = requireUser(req);
    sendJson(res, 200, { order: publicOrder(findOrder(id, user), user) });
  }

  async function setStatus(req, res, id) {
    requireUser(req);
    const body = await readJson(req);
    const user = requireUser(req);
    if (!allow(`order-act:${user.id}`, 60)) {
      throw new HttpError(429, "Terlalu banyak percobaan. Coba lagi nanti.");
    }

    // Semua di bawah ini sinkron (tanpa await), sama seperti create().
    const order = findOrder(id, user);
    const next = text(body.status);
    if (!STATUSES.includes(next)) {
      throw new HttpError(400, "Status tidak valid.");
    }
    const allowedRoles = (TRANSITIONS[order.status] || {})[next];
    if (!allowedRoles) {
      throw new HttpError(409, "Status pesanan tidak bisa diubah ke itu.");
    }
    const role = roleOf(order, user);
    if (!allowedRoles.includes(role)) {
      throw new HttpError(403, "Anda tidak bisa mengubah status ini.");
    }

    let resi = "";
    if (next === "dikirim") {
      resi = text(body.resi).toUpperCase();
      if (!/^[A-Z0-9-]{5,30}$/.test(resi)) {
        throw new HttpError(400, "Periksa kembali isian Anda.", {
          resi: "Nomor resi 5–30 karakter: huruf, angka, atau tanda hubung.",
        });
      }
    }

    const now = new Date().toISOString();
    order.status = next;
    if (next === "dibayar") order.paidAt = now;
    if (next === "dikirim") {
      order.resi = resi;
      order.shippedAt = now;
    }
    if (next === "selesai") order.completedAt = now;
    if (next === "dibatalkan") {
      order.cancelledAt = now;
      order.cancelledBy = role;
      // Pesanan batal: barang kembali bisa dibeli orang lain.
      const product = db.products.find((p) => p.id === order.productId);
      if (product) product.status = "tersedia";
    }
    saveDb();
    sendJson(res, 200, { order: publicOrder(order, user) });
  }

  const ID = "([a-f0-9-]{36})";
  return [
    ["POST", /^\/api\/orders$/, create],
    ["GET", /^\/api\/my-orders$/, listBuying],
    ["GET", /^\/api\/incoming-orders$/, listSelling],
    ["GET", new RegExp(`^/api/orders/${ID}$`), detail],
    ["POST", new RegExp(`^/api/orders/${ID}/status$`), setStatus],
  ];
};
