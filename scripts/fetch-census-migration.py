#!/usr/bin/env python3
"""
Downloads the Census of India 2011 D-series (migration) tables, one Excel file per table per state, from the official catalog
(https://censusindia.gov.in/nada), into data/raw/census_migration/ plus a manifest.csv.
Run it on a computer with internet. Python 3 only (no extra packages). Resumable: files already downloaded are skipped.

Usage:  python scripts/fetch-census-migration.py                 # scans catalog pages 10600-11400 (where the D-series sits)
        python scripts/fetch-census-migration.py --from 10400 --to 11600     # widen the scan if tables are missed
        python scripts/fetch-census-migration.py --include-city-sc-st        # also keep City, SC and ST variants (off by default)
        python scripts/fetch-census-migration.py --selftest                  # offline check of the page parsing
Then zip data/raw/census_migration and upload it to the chat; the district-level tables are matched to the project's districts from there.
NOTE: written without access to the live site, so the page parsing is defensive and the manifest tells you exactly what was found and skipped.
"""
import argparse, csv, html, os, re, sys, time, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "raw", "census_migration")
BASE = "https://censusindia.gov.in/nada/index.php/catalog"
TITLE_RE = re.compile(r"\bD-0?(\d{1,2})\b")
LINK_RE = re.compile(r"""(?:href|data-href)=["']((?:https://censusindia\.gov\.in)?/nada/index\.php/catalog/(\d+)/download/(\d+)/([^"'?#]+\.(?:xlsx?|XLSX?)))["']""")


def get(url, tries=4, binary=False):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "aadhaarnidaan-census-connector"}), timeout=90) as r:
                data = r.read(); return data if binary else data.decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code in (404, 403, 410): return None
            time.sleep(3 * (k + 1))
        except (urllib.error.URLError, TimeoutError):
            time.sleep(3 * (k + 1))
    return None


def parse_page(page, cid):
    """-> (title, [(download_url, filename)]) from a catalog page's HTML."""
    m = re.search(r"<title>(.*?)</title>", page, re.S | re.I); title = html.unescape(re.sub(r"\s+", " ", m.group(1))).strip() if m else ""
    links = [((u if u.startswith("http") else "https://censusindia.gov.in" + u), f) for u, c, _, f in LINK_RE.findall(page) if c == str(cid)]
    return title, list(dict.fromkeys(links))


def wanted(title, include_all):
    if not title or "2011" not in title or not TITLE_RE.search(title.split("2011")[0]): return False
    if include_all: return True
    t = title.lower()
    return not (" cities" in t or "(sc)" in t or "(st)" in t or "d-03 city" in t)


def slug(s): return re.sub(r"[^A-Za-z0-9]+", "_", s).strip("_")[:90]


def main(lo, hi, include_all):
    os.makedirs(OUT, exist_ok=True); man_path = os.path.join(OUT, "manifest.csv"); seen = {}
    if os.path.exists(man_path):
        for r in csv.DictReader(open(man_path)): seen[r["catalog_id"]] = r
    rows = list(seen.values()); found = 0
    for cid in range(lo, hi + 1):
        if str(cid) in seen: continue
        page = get(f"{BASE}/{cid}")
        if page is None: continue
        title, links = parse_page(page, cid)
        if not wanted(title, include_all): continue
        for url, fname in links:
            dest = os.path.join(OUT, f"{cid}_{slug(fname.rsplit('.', 1)[0])}.xlsx")
            data = get(url, binary=True)
            if data: open(dest, "wb").write(data); rows.append({"catalog_id": cid, "title": title, "file": os.path.basename(dest), "url": url}); found += 1; print(f"{cid}: {title[:90]}", flush=True)
            time.sleep(0.5)
        with open(man_path, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=["catalog_id", "title", "file", "url"]); w.writeheader(); w.writerows(rows)
        time.sleep(0.3)
        if cid % 50 == 0: print(f"scanned up to {cid}", flush=True)
    print(f"Done: {len(rows)} files listed in {man_path}. Zip the folder {OUT} and upload it.")


def selftest():
    page = '<html><title>India - D-03: Migrants by place of last residence, Maharashtra - 2011</title><a href="/nada/index.php/catalog/10861/download/13000/D03-2700-MDDS.XLSX">x</a><a href="/nada/index.php/catalog/99999/download/1/other.XLSX">y</a></html>'
    t, l = parse_page(page, 10861)
    assert wanted(t, False) and l == [("https://censusindia.gov.in/nada/index.php/catalog/10861/download/13000/D03-2700-MDDS.XLSX", "D03-2700-MDDS.XLSX")], (t, l)
    assert not wanted("India - D-03 Cities: Migrants from cities, West Bengal - 2011", False) and wanted("India - D-03 Cities: Migrants from cities, West Bengal - 2011", True)
    assert not wanted("India - C-01: Population by religious community, India - 2011", True)
    print("selftest ok")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--from", dest="lo", type=int, default=10600); ap.add_argument("--to", dest="hi", type=int, default=11400)
    ap.add_argument("--include-city-sc-st", action="store_true"); ap.add_argument("--selftest", action="store_true"); a = ap.parse_args()
    selftest() if a.selftest else main(a.lo, a.hi, a.include_city_sc_st)
