"""Render a 128x128 PNG icon (two accounts + swap arrows) with no third-party libs."""
import math, struct, sys, zlib

OUT = sys.argv[1]
SIZE, SS = 128, 4  # output size, supersampling factor


def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


TOP, BOT = (0x4F, 0x46, 0xE5), (0x7C, 0x3A, 0xED)  # indigo -> violet
WHITE = (255, 255, 255)


def in_rrect(x, y, x0, y0, x1, y1, r):
    if x < x0 or x > x1 or y < y0 or y > y1:
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def person(x, y, hx, hy, hr, by, brx, bry, grow=0.0):
    """Head circle + shoulders (top half of an ellipse), optionally grown by `grow`."""
    if (x - hx) ** 2 + (y - hy) ** 2 <= (hr + grow) ** 2:
        return True
    if y <= by + grow:
        rx, ry = brx + grow, bry + grow
        return ((x - hx) / rx) ** 2 + ((y - by) / ry) ** 2 <= 1
    return False


def arrow(x, y, y_mid, x0, x1, pointing_right):
    """Horizontal arrow: shaft from x0 to x1 with a triangular head."""
    shaft_h, head_len, head_h = 2.6, 7.0, 6.5
    tip = x1 if pointing_right else x0
    base = tip - head_len if pointing_right else tip + head_len
    lo, hi = (min(x0, x1), max(x0, x1))
    in_shaft = (min(lo, base) <= x <= max(lo, base) if not pointing_right else lo <= x <= base) \
        if False else (lo <= x <= hi and abs(y - y_mid) <= shaft_h / 2 and
                       ((pointing_right and x <= base) or (not pointing_right and x >= base)))
    t = (x - base) / (tip - base) if tip != base else 2
    in_head = 0 <= t <= 1 and abs(y - y_mid) <= head_h * (1 - t)
    return in_shaft or in_head


def shade(x, y):
    """Colour and alpha at a point in 128-px coordinates."""
    if not in_rrect(x, y, 0, 0, 128, 128, 26):
        return (0, 0, 0), 0.0
    col = lerp(TOP, BOT, y / 128)
    # clip people to the rounded square interior
    back = dict(hx=46, hy=44, hr=15, by=96, brx=27, bry=24)
    front = dict(hx=76, hy=56, hr=16.5, by=110, brx=30, bry=26)
    if person(x, y, **back):
        col = lerp(col, WHITE, 0.55)
    if person(x, y, **front, grow=4):  # cut-out ring so the two figures separate
        col = lerp(TOP, BOT, y / 128)
    if person(x, y, **front):
        col = WHITE
    # swap badge, top-right
    bx, by_, br = 100, 28, 19
    d2 = (x - bx) ** 2 + (y - by_) ** 2
    if d2 <= (br + 3.5) ** 2:
        col = lerp(TOP, BOT, y / 128)
    if d2 <= br * br:
        col = WHITE
        accent = lerp(TOP, BOT, 0.5)
        if arrow(x, y, by_ - 5, bx - 10, bx + 10, True) or arrow(x, y, by_ + 5, bx - 10, bx + 10, False):
            col = accent
    return col, 1.0


rows = []
for py in range(SIZE):
    row = bytearray([0])  # filter type 0
    for px in range(SIZE):
        r = g = b = a = 0.0
        for sy in range(SS):
            for sx in range(SS):
                c, al = shade(px + (sx + 0.5) / SS, py + (sy + 0.5) / SS)
                r += c[0] * al; g += c[1] * al; b += c[2] * al; a += al
        n = SS * SS
        if a:
            row += bytes([round(r / a), round(g / a), round(b / a), round(255 * a / n)])
        else:
            row += bytes([0, 0, 0, 0])
    rows.append(bytes(row))


def chunk(tag, data):
    c = tag + data
    return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)


png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0)) \
    + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
open(OUT, "wb").write(png)
print("wrote", OUT, len(png), "bytes")
