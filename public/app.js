const $ = (id) => document.getElementById(id);
async function api(path, opts={}) {
  const r = await fetch(path, { credentials: "same-origin", ...opts });
  let data = null; try { data = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, data };
}
async function checkMe() {
  const r = await api("/api/me");
  if (r.ok) showApp();
}
function showApp() {
  $("login-section").hidden = true;
  $("app-section").hidden = false;
}
$("btn-login").onclick = async () => {
  const r = await api("/api/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ login: $("login").value.trim(), password: $("password").value }),
  });
  if (r.ok) { $("login-status").textContent = ""; showApp(); }
  else $("login-status").textContent = "Неверный логин или пароль";
};
$("btn-generate").onclick = async () => {
  const prompt = $("prompt").value.trim();
  const negative = $("negative").value.trim();
  if (!prompt) return;
  $("btn-generate").disabled = true;
  $("result").style.display = "none";
  $("gen-status").textContent = "Ставлю в очередь...";
  const r = await api("/api/generate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, negative }),
  });
  if (!r.ok) { $("gen-status").textContent = "Ошибка"; $("btn-generate").disabled = false; return; }
  poll(r.data.id);
};
async function poll(id) {
  let n = 0;
  const iv = setInterval(async () => {
    n++;
    if (n > 180) { clearInterval(iv); $("gen-status").textContent = "Таймаут"; $("btn-generate").disabled = false; return; }
    const r = await api(`/api/status?id=${encodeURIComponent(id)}`);
    if (!r.ok) return;
    const j = r.data;
    if (j.status === "done" && j.imageUrl) {
      clearInterval(iv);
      $("gen-status").textContent = "Готово!";
      $("result").src = j.imageUrl;
      $("result").style.display = "block";
      $("btn-generate").disabled = false;
    } else if (j.status === "error") {
      clearInterval(iv);
      $("gen-status").textContent = "Ошибка: " + (j.error || "");
      $("btn-generate").disabled = false;
    } else {
      $("gen-status").textContent = `Рисую... (${n * 2} сек)`;
    }
  }, 2000);
}
checkMe();
