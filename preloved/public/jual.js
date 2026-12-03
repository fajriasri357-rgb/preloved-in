// Form pasang barang baru dan edit barang (jual.html?id=...).
(async () => {
  const form = document.getElementById("sell-form");
  const notice = document.getElementById("notice");
  const fileInput = document.getElementById("photos");
  const photoList = document.getElementById("photo-list");
  const photoError = document.getElementById("photos-error");
  const priceInput = document.getElementById("price");
  const submit = form.querySelector('[type="submit"]');

  const MAX_PHOTOS = 4;
  const MAX_SIDE = 1200;
  const editId = new URLSearchParams(location.search).get("id");
  let photos = []; // URL foto lama atau data URL foto baru

  const user = await session;
  if (user === null) {
    const here = `jual.html${location.search}`;
    location.replace(`login.html?next=${encodeURIComponent(here)}`);
    return;
  }

  function renderPhotos() {
    photoList.replaceChildren(
      ...photos.map((src, index) => {
        const item = document.createElement("li");
        const img = document.createElement("img");
        img.src = src;
        img.alt = `Foto ${index + 1}`;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "✕";
        remove.setAttribute("aria-label", `Hapus foto ${index + 1}`);
        remove.addEventListener("click", () => {
          photos.splice(index, 1);
          renderPhotos();
        });
        item.append(img, remove);
        return item;
      }),
    );
    fileInput.disabled = photos.length >= MAX_PHOTOS;
  }

  // Perkecil foto dan ubah ke JPEG. Ini juga membuang data lokasi (EXIF).
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(
        1,
        MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; // latar untuk PNG transparan
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.82);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  fileInput.addEventListener("change", async () => {
    const files = [...fileInput.files];
    fileInput.value = "";
    photoError.textContent = "";
    submit.disabled = true;
    for (const file of files) {
      if (photos.length >= MAX_PHOTOS) {
        photoError.textContent = `Maksimal ${MAX_PHOTOS} foto.`;
        break;
      }
      try {
        const data = await shrink(file);
        if (photos.length < MAX_PHOTOS) photos.push(data);
      } catch {
        photoError.textContent = `“${file.name}” tidak bisa dibaca. Pakai JPG atau PNG.`;
      }
      renderPhotos();
    }
    submit.disabled = false;
  });

  const formatPrice = (value) => {
    const digits = String(value).replace(/\D/g, "").slice(0, 9);
    return digits ? Number(digits).toLocaleString("id-ID") : "";
  };
  priceInput.addEventListener("input", () => {
    priceInput.value = formatPrice(priceInput.value);
  });

  if (editId) {
    document.title = "Edit barang — preloved";
    document.getElementById("page-title").textContent = "Edit barang";
    submit.textContent = "Simpan perubahan";
    try {
      const { product } = await api(
        `/api/products/${encodeURIComponent(editId)}`,
      );
      if (!product.mine) throw { error: "Barang ini bukan milik Anda." };
      for (const name of ["title", "brand", "size", "category", "condition", "description"]) {
        form.elements[name].value = product[name];
      }
      priceInput.value = formatPrice(product.price);
      photos = product.photos;
      renderPhotos();
    } catch (problem) {
      notice.textContent = problem.error;
      return;
    }
  } else if (user === undefined) {
    notice.textContent = "Tidak bisa terhubung ke server.";
    return;
  }

  notice.hidden = true;
  form.hidden = false;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showErrors(form, {});
    submit.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    data.photos = photos;
    try {
      const { product } = await api(
        editId
          ? `/api/products/${encodeURIComponent(editId)}`
          : "/api/products",
        data,
        editId ? "PUT" : "POST",
      );
      location.href = `barang.html?id=${product.id}`;
    } catch (problem) {
      showErrors(form, problem);
      if (!problem.fields) {
        form.querySelector(".form-alert").scrollIntoView({ block: "center" });
      }
      submit.disabled = false;
    }
  });
})();
