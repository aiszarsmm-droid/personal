"""Copy the English text from content/cases_en.py into each case JSON.

Run from the repository root:  python3 tools/apply_en.py
"""
import json
import pathlib
import runpy

ROOT = pathlib.Path(__file__).resolve().parent.parent
EN = runpy.run_path(str(ROOT / "content" / "cases_en.py"))["EN"]

for slug, texts in EN.items():
    path = ROOT / "content" / "cases" / f"{slug}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    it = iter(texts)
    for b in data["blocks"]:
        if "html" in b:
            b["html_en"] = next(it)
        elif "items" in b:
            b["items_en"] = [next(it) for _ in b["items"]]
        elif b["t"] == "shots":
            b["caps_en"] = [next(it) for _ in b.get("caps", [])]
        elif b["t"] == "img" and b.get("cap"):
            b["cap_en"] = next(it)
    left = list(it)
    if left:
        raise SystemExit(f"{slug}: {len(left)} English entries left over")
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print("translated", slug)
