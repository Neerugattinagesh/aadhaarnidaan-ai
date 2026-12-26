"""Adds the Village Camp Planner to AadhaarNidaan AI and fixes the active-PIN figures in the district root-cause report.

Run from the project folder (the one with package.json):
    python apply_village_patch.py

Safe to run more than once: each change is skipped if it is already there. A .bak copy is kept of every edited file.
"""
import os, shutil, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
if not os.path.exists(os.path.join(ROOT, "package.json")):
    sys.exit("Put this file in the aadhaarnidaan-ai folder (next to package.json) and run it from there.")

def edit(rel, changes):
    p = os.path.join(ROOT, rel)
    with open(p, encoding="utf-8") as f: s = f.read()
    orig = s
    for done_marker, old, new in changes:
        if done_marker in s: continue
        if old not in s:
            print(f"  ! {rel}: could not find the text to change ({old[:60]!r}...). Skipped; tell Claude.")
            continue
        s = s.replace(old, new, 1)
    if s != orig:
        if not os.path.exists(p + ".bak"): shutil.copy(p, p + ".bak")
        with open(p, "w", encoding="utf-8", newline="") as f: f.write(s)
        print(f"  edited {rel}")
    else:
        print(f"  {rel}: already up to date")

# 1. Search: villages
VILLAGE_SEARCH = r'''
/**
 * Villages and localities (India Post directory). Loads only the file for the first letter typed.
 * "ravangla namchi" matches village Ravangla in district Namchi; typos of one or two letters are allowed.
 */
export async function searchVillages(q: string, limit = 8): Promise<Hit[]> {
  const qn = norm(q); if (qn.length < 2 || /^\d+$/.test(qn)) return [];
  const toks = qn.split(' '), rows = await villageApi.search(qn[0]);
  const out: Hit[] = [];
  for (const [name, pin, district, state, type] of rows) {
    let s = scoreText(name, qn, toks);
    if (!s && toks.length > 1) {
      // some words match the village name, the rest match the district or state
      const place = norm(`${district} ${state}`).split(' ');
      for (let k = toks.length - 1; k >= 1 && !s; k--) {
        const sn = scoreText(name, toks.slice(0, k).join(' '), toks.slice(0, k));
        if (sn && toks.slice(k).every((t) => place.some((w) => w.startsWith(t)))) s = Math.min(75, sn);
      }
    }
    if (!s) continue;
    const nn = norm(name); let pre = 0; while (pre < nn.length && pre < qn.length && nn[pre] === qn[pre]) pre++;
    out.push({ kind: 'village', label: name, sub: `PIN ${pin} · ${district}, ${state}${type === 'BO' ? '' : ' · locality'}`, to: `/village/${pin}/${encodeURIComponent(name)}`, score: s + Math.min(pre, 8) + (type === 'BO' ? 1 : 0) });
  }
  return out.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, limit);
}
'''
print("Search")
edit("src/services/searchIndex.ts", [
    ("from './villageCamp'", "import type { IndexRow } from '@/types/diagnosis';", "import type { IndexRow } from '@/types/diagnosis';\nimport { villageApi } from './villageCamp';"),
    ("'pin' | 'village'", "export interface Hit { kind: 'state' | 'district' | 'pin';", "export interface Hit { kind: 'state' | 'district' | 'pin' | 'village';"),
])
p = os.path.join(ROOT, "src/services/searchIndex.ts")
with open(p, encoding="utf-8") as f: s = f.read()
if "export async function searchVillages" not in s:
    with open(p, "a", encoding="utf-8", newline="") as f: f.write(VILLAGE_SEARCH)
    print("  added searchVillages")

edit("src/components/layout/GlobalSearch.tsx", [
    ("Home, Mailbox", "import { Building2, Mailbox, MapPin, Search, X } from 'lucide-react';", "import { Building2, Home, Mailbox, MapPin, Search, X } from 'lucide-react';"),
    ("searchVillages", "import { searchAll } from '@/services/searchIndex';", "import { searchAll, searchVillages, type Hit } from '@/services/searchIndex';"),
    ("village: Home", "const ICON = { state: Building2, district: MapPin, pin: Mailbox } as const;\nconst GROUP = { state: 'States', district: 'Districts', pin: 'Pincodes' } as const;",
     "const ICON = { state: Building2, district: MapPin, pin: Mailbox, village: Home } as const;\nconst GROUP = { state: 'States', district: 'Districts', pin: 'Pincodes', village: 'Villages (camp check)' } as const;"),
    ("const [vill, setVill]", "  const results = useMemo(() => searchAll(q, idx, pins, 12), [q, idx, pins]);",
     "  const [vill, setVill] = useState<Hit[]>([]);\n"
     "  useEffect(() => {\n"
     "    let live = true; setVill([]);\n"
     "    const t = setTimeout(() => { searchVillages(q, 6).then((h) => live && setVill(h)).catch(() => undefined); }, 200);\n"
     "    return () => { live = false; clearTimeout(t); };\n"
     "  }, [q]);\n"
     "  const results = useMemo(() => [...searchAll(q, idx, pins, 10), ...vill], [q, idx, pins, vill]);"),
    ("pincode or village…", 'placeholder="Search state, district or pincode…" aria-label="Search state, district or pincode"',
     'placeholder="Search state, district, pincode or village…" aria-label="Search state, district, pincode or village"'),
    ("pincode or village matches", "No state, district or pincode matches", "No state, district, pincode or village matches"),
    ("r.kind === 'village' ?", "r.kind === 'pin' ? 'text-brand' : 'text-brand-teal'", "r.kind === 'pin' ? 'text-brand' : r.kind === 'village' ? 'text-emerald-600' : 'text-brand-teal'"),
])

# 2. Routes and menu
print("Routes and menu")
edit("src/App.tsx", [
    ("@/pages/VillageCamp", "import FirstRedirect from '@/components/layout/FirstRedirect';", "import FirstRedirect from '@/components/layout/FirstRedirect';\nimport VillageCamp, { VillageCampHome } from '@/pages/VillageCamp';"),
    ('path="/village"', '          <Route path="/national" element={<NationalDashboard />} />',
     '          <Route path="/village" element={<VillageCampHome />} />\n          <Route path="/village/:pin/:name" element={<VillageCamp />} />\n          <Route path="/national" element={<NationalDashboard />} />'),
])
edit("src/components/layout/DashboardLayout.tsx", [
    ("MessagesSquare, Tent,", "Menu, MessagesSquare,", "Menu, MessagesSquare, Tent,"),
    ("Village Camp Planner", "    { to: '/diagnosis/pincodes', label: 'Pincode Intelligence', icon: MapPinned },",
     "    { to: '/diagnosis/pincodes', label: 'Pincode Intelligence', icon: MapPinned },\n    { to: '/village', label: 'Village Camp Planner', icon: Tent },"),
])

# 3. Root-cause report: active-PIN figures came from the centre file (often 3 PINs) instead of the PIN activity rows (e.g. 11)
print("Root-cause report")
OLD_INFRA = "  out.push(`• Listed Aadhaar centres: ${num(im.centres ?? d.headline?.centres)}; ${num(im.centre_pins)} of ${num(im.pins_with_activity)} active PINs have one (${im.pins_with_centre_share != null ? Math.round(im.pins_with_centre_share * 100) + '%' : 'n/a'}). Centres per 100,000"
NEW_INFRA = ("  const pinRowsAll: Any[] = pins.rows ?? [], activePins = pinRowsAll.length || (im.pins_with_activity ?? 0), pinsWithCentre = pinRowsAll.length ? pinRowsAll.filter((r: Any) => (r.centres ?? 0) > 0).length : (im.centre_pins ?? 0), pinsNoCentre = activePins - pinsWithCentre;\n"
             "  out.push(`• Listed Aadhaar centres: ${num(im.centres ?? d.headline?.centres)}; ${num(pinsWithCentre)} of ${num(activePins)} PINs with Aadhaar activity have one (${activePins ? Math.round((pinsWithCentre / activePins) * 100) + '%' : 'n/a'}). Centres per 100,000")
OLD_REC = "  if (inf.centre_coverage_thin || (im.pins_without_centre ?? 0) >= Math.max(3, (im.pins_with_activity ?? 0) * 0.3)) rec.push(`Additional Aadhaar centres: worth considering, because ${num(im.pins_without_centre)} of ${num(im.pins_with_activity)} active PINs have no listed centre (status and capacity of the listed ones are unknown).`);"
NEW_REC = "  if (inf.centre_coverage_thin || pinsNoCentre >= Math.max(3, activePins * 0.3)) rec.push(`Additional Aadhaar centres: worth considering, because ${num(pinsNoCentre)} of ${num(activePins)} PINs with Aadhaar activity have no listed centre (status and capacity of the listed ones are unknown). Use the Village Camp Planner to see which villages are farthest from a centre.`);"
OLD_PIN8 = "  else if (pin) out.push(`• No camp-candidate school is listed in PIN ${pin}.`);"
NEW_PIN8 = OLD_PIN8 + "\n  if (pin) out.push(`• The camp decision above is for the whole district. For a decision village by village in PIN ${pin} (distance from each village to the nearest centre), open the Village Camp Planner and search a village name.`);"
edit("src/services/rootCause.ts", [
    ("const pinRowsAll", OLD_INFRA, NEW_INFRA),
    ("pinsNoCentre >= Math.max", OLD_REC, NEW_REC),
    ("decision village by village", OLD_PIN8, NEW_PIN8),
])
print("\nDone. Next: make sure public/data/villages exists (python pipeline/build/build_villages.py), then npm run dev.")
