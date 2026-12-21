/* Alfawaves frontend - vanilla JS single-page app (hash routing) */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const view = $("#view");
  const layer = $("#layer");
  const state = {
    cur: "KSh",
    theme: "light",
    user: null,
    biz: "Alfawaves",
    cats: [],
    inv: { q: "", status: "", category: "", sort: "updated", page: 1, per: 8 },
    selected: new Set(),
    reportKind: "stock",
    reportCat: "",
  };

  /* ---------------- helpers ---------------- */
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => `${state.cur} ${Number(n || 0).toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  const int = (n) => Number(n || 0).toLocaleString("en-KE");
  const ICON = {
    grid: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/>',
    box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z"/><circle cx="7.5" cy="7.5" r="1"/>',
    bell: '<path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0"/>',
    file: '<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h8"/>',
    cog: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    warn: '<path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0zM12 9v4M12 17h.01"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6"/>',
    down: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    upload: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
    menu: '<path d="M3 12h18M3 6h18M3 18h18"/>',
    cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
  };
  const ic = (n) => `<svg viewBox="0 0 24 24">${ICON[n]}</svg>`;

  function applyTheme(t) {
    state.theme = t === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = state.theme;
    localStorage.setItem("alfawaves_theme", state.theme);
    const btn = $("#themeToggle");
    if (btn) btn.textContent = state.theme === "dark" ? "☀️" : "🌙";
  }

  async function api(url, opts = {}) {
    const init = { method: opts.method || "GET", headers: { "X-Requested-With": "alfawaves" } };
    if (opts.body instanceof FormData) init.body = opts.body;
    else if (opts.body) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    const r = await fetch(url, init);
    if (r.status === 401) { location.href = "/login"; throw new Error("Signed out"); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Something went wrong.");
    return j;
  }
  const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v != null)).toString();

  function toast(msg, kind = "ok") {
    const t = document.createElement("div");
    t.className = `toast ${kind}`;
    t.textContent = msg;
    $("#toasts").append(t);
    setTimeout(() => t.remove(), 3800);
  }
  function ago(iso) {
    const t = new Date(iso.endsWith("Z") ? iso : iso + "Z");
    const s = (Date.now() - t) / 1000;
    if (s < 60) return "Just now";
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} hour${s >= 7200 ? "s" : ""} ago`;
    if (s < 172800) return "Yesterday";
    return t.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  const pill = (st) => `<span class="pill ${st}">${{ in: "In stock", low: "Low stock", out: "Out of stock" }[st]}</span>`;
  const thumb = (it) => `<div class="thumb">${it.photo_url ? `<img src="${esc(it.photo_url)}" alt="">` : esc(it.name.slice(0, 1).toUpperCase())}</div>`;
  const skeleton = () => (view.innerHTML = `<div class="page"><div class="skeleton" style="width:200px;height:28px"></div><div class="skeleton" style="width:60%"></div><div class="card" style="margin-top:20px"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div>`);

  function openLayer(kind, html) {
    closeLayer();
    const wrap = document.createElement("div");
    wrap.className = `overlay ${kind}-wrap`;
    wrap.innerHTML = html;
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) closeLayer(); });
    layer.append(wrap);
    return wrap;
  }
  function closeLayer() { layer.innerHTML = ""; }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeLayer(); });

  function confirmBox(title, message, okLabel, onOk) {
    const w = openLayer("modal", `<div class="modal"><header><h2>${esc(title)}</h2></header><div class="body"><p>${esc(message)}</p></div>
      <footer><button class="btn" data-x>Cancel</button><button class="btn danger solid" data-ok>${esc(okLabel)}</button></footer></div>`);
    $("[data-x]", w).onclick = closeLayer;
    $("[data-ok]", w).onclick = async () => { try { await onOk(); closeLayer(); } catch (e) { toast(e.message, "error"); } };
  }

  /* ---------------- shell ---------------- */
  const NAV = [
    ["dashboard", "Dashboard", "grid"], ["inventory", "Inventory", "box"],
    ["categories", "Categories", "tag"], ["alerts", "Stock alerts", "bell"], ["reports", "Reports", "file"],
  ];
  let alertCount = 0;
  function drawNav() {
    const cur = (location.hash.slice(2) || "dashboard").split("?")[0];
    const link = ([id, label, icon]) =>
      `<a href="#/${id}" class="${cur === id ? "active" : ""}">${ic(icon)}${label}${id === "alerts" && alertCount ? `<span class="badge">${alertCount}</span>` : ""}</a>`;
    $("#nav").innerHTML = NAV.map(link).join("");
    $("#navBottom").innerHTML = link(["settings", "Settings", "cog"]);
    $("#sidebar").classList.remove("open");
  }
  async function refreshAlertCount() {
    try { const a = await api("/api/alerts"); alertCount = a.items.length; drawNav(); } catch (_) {}
  }
  const head = (title, sub, actions = "") =>
    `<div class="page-head"><div style="display:flex;gap:12px;align-items:flex-start"><button class="icon-btn menu-btn" id="menuBtn" aria-label="Menu">${ic("menu")}</button><div><h1>${title}</h1><p>${sub}</p></div></div><div class="head-actions">${actions}</div></div>`;
  const bindMenu = () => { const b = $("#menuBtn"); if (b) b.onclick = () => $("#sidebar").classList.toggle("open"); };

  async function loadCats() { state.cats = (await api("/api/categories")).categories; return state.cats; }

  /* ---------------- dashboard ---------------- */
  async function dashboard() {
    skeleton();
    const d = await api("/api/dashboard");
    const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    const max = Math.max(1, ...d.by_category.map((c) => c.n));
    view.innerHTML = `<div class="page">
      ${head("Dashboard", `${today} · here is what needs your attention today`,
        `<div class="search">${ic("search")}<input type="text" id="gsearch" placeholder="Search items, SKUs, distributor"></div>
         <button class="btn primary" id="addBtn">${ic("plus")}Add item</button>`)}
      ${d.attention
        ? `<div class="banner">${ic("warn")}${d.attention} item${d.attention > 1 ? "s" : ""} need restocking — ${d.out} ${d.out === 1 ? "is" : "are"} completely out of stock.<a href="#/alerts">Review alerts</a></div>`
        : `<div class="banner good">${ic("check")}All items are above their minimum stock level.</div>`}
      <div class="grid4">
        <div class="card stat"><div class="glyph">${ic("box")}</div><div class="label">Total items</div><div class="big">${int(d.total_items)}</div><small>across ${d.categories} categories · ${int(d.units)} units</small></div>
        <div class="card stat"><div class="glyph red">${ic("bell")}</div><div class="label">Needs attention</div><div class="big ${d.attention ? "bad" : ""}">${d.attention}</div><small>${d.low} low · ${d.out} out of stock</small></div>
        <div class="card stat"><div class="glyph">${ic("tag")}</div><div class="label">Categories</div><div class="big">${d.categories}</div><small>${d.largest_category ? esc(d.largest_category) + " is the largest" : "No items yet"}</small></div>
        <div class="card stat"><div class="glyph">${ic("cash")}</div><div class="label">Inventory value</div><div class="big" style="font-size:25px;padding:5px 0">${money(d.value)}</div><small>at buying price · sells for ${money(d.retail)}</small></div>
      </div>
      <div class="grid2">
        <div class="card"><div class="card-head"><h2>Stock by category</h2><a href="#/categories">All categories</a></div>
          <div class="bars">${d.by_category.length ? d.by_category.map((c) => `<div class="bar-row"><span>${esc(c.name)}</span><div class="bar-track"><div class="bar-fill" style="width:0" data-w="${(c.n / max) * 100}"></div></div><b>${c.n}</b></div>`).join("") : '<div class="empty">No items yet.</div>'}</div></div>
        <div class="card"><div class="card-head"><h2>Needs restocking</h2><a href="#/alerts">View all</a></div>
          ${d.restock.length ? d.restock.map((i) => `<div class="list-row"><div class="grow"><b>${esc(i.name)}</b><small>${esc(i.category)} · ${esc(i.distributor || "No distributor")} · min ${i.min_stock}</small></div>
            <span class="qty-tag ${i.status}">${i.quantity ? i.quantity + " left" : "Out"}</span><button class="btn sm" data-reorder="${i.id}">Reorder</button></div>`).join("") : `<div class="empty">${ic("check")}<div>Nothing to restock right now.</div></div>`}</div>
      </div>
      <div class="card"><div class="card-head"><h2>Recent activity</h2><a href="#/inventory">Open inventory</a></div>
        <div class="table-wrap"><table><thead><tr><th>Item</th><th>Category</th><th>Distributor</th><th>Qty</th><th>Buying</th><th>Selling</th><th>Status</th><th>Updated</th></tr></thead><tbody>
          ${d.recent.length ? d.recent.map((i) => `<tr><td class="name">${esc(i.name)}</td><td class="muted">${esc(i.category)}</td><td class="muted">${esc(i.distributor || "—")}</td><td class="num">${int(i.quantity)}</td><td class="num">${money(i.buying_price)}</td><td class="num">${money(i.selling_price)}</td><td>${pill(i.status)}</td><td class="muted">${ago(i.updated_at)}</td></tr>`).join("") : `<tr><td colspan="8"><div class="empty">${ic("box")}<div>No items yet. Add your first item to get started.</div></div></td></tr>`}
        </tbody></table></div></div></div>`;
    bindMenu();
    requestAnimationFrame(() => $$("[data-w]").forEach((b) => (b.style.width = b.dataset.w + "%")));
    $("#addBtn").onclick = () => itemDrawer();
    $("#gsearch").onkeydown = (e) => { if (e.key === "Enter") { state.inv.q = e.target.value; state.inv.page = 1; location.hash = "#/inventory"; } };
    $$("[data-reorder]").forEach((b) => (b.onclick = () => openStockModal(d.restock.find((i) => i.id == b.dataset.reorder), "in", true)));
  }

  /* ---------------- inventory ---------------- */
  async function inventory() {
    if (!view.querySelector("#invTable")) skeleton();
    const f = state.inv;
    const [data] = await Promise.all([api("/api/items?" + qs({ q: f.q, status: f.status, category: f.category, sort: f.sort, page: f.page, per_page: f.per })), loadCats()]);
    const c = data.counts;
    const pages = Math.max(1, Math.ceil(data.total / f.per));
    if (f.page > pages) { f.page = pages; return inventory(); }
    const chip = (key, label, n) => `<button class="chip ${f.status === key ? "active" : ""}" data-status="${key}">${label}<b>${n}</b></button>`;
    view.innerHTML = `<div class="page" id="invTable">
      ${head("Inventory", `${int(c.total)} items · ${money(c.value)} stock cost · ${money(c.retail)} selling value`,
        `<a class="btn" href="/api/export/items.csv?${qs({ q: f.q, status: f.status, category: f.category })}">${ic("down")}Export CSV</a><button class="btn primary" id="addBtn">${ic("plus")}Add item</button>`)}
      <div class="toolbar">
        <div class="chips">${chip("", "All", c.total)}${chip("in", "In stock", c.in_stock)}${chip("low", "Low stock", c.low)}${chip("out", "Out of stock", c.out)}</div>
        <div class="spacer"></div>
        <div class="search">${ic("search")}<input type="text" id="q" placeholder="Search name, SKU, distributor" value="${esc(f.q)}"></div>
        <select id="fcat"><option value="">All categories</option>${state.cats.map((x) => `<option value="${x.id}" ${f.category == x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
        <select id="fsort">${[["updated", "Recently updated"], ["name", "Name A–Z"], ["qty_asc", "Quantity: low to high"], ["qty_desc", "Quantity: high to low"], ["price_desc", "Price: high to low"], ["price_asc", "Price: low to high"]].map(([v, l]) => `<option value="${v}" ${f.sort === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      </div>
      <div id="bulk"></div>
      <div class="card" style="padding:8px 12px"><div class="table-wrap"><table><thead><tr>
        <th style="width:34px"><input type="checkbox" id="all"></th><th>Item</th><th>Category</th><th>Distributing company</th><th>Quantity (min)</th><th>Buying price</th><th>Selling price</th><th>Status</th><th class="right">Actions</th></tr></thead><tbody>
        ${data.items.length ? data.items.map((i) => `<tr data-id="${i.id}" class="${state.selected.has(i.id) ? "sel" : ""}">
          <td><input type="checkbox" class="rowchk" value="${i.id}" ${state.selected.has(i.id) ? "checked" : ""}></td>
          <td><div class="item-cell">${thumb(i)}<div><span class="name">${esc(i.name)}</span><small>${esc(i.sku)}</small></div></div></td>
          <td class="muted">${esc(i.category)}</td>
          <td class="muted">${esc(i.distributor || "—")}</td>
          <td class="num"><b>${int(i.quantity)}</b> <span class="muted">/ ${i.min_stock}</span></td>
          <td class="num">${money(i.buying_price)}</td>
          <td class="num">${money(i.selling_price)}<small class="profit">${i.margin >= 0 ? "+" : ""}${money(i.margin)} each</small></td>
          <td>${pill(i.status)}</td>
          <td><div class="actions">
            <button class="icon-btn good" title="Add stock" data-act="in">${ic("down")}</button>
            <button class="icon-btn bad" title="Remove stock" data-act="out">${ic("up")}</button>
            <button class="icon-btn" title="History" data-act="hist">${ic("clock")}</button>
            <button class="icon-btn" title="Edit" data-act="edit">${ic("edit")}</button>
            <button class="icon-btn bad" title="Delete" data-act="del">${ic("trash")}</button></div></td></tr>`).join("")
          : `<tr><td colspan="9"><div class="empty">${ic("box")}<div>${f.q || f.status || f.category ? "No items match your filters." : "No items yet. Click “Add item” to get started."}</div></div></td></tr>`}
      </tbody></table></div>
      <div class="pager"><span>Showing ${data.total ? (f.page - 1) * f.per + 1 : 0}–${Math.min(f.page * f.per, data.total)} of ${data.total} items</span>
        <div class="pages"><button data-p="${f.page - 1}" ${f.page <= 1 ? "disabled" : ""}>‹</button>${pageButtons(f.page, pages)}<button data-p="${f.page + 1}" ${f.page >= pages ? "disabled" : ""}>›</button></div></div></div></div>`;
    bindMenu();
    const byId = Object.fromEntries(data.items.map((i) => [i.id, i]));
    $("#addBtn").onclick = () => itemDrawer();
    $$("[data-status]").forEach((b) => (b.onclick = () => { f.status = b.dataset.status; f.page = 1; inventory(); }));
    let timer;
    $("#q").oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { f.q = e.target.value; f.page = 1; inventory().then(() => { const q = $("#q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }); }, 300); };
    $("#fcat").onchange = (e) => { f.category = e.target.value; f.page = 1; inventory(); };
    $("#fsort").onchange = (e) => { f.sort = e.target.value; f.page = 1; inventory(); };
    $$("[data-p]").forEach((b) => (b.onclick = () => { f.page = +b.dataset.p; inventory(); }));
    $$("tbody tr[data-id]").forEach((tr) => {
      const it = byId[tr.dataset.id];
      $$("[data-act]", tr).forEach((b) => (b.onclick = () => {
        const a = b.dataset.act;
        if (a === "in" || a === "out") openStockModal(it, a);
        else if (a === "hist") historyModal(it.id);
        else if (a === "edit") itemDrawer(it);
        else confirmBox("Delete item?", `“${it.name}” and its history will be permanently removed.`, "Delete", async () => { await api(`/api/items/${it.id}`, { method: "DELETE" }); state.selected.delete(it.id); toast("Item deleted."); inventory(); refreshAlertCount(); });
      }));
    });
    $$(".rowchk").forEach((c) => (c.onchange = () => { c.checked ? state.selected.add(+c.value) : state.selected.delete(+c.value); c.closest("tr").classList.toggle("sel", c.checked); drawBulk(); }));
    $("#all").onchange = (e) => { $$(".rowchk").forEach((c) => { c.checked = e.target.checked; c.dispatchEvent(new Event("change")); }); };
    drawBulk();
  }
  function pageButtons(cur, total) {
    const out = [];
    for (let p = 1; p <= total; p++) if (p === 1 || p === total || Math.abs(p - cur) <= 1) out.push(p); else if (out[out.length - 1] !== "…") out.push("…");
    return out.map((p) => (p === "…" ? "<span>…</span>" : `<button class="${p === cur ? "cur" : ""}" data-p="${p}">${p}</button>`)).join("");
  }
  function drawBulk() {
    const n = state.selected.size, box = $("#bulk");
    if (!box) return;
    if (!n) return (box.innerHTML = "");
    box.innerHTML = `<div class="bulkbar"><b>${n} selected</b><span style="flex:1"></span>
      <select id="bcat">${state.cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select>
      <button class="btn sm" id="bmove">Change category</button><button class="btn sm" id="bdel">Delete</button><button class="btn sm" id="bclear">Clear</button></div>`;
    $("#bclear").onclick = () => { state.selected.clear(); inventory(); };
    $("#bmove").onclick = async () => { try { await api("/api/items/bulk", { method: "POST", body: { action: "category", ids: [...state.selected], category_id: $("#bcat").value } }); toast("Category updated."); state.selected.clear(); inventory(); } catch (e) { toast(e.message, "error"); } };
    $("#bdel").onclick = () => confirmBox(`Delete ${n} items?`, "They and their history will be permanently removed.", "Delete", async () => { await api("/api/items/bulk", { method: "POST", body: { action: "delete", ids: [...state.selected] } }); state.selected.clear(); toast("Items deleted."); inventory(); refreshAlertCount(); });
  }

  /* ---------------- add / edit item drawer ---------------- */
  async function itemDrawer(item = null) {
    await loadCats();
    if (!state.cats.length) { toast("Create a category first.", "error"); return (location.hash = "#/categories"); }
    const editing = !!item;
    let photoFile = null;
    const w = openLayer("drawer", `<div class="drawer"><header><div><h2>${editing ? "Edit item" : "Add item"}</h2><p>Fields marked * are required.</p></div><button class="icon-btn" data-x>${ic("x")}</button></header>
      <form id="itemForm" novalidate style="display:contents"><div class="body">
        <div class="err hidden" id="ferr"></div>
        <div class="field"><label>Item name *</label><input type="text" name="name" placeholder="e.g. Ironbox, Televisions" maxlength="120" value="${esc(item?.name)}"></div>
        <div class="row2"><div class="field"><label>Category *</label><select name="category_id">${state.cats.map((c) => `<option value="${c.id}" ${item?.category_id === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
          <button type="button" class="link-btn" id="newCat">+ New category</button></div>
          <div class="field"><label>SKU</label><input type="text" name="sku" placeholder="Auto-generated if empty" maxlength="40" value="${esc(item?.sku)}"></div></div>
        <div class="field"><label>Distributing company</label><input type="text" name="distributor" placeholder="e.g. Hotpoint Distributors, Nexus Kenya Ltd" maxlength="120" value="${esc(item?.distributor)}"></div>
        <div class="row2"><div class="field"><label>${editing ? "Quantity in stock *" : "Opening quantity *"}</label><input type="number" name="quantity" min="0" step="1" placeholder="0" value="${editing ? item.quantity : ""}"></div>
          <div class="field"><label>Minimum stock *</label><input type="number" name="min_stock" min="0" step="1" placeholder="5" value="${item ? item.min_stock : ""}"></div></div>
        ${editing ? '<span class="hint muted" style="margin-top:-8px">Changing the quantity here is logged as a manual correction. For normal sales or deliveries, use the add/remove stock buttons.</span>' : ""}
        <div class="row2"><div class="field"><label>Buying price</label><div class="prefix"><span>${esc(state.cur)}</span><input type="number" name="buying_price" min="0" step="0.01" placeholder="0" value="${item ? item.buying_price : ""}"></div></div>
          <div class="field"><label>Selling price</label><div class="prefix"><span>${esc(state.cur)}</span><input type="number" name="selling_price" min="0" step="0.01" placeholder="0" value="${item ? item.selling_price : ""}"></div></div></div>
        <div class="preview-box"><span class="muted">Profit per unit</span><b id="margin">—</b></div>
        <div class="field"><label>Description <i>(optional)</i></label><textarea name="description" maxlength="500" placeholder="Brand, model, storage location...">${esc(item?.description)}</textarea></div>
        <div class="field"><label>Photo <i>(optional)</i></label><div class="drop" id="drop">${item?.photo_url ? `<img src="${esc(item.photo_url)}" alt="">` : ic("upload")}<div><b>Browse</b> or drag a photo here</div><small>PNG or JPG, up to 5 MB</small></div><input type="file" id="file" accept="image/png,image/jpeg" class="hidden"></div>
      </div>
      <footer><button type="button" class="btn ghost" data-x>Cancel</button>${editing ? "" : '<button type="button" class="btn" id="saveMore">Save and add another</button>'}<button type="submit" class="btn primary" id="saveBtn">${editing ? "Save changes" : "Save item"}</button></footer></form></div>`);
    const form = $("#itemForm", w);
    $$("[data-x]", w).forEach((b) => (b.onclick = closeLayer));
    const margin = () => { const b = +form.buying_price.value || 0, s = +form.selling_price.value || 0; const m = $("#margin", w); m.textContent = form.selling_price.value || form.buying_price.value ? money(s - b) : "—"; m.style.color = s - b < 0 ? "var(--bad)" : "var(--ok)"; };
    form.buying_price.oninput = form.selling_price.oninput = margin; margin();
    $("#newCat", w).onclick = () => {
      const name = prompt("New category name");
      if (!name || !name.trim()) return;
      api("/api/categories", { method: "POST", body: { name } }).then(async (c) => {
        await loadCats();
        form.category_id.innerHTML = state.cats.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
        form.category_id.value = c.id; toast("Category added.");
      }).catch((e) => toast(e.message, "error"));
    };
    const drop = $("#drop", w), file = $("#file", w);
    const pick = (f) => {
      if (!f) return;
      if (!/^image\/(png|jpeg)$/.test(f.type)) return toast("Photo must be a PNG or JPG.", "error");
      if (f.size > 5 * 1024 * 1024) return toast("Photo must be 5 MB or less.", "error");
      photoFile = f; drop.innerHTML = `<img src="${URL.createObjectURL(f)}" alt=""><div>${esc(f.name)}</div>`;
    };
    drop.onclick = () => file.click(); file.onchange = () => pick(file.files[0]);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); pick(e.dataTransfer.files[0]); };

    async function save(another) {
      const err = $("#ferr", w); err.classList.add("hidden");
      const body = Object.fromEntries(new FormData(form));
      if (!body.name.trim()) return showErr("Item name is required.");
      if (body.quantity === "") return showErr("Quantity is required.");
      if (body.min_stock === "") return showErr("Minimum stock is required.");
      function showErr(m) { err.textContent = m; err.classList.remove("hidden"); err.scrollIntoView({ block: "nearest" }); }
      $$("button", w).forEach((b) => (b.disabled = true));
      try {
        const r = await api(editing ? `/api/items/${item.id}` : "/api/items", { method: editing ? "PUT" : "POST", body });
        if (photoFile) { const fd = new FormData(); fd.append("photo", photoFile); await api(`/api/items/${r.item.id}/photo`, { method: "POST", body: fd }); }
        toast(editing ? "Item updated." : `${r.item.name} added (${r.item.sku}).`);
        closeLayer(); route(); refreshAlertCount();
        if (another) itemDrawer();
      } catch (e) { showErr(e.message); $$("button", w).forEach((b) => (b.disabled = false)); }
    }
    form.onsubmit = (e) => { e.preventDefault(); save(false); };
    const more = $("#saveMore", w); if (more) more.onclick = () => save(true);
    form.name.focus();
  }

  /* ---------------- stock in / out ---------------- */
  function openStockModal(item, kind = "in", suggested = false) {
    let k = kind;
    const w = openLayer("modal", `<div class="modal"><header><div><h2>Update stock</h2><p class="muted">${esc(item.name)} · ${esc(item.sku)}</p></div><button class="icon-btn" data-x>${ic("x")}</button></header>
      <form id="sf" novalidate style="display:contents"><div class="body">
        <div class="err hidden" id="serr"></div>
        <div class="seg"><button type="button" data-k="in">${ic("down")} Add stock</button><button type="button" data-k="out">${ic("up")} Remove stock</button></div>
        <div class="field"><label>Quantity</label><input type="number" id="sq" min="1" step="1" value="${suggested ? item.suggested_order : ""}" placeholder="0"></div>
        <div class="field"><label>Note <i>(optional)</i></label><input type="text" id="sn" maxlength="200" placeholder="e.g. Supplier delivery, customer sale"></div>
        <div class="preview-box"><div><small class="muted">Current</small><br><b>${int(item.quantity)}</b></div><div style="font-size:20px">→</div><div class="right"><small class="muted">After update</small><br><b id="after">—</b></div></div>
      </div><footer><button type="button" class="btn ghost" data-x>Cancel</button><button type="submit" class="btn primary" id="sbtn">Update stock</button></footer></form></div>`);
    $$("[data-x]", w).forEach((b) => (b.onclick = closeLayer));
    const q = $("#sq", w);
    const upd = () => {
      $$(".seg button", w).forEach((b) => (b.className = b.dataset.k === k ? `on ${k}` : ""));
      const n = parseInt(q.value) || 0, after = k === "in" ? item.quantity + n : item.quantity - n, a = $("#after", w);
      a.textContent = n ? int(after) : "—"; a.style.color = after < 0 ? "var(--bad)" : after <= item.min_stock && n ? "var(--warn)" : "var(--ink)";
    };
    $$(".seg button", w).forEach((b) => (b.onclick = () => { k = b.dataset.k; upd(); }));
    q.oninput = upd; upd(); q.focus();
    $("#sf", w).onsubmit = async (e) => {
      e.preventDefault();
      const err = $("#serr", w); err.classList.add("hidden");
      try {
        const r = await api(`/api/items/${item.id}/stock`, { method: "POST", body: { kind: k, quantity: q.value, note: $("#sn", w).value } });
        toast(`${r.item.name}: ${int(r.item.quantity)} now in stock.`);
        closeLayer(); route(); refreshAlertCount();
      } catch (ex) { err.textContent = ex.message; err.classList.remove("hidden"); }
    };
  }

  async function historyModal(id) {
    const { item, movements } = await api(`/api/items/${id}`);
    const label = { initial: "Opening stock", in: "Stock added", out: "Stock removed", adjust: "Correction" };
    openLayer("modal", `<div class="modal wide"><header><div><h2>${esc(item.name)}</h2><p class="muted">${esc(item.sku)} · ${esc(item.category)} · ${esc(item.distributor || "No distributor")}</p></div><button class="icon-btn" data-x>${ic("x")}</button></header>
      <div class="body"><div class="row2">
        <div class="preview-box"><span class="muted">In stock</span><b>${int(item.quantity)}</b></div>
        <div class="preview-box"><span class="muted">Status</span>${pill(item.status)}</div>
        <div class="preview-box"><span class="muted">Buying price</span><b>${money(item.buying_price)}</b></div>
        <div class="preview-box"><span class="muted">Selling price</span><b>${money(item.selling_price)}</b></div></div>
        ${item.description ? `<p class="muted">${esc(item.description)}</p>` : ""}
        <h3>Stock history</h3>
        <div class="table-wrap"><table><thead><tr><th>When</th><th>Type</th><th>Change</th><th>Balance</th><th>Note</th><th>By</th></tr></thead><tbody>
        ${movements.map((m) => `<tr><td class="muted">${ago(m.created_at)}</td><td>${label[m.kind]}</td><td class="num ${m.kind === "in" || m.kind === "initial" ? "move-in" : m.kind === "out" ? "move-out" : ""}">${m.kind === "out" ? "−" : m.kind === "adjust" ? "±" : "+"}${m.quantity}</td><td class="num"><b>${m.qty_after}</b></td><td class="muted">${esc(m.note)}</td><td class="muted">${esc(m.user)}</td></tr>`).join("")}</tbody></table></div></div></div>`);
    $("[data-x]", layer).onclick = closeLayer;
  }

  /* ---------------- categories (with item list inside each) ---------------- */
  async function categories() {
    skeleton();
    const cats = await loadCats();
    const total = cats.reduce((a, c) => a + c.items, 0);
    view.innerHTML = `<div class="page">${head("Categories", `${cats.length} categories · each category lists its items`)}
      <div class="card" style="margin-bottom:18px"><form id="cf" class="toolbar" style="margin:0;align-items:flex-end" novalidate>
        <div class="field" style="flex:1;min-width:180px"><label>New category</label><input type="text" id="cn" maxlength="60" placeholder="e.g. Electronics"></div>
        <div class="field" style="flex:2;min-width:220px"><label>Description <i>(optional)</i></label><input type="text" id="cd" maxlength="200"></div>
        <button class="btn primary" type="submit">${ic("plus")}Add category</button></form></div>
      <div class="card"><div class="table-wrap"><table><thead><tr><th>Category &amp; items</th><th>Description</th><th>Items</th><th>Stock cost</th><th>Needs attention</th><th class="right">Actions</th></tr></thead><tbody>
      ${cats.map((c) => `<tr>
        <td><div class="name">${esc(c.name)}</div>
          <div class="cat-items">${c.item_list && c.item_list.length ? c.item_list.map((it) => `<span class="cat-item-tag">${esc(it.name)} (${it.quantity})</span>`).join("") : '<span class="muted" style="font-size:12px">No items yet</span>'}</div></td>
        <td class="muted">${esc(c.description)}</td><td class="num">${c.items}</td><td class="num">${money(c.value)}</td>
        <td>${c.attention ? `<span class="pill low">${c.attention} to restock</span>` : '<span class="pill in">All good</span>'}</td>
        <td><div class="actions"><button class="btn sm ghost" data-view="${c.id}">View items</button><button class="icon-btn" data-edit="${c.id}" title="Edit">${ic("edit")}</button><button class="icon-btn bad" data-del="${c.id}" title="Delete">${ic("trash")}</button></div></td></tr>`).join("")}
      </tbody></table></div><p class="muted" style="padding:12px 12px 4px">A category with items cannot be deleted. Move its items to another category first. (${total} items in total)</p></div></div>`;
    bindMenu();
    $("#cf").onsubmit = async (e) => {
      e.preventDefault();
      try { await api("/api/categories", { method: "POST", body: { name: $("#cn").value, description: $("#cd").value } }); toast("Category added."); categories(); } catch (x) { toast(x.message, "error"); }
    };
    $$("[data-view]").forEach((b) => (b.onclick = () => { Object.assign(state.inv, { category: b.dataset.view, status: "", q: "", page: 1 }); location.hash = "#/inventory"; }));
    $$("[data-edit]").forEach((b) => (b.onclick = () => {
      const c = cats.find((x) => x.id == b.dataset.edit);
      const w = openLayer("modal", `<div class="modal"><header><h2>Edit category</h2><button class="icon-btn" data-x>${ic("x")}</button></header><form id="ef" novalidate style="display:contents"><div class="body"><div class="err hidden" id="eerr"></div>
        <div class="field"><label>Name</label><input type="text" id="en" maxlength="60" value="${esc(c.name)}"></div><div class="field"><label>Description</label><input type="text" id="ed" maxlength="200" value="${esc(c.description)}"></div></div>
        <footer><button type="button" class="btn ghost" data-x>Cancel</button><button class="btn primary" type="submit">Save</button></footer></form></div>`);
      $$("[data-x]", w).forEach((x) => (x.onclick = closeLayer));
      $("#ef", w).onsubmit = async (e) => { e.preventDefault(); try { await api(`/api/categories/${c.id}`, { method: "PUT", body: { name: $("#en", w).value, description: $("#ed", w).value } }); closeLayer(); toast("Category updated."); categories(); } catch (x) { const er = $("#eerr", w); er.textContent = x.message; er.classList.remove("hidden"); } };
    }));
    $$("[data-del]").forEach((b) => (b.onclick = () => { const c = cats.find((x) => x.id == b.dataset.del); confirmBox("Delete category?", `“${c.name}” will be removed.`, "Delete", async () => { await api(`/api/categories/${c.id}`, { method: "DELETE" }); toast("Category deleted."); categories(); }); }));
  }

  /* ---------------- alerts ---------------- */
  async function alerts() {
    skeleton();
    const a = await api("/api/alerts");
    alertCount = a.items.length; drawNav();
    const f = state.alertFilter || "all";
    const list = a.items.filter((i) => f === "all" || i.status === f);
    view.innerHTML = `<div class="page">${head("Stock alerts", a.items.length ? `${a.items.length} items are at or below their minimum level, most urgent first` : "Everything is above its minimum level",
      a.items.length ? `<a class="btn primary" href="/api/reports/low/csv">${ic("down")}Reorder list (CSV)</a>` : "")}
      <div class="toolbar"><div class="chips">
        ${[["all", "All", a.items.length], ["out", "Out of stock", a.out], ["low", "Low stock", a.low]].map(([k, l, n]) => `<button class="chip ${f === k ? "active" : ""}" data-f="${k}">${l}<b>${n}</b></button>`).join("")}</div></div>
      ${list.length ? list.map((i) => `<div class="card alert-card ${i.status}"><div><h3>${esc(i.name)} ${pill(i.status)}</h3><small class="muted">${esc(i.category)} · ${esc(i.sku)} · ${esc(i.distributor || "No distributor")}</small>
        <div class="alert-meta"><div><small>In stock</small><b>${int(i.quantity)}</b></div><div><small>Minimum</small><b>${i.min_stock}</b></div><div><small>Suggested order</small><b>${i.suggested_order} units</b></div><div><small>Buying price</small><b>${money(i.buying_price)}</b></div><div><small>Est. cost</small><b>${money(i.suggested_order * i.buying_price)}</b></div></div></div>
        <div class="alert-actions"><button class="btn primary" data-re="${i.id}">Reorder</button><button class="btn" data-edit="${i.id}">View item</button></div></div>`).join("")
        : `<div class="card empty">${ic("check")}<div>No alerts here. Nice work keeping stock up!</div></div>`}</div>`;
    bindMenu();
    $$("[data-f]").forEach((b) => (b.onclick = () => { state.alertFilter = b.dataset.f; alerts(); }));
    $$("[data-re]").forEach((b) => (b.onclick = () => openStockModal(a.items.find((i) => i.id == b.dataset.re), "in", true)));
    $$("[data-edit]").forEach((b) => (b.onclick = () => historyModal(+b.dataset.edit)));
  }

  /* ---------------- reports ---------------- */
  async function reports() {
    if (!$("#rep")) skeleton();
    await loadCats();
    const kind = state.reportKind, cat = state.reportCat;
    const r = await api(`/api/reports/${kind}?${qs({ category: cat })}`);
    const tiles = [["stock", "Stock summary", "Current stock levels for every item"], ["low", "Low stock", "Items at or below their minimum level"], ["category", "By category", "Quantity and value grouped by category"], ["value", "Inventory value", "Total value of stock at buying and selling price"]];
    const fmt = (i, v) => (r.money_cols.includes(i) && typeof v === "number" ? v.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : typeof v === "number" ? int(v) : esc(v));
    const numeric = (i) => r.money_cols.includes(i) || ["Qty", "Min", "Items", "Quantity", "Suggested order"].includes(r.columns[i]);
    const q = qs({ category: cat });
    view.innerHTML = `<div class="page" id="rep">${head("Reports", "Pick a report, check the preview, then download it.")}
      <div class="report-tiles">${tiles.map(([k, t, d]) => `<button class="tile ${k === kind ? "active" : ""}" data-k="${k}"><b>${t}</b><span>${d}</span></button>`).join("")}</div>
      <div class="card"><div class="card-head" style="flex-wrap:wrap;gap:10px"><div><h2 style="font-size:17px">${esc(r.title)}</h2><small class="muted">As of ${esc(r.generated)} · ${r.count} rows</small></div>
        <div class="head-actions"><select id="rc" style="width:auto"><option value="">All categories</option>${state.cats.map((c) => `<option value="${c.id}" ${cat == c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
        <a class="btn" href="/api/reports/${kind}/csv?${q}">${ic("down")}Download CSV</a><a class="btn primary" href="/api/reports/${kind}/pdf?${q}">${ic("down")}Download PDF</a></div></div>
        <div class="table-wrap"><table><thead><tr>${r.columns.map((c, i) => `<th class="${numeric(i) ? "right" : ""}">${esc(c)}</th>`).join("")}</tr></thead><tbody>
        ${r.rows.length ? r.rows.map((row) => `<tr>${row.map((v, i) => `<td class="${numeric(i) ? "right num" : i === 0 ? "name" : ""}">${fmt(i, v)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${r.columns.length}"><div class="empty">Nothing to show for this report.</div></td></tr>`}</tbody>
        <tfoot><tr>${r.total.map((v, i) => `<td class="${numeric(i) ? "right num" : ""}">${i === 0 ? `Total (${r.count})` : fmt(i, v)}</td>`).join("")}</tr></tfoot></table></div></div></div>`;
    bindMenu();
    $$("[data-k]").forEach((b) => (b.onclick = () => { state.reportKind = b.dataset.k; reports(); }));
    $("#rc").onchange = (e) => { state.reportCat = e.target.value; reports(); };
  }

  /* ---------------- settings & accounts ---------------- */
  async function settings() {
    skeleton();
    const [s, uData] = await Promise.all([api("/api/settings"), api("/api/users")]);
    view.innerHTML = `<div class="page">${head("Settings", "Manage your account, theme, business details, and admin accounts")}
      <div class="grid2" style="align-items:start">
      <form class="card" id="pf" novalidate style="display:flex;flex-direction:column;gap:14px"><h2>Profile &amp; business</h2><div class="err hidden" id="perr"></div>
        <div class="field"><label>Your name</label><input type="text" name="name" value="${esc(s.user.name)}" maxlength="80"></div>
        <div class="field"><label>Email</label><input type="email" name="email" value="${esc(s.user.email)}"></div>
        <div class="row2"><div class="field"><label>Business name</label><input type="text" name="business" value="${esc(s.business)}" maxlength="80"></div>
        <div class="field"><label>Currency</label><input type="text" name="currency" value="${esc(s.currency)}" maxlength="8"></div></div>
        <div class="field"><label>Theme</label><select name="theme"><option value="light" ${s.theme === "light" ? "selected" : ""}>Light mode</option><option value="dark" ${s.theme === "dark" ? "selected" : ""}>Dark mode</option></select></div>
        <button class="btn primary" style="align-self:flex-start">Save changes</button></form>
      <form class="card" id="pw" novalidate style="display:flex;flex-direction:column;gap:14px"><h2>Change password</h2><div class="err hidden" id="wer"></div>
        <div class="field"><label>Current password</label><input type="password" name="current" autocomplete="current-password"></div>
        <div class="field"><label>New password</label><input type="password" name="new" autocomplete="new-password"><span class="hint">At least 8 characters, with letters and numbers. Passwords are stored as salted hashes.</span></div>
        <button class="btn primary" style="align-self:flex-start">Update password</button></form></div>
      <div class="card">
        <div class="card-head"><h2>Admin accounts (${uData.users.length} / ${uData.max_accounts})</h2><span class="muted">Maximum ${uData.max_accounts} accounts allowed</span></div>
        <div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th class="right">Actions</th></tr></thead><tbody>
          ${uData.users.map((u) => `<tr>
            <td class="name">${esc(u.name)} ${u.id === s.user.id ? '<span class="pill in">You</span>' : ""}</td>
            <td class="muted">${esc(u.email)}</td>
            <td class="right">${uData.users.length > 1 ? `<button class="btn sm danger" data-del-user="${u.id}" data-uname="${esc(u.name)}">Delete</button>` : '<span class="muted">Last account</span>'}</td>
          </tr>`).join("")}
        </tbody></table></div>
      </div></div>`;
    bindMenu();
    $("#pf").onsubmit = async (e) => {
      e.preventDefault(); const er = $("#perr"); er.classList.add("hidden");
      const data = Object.fromEntries(new FormData(e.target));
      try { await api("/api/settings", { method: "PUT", body: data }); applyTheme(data.theme); toast("Settings saved."); await boot(true); } catch (x) { er.textContent = x.message; er.classList.remove("hidden"); }
    };
    $("#pw").onsubmit = async (e) => {
      e.preventDefault(); const er = $("#wer"); er.classList.add("hidden");
      try { await api("/api/settings/password", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }); e.target.reset(); toast("Password updated."); } catch (x) { er.textContent = x.message; er.classList.remove("hidden"); }
    };
    $$("[data-del-user]").forEach((btn) => {
      btn.onclick = () => {
        const uid = btn.dataset.delUser;
        const uname = btn.dataset.uname;
        confirmBox("Delete account?", `Remove account for “${uname}”?`, "Delete account", async () => {
          const r = await api(`/api/users/${uid}`, { method: "DELETE" });
          if (r.deleted_self) { location.href = "/login"; return; }
          toast("Account deleted.");
          settings();
        });
      };
    });
  }

  /* ---------------- router ---------------- */
  const ROUTES = { dashboard, inventory, categories, alerts, reports, settings };
  async function route() {
    const id = (location.hash.slice(2) || "dashboard").split("?")[0];
    drawNav();
    try { await (ROUTES[id] || dashboard)(); } catch (e) { if (e.message !== "Signed out") { view.innerHTML = `<div class="card empty">${ic("warn")}<div>${esc(e.message)}</div></div>`; } }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", () => { closeLayer(); route(); });

  async function boot(quiet) {
    applyTheme(localStorage.getItem("alfawaves_theme") || "light");
    const s = await api("/api/auth/status");
    if (!s.user) return (location.href = "/login");
    const st = await api("/api/settings");
    state.user = s.user; state.cur = st.currency; state.biz = st.business;
    applyTheme(st.theme);
    $("#bizName").textContent = st.business;
    document.title = `${st.business} · Inventory`;
    $("#meName").textContent = s.user.name; $("#meEmail").textContent = s.user.email;
    $("#avatar").textContent = s.user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
    if (!quiet) { refreshAlertCount(); route(); }
  }
  $("#themeToggle").onclick = async () => {
    const next = state.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    if (state.user) {
      await api("/api/settings", {
        method: "PUT",
        body: { name: state.user.name, email: state.user.email, business: state.biz, currency: state.cur, theme: next },
      }).catch(() => {});
    }
  };
  $("#logout").onclick = async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); location.href = "/login"; };
  boot();
})();