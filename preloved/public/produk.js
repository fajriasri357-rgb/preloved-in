// Menampilkan barang di halaman utama, halaman detail, dan "Barang saya".
// Semua teks dari pengguna dimasukkan lewat textContent (aman dari XSS).
(() => {
  // el("div", { class: "x" }, anak1, anak2)
  function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      node.setAttribute(name, value);
    }
    node.append(...children.filter(Boolean));
    return node;
  }

  const rupiah = (number) => `Rp ${number.toLocaleString("id-ID")}`;
  const detailUrl = (p) => `barang.html?id=${p.id}`;
  const sizeAndCondition = (p) =>
    [p.size, p.condition].filter(Boolean).join(" · ");

  /* ---------- halaman utama ---------- */

  function productCard(p) {
    return el(
      "a",
      { class: "card", href: detailUrl(p) },
      el(
        "div",
        { class: "thumb" },
        el("img", { src: p.photos[0], alt: p.title, loading: "lazy" }),
      ),
      el(
        "div",
        { class: "meta" },
        el("div", { class: "brand" }, p.brand),
        el("div", { class: "cond" }, sizeAndCondition(p)),
        el("div", { class: "price" }, rupiah(p.price)),
      ),
    );
  }

  async function showHome(grid) {
    const more = document.querySelector(".more");
    const button = more.querySelector("button");
    // Barang contoh bawaan mockup tetap tampil setelah barang asli.
    const firstSample = grid.firstElementChild;
    let offset = 0;
    more.hidden = true;

    async function loadPage() {
      button.disabled = true;
      try {
        const { products, total } = await api(
          `/api/products?limit=10&offset=${offset}`,
        );
        for (const p of products) {
          // Lewati yang sudah tampil (bisa bergeser jika ada barang baru).
          if (!grid.querySelector(`[href="${detailUrl(p)}"]`)) {
            grid.insertBefore(productCard(p), firstSample);
          }
        }
        offset += products.length;
        more.hidden = offset >= total;
      } catch {
        // server belum jalan: hanya barang contoh yang tampil
      }
      button.disabled = false;
    }

    button.addEventListener("click", loadPage);
    await loadPage();
  }

  /* ---------- halaman detail ---------- */

  async function showDetail(container) {
    const notice = document.getElementById("notice");
    const id = new URLSearchParams(location.search).get("id") || "";
    let p;
    if (!/^[a-f0-9-]{36}$/.test(id)) {
      notice.textContent = "Barang tidak ditemukan.";
      return;
    }
    try {
      ({ product: p } = await api(`/api/products/${encodeURIComponent(id)}`));
    } catch (problem) {
      notice.textContent = problem.error;
      return;
    }
    document.title = `${p.title} — preloved`;

    const main = el("img", {
      class: "detail-photo",
      src: p.photos[0],
      alt: p.title,
    });
    const thumbs = el("div", { class: "detail-thumbs" });
    if (p.photos.length > 1) {
      p.photos.forEach((src, index) => {
        const button = el(
          "button",
          { type: "button", "aria-label": `Lihat foto ${index + 1}` },
          el("img", { src, alt: "" }),
        );
        button.addEventListener("click", () => (main.src = src));
        thumbs.append(button);
      });
    }

    const sold = p.status === "terjual";
    const facts = [
      ["Merek", p.brand],
      ["Ukuran", p.size || "-"],
      ["Kondisi", p.condition],
      ["Kategori", p.category],
      ["Penjual", p.seller],
    ];

    container.append(
      el("div", { class: "detail-gallery" }, main, thumbs),
      el(
        "div",
        { class: "detail-info" },
        sold && el("span", { class: "badge" }, "Terjual"),
        el("h1", {}, p.title),
        el("p", { class: "detail-price" }, rupiah(p.price)),
        el(
          "dl",
          {},
          ...facts.flatMap(([label, value]) => [
            el("dt", {}, label),
            el("dd", {}, value),
          ]),
        ),
        p.description && el("p", { class: "detail-text" }, p.description),
        p.mine &&
          el(
            "div",
            { class: "actions" },
            el(
              "a",
              { class: "btn-solid", href: `jual.html?id=${p.id}` },
              "Edit barang",
            ),
            el(
              "a",
              { class: "btn-secondary", href: "barang-saya.html" },
              "Barang saya",
            ),
          ),
      ),
    );
    notice.hidden = true;
    container.hidden = false;
  }

  /* ---------- barang saya ---------- */

  async function showMine(list) {
    const notice = document.getElementById("notice");
    if ((await session) === null) {
      location.replace("login.html?next=barang-saya.html");
      return;
    }

    async function load() {
      const { products } = await api("/api/my-products");
      list.replaceChildren(...products.map(row));
      notice.textContent = "Belum ada barang. Yuk pasang barang pertama Anda.";
      notice.hidden = products.length > 0;
    }

    async function run(button, action) {
      button.disabled = true;
      try {
        await action();
        await load();
      } catch (problem) {
        alert(problem.error);
        button.disabled = false;
      }
    }

    function row(p) {
      const sold = p.status === "terjual";
      const url = `/api/products/${p.id}`;

      const toggle = el(
        "button",
        { type: "button", class: "btn-secondary" },
        sold ? "Tandai tersedia" : "Tandai terjual",
      );
      toggle.addEventListener("click", () =>
        run(toggle, () =>
          api(`${url}/status`, { status: sold ? "tersedia" : "terjual" }),
        ),
      );

      const remove = el(
        "button",
        { type: "button", class: "btn-secondary danger" },
        "Hapus",
      );
      remove.addEventListener("click", () => {
        if (!confirm(`Hapus “${p.title}”? Tidak bisa dibatalkan.`)) return;
        run(remove, () => api(url, {}, "DELETE"));
      });

      return el(
        "li",
        { class: "my-item" },
        el("img", { src: p.photos[0], alt: "" }),
        el(
          "div",
          { class: "my-info" },
          el("a", { href: detailUrl(p), class: "my-title" }, p.title),
          el("div", {}, rupiah(p.price)),
          el(
            "span",
            { class: sold ? "badge" : "badge available" },
            sold ? "Terjual" : "Tersedia",
          ),
        ),
        el(
          "div",
          { class: "actions" },
          el(
            "a",
            { class: "btn-secondary", href: `jual.html?id=${p.id}` },
            "Edit",
          ),
          toggle,
          remove,
        ),
      );
    }

    try {
      await load();
    } catch (problem) {
      notice.textContent = problem.error;
    }
  }

  const grid = document.getElementById("grid");
  const detail = document.getElementById("detail");
  const myList = document.getElementById("my-list");
  if (grid) showHome(grid);
  if (detail) showDetail(detail);
  if (myList) showMine(myList);
})();
