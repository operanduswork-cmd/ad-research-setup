"""Step 10: cut the new clips and brand cards onto the source ad's timeline, add captions -> final.mp4 (or draft.mp4).

No voice. Music only if a track is supplied (--music). The source ad's soundtrack and caption words are never reused.
Cards and captions are drawn with Pillow (brand colours, logo) and laid on with ffmpeg overlays.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from . import job as J
from .paths import SIZES, shape_of
from .plan import FILM_LABELS

W, H, FPS = 1280, 720, 30  # W, H are set per job from the source ad's shape (run())
_BUNDLED = Path(__file__).resolve().parent / "fonts"  # Poppins (OFL), the demo kit's headline font
FONTS = [str(_BUNDLED / "Poppins-Bold.ttf"), r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\calibrib.ttf",
         "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"]
FONTS_REG = [str(_BUNDLED / "Poppins-Regular.ttf"), r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\arial.ttf",
             "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"]


def u(px: float) -> int:
    """Scale a size designed for 720 px (the short side) to this job's frame."""
    return int(round(px * min(W, H) / 720))


def set_size(shape: str) -> None:
    global W, H
    W, H = SIZES.get(shape, SIZES["16:9"])


def font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    for p in (FONTS if bold else FONTS_REG):
        if Path(p).is_file():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def hexrgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def wrap(draw: ImageDraw.ImageDraw, text: str, f, width: int) -> list[str]:
    lines, cur = [], ""
    for w in text.split():
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=f) <= width or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    return lines + ([cur] if cur else [])


def ensure_logo_png(brief: dict) -> Path | None:
    """A PNG logo: the brief's logo if it's raster, a sibling .png of an SVG, or a simple wordmark drawn from the brand."""
    lp = Path(brief.get("logo_path") or "")
    if lp.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") and lp.is_file():
        return lp
    png = lp.with_suffix(".png") if lp.name else None
    if png and png.is_file():
        return png
    if not lp.name:
        return None
    cols = brief.get("colours") or ["#0E7C66", "#F4F1EA", "#1D1D1F"]
    img = Image.new("RGBA", (900, 220), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((10, 20, 190, 200), radius=44, fill=hexrgb(cols[0]))
    d.line([(60, 118), (92, 150), (148, 84)], fill=hexrgb(cols[1]), width=20, joint="curve")
    d.text((225, 108), brief["business_name"], font=font(76), fill=hexrgb(cols[2] if len(cols) > 2 else "#1D1D1F"), anchor="lm")
    img = img.crop(img.getbbox())
    png.parent.mkdir(parents=True, exist_ok=True)
    img.save(png)
    return png


def card_png(card: dict, brief: dict, logo: Path | None, dest: Path) -> Path:
    cols = brief.get("colours") or ["#0E7C66", "#F4F1EA"]
    bold = not card.get("logo")  # logo cards are light, headline cards are bold brand colour
    bg, fg = (hexrgb(cols[0]), hexrgb(cols[1])) if bold else (hexrgb(cols[1]), hexrgb(cols[0]))
    img = Image.new("RGB", (W, H), bg)
    d = ImageDraw.Draw(img)
    hf, sf = font(u(74)), font(u(40), bold=False)
    # the logo already says the brand name: don't repeat it as a headline, and show the logo bigger
    if card.get("logo") and logo and card["headline"].strip().lower() == brief["business_name"].strip().lower():
        head = []
    else:
        head = wrap(d, card["headline"], hf, int(W * 0.82))
    sub = wrap(d, card.get("sub", ""), sf, int(W * 0.8)) if card.get("sub") else []
    logo_img = None
    if card.get("logo") and logo and logo.is_file():
        logo_img = Image.open(logo).convert("RGBA")
        target = u(120) if head else u(200)
        k = target / logo_img.height
        logo_img = logo_img.resize((int(logo_img.width * k), target))
        max_w = int(W * 0.72)
        if logo_img.width > max_w:
            logo_img = logo_img.resize((max_w, int(logo_img.height * max_w / logo_img.width)))
    lh, sh = u(88), u(52)
    block = (logo_img.height + u(50) if logo_img else 0) + lh * len(head) + (u(30) + sh * len(sub) if sub else 0)
    y = (H - block) // 2
    if logo_img:
        img.paste(logo_img, ((W - logo_img.width) // 2, y), logo_img)
        y += logo_img.height + u(50)
    for ln in head:
        d.text((W // 2, y + lh // 2), ln, font=hf, fill=fg, anchor="mm")
        y += lh
    if sub:
        y += u(30)
        for ln in sub:
            d.text((W // 2, y + sh // 2), ln, font=sf, fill=fg, anchor="mm")
            y += sh
    img.save(dest)
    return dest


def caption_png(text: str, brief: dict, dest: Path) -> Path:
    cols = brief.get("colours") or ["#0E7C66", "#F4F1EA"]
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    f = font(u(46))
    lines = wrap(d, text, f, int(W * 0.8))
    lh = u(60)
    tw = max(d.textlength(l, font=f) for l in lines)
    pw, ph = int(tw) + u(80), lh * len(lines) + u(40)
    bottom = int(H * 0.24) if H > W else u(48)  # vertical: keep clear of the Reels/Stories buttons and caption
    x0, y0 = (W - pw) // 2, H - bottom - ph
    d.rounded_rectangle((x0, y0, x0 + pw, y0 + ph), radius=u(22), fill=hexrgb(cols[0]) + (238,))
    for i, l in enumerate(lines):
        d.text((W // 2, y0 + u(20) + lh * i + lh // 2), l, font=f, fill=hexrgb(cols[1]), anchor="mm")
    img.save(dest)
    return dest


def ff(*args: str) -> None:
    exe = shutil.which("ffmpeg")
    if not exe:
        raise SystemExit("ffmpeg not found on PATH")
    p = subprocess.run([exe, "-v", "error", "-y", *args], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if p.returncode:
        raise SystemExit("ffmpeg failed:\n" + p.stderr[-1500:])


ENC = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", str(FPS), "-crf", "17", "-preset", "veryfast", "-an"]


def run(job: Path, kind: str = "kling", music: Path | None = None) -> int:
    job = job.resolve()
    out = job / "out" / "ref"
    b = json.loads((out / "breakdown.json").read_text(encoding="utf-8"))
    src = b.get("source") or {}
    set_size(shape_of(src.get("width"), src.get("height")))
    plan = json.loads((job / "plan.json").read_text(encoding="utf-8"))
    caps = {s["id"]: s for s in json.loads((job / "captions.json").read_text(encoding="utf-8"))["shots"]}
    brief = json.loads((job / "brief.json").read_text(encoding="utf-8"))
    label = {s["id"]: s["label"] for s in plan["shots"]}
    logo = ensure_logo_png(brief)
    work = job / "assemble"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir()

    segs, missing = [], []
    for s in b["shots"]:
        sid, dur = s["id"], round(s["end"] - s["start"], 3)
        seg = work / f"{sid}.mp4"
        cap = caps.get(sid, {})
        if label.get(sid) in FILM_LABELS:
            clip = job / "clips" / f"{sid}_{kind}.mp4"
            if clip.is_file():
                vf = f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},fps={FPS},tpad=stop_mode=clone:stop_duration=3,trim=duration={dur},setpts=PTS-STARTPTS"
                if cap.get("caption"):
                    cp = caption_png(cap["caption"], brief, work / f"{sid}_cap.png")
                    ff("-i", str(clip), "-i", str(cp), "-filter_complex",
                       f"[0:v]{vf}[v];[v][1:v]overlay=0:0:enable='between(t,0.4,{max(0.5, dur - 0.3):.2f})'", *ENC, "-t", f"{dur}", str(seg))
                else:
                    ff("-i", str(clip), "-vf", vf, *ENC, "-t", f"{dur}", str(seg))
            else:
                missing.append(sid)
                ph = card_png({"headline": f"{sid}: clip pending", "sub": "not generated yet"}, {**brief, "colours": ["#555555", "#EEEEEE"]}, None, work / f"{sid}_ph.png")
                ff("-loop", "1", "-framerate", str(FPS), "-t", f"{dur}", "-i", str(ph), *ENC, str(seg))
        else:
            cards = cap.get("cards") or [{"t0": 0, "t1": dur, "headline": brief["business_name"], "logo": True}]
            parts = []
            for i, c in enumerate(cards):
                t1 = dur if i == len(cards) - 1 else c["t1"]
                d_i = round(t1 - (0 if i == 0 else cards[i - 1]["t1"]), 3)
                png = card_png(c, brief, logo, work / f"{sid}_c{i}.png")
                part = work / f"{sid}_p{i}.mp4"
                ff("-loop", "1", "-framerate", str(FPS), "-t", f"{d_i}", "-i", str(png), *ENC, str(part))
                parts.append(part)
            lst = work / f"{sid}_parts.txt"
            lst.write_text("".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")
            ff("-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(seg))
        segs.append(seg)

    lst = work / "all.txt"
    lst.write_text("".join(f"file '{p.as_posix()}'\n" for p in segs), encoding="utf-8")
    name = "final.mp4" if not missing else "draft.mp4"
    dest = job / name
    if music:
        silent = work / "silent.mp4"
        ff("-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(silent))
        total = sum(s["end"] - s["start"] for s in b["shots"])
        ff("-i", str(silent), "-stream_loop", "-1", "-i", str(music), "-t", f"{total:.2f}", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
           "-af", f"afade=t=in:d=1,afade=t=out:st={total - 2:.2f}:d=2", "-map", "0:v", "-map", "1:a", str(dest))
    else:
        ff("-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(dest))
    J.mark(job, "assemble", "done" if not missing else "partial")
    print(f"{dest} ({'complete' if not missing else 'DRAFT, missing clips: ' + ', '.join(missing)})")
    return 0
