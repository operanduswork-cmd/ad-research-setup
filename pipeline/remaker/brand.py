"""Brand kits: brands/<slug>/brand.json + assets/. A kit is stored once and is the reference for every generation.

brief_from_kit() turns a kit (+ the product chosen for this job) into the flat brief.json that rewrite/plan read.
"""
from __future__ import annotations

import json
from pathlib import Path

from .paths import BRANDS as ROOT
REQUIRED = ("slug", "identity", "look", "products", "proof")


def load(slug: str) -> dict:
    p = ROOT / slug / "brand.json"
    if not p.is_file():
        raise SystemExit(f"No brand kit at {p}")
    kit = json.loads(p.read_text(encoding="utf-8"))
    missing = [k for k in REQUIRED if k not in kit]
    if missing:
        raise SystemExit(f"{p} is missing {missing}")
    kit["_dir"] = str(p.parent)
    return kit


def path(kit: dict, rel: str) -> str:
    return str(Path(kit["_dir"]) / rel) if rel else ""


def brief_from_kit(kit: dict, product_id: str | None = None) -> dict:
    prods = kit["products"]
    prod = next((p for p in prods if p["id"] == product_id), None) if product_id else (prods[0] if prods else {})
    if product_id and not prod:
        raise SystemExit(f"Product {product_id!r} not in kit {kit['slug']} ({[p['id'] for p in prods]})")
    idt, look, voice = kit["identity"], kit["look"], kit.get("voice", {})
    consented = [p for p in kit.get("people", []) if p.get("consent") is True]
    return {
        "brand_kit": kit["slug"], "business_name": idt["name"], "country": idt.get("country", "UK"),
        "service": prod.get("service", ""), "product": prod.get("name", ""), "offer": prod.get("offer", ""),
        "proof": list(kit["proof"]), "cta": prod.get("cta", ""), "website": idt.get("website", ""),
        "phone": idt.get("phone", ""), "tagline": idt.get("tagline", ""), "colours": look.get("colours", []),
        "fonts": look.get("fonts", {}), "caption_style": look.get("caption_style", ""),
        "tone": voice.get("tone", ""), "use_words": voice.get("use_words", []), "avoid_words": voice.get("avoid_words", []),
        "do": look.get("do", []), "dont": look.get("dont", []),
        "logo_path": path(kit, look.get("logo", "")),
        "photos": [path(kit, x) for x in prod.get("photos", [])],
        "people": [{"name": p.get("name"), "role": p.get("role"), "photos": [path(kit, x) for x in p.get("photos", [])]} for p in consented],
        "demo": bool(kit.get("demo")),
    }


def write_brief(job: Path, slug: str, product_id: str | None = None) -> Path:
    brief = brief_from_kit(load(slug), product_id)
    out = job / "brief.json"
    out.write_text(json.dumps(brief, indent=1, ensure_ascii=False), encoding="utf-8")
    return out
