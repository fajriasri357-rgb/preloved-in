// Logika login, daftar, dan status akun di header.

async function api(path, data, method = "POST") {
  const options = data
    ? {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }
    : {};
  let response;
  let body;
  try {
    response = await fetch(path, options);
    body = await response.json();
  } catch {
    throw {
      error:
        "Tidak bisa terhubung ke server. Jalankan “node server.js” lalu buka http://localhost:3000.",
    };
  }
  if (!response.ok) throw body;
  return body;
}

// Halaman tujuan setelah login. Hanya halaman sendiri yang diizinkan,
// supaya tautan "?next=" tidak bisa mengarahkan ke situs lain.
function nextPage() {
  const next = new URLSearchParams(location.search).get("next") || "";
  const allowed = /^(jual|barang-saya|barang)\.html(\?id=[a-f0-9-]+)?$/;
  return allowed.test(next) ? next : "index.html";
}

/* ---------- form login & daftar ---------- */

function showErrors(form, { error, fields = {} }) {
  const alert = form.querySelector(".form-alert");
  alert.textContent = error || "";
  alert.hidden = !error;

  let firstInvalid = null;
  for (const input of form.querySelectorAll("[name]")) {
    const message = fields[input.name] || "";
    document.getElementById(`${input.id}-error`).textContent = message;
    input.setAttribute("aria-invalid", message ? "true" : "false");
    if (message && !firstInvalid) firstInvalid = input;
  }
  if (firstInvalid) firstInvalid.focus();
}

function setupForm(id, endpoint) {
  const form = document.getElementById(id);
  if (!form) return;
  const submit = form.querySelector('[type="submit"]');

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showErrors(form, {});
    submit.disabled = true;
    try {
      await api(endpoint, Object.fromEntries(new FormData(form)));
      location.href = nextPage();
    } catch (problem) {
      showErrors(form, problem);
      submit.disabled = false;
    }
  });
}

setupForm("login-form", "/api/login");
setupForm("register-form", "/api/register");

// Tujuan "next" ikut terbawa saat pindah antara halaman log in dan daftar.
if (nextPage() !== "index.html") {
  for (const link of document.querySelectorAll(".form-switch a")) {
    link.search = `?next=${encodeURIComponent(nextPage())}`;
  }
}

for (const button of document.querySelectorAll(".toggle-password")) {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.target);
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.textContent = show ? "Sembunyikan" : "Lihat";
  });
}

/* ---------- status akun ---------- */

function showLoggedIn(container, user) {
  const name = document.createElement("span");
  name.className = "user-name";
  name.textContent = `Halo, ${user.username}`; // textContent: aman dari XSS

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn-outline";
  button.textContent = "Keluar";
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await api("/api/logout", {});
      location.href = "index.html";
    } catch (problem) {
      button.disabled = false;
      alert(problem.error);
    }
  });

  const mine = document.createElement("a");
  mine.href = "barang-saya.html";
  mine.textContent = "Barang saya";

  container.replaceChildren(name, mine, button);
}

async function checkSession() {
  let user;
  try {
    ({ user } = await api("/api/me"));
  } catch {
    return undefined; // server belum jalan: biarkan tampilan default
  }

  const headerAuth = document.getElementById("header-auth");
  if (user && headerAuth) showLoggedIn(headerAuth, user);

  // Yang sudah login tidak perlu melihat halaman login/daftar lagi.
  if (user && document.body.classList.contains("auth-page")) {
    location.replace(nextPage());
  }

  const sellButton = document.getElementById("sell-button");
  if (sellButton) {
    sellButton.addEventListener("click", () => {
      location.href = user ? "jual.html" : "daftar.html?next=jual.html";
    });
  }
  return user;
}

// Berisi: data pengguna, null (belum login), atau undefined (server mati).
const session = checkSession();
