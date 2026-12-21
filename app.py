"""Alfawaves - Inventory Management System (Flask + SQLite backend).

Run:  python app.py      then open http://127.0.0.1:5000
"""
import csv
import io
import os
import re
import secrets
import sqlite3
import time
import uuid
from datetime import datetime, timezone
from functools import wraps

from flask import (Flask, Response, g, jsonify, request, send_from_directory,
                   session)
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.utils import secure_filename

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
INSTANCE_DIR = os.environ.get("ALFAWAVES_INSTANCE_DIR") or os.path.join(BASE_DIR, "instance")
UPLOAD_DIR = os.path.join(INSTANCE_DIR, "uploads")
DB_PATH = os.environ.get("ALFAWAVES_DB_PATH") or os.path.join(INSTANCE_DIR, "alfawaves.db")
os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)

MAX_ACCOUNTS = 3


def load_secret_key():
    """Persistent random secret key (created on first run, never committed)."""
    env_key = os.environ.get("SECRET_KEY")
    if env_key:
        return env_key.strip()
    path = os.path.join(INSTANCE_DIR, "secret.key")
    if not os.path.exists(path):
        with open(path, "w") as f:
            f.write(secrets.token_hex(32))
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
    with open(path) as f:
        return f.read().strip()


app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config.update(
    SECRET_KEY=load_secret_key(),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    MAX_CONTENT_LENGTH=6 * 1024 * 1024,
    PERMANENT_SESSION_LIFETIME=60 * 60 * 12,
)

# --------------------------------------------------------------------------
# Database
# --------------------------------------------------------------------------
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,          -- salted hash, never plain text
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    sku TEXT NOT NULL UNIQUE,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    distributor TEXT DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    min_stock INTEGER NOT NULL DEFAULT 5 CHECK (min_stock >= 0),
    buying_price REAL NOT NULL DEFAULT 0 CHECK (buying_price >= 0),
    selling_price REAL NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
    description TEXT DEFAULT '',
    photo TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,                   -- initial | in | out | adjust
    quantity INTEGER NOT NULL,            -- always positive
    qty_after INTEGER NOT NULL,
    note TEXT DEFAULT '',
    user_id INTEGER,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS login_attempts (
    ip TEXT, email TEXT, ts REAL
);
CREATE INDEX IF NOT EXISTS idx_items_cat ON items(category_id);
CREATE INDEX IF NOT EXISTS idx_mov_item ON movements(item_id);
"""


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    db = sqlite3.connect(DB_PATH)
    db.executescript(SCHEMA)
    cols = {r[1] for r in db.execute("PRAGMA table_info(items)")}
    if "distributor" not in cols:
        db.execute("ALTER TABLE items ADD COLUMN distributor TEXT DEFAULT ''")
    db.commit()
    db.close()


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
class ApiError(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status


@app.errorhandler(ApiError)
def handle_api_error(e):
    return jsonify(error=e.message), e.status


@app.errorhandler(413)
def too_large(_e):
    return jsonify(error="File too large (max 5 MB)."), 413


@app.errorhandler(404)
def not_found(_e):
    if request.path.startswith("/api/"):
        return jsonify(error="Not found."), 404
    return send_from_directory("static", "index.html")


@app.errorhandler(500)
def server_error(_e):
    return jsonify(error="Something went wrong on the server."), 500


def login_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if "uid" not in session:
            raise ApiError("Please sign in.", 401)
        user = get_db().execute("SELECT * FROM users WHERE id=?", (session["uid"],)).fetchone()
        if not user:
            session.clear()
            raise ApiError("Please sign in.", 401)
        g.user = user
        return fn(*a, **kw)
    return wrapper


@app.before_request
def csrf_guard():
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and request.path.startswith("/api/"):
        if request.headers.get("X-Requested-With") != "alfawaves":
            raise ApiError("Bad request origin.", 403)


@app.after_request
def security_headers(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "same-origin"
    resp.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
        "script-src 'self'; frame-ancestors 'none'")
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Invalid request data.")
    return data


def text(data, key, required=False, maxlen=200, label=None):
    v = data.get(key)
    v = "" if v is None else str(v).strip()
    if required and not v:
        raise ApiError(f"{label or key.capitalize()} is required.")
    if len(v) > maxlen:
        raise ApiError(f"{label or key.capitalize()} is too long.")
    return v


def integer(data, key, label, default=None, minimum=0):
    v = data.get(key, default)
    if v in (None, ""):
        if default is None:
            raise ApiError(f"{label} is required.")
        v = default
    try:
        n = int(float(v))
        if float(v) != n:
            raise ValueError
    except (TypeError, ValueError):
        raise ApiError(f"{label} must be a whole number.")
    if n < minimum:
        raise ApiError(f"{label} cannot be less than {minimum}.")
    if n > 10_000_000:
        raise ApiError(f"{label} is too large.")
    return n


def money(data, key, label):
    v = data.get(key)
    if v in (None, ""):
        return 0.0
    try:
        n = round(float(v), 2)
    except (TypeError, ValueError):
        raise ApiError(f"{label} must be a number.")
    if n < 0 or n > 1_000_000_000:
        raise ApiError(f"{label} is not valid.")
    return n


def status_of(qty, min_stock):
    if qty <= 0:
        return "out"
    if qty <= min_stock:
        return "low"
    return "in"


def suggested_order(qty, min_stock):
    return max(min_stock * 2 - qty, 1)


ITEM_SELECT = """
SELECT i.*, c.name AS category FROM items i
JOIN categories c ON c.id = i.category_id
"""


def item_dict(r):
    d = dict(r)
    d["status"] = status_of(d["quantity"], d["min_stock"])
    d["stock_value"] = round(d["quantity"] * d["buying_price"], 2)
    d["retail_value"] = round(d["quantity"] * d["selling_price"], 2)
    d["margin"] = round(d["selling_price"] - d["buying_price"], 2)
    d["suggested_order"] = suggested_order(d["quantity"], d["min_stock"])
    d["photo_url"] = f"/uploads/{d['photo']}" if d.get("photo") else None
    return d


def record_move(db, item_id, kind, qty, qty_after, note=""):
    uid = g.user["id"] if hasattr(g, "user") and g.user else None
    db.execute(
        "INSERT INTO movements(item_id,kind,quantity,qty_after,note,user_id,created_at) VALUES(?,?,?,?,?,?,?)",
        (item_id, kind, qty, qty_after, note, uid, now()))


def make_sku(db, category_name):
    prefix = re.sub(r"[^A-Z]", "", category_name.upper())[:2].ljust(2, "X")
    n = db.execute("SELECT COALESCE(MAX(id),0)+1 FROM items").fetchone()[0]
    while True:
        sku = f"{prefix}-{n:03d}"
        if not db.execute("SELECT 1 FROM items WHERE sku=?", (sku,)).fetchone():
            return sku
        n += 1


def get_item_or_404(db, item_id):
    r = db.execute(ITEM_SELECT + " WHERE i.id=?", (item_id,)).fetchone()
    if not r:
        raise ApiError("Item not found.", 404)
    return r


def get_setting(db, key, default=""):
    r = db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return r["value"] if r else default


# --------------------------------------------------------------------------
# Pages / static
# --------------------------------------------------------------------------
@app.route("/")
def index():
    return send_from_directory("static", "index.html")


@app.route("/login")
def login_page():
    return send_from_directory("static", "login.html")


@app.route("/uploads/<path:name>")
@login_required
def uploads(name):
    return send_from_directory(UPLOAD_DIR, name)


# --------------------------------------------------------------------------
# Auth & Accounts (max 3 accounts)
# --------------------------------------------------------------------------
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def check_password_strength(pw):
    if len(pw) < 8:
        raise ApiError("Password must be at least 8 characters.")
    if not (re.search(r"[A-Za-z]", pw) and re.search(r"\d", pw)):
        raise ApiError("Password must contain letters and numbers.")


def user_json(u):
    return {"id": u["id"], "name": u["name"], "email": u["email"]}


@app.get("/api/auth/status")
def auth_status():
    db = get_db()
    user_count = db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    user = None
    if "uid" in session:
        u = db.execute("SELECT * FROM users WHERE id=?", (session["uid"],)).fetchone()
        user = user_json(u) if u else None
    return jsonify(
        needs_setup=user_count == 0,
        can_register=user_count < MAX_ACCOUNTS,
        user_count=user_count,
        max_accounts=MAX_ACCOUNTS,
        user=user,
        business=get_setting(db, "business_name", "Alfawaves"),
        theme=get_setting(db, "theme", "light"),
    )


def create_account(d, is_setup=False):
    db = get_db()
    count = db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if is_setup and count > 0:
        raise ApiError("Setup already completed.", 403)
    if count >= MAX_ACCOUNTS:
        raise ApiError(f"Maximum of {MAX_ACCOUNTS} admin accounts reached.", 403)
    name = text(d, "name", True, 80, "Name")
    email = text(d, "email", True, 120, "Email").lower()
    pw = str(d.get("password", ""))
    if not EMAIL_RE.match(email):
        raise ApiError("Enter a valid email address.")
    if db.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
        raise ApiError("An account with that email already exists.", 409)
    check_password_strength(pw)
    cur = db.execute(
        "INSERT INTO users(name,email,password_hash,created_at) VALUES(?,?,?,?)",
        (name, email, generate_password_hash(pw), now()),
    )
    db.commit()
    session.clear()
    session.permanent = True
    session["uid"] = cur.lastrowid
    return jsonify(ok=True, id=cur.lastrowid)


@app.post("/api/auth/setup")
def auth_setup():
    return create_account(body(), is_setup=True)


@app.post("/api/auth/register")
def auth_register():
    return create_account(body(), is_setup=False)


@app.post("/api/auth/login")
def auth_login():
    db = get_db()
    d = body()
    email = text(d, "email", True, 120, "Email").lower()
    pw = str(d.get("password", ""))
    ip = request.remote_addr or "?"
    cutoff = time.time() - 15 * 60
    db.execute("DELETE FROM login_attempts WHERE ts < ?", (cutoff,))
    fails = db.execute("SELECT COUNT(*) FROM login_attempts WHERE (ip=? OR email=?)",
                       (ip, email)).fetchone()[0]
    if fails >= 8:
        raise ApiError("Too many failed attempts. Try again in 15 minutes.", 429)
    u = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    if not u or not check_password_hash(u["password_hash"], pw):
        db.execute("INSERT INTO login_attempts VALUES(?,?,?)", (ip, email, time.time()))
        db.commit()
        raise ApiError("Incorrect email or password.", 401)
    db.execute("DELETE FROM login_attempts WHERE email=?", (email,))
    db.commit()
    session.clear()
    session.permanent = True
    session["uid"] = u["id"]
    return jsonify(user=user_json(u))


@app.post("/api/auth/logout")
def auth_logout():
    session.clear()
    return jsonify(ok=True)


@app.get("/api/users")
@login_required
def users_list():
    db = get_db()
    rows = db.execute("SELECT id, name, email, created_at FROM users ORDER BY id ASC").fetchall()
    return jsonify(users=[dict(r) for r in rows], max_accounts=MAX_ACCOUNTS)


@app.delete("/api/users/<int:uid>")
@login_required
def users_delete(uid):
    db = get_db()
    total = db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if total <= 1:
        raise ApiError("At least one admin account must remain.", 400)
    target = db.execute("SELECT id FROM users WHERE id=?", (uid,)).fetchone()
    if not target:
        raise ApiError("Account not found.", 404)
    db.execute("DELETE FROM users WHERE id=?", (uid,))
    db.commit()
    deleted_self = uid == g.user["id"]
    if deleted_self:
        session.clear()
    return jsonify(ok=True, deleted_self=deleted_self)


# --------------------------------------------------------------------------
# Settings / account
# --------------------------------------------------------------------------
@app.get("/api/settings")
@login_required
def settings_get():
    db = get_db()
    theme = get_setting(db, "theme", "light")
    if theme not in ("light", "dark"):
        theme = "light"
    return jsonify(
        user=user_json(g.user),
        business=get_setting(db, "business_name", "Alfawaves"),
        currency=get_setting(db, "currency", "KSh"),
        theme=theme,
    )


@app.put("/api/settings")
@login_required
def settings_put():
    db = get_db()
    d = body()
    name = text(d, "name", True, 80, "Name")
    email = text(d, "email", True, 120, "Email").lower()
    if not EMAIL_RE.match(email):
        raise ApiError("Enter a valid email address.")
    clash = db.execute("SELECT 1 FROM users WHERE email=? AND id<>?", (email, g.user["id"])).fetchone()
    if clash:
        raise ApiError("That email is already in use.")
    business = text(d, "business", True, 80, "Business name")
    currency = text(d, "currency", True, 8, "Currency")
    theme = d.get("theme", get_setting(db, "theme", "light"))
    if theme not in ("light", "dark"):
        theme = "light"
    db.execute("UPDATE users SET name=?, email=? WHERE id=?", (name, email, g.user["id"]))
    for k, v in (("business_name", business), ("currency", currency), ("theme", theme)):
        db.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (k, v))
    db.commit()
    return jsonify(ok=True)


@app.post("/api/settings/password")
@login_required
def change_password():
    d = body()
    if not check_password_hash(g.user["password_hash"], str(d.get("current", ""))):
        raise ApiError("Current password is incorrect.", 400)
    new = str(d.get("new", ""))
    check_password_strength(new)
    db = get_db()
    db.execute("UPDATE users SET password_hash=? WHERE id=?", (generate_password_hash(new), g.user["id"]))
    db.commit()
    return jsonify(ok=True)


# --------------------------------------------------------------------------
# Categories (with item list inside each category)
# --------------------------------------------------------------------------
@app.get("/api/categories")
@login_required
def categories_list():
    db = get_db()
    rows = db.execute("""
        SELECT c.id, c.name, c.description,
               COUNT(i.id) AS items,
               COALESCE(SUM(CASE WHEN i.quantity <= i.min_stock THEN 1 ELSE 0 END),0) AS attention,
               COALESCE(SUM(i.quantity * i.buying_price),0) AS value
        FROM categories c LEFT JOIN items i ON i.category_id = c.id
        GROUP BY c.id ORDER BY c.name COLLATE NOCASE""").fetchall()
    item_rows = db.execute("SELECT id, name, category_id, quantity, distributor FROM items ORDER BY name COLLATE NOCASE").fetchall()
    by_cat = {}
    for ir in item_rows:
        by_cat.setdefault(ir["category_id"], []).append({
            "id": ir["id"],
            "name": ir["name"],
            "quantity": ir["quantity"],
            "distributor": ir["distributor"] or "",
        })
    result = []
    for r in rows:
        d = dict(r)
        d["item_list"] = by_cat.get(r["id"], [])
        result.append(d)
    return jsonify(categories=result)


@app.post("/api/categories")
@login_required
def categories_create():
    db = get_db()
    d = body()
    name = text(d, "name", True, 60, "Category name")
    desc = text(d, "description", False, 200, "Description")
    if db.execute("SELECT 1 FROM categories WHERE name=?", (name,)).fetchone():
        raise ApiError("That category already exists.")
    cur = db.execute("INSERT INTO categories(name,description) VALUES(?,?)", (name, desc))
    db.commit()
    return jsonify(id=cur.lastrowid, name=name), 201


@app.put("/api/categories/<int:cid>")
@login_required
def categories_update(cid):
    db = get_db()
    d = body()
    name = text(d, "name", True, 60, "Category name")
    desc = text(d, "description", False, 200, "Description")
    if db.execute("SELECT 1 FROM categories WHERE name=? AND id<>?", (name, cid)).fetchone():
        raise ApiError("That category already exists.")
    db.execute("UPDATE categories SET name=?, description=? WHERE id=?", (name, desc, cid))
    db.commit()
    return jsonify(ok=True)


@app.delete("/api/categories/<int:cid>")
@login_required
def categories_delete(cid):
    db = get_db()
    n = db.execute("SELECT COUNT(*) FROM items WHERE category_id=?", (cid,)).fetchone()[0]
    if n:
        raise ApiError("A category with items cannot be deleted. Move its items to another category first.")
    db.execute("DELETE FROM categories WHERE id=?", (cid,))
    db.commit()
    return jsonify(ok=True)


# --------------------------------------------------------------------------
# Items
# --------------------------------------------------------------------------
SORTS = {
    "name": "i.name COLLATE NOCASE ASC",
    "updated": "i.updated_at DESC",
    "qty_asc": "i.quantity ASC",
    "qty_desc": "i.quantity DESC",
    "price_desc": "i.selling_price DESC",
    "price_asc": "i.selling_price ASC",
}


def filtered_items(args):
    where, params = [], []
    q = (args.get("q") or "").strip()
    if q:
        where.append("(i.name LIKE ? OR i.sku LIKE ? OR c.name LIKE ? OR i.distributor LIKE ?)")
        params += [f"%{q}%"] * 4
    cat = args.get("category")
    if cat and cat.isdigit():
        where.append("i.category_id=?")
        params.append(int(cat))
    st = args.get("status")
    if st == "out":
        where.append("i.quantity <= 0")
    elif st == "low":
        where.append("i.quantity > 0 AND i.quantity <= i.min_stock")
    elif st == "in":
        where.append("i.quantity > i.min_stock")
    elif st == "attention":
        where.append("i.quantity <= i.min_stock")
    w = (" WHERE " + " AND ".join(where)) if where else ""
    order = SORTS.get(args.get("sort"), SORTS["updated"])
    return w, params, order


@app.get("/api/items")
@login_required
def items_list():
    db = get_db()
    w, params, order = filtered_items(request.args)
    total = db.execute(f"SELECT COUNT(*) FROM items i JOIN categories c ON c.id=i.category_id{w}", params).fetchone()[0]
    page = max(int(request.args.get("page", 1) or 1), 1)
    per = min(max(int(request.args.get("per_page", 8) or 8), 1), 100)
    rows = db.execute(f"{ITEM_SELECT}{w} ORDER BY {order}, i.id DESC LIMIT ? OFFSET ?",
                      params + [per, (page - 1) * per]).fetchall()
    counts = db.execute("""SELECT COUNT(*) total,
        SUM(CASE WHEN quantity > min_stock THEN 1 ELSE 0 END) in_stock,
        SUM(CASE WHEN quantity > 0 AND quantity <= min_stock THEN 1 ELSE 0 END) low,
        SUM(CASE WHEN quantity <= 0 THEN 1 ELSE 0 END) out,
        COALESCE(SUM(quantity*buying_price),0) value,
        COALESCE(SUM(quantity*selling_price),0) retail FROM items""").fetchone()
    return jsonify(items=[item_dict(r) for r in rows], total=total, page=page, per_page=per,
                   counts={k: (counts[k] or 0) for k in counts.keys()})


def read_item_fields(db, d, existing=None):
    name = text(d, "name", True, 120, "Item name")
    try:
        cid = int(d.get("category_id"))
    except (TypeError, ValueError):
        raise ApiError("Please choose a category.")
    cat = db.execute("SELECT * FROM categories WHERE id=?", (cid,)).fetchone()
    if not cat:
        raise ApiError("Please choose a category.")
    distributor = text(d, "distributor", False, 120, "Distributing company")
    sku = text(d, "sku", False, 40, "SKU").upper()
    if not sku:
        sku = existing["sku"] if existing else make_sku(db, cat["name"])
    clash = db.execute("SELECT 1 FROM items WHERE sku=? AND id<>?", (sku, existing["id"] if existing else 0)).fetchone()
    if clash:
        raise ApiError(f"SKU {sku} is already used by another item.")
    return dict(
        name=name, category_id=cid, distributor=distributor, sku=sku,
        min_stock=integer(d, "min_stock", "Minimum stock", default=5),
        buying_price=money(d, "buying_price", "Buying price"),
        selling_price=money(d, "selling_price", "Selling price"),
        description=text(d, "description", False, 500, "Description"))


@app.post("/api/items")
@login_required
def items_create():
    db = get_db()
    d = body()
    f = read_item_fields(db, d)
    qty = integer(d, "quantity", "Quantity", default=0)
    ts = now()
    cur = db.execute("""INSERT INTO items(name,sku,category_id,distributor,quantity,min_stock,buying_price,selling_price,
                        description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                     (f["name"], f["sku"], f["category_id"], f["distributor"], qty, f["min_stock"],
                      f["buying_price"], f["selling_price"], f["description"], ts, ts))
    record_move(db, cur.lastrowid, "initial", qty, qty, "Item created")
    db.commit()
    return jsonify(item=item_dict(get_item_or_404(db, cur.lastrowid))), 201


@app.get("/api/items/<int:iid>")
@login_required
def items_get(iid):
    db = get_db()
    item = item_dict(get_item_or_404(db, iid))
    moves = db.execute("""SELECT m.*, u.name AS user FROM movements m LEFT JOIN users u ON u.id=m.user_id
                          WHERE item_id=? ORDER BY m.id DESC LIMIT 50""", (iid,)).fetchall()
    return jsonify(item=item, movements=[dict(m) for m in moves])


@app.put("/api/items/<int:iid>")
@login_required
def items_update(iid):
    db = get_db()
    old = get_item_or_404(db, iid)
    d = body()
    f = read_item_fields(db, d, old)
    db.execute("""UPDATE items SET name=?,sku=?,category_id=?,distributor=?,min_stock=?,buying_price=?,selling_price=?,
                  description=?,updated_at=? WHERE id=?""",
               (f["name"], f["sku"], f["category_id"], f["distributor"], f["min_stock"], f["buying_price"],
                f["selling_price"], f["description"], now(), iid))
    if "quantity" in d and d["quantity"] not in (None, ""):
        new_qty = integer(d, "quantity", "Quantity")
        if new_qty != old["quantity"]:
            db.execute("UPDATE items SET quantity=? WHERE id=?", (new_qty, iid))
            record_move(db, iid, "adjust", abs(new_qty - old["quantity"]), new_qty, "Manual correction")
    db.commit()
    return jsonify(item=item_dict(get_item_or_404(db, iid)))


@app.delete("/api/items/<int:iid>")
@login_required
def items_delete(iid):
    db = get_db()
    it = get_item_or_404(db, iid)
    db.execute("DELETE FROM items WHERE id=?", (iid,))
    db.commit()
    remove_photo(it["photo"])
    return jsonify(ok=True)


@app.post("/api/items/<int:iid>/stock")
@login_required
def items_stock(iid):
    db = get_db()
    d = body()
    kind = d.get("kind")
    if kind not in ("in", "out"):
        raise ApiError("Choose whether stock is coming in or going out.")
    qty = integer(d, "quantity", "Quantity", minimum=1)
    note = text(d, "note", False, 200, "Note")
    it = get_item_or_404(db, iid)
    if kind == "out":
        cur = db.execute("UPDATE items SET quantity=quantity-?, updated_at=? WHERE id=? AND quantity>=?",
                         (qty, now(), iid, qty))
        if cur.rowcount == 0:
            raise ApiError(f"Only {it['quantity']} of {it['name']} left in stock - you cannot remove {qty}.")
    else:
        db.execute("UPDATE items SET quantity=quantity+?, updated_at=? WHERE id=?", (qty, now(), iid))
    after = db.execute("SELECT quantity FROM items WHERE id=?", (iid,)).fetchone()[0]
    record_move(db, iid, kind, qty, after, note)
    db.commit()
    return jsonify(item=item_dict(get_item_or_404(db, iid)))


@app.post("/api/items/bulk")
@login_required
def items_bulk():
    db = get_db()
    d = body()
    ids = [int(i) for i in d.get("ids", []) if str(i).isdigit()]
    if not ids:
        raise ApiError("Select at least one item.")
    marks = ",".join("?" * len(ids))
    action = d.get("action")
    if action == "category":
        cid = int(d.get("category_id") or 0)
        if not db.execute("SELECT 1 FROM categories WHERE id=?", (cid,)).fetchone():
            raise ApiError("Choose a category.")
        db.execute(f"UPDATE items SET category_id=?, updated_at=? WHERE id IN ({marks})", [cid, now()] + ids)
    elif action == "delete":
        photos = [r["photo"] for r in db.execute(f"SELECT photo FROM items WHERE id IN ({marks})", ids)]
        db.execute(f"DELETE FROM items WHERE id IN ({marks})", ids)
        for p in photos:
            remove_photo(p)
    else:
        raise ApiError("Unknown action.")
    db.commit()
    return jsonify(ok=True)


ALLOWED_IMG = {"png": b"\x89PNG\r\n\x1a\n", "jpg": b"\xff\xd8\xff", "jpeg": b"\xff\xd8\xff"}


def remove_photo(name):
    if name:
        try:
            os.remove(os.path.join(UPLOAD_DIR, os.path.basename(name)))
        except OSError:
            pass


@app.post("/api/items/<int:iid>/photo")
@login_required
def items_photo(iid):
    db = get_db()
    it = get_item_or_404(db, iid)
    f = request.files.get("photo")
    if not f or not f.filename:
        raise ApiError("No photo selected.")
    ext = secure_filename(f.filename).rsplit(".", 1)[-1].lower()
    if ext not in ALLOWED_IMG:
        raise ApiError("Photo must be a PNG or JPG.")
    data = f.read()
    if len(data) > 5 * 1024 * 1024:
        raise ApiError("Photo must be 5 MB or less.")
    if not data.startswith(ALLOWED_IMG[ext]):
        raise ApiError("That file is not a valid image.")
    name = f"{uuid.uuid4().hex}.{'png' if ext == 'png' else 'jpg'}"
    with open(os.path.join(UPLOAD_DIR, name), "wb") as out:
        out.write(data)
    remove_photo(it["photo"])
    db.execute("UPDATE items SET photo=? WHERE id=?", (name, iid))
    db.commit()
    return jsonify(photo_url=f"/uploads/{name}")


# --------------------------------------------------------------------------
# Dashboard & alerts
# --------------------------------------------------------------------------
def relative_time(ts):
    try:
        t = datetime.strptime(ts, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except Exception:
        return ts
    return t.isoformat()


@app.get("/api/dashboard")
@login_required
def dashboard():
    db = get_db()
    c = db.execute("""SELECT COUNT(*) total,
        COALESCE(SUM(CASE WHEN quantity > 0 AND quantity <= min_stock THEN 1 ELSE 0 END),0) low,
        COALESCE(SUM(CASE WHEN quantity <= 0 THEN 1 ELSE 0 END),0) out,
        COALESCE(SUM(quantity*buying_price),0) value,
        COALESCE(SUM(quantity*selling_price),0) retail,
        COALESCE(SUM(quantity),0) units FROM items""").fetchone()
    cats = db.execute("""SELECT c.name, COUNT(i.id) n FROM categories c LEFT JOIN items i ON i.category_id=c.id
                         GROUP BY c.id HAVING n > 0 ORDER BY n DESC, c.name""").fetchall()
    n_cats = db.execute("SELECT COUNT(*) FROM categories").fetchone()[0]
    restock = db.execute(ITEM_SELECT + " WHERE i.quantity <= i.min_stock ORDER BY i.quantity ASC, i.name LIMIT 4").fetchall()
    recent = db.execute(ITEM_SELECT + " ORDER BY i.updated_at DESC, i.id DESC LIMIT 5").fetchall()
    moves = db.execute("""SELECT m.kind, m.quantity, m.qty_after, m.created_at, i.name FROM movements m
                          JOIN items i ON i.id=m.item_id ORDER BY m.id DESC LIMIT 6""").fetchall()
    return jsonify(
        total_items=c["total"], low=c["low"], out=c["out"], attention=c["low"] + c["out"],
        categories=n_cats, largest_category=cats[0]["name"] if cats else None,
        value=c["value"], retail=c["retail"], potential_profit=c["retail"] - c["value"], units=c["units"],
        by_category=[dict(r) for r in cats],
        restock=[item_dict(r) for r in restock],
        recent=[dict(item_dict(r), updated_iso=relative_time(r["updated_at"])) for r in recent],
        movements=[dict(m) for m in moves])


@app.get("/api/alerts")
@login_required
def alerts():
    rows = get_db().execute(ITEM_SELECT + " WHERE i.quantity <= i.min_stock ORDER BY i.quantity ASC, i.name").fetchall()
    items = [item_dict(r) for r in rows]
    return jsonify(items=items, out=sum(1 for i in items if i["status"] == "out"),
                   low=sum(1 for i in items if i["status"] == "low"))


# --------------------------------------------------------------------------
# Reports & CSV export
# --------------------------------------------------------------------------
REPORTS = {
    "stock": "Stock summary",
    "low": "Low stock",
    "category": "By category",
    "value": "Inventory value",
}


def report_data(kind, category=None):
    db = get_db()
    cur_ = get_setting(db, "currency", "KSh")
    cat_sql, params = "", []
    if category and str(category).isdigit():
        cat_sql, params = " AND i.category_id=?", [int(category)]
    if kind == "category":
        rows = db.execute("""SELECT c.name, COUNT(i.id) n, COALESCE(SUM(i.quantity),0) q,
                COALESCE(SUM(i.quantity*i.buying_price),0) cost, COALESCE(SUM(i.quantity*i.selling_price),0) retail
                FROM categories c LEFT JOIN items i ON i.category_id=c.id
                """ + ("WHERE c.id=? " if params else "") + "GROUP BY c.id ORDER BY cost DESC", params).fetchall()
        cols = ["Category", "Items", "Quantity", f"Stock cost ({cur_})", f"Retail value ({cur_})"]
        data = [[r["name"], r["n"], r["q"], r["cost"], r["retail"]] for r in rows]
        total = ["Total", sum(r[1] for r in data), sum(r[2] for r in data), sum(r[3] for r in data), sum(r[4] for r in data)]
        money_cols = {3, 4}
    else:
        where = " WHERE 1=1" + cat_sql
        order = "i.name COLLATE NOCASE"
        if kind == "low":
            where += " AND i.quantity <= i.min_stock"
            order = "i.quantity ASC, i.name"
        elif kind == "value":
            order = "(i.quantity*i.buying_price) DESC"
        rows = db.execute(ITEM_SELECT + where + f" ORDER BY {order}", params).fetchall()
        if kind == "low":
            cols = ["Item", "SKU", "Category", "Distributor", "Qty", "Min", "Suggested order"]
            data = [[r["name"], r["sku"], r["category"], r["distributor"] or "-", r["quantity"], r["min_stock"],
                     suggested_order(r["quantity"], r["min_stock"])] for r in rows]
            total, money_cols = ["Total", "", "", "", "", "", sum(r[6] for r in data)], set()
        elif kind == "value":
            cols = ["Item", "Category", "Distributor", "Qty", f"Buying ({cur_})", f"Selling ({cur_})", f"Stock cost ({cur_})", f"Retail value ({cur_})"]
            data = [[r["name"], r["category"], r["distributor"] or "-", r["quantity"], r["buying_price"], r["selling_price"],
                     r["quantity"] * r["buying_price"], r["quantity"] * r["selling_price"]] for r in rows]
            total = ["Total", "", "", sum(r[3] for r in data), "", "", sum(r[6] for r in data), sum(r[7] for r in data)]
            money_cols = {4, 5, 6, 7}
        else:
            cols = ["Item", "SKU", "Category", "Distributor", "Qty", f"Buying ({cur_})", f"Selling ({cur_})", f"Stock cost ({cur_})"]
            data = [[r["name"], r["sku"], r["category"], r["distributor"] or "-", r["quantity"], r["buying_price"], r["selling_price"],
                     r["quantity"] * r["buying_price"]] for r in rows]
            total = ["Total", "", "", "", sum(r[4] for r in data), "", "", sum(r[7] for r in data)]
            money_cols = {5, 6, 7}
    return dict(title=REPORTS[kind], columns=cols, rows=data, total=total, money_cols=sorted(money_cols),
                currency=cur_, generated=datetime.now().strftime("%d %B %Y"), count=len(data))


@app.get("/api/reports/<kind>")
@login_required
def report_json(kind):
    if kind not in REPORTS:
        raise ApiError("Unknown report.", 404)
    return jsonify(report_data(kind, request.args.get("category")))


def csv_safe(v):
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@"):
        return "'" + v
    return v


@app.get("/api/reports/<kind>/csv")
@login_required
def report_csv(kind):
    if kind not in REPORTS:
        raise ApiError("Unknown report.", 404)
    r = report_data(kind, request.args.get("category"))
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(r["columns"])
    for row in r["rows"]:
        w.writerow([csv_safe(v) for v in row])
    w.writerow(r["total"])
    return Response(buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f"attachment; filename=alfawaves-{kind}-report.csv"})


@app.get("/api/reports/<kind>/pdf")
@login_required
def report_pdf(kind):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    if kind not in REPORTS:
        raise ApiError("Unknown report.", 404)
    r = report_data(kind, request.args.get("category"))
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=14 * mm, rightMargin=14 * mm,
                            topMargin=14 * mm, bottomMargin=14 * mm, title=f"Alfawaves - {r['title']}")
    st = getSampleStyleSheet()
    biz = get_setting(get_db(), "business_name", "Alfawaves")

    def fmt(i, v):
        if i in r["money_cols"] and isinstance(v, (int, float)):
            return f"{v:,.2f}"
        return f"{v:,}" if isinstance(v, int) else str(v)

    table_rows = [r["columns"]] + [[fmt(i, v) for i, v in enumerate(row)] for row in r["rows"]]
    table_rows.append([fmt(i, v) for i, v in enumerate(r["total"])])
    t = Table(table_rows, repeatRows=1)
    numeric = [i for i, c in enumerate(r["columns"]) if i in r["money_cols"] or c in ("Qty", "Min", "Items", "Quantity", "Suggested order")]
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f5c54")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, colors.HexColor("#f3f7f6")]),
        ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
        ("LINEABOVE", (0, -1), (-1, -1), 1, colors.HexColor("#0f5c54")),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6), ("TOPPADDING", (0, 0), (-1, -1), 6),
    ]
    for i in numeric:
        style.append(("ALIGN", (i, 0), (i, -1), "RIGHT"))
    t.setStyle(TableStyle(style))
    doc.build([Paragraph(f"{biz} - {r['title']}", st["Title"]),
               Paragraph(f"As of {r['generated']} - {r['count']} rows", st["Normal"]), Spacer(1, 8 * mm), t])
    return Response(buf.getvalue(), mimetype="application/pdf",
                    headers={"Content-Disposition": f"attachment; filename=alfawaves-{kind}-report.pdf"})


@app.get("/api/export/items.csv")
@login_required
def export_items():
    db = get_db()
    w, params, order = filtered_items(request.args)
    rows = db.execute(f"{ITEM_SELECT}{w} ORDER BY {order}", params).fetchall()
    buf = io.StringIO()
    wr = csv.writer(buf)
    wr.writerow(["Item", "SKU", "Category", "Distributor", "Quantity", "Minimum", "Buying price", "Selling price", "Status"])
    for r in rows:
        wr.writerow([csv_safe(r["name"]), csv_safe(r["sku"]), csv_safe(r["category"]), csv_safe(r["distributor"] or ""),
                     r["quantity"], r["min_stock"], r["buying_price"], r["selling_price"], status_of(r["quantity"], r["min_stock"])])
    return Response(buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=alfawaves-inventory.csv"})


init_db()

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)), debug=False)