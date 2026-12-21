"""Optional: load sample categories and goods (including Ironbox & Televisions).
Usage:  python seed_demo.py     (run after you have created your admin account)
"""
import sqlite3
from app import DB_PATH, init_db, now

init_db()
db = sqlite3.connect(DB_PATH)
if db.execute("SELECT COUNT(*) FROM items").fetchone()[0]:
    raise SystemExit("Items already exist - demo data not added.")

cats = {
    "Electronics": "Devices, ironboxes, televisions, and gadgets",
    "Furniture": "Office and home furniture",
    "Stationery": "Office supplies and stationery",
    "Accessories": "Cables, bags, etc.",
    "Clothing": "Uniforms and apparel",
    "Tools": "Hardware and tools",
}
for n, d in cats.items():
    db.execute("INSERT OR IGNORE INTO categories(name,description) VALUES(?,?)", (n, d))
cid = {r[1]: r[0] for r in db.execute("SELECT id,name FROM categories")}

# name, sku, category, distributor, qty, min, buying, selling
items = [
    ("Ironbox", "EL-101", "Electronics", "Hotpoint Distributors", 14, 5, 1800, 2600),
    ("Televisions", "EL-102", "Electronics", "Nexus Kenya Ltd", 6, 3, 24000, 31500),
    ("Laptop", "EL-001", "Electronics", "TechBridge Africa", 10, 5, 11500, 14000),
    ("Office Chair", "FU-002", "Furniture", "ErgoSpace Supplies", 3, 10, 3300, 4500),
    ("Notebook", "ST-003", "Stationery", "Paperline East Africa", 50, 20, 80, 120),
    ("Printer Ink", "AC-004", "Accessories", "PrintPro Wholesale", 2, 8, 1900, 2500),
    ("Mouse", "EL-005", "Electronics", "TechBridge Africa", 15, 10, 550, 800),
    ("Keyboard", "EL-006", "Electronics", "TechBridge Africa", 8, 5, 1100, 1500),
    ("Desk", "FU-007", "Furniture", "ErgoSpace Supplies", 4, 6, 4500, 6000),
    ("Pen", "ST-008", "Stationery", "Paperline East Africa", 100, 30, 12, 20),
    ("Cable", "AC-009", "Accessories", "SignalHub Ltd", 0, 20, 150, 300),
    ("Hand Saw", "TL-002", "Tools", "Rift Hardware Co.", 0, 4, 600, 950),
    ("Polo Shirt", "CL-010", "Clothing", "Savanna Apparel", 24, 10, 450, 800),
    ("Hammer", "TL-011", "Tools", "Rift Hardware Co.", 12, 4, 350, 600),
]
for name, sku, cat, dist, q, m, b, s in items:
    ts = now()
    cur = db.execute("""INSERT INTO items(name,sku,category_id,distributor,quantity,min_stock,buying_price,selling_price,
                        created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)""",
                     (name, sku, cid[cat], dist, q, m, b, s, ts, ts))
    db.execute("INSERT INTO movements(item_id,kind,quantity,qty_after,note,created_at) VALUES(?,?,?,?,?,?)",
               (cur.lastrowid, "initial", q, q, "Demo data", ts))
db.commit()
print(f"Added {len(items)} demo items.")