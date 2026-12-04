// API barang jualan.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const CATEGORIES = ["Wanita", "Pria", "Anak", "Hiburan"];
const CONDITIONS = ["Baru dengan tag", "Sangat baik", "Baik", "Cukup"];
const STATUSES = ["tersedia", "terjual"];

const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;
const MAX_UPLOAD_BODY = 9 * 1024 * 1024;
const MAX_PRODUCTS_PER_USER = 100;

module.exports = function productRoutes({
  db,
  saveDb,
  uploadDir,
  currentUser,
  readJson,
  sendJson,
  allow,
  HttpError,
}) {
  db.products ||= []; // db.json versi lama belum punya daftar barang

  function requireUser(req) {
    const user = currentUser(req);
    if (!user) throw new HttpError(401, "Silakan log in dulu.");
    return user;
  }

  function findProduct(id) {
    const product = db.products.find((p) => p.id === id);
    if (!product) throw new HttpError(404, "Barang tidak ditemukan.");
    return product;
  }

  function findOwnProduct(id, user) {
    const product = findProduct(id);
    if (product.sellerId !== user.id) {
      throw new HttpError(403, "Barang ini bukan milik Anda.");
    }
    return product;
  }

  // Apakah barang punya pesanan? activeOnly: hanya yang belum selesai/batal.
  function hasOrders(product, activeOnly = false) {
    return (db.orders || []).some(
      (o) =>
        o.productId === product.id &&
        (!activeOnly || !["selesai", "dibatalkan"].includes(o.status)),
    );
  }

  // Bentuk data yang dikirim ke browser (tanpa email penjual).
  function publicProduct(product, viewer) {
    const { sellerId, photos, ...rest } = product;
    const seller = db.users.find((u) => u.id === sellerId);
    return {
      ...rest,
      photos: photos.map((name) => `/uploads/${name}`),
      seller: seller ? seller.username : "pengguna",
      mine: Boolean(viewer && viewer.id === sellerId),
    };
  }

  /* ---------- validasi ---------- */

  const text = (value) => (typeof value === "string" ? value.trim() : "");

  // Foto baru dikirim sebagai data URL JPEG (sudah diperkecil di browser).
  function decodePhoto(value) {
    const prefix = "data:image/jpeg;base64,";
    if (typeof value !== "string" || !value.startsWith(prefix)) return null;
    const bytes = Buffer.from(value.slice(prefix.length), "base64");
    const isJpeg =
      bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    return isJpeg && bytes.length <= MAX_PHOTO_BYTES ? bytes : null;
  }

  // existing: nama file foto yang sudah dimiliki barang (saat edit).
  function validate(body, existing = []) {
    const data = {
      title: text(body.title),
      brand: text(body.brand),
      category: text(body.category),
      condition: text(body.condition),
      size: text(body.size),
      description: text(body.description),
      price: Number(text(body.price).replace(/\./g, "") || NaN),
    };

    const fields = {};
    if (data.title.length < 3 || data.title.length > 80) {
      fields.title = "Nama barang harus 3–80 karakter.";
    }
    if (!data.brand || data.brand.length > 40) {
      fields.brand = "Isi merek (maks. 40 karakter).";
    }
    if (!CATEGORIES.includes(data.category)) {
      fields.category = "Pilih kategori.";
    }
    if (!CONDITIONS.includes(data.condition)) {
      fields.condition = "Pilih kondisi barang.";
    }
    if (data.size.length > 10) fields.size = "Maksimal 10 karakter.";
    if (data.description.length > 1000) {
      fields.description = "Maksimal 1000 karakter.";
    }
    if (
      !Number.isInteger(data.price) ||
      data.price < 1000 ||
      data.price > 100_000_000
    ) {
      fields.price = "Harga harus Rp 1.000 sampai Rp 100.000.000.";
    }

    const input = Array.isArray(body.photos) ? body.photos : [];
    const photos = [];
    if (input.length < 1 || input.length > MAX_PHOTOS) {
      fields.photos = `Tambahkan 1–${MAX_PHOTOS} foto.`;
    } else {
      for (const item of input) {
        const kept = existing.find((name) => item === `/uploads/${name}`);
        const bytes = kept ? null : decodePhoto(item);
        if (!kept && !bytes) {
          fields.photos = "Ada foto yang tidak valid atau terlalu besar.";
          break;
        }
        photos.push(kept ? { name: kept } : { bytes });
      }
    }

    if (Object.keys(fields).length) {
      throw new HttpError(400, "Periksa kembali isian Anda.", fields);
    }
    return { data, photos };
  }

  /* ---------- file foto ---------- */

  function writePhotos(photos) {
    fs.mkdirSync(uploadDir, { recursive: true });
    return photos.map((photo) => {
      if (photo.name) return photo.name;
      // Nama acak dari server: nama file dari pengguna tidak pernah dipakai.
      const name = `${crypto.randomBytes(16).toString("hex")}.jpg`;
      fs.writeFileSync(path.join(uploadDir, name), photo.bytes);
      return name;
    });
  }

  function removePhotos(names) {
    for (const name of names) {
      fs.rmSync(path.join(uploadDir, name), { force: true });
    }
  }

  /* ---------- handler ---------- */

  function list(req, res) {
    const query = new URL(req.url, "http://localhost").searchParams;
    const limit = Math.min(Math.max(parseInt(query.get("limit")) || 10, 1), 50);
    const offset = Math.max(parseInt(query.get("offset")) || 0, 0);
    const viewer = currentUser(req);
    // Daftar disimpan dari yang terbaru.
    const available = db.products.filter((p) => p.status === "tersedia");
    sendJson(res, 200, {
      products: available
        .slice(offset, offset + limit)
        .map((p) => publicProduct(p, viewer)),
      total: available.length,
    });
  }

  function mine(req, res) {
    const user = requireUser(req);
    const own = db.products.filter((p) => p.sellerId === user.id);
    sendJson(res, 200, { products: own.map((p) => publicProduct(p, user)) });
  }

  function detail(req, res, id) {
    const product = findProduct(id);
    sendJson(res, 200, {
      product: publicProduct(product, currentUser(req)),
    });
  }

  async function create(req, res) {
    requireUser(req); // cek dulu sebelum menerima unggahan besar
    const body = await readJson(req, MAX_UPLOAD_BODY);
    const user = requireUser(req);
    const { data, photos } = validate(body);

    const count = db.products.filter((p) => p.sellerId === user.id).length;
    if (count >= MAX_PRODUCTS_PER_USER) {
      throw new HttpError(409, "Batas jumlah barang sudah tercapai.");
    }
    if (!allow(`sell:${user.id}`, 30)) {
      throw new HttpError(429, "Terlalu banyak unggahan. Coba lagi nanti.");
    }

    const product = {
      id: crypto.randomUUID(),
      sellerId: user.id,
      ...data,
      photos: writePhotos(photos),
      status: "tersedia",
      createdAt: new Date().toISOString(),
    };
    db.products.unshift(product);
    saveDb();
    sendJson(res, 201, { product: publicProduct(product, user) });
  }

  async function update(req, res, id) {
    requireUser(req);
    const body = await readJson(req, MAX_UPLOAD_BODY);
    const user = requireUser(req);
    const product = findOwnProduct(id, user);
    const { data, photos } = validate(body, product.photos);

    const before = product.photos;
    Object.assign(product, data, {
      photos: writePhotos(photos),
      updatedAt: new Date().toISOString(),
    });
    saveDb();
    removePhotos(before.filter((name) => !product.photos.includes(name)));
    sendJson(res, 200, { product: publicProduct(product, user) });
  }

  async function setStatus(req, res, id) {
    requireUser(req);
    const body = await readJson(req);
    const user = requireUser(req);
    const product = findOwnProduct(id, user);
    if (!STATUSES.includes(body.status)) {
      throw new HttpError(400, "Status tidak valid.");
    }
    // Barang yang sedang dipesan dikembalikan oleh pembatalan pesanan.
    if (body.status === "tersedia" && hasOrders(product, true)) {
      throw new HttpError(
        409,
        "Barang ini punya pesanan yang masih berjalan.",
      );
    }
    product.status = body.status;
    saveDb();
    sendJson(res, 200, { product: publicProduct(product, user) });
  }

  function remove(req, res, id) {
    const user = requireUser(req);
    const product = findOwnProduct(id, user);
    if (hasOrders(product)) {
      throw new HttpError(
        409,
        "Barang ini punya riwayat pesanan, tidak bisa dihapus.",
      );
    }
    db.products.splice(db.products.indexOf(product), 1);
    saveDb();
    removePhotos(product.photos);
    sendJson(res, 200, { ok: true });
  }

  const ID = "([a-f0-9-]{36})";
  return [
    ["GET", /^\/api\/products$/, list],
    ["POST", /^\/api\/products$/, create],
    ["GET", /^\/api\/my-products$/, mine],
    ["GET", new RegExp(`^/api/products/${ID}$`), detail],
    ["PUT", new RegExp(`^/api/products/${ID}$`), update],
    ["DELETE", new RegExp(`^/api/products/${ID}$`), remove],
    ["POST", new RegExp(`^/api/products/${ID}/status$`), setStatus],
  ];
};
