(function () {
  const $ = (id) => document.getElementById(id);
  let mode = "login"; // "setup" | "register" | "login"
  let canRegister = true;

  function applyTheme(t) {
    document.documentElement.dataset.theme = t === "dark" ? "dark" : "light";
    localStorage.setItem("alfawaves_theme", t === "dark" ? "dark" : "light");
    const btn = $("themeToggle");
    if (btn) btn.textContent = document.documentElement.dataset.theme === "dark" ? "☀️" : "🌙";
  }

  applyTheme(localStorage.getItem("alfawaves_theme") || "light");
  $("themeToggle").onclick = () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  };

  async function api(url, data) {
    const r = await fetch(url, {
      method: data ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "X-Requested-With": "alfawaves" },
      body: data ? JSON.stringify(data) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Something went wrong.");
    return j;
  }

  function renderMode() {
    $("err").classList.add("hidden");
    if (mode === "setup") {
      $("title").textContent = "Create your admin account";
      $("sub").textContent = "First time here? Set up Account 1 of 3 for Alfawaves.";
      $("nameField").classList.remove("hidden");
      $("pwHint").classList.remove("hidden");
      $("submit").textContent = "Create admin account";
      $("password").autocomplete = "new-password";
      $("switchWrap").classList.add("hidden");
    } else if (mode === "register") {
      $("title").textContent = "Create an account";
      $("sub").textContent = "Register a new admin account (maximum 3 accounts).";
      $("nameField").classList.remove("hidden");
      $("pwHint").classList.remove("hidden");
      $("submit").textContent = "Create account & sign in";
      $("password").autocomplete = "new-password";
      $("switchWrap").classList.remove("hidden");
      $("switchText").textContent = "Already have an account?";
      $("switchBtn").textContent = "Sign in";
    } else {
      $("title").textContent = "Welcome back";
      $("sub").textContent = "Sign in to manage your inventory.";
      $("nameField").classList.add("hidden");
      $("pwHint").classList.add("hidden");
      $("submit").textContent = "Sign in";
      $("password").autocomplete = "current-password";
      $("switchWrap").classList.toggle("hidden", !canRegister);
      $("switchText").textContent = "Don't have an account?";
      $("switchBtn").textContent = "Create account";
    }
  }

  api("/api/auth/status").then((s) => {
    if (s.user) return (location.href = "/");
    if (s.theme) applyTheme(s.theme);
    canRegister = !!s.can_register;
    mode = s.needs_setup ? "setup" : "login";
    renderMode();
  });

  $("switchBtn").addEventListener("click", () => {
    if (mode === "login" && canRegister) mode = "register";
    else mode = "login";
    renderMode();
  });

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("err").classList.add("hidden");
    $("submit").disabled = true;
    try {
      const payload = { email: $("email").value, password: $("password").value };
      if (mode !== "login") payload.name = $("name").value;
      const endpoint = mode === "setup" ? "/api/auth/setup" : mode === "register" ? "/api/auth/register" : "/api/auth/login";
      await api(endpoint, payload);
      location.href = "/";
    } catch (err) {
      $("err").textContent = err.message;
      $("err").classList.remove("hidden");
      $("submit").disabled = false;
    }
  });
})();