"""Render README images of the extension's UI in VS Code's Dark Modern theme (2x scale)."""
import os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
S = 2  # pixel scale
F = "/usr/share/fonts/truetype/dejavu/"
font = lambda size, bold=False: ImageFont.truetype(F + ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"), size * S)
mono = lambda size: ImageFont.truetype(F + "DejaVuSansMono.ttf", size * S)

EDITOR, STATUS, BORDER = "#1F1F1F", "#181818", "#2B2B2B"
FG, DIM, FAINT = "#CCCCCC", "#9D9D9D", "#6E7681"
WIDGET, WIDGET_BORDER, SELECT, INPUT = "#222222", "#454545", "#04395E", "#313131"
ACCENT = "#3794FF"


def person_icon(d, x, y, size, color):
    """Codicon-like account glyph: outlined head + shoulders."""
    s = size * S
    w = max(1, int(1.4 * S))
    d.ellipse([x + s * .30, y + s * .05, x + s * .70, y + s * .45], outline=color, width=w)
    d.arc([x + s * .08, y + s * .52, x + s * .92, y + s * 1.30], 180, 360, fill=color, width=w)


def check_icon(d, x, y, size, color):
    s = size * S
    d.line([(x + s * .12, y + s * .55), (x + s * .40, y + s * .82), (x + s * .90, y + s * .22)], fill=color, width=int(1.7 * S))


def plus_icon(d, x, y, size, color):
    s, w = size * S, int(1.5 * S)
    d.line([(x + s * .5, y + s * .12), (x + s * .5, y + s * .88)], fill=color, width=w)
    d.line([(x + s * .12, y + s * .5), (x + s * .88, y + s * .5)], fill=color, width=w)


def pencil_icon(d, x, y, size, color):
    s, w = size * S, int(1.4 * S)
    d.line([(x + s * .18, y + s * .82), (x + s * .78, y + s * .22)], fill=color, width=w * 2)
    d.line([(x + s * .10, y + s * .90), (x + s * .22, y + s * .78)], fill=color, width=w)


def trash_icon(d, x, y, size, color):
    s, w = size * S, int(1.3 * S)
    d.line([(x + s * .15, y + s * .22), (x + s * .85, y + s * .22)], fill=color, width=w)
    d.rectangle([x + s * .38, y + s * .08, x + s * .62, y + s * .22], outline=color, width=w)
    d.rectangle([x + s * .25, y + s * .30, x + s * .75, y + s * .92], outline=color, width=w)


def shadow_box(img, box, radius, fill, outline):
    x0, y0, x1, y1 = box
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([x0, y0 + 4 * S, x1, y1 + 6 * S], radius, fill=(0, 0, 0, 150))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(9 * S)))
    ImageDraw.Draw(img).rounded_rectangle(box, radius, fill=fill, outline=outline, width=S)


def text_w(d, s, f):
    return d.textlength(s, font=f)


# ---------- 1. status bar + hover ----------
W, H = 900, 300
img = Image.new("RGBA", (W * S, H * S), EDITOR)
d = ImageDraw.Draw(img)
# faint editor lines for context
code = ["def train(model, loader):", "    for batch in loader:", "        loss = model(batch)", "        loss.backward()"]
for i, line in enumerate(code):
    d.text((60 * S, (26 + i * 22) * S), line, font=mono(13), fill="#5A5A5A")
    d.text((22 * S, (26 + i * 22) * S), str(i + 1), font=mono(13), fill="#3E3E3E")
sb_y = H - 24
d.rectangle([0, sb_y * S, W * S, H * S], fill=STATUS)
d.line([0, sb_y * S, W * S, sb_y * S], fill=BORDER, width=S)
f12 = font(12)
d.text((14 * S, (sb_y + 5) * S), "main", font=f12, fill=FG)
right = ["Ln 4, Col 25", "UTF-8", "Python"]
x = W - 12
for r in reversed(right):
    x -= text_w(d, r, f12) / S + 16
    d.text((x * S, (sb_y + 5) * S), r, font=f12, fill=FG)
item = "Codex: work 16%/30%"
iw = text_w(d, item, f12) / S + 30
ix = x - iw - 6
d.rectangle([ix * S, (sb_y + 1) * S, (ix + iw) * S, H * S], fill="#2A2D2E")  # hover highlight
person_icon(d, (ix + 7) * S, (sb_y + 5) * S, 13, FG)
d.text(((ix + 24) * S, (sb_y + 5) * S), item, font=f12, fill=FG)
# hover tooltip
tw, th = 390, 118
tx, ty = ix + iw / 2 - tw / 2, sb_y - th - 10
shadow_box(img, [tx * S, ty * S, (tx + tw) * S, (ty + th) * S], 4 * S, "#202020", WIDGET_BORDER)
d = ImageDraw.Draw(img)
d.text(((tx + 14) * S, (ty + 14) * S), "work", font=font(13, True), fill=FG)
d.text(((tx + 14 + text_w(d, "work ", font(13, True)) / S) * S, (ty + 14) * S), "— you@work.example (team)", font=font(13), fill=FG)
d.text(((tx + 14) * S, (ty + 46) * S), "5h 16% (resets 2h 14m) · week 30% (resets 3d 4h)", font=font(13), fill=FG)
d.text(((tx + 14) * S, (ty + 80) * S), "5h% / weekly% · click to switch", font=font(12), fill=DIM)
img.convert("RGB").save(os.path.join(OUT, "status-bar.png"), optimize=True)

# ---------- 2. account picker ----------
W, H = 900, 430
img = Image.new("RGBA", (W * S, H * S), EDITOR)
d = ImageDraw.Draw(img)
qw = 620
qx, qy = (W - qw) / 2, 18
rows = [
    ("check", "work", "you@work.example · team · active", "5h 16% (resets 2h 14m) · week 30% (resets 3d 4h) — seen 19/12/2026, 14:02"),
    ("person", "personal", "you@personal.example · plus", "5h 0% · week 12% (resets 5d 1h) — seen 18/12/2026, 22:40"),
    ("person", "university", "you@uni.example · edu", "usage unknown"),
]
actions = [("plus", "Add account (log in)…"), ("pencil", "Rename account…"), ("trash", "Remove account…")]
qh = 8 + 30 + 8 + len(rows) * 46 + 9 + len(actions) * 24 + 8
shadow_box(img, [qx * S, qy * S, (qx + qw) * S, (qy + qh) * S], 6 * S, WIDGET, "#313131")
d = ImageDraw.Draw(img)
# input box
bx0, by0 = qx + 8, qy + 8
d.rounded_rectangle([bx0 * S, by0 * S, (qx + qw - 8) * S, (by0 + 28) * S], 2 * S, fill=INPUT, outline=ACCENT, width=S)
d.text(((bx0 + 8) * S, (by0 + 6) * S), "Switch Codex account", font=font(13), fill=FAINT)
y = by0 + 36
icons = {"check": check_icon, "person": person_icon, "plus": plus_icon, "pencil": pencil_icon, "trash": trash_icon}
for i, (ic, name, desc, detail) in enumerate(rows):
    if i == 0:
        d.rounded_rectangle([(qx + 4) * S, y * S, (qx + qw - 4) * S, (y + 44) * S], 3 * S, fill=SELECT, outline=ACCENT, width=S)
    icons[ic](d, (qx + 14) * S, (y + 6) * S, 14, FG)
    d.text(((qx + 36) * S, (y + 5) * S), name, font=font(13), fill="#FFFFFF" if i == 0 else FG)
    d.text(((qx + 44 + text_w(d, name, font(13)) / S) * S, (y + 6) * S), desc, font=font(12), fill=DIM if i else "#B8C7D6")
    d.text(((qx + 36) * S, (y + 25) * S), detail, font=font(11), fill=DIM if i else "#B8C7D6")
    y += 46
d.line([(qx + 8) * S, (y + 4) * S, (qx + qw - 8) * S, (y + 4) * S], fill="#3C3C3C", width=S)
y += 9
for ic, label in actions:
    icons[ic](d, (qx + 14) * S, (y + 4) * S, 14, FG)
    d.text(((qx + 36) * S, (y + 3) * S), label, font=font(13), fill=FG)
    y += 24
img = img.crop((0, 0, W * S, int((qy + qh + 24) * S)))
img.convert("RGB").save(os.path.join(OUT, "account-picker.png"), optimize=True)
print("ok")
