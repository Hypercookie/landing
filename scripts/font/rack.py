#!/usr/bin/env python3
"""Faustinus Rack: the display face of the Faustinus brand, generated from the mark's geometry.

Every stroke is a rack unit: a slab with a 30% corner radius (20 on 64 in the mark). Where two
straight strokes meet they don't touch: a 24-on-64 gap separates them, as between the three slabs
of the F. Bowls are rounded rectangles with the same 30% radius. The full stop is a circle (the
status LED of the mark); every other dot is a small slab, since circles are kept for status.

Writes src/fonts/faustinus-rack.woff2 (and a .ttf next to this script with --ttf).
Needs: pip install fonttools brotli skia-pathops. Licensed under the SIL OFL 1.1 (OFL-FaustinusRack.txt).
"""
import math
import sys
from pathlib import Path

import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen

UPM = 1000
CAP = 700  # cap height
XH = 520  # x-height
ASC = 760  # ascender of b d h k l
DESC = -200  # descender of g j p q y
S = 116  # stroke: one slab
G = 40  # gap between slabs (24 on 64 in the mark, scaled to the stroke)
R = 35  # slab corner radius (30%)
SB = 50  # side bearing
K = 0.5523  # cubic circle constant

# ---------------------------------------------------------------- primitives (skia paths)


def rrect(x, y, w, h, r=R):
    """Rounded rectangle, counter-clockwise outer contour."""
    p = pathops.Path()
    r = max(0, min(r, w / 2, h / 2))
    k = r * (1 - K)
    p.moveTo(x + r, y)
    p.lineTo(x + w - r, y)
    p.cubicTo(x + w - k, y, x + w, y + k, x + w, y + r)
    p.lineTo(x + w, y + h - r)
    p.cubicTo(x + w, y + h - k, x + w - k, y + h, x + w - r, y + h)
    p.lineTo(x + r, y + h)
    p.cubicTo(x + k, y + h, x, y + h - k, x, y + h - r)
    p.lineTo(x, y + r)
    p.cubicTo(x, y + k, x + k, y, x + r, y)
    p.close()
    return p


def rect(x, y, w, h):
    return rrect(x, y, w, h, 0)


def circle(cx, cy, r):
    p = pathops.Path()
    k = r * K
    p.moveTo(cx + r, cy)
    p.cubicTo(cx + r, cy + k, cx + k, cy + r, cx, cy + r)
    p.cubicTo(cx - k, cy + r, cx - r, cy + k, cx - r, cy)
    p.cubicTo(cx - r, cy - k, cx - k, cy - r, cx, cy - r)
    p.cubicTo(cx + k, cy - r, cx + r, cy - k, cx + r, cy)
    p.close()
    return p


def op(a, b, kind):
    return pathops.op(a, b, kind)


def U(*ps):
    out = pathops.Path()
    for p in ps:
        out = op(out, p, pathops.PathOp.UNION)
    return out


def D(a, *bs):
    for b in bs:
        a = op(a, b, pathops.PathOp.DIFFERENCE)
    return a


def I(a, b):
    return op(a, b, pathops.PathOp.INTERSECTION)


def bowl_r(w, h):
    return 0.3 * min(w, h)


def ring(x, y, w, h, rb=None, sx=S, sy=None):
    """Closed bowl: rounded rectangle outline, stroke sx on the sides and sy top and bottom."""
    sy = sx if sy is None else sy
    rb = bowl_r(w, h) if rb is None else rb
    ri = max(rb - min(sx, sy), 8)
    return D(rrect(x, y, w, h, rb), rrect(x + sx, y + sy, w - 2 * sx, h - 2 * sy, ri))


def part(shape, *clips):
    """The part of a bowl inside the clip slabs: rounded clips give rounded stroke ends."""
    return I(shape, U(*clips))


BIG = 2000


def diag(x1, y1, x2, y2, w=S, r=R):
    """A slab of width w from (x1, y1) to (x2, y2), measured along its axis, ends rounded."""
    dx, dy = x2 - x1, y2 - y1
    length = math.hypot(dx, dy)
    a = math.atan2(dy, dx)
    base = rrect(0, -w / 2, length, w, r)
    c, s = math.cos(a), math.sin(a)
    m = pathops.Path()
    pen = TransformPen(m.getPen(), (c, s, -s, c, x1, y1))
    base.draw(pen)
    return U(m)


def vdiag(xb, xt, y0, y1, w=S):
    """Diagonal stroke between heights y0 and y1, cut flat there (for V, A, W ...).
    xb / xt: the x of the stroke's left edge at y0 / y1. w: horizontal stroke width."""
    p = pathops.Path()
    p.moveTo(xb, y0)
    p.lineTo(xb + w, y0)
    p.lineTo(xt + w, y1)
    p.lineTo(xt, y1)
    p.close()
    return p


def hcut(shape, y0, y1, x0=-BIG, x1=BIG):
    return I(shape, rect(x0, y0, x1 - x0, y1 - y0))


# ---------------------------------------------------------------- shared parts

def stem(x, y0, y1, w=S):
    return rrect(x, y0, w, y1 - y0)


def bar(x0, x1, y, h=S):
    return rrect(x0, y, x1 - x0, h)


def sq(x, y, s=S):
    """A dot that is not a status: a small slab."""
    return rrect(x, y, s, s)


def arch(x0, x1, y_top, y_bot=0, rb=None, s=S, joined=False):
    """n-arch: top arm from x0 to the right leg at x1 (outer edge), leg down to y_bot, both
    terminals rounded. Outer corner top right rounded like a bowl."""
    w = x1 - x0
    h = y_top - y_bot
    rb = bowl_r(w, h) * 1.15 if rb is None else rb
    shape = ring(x0 - 400, y_bot - BIG, w + 400, h + BIG, rb, s) if joined else ring(x0, y_bot - BIG, w, h + BIG, rb, s)
    # keep the top arm (clip slab rounded at its left end) and the right leg (rounded at its foot)
    end = rect if joined else rrect
    return part(shape, end(x0, y_top - s, w + 10, s + 10), rect(x0 + s + 1, y_bot + R, w, h),
                rrect(x1 - s, y_bot, s + 10, h))


def cup(x0, x1, y_bot, y_top, rb=None, s=S, joined=False):
    """u-cup: left leg from y_top down, bottom arm to x1 (outer edge), terminals rounded."""
    w = x1 - x0
    h = y_top - y_bot
    rb = bowl_r(w, h) * 1.15 if rb is None else rb
    shape = ring(x0, y_bot, w + 400, h + BIG, rb, s) if joined else ring(x0, y_bot, w, h + BIG, rb, s)
    end = rect if joined else rrect
    return part(shape, end(x0 - 10, y_bot - 10, w + 10, s + 10), rect(x0 - 10, y_bot + s, s + 10, h - s - R),
                rrect(x0 - 10, y_bot, s + 10, h), rrect(x0 - 10, y_bot - 10, w - s + 10, s + 10))


def dbowl(x0, x1, y0, y1, rb=None, s=S, sy=None, joined=False):
    """D-bowl open on the left: top arm, right side, bottom arm. x0: where the arms start."""
    sy = s if sy is None else sy
    w = x1 - x0
    h = y1 - y0
    rb = bowl_r(w + 200, h) if rb is None else rb
    shape = ring(x0 - 400, y0, w + 400, h, rb, s, sy)
    end = rect if joined else rrect
    return part(shape, end(x0, y1 - sy, w + 10, sy + 10), end(x0, y0 - 10, w + 10, sy + 10),
                rect(x0 + 200, y0 + sy, w, h - 2 * sy))


def cbowl(x0, x1, y0, y1, rb=None, s=S, sy=None, joined=False):
    """C-bowl open on the right: mirror of dbowl. x1: where the arms end."""
    sy = s if sy is None else sy
    w = x1 - x0
    h = y1 - y0
    rb = bowl_r(w + 200, h) if rb is None else rb
    shape = ring(x0, y0, w + 400, h, rb, s, sy)
    end = rect if joined else rrect
    return part(shape, end(x0 - 10, y1 - sy, w + 10, sy + 10), end(x0 - 10, y0 - 10, w + 10, sy + 10),
                rect(x0 - 10, y0 + sy, w - 200, h - 2 * sy))


# ---------------------------------------------------------------- glyphs
# Each returns (path, width of the drawing); side bearings are added later.

GLYPHS = {}


def glyph(ch, lsb=SB, rsb=SB):
    def deco(fn):
        GLYPHS[ch] = (fn, lsb, rsb)
        return fn
    return deco


# ---- capitals ------------------------------------------------------------------------------

@glyph("A", 20, 20)
def _A():
    w = 600
    xt = (w - S * 1.35) / 2
    left = vdiag(0, xt, 0, CAP, S * 1.2)
    right = vdiag(w - S * 1.2, xt + S * 0.15, 0, CAP, S * 1.2)
    top = rrect(xt - 6, CAP - S, S * 1.35 + 12, S, R)
    body = U(hcut(left, 0, CAP - S + 1), hcut(right, 0, CAP - S + 1), top)
    body = I(body, U(rect(-50, R, w + 100, CAP), rrect(-50, 0, w + 100, CAP)))
    cross = rect(-50, 190, w + 100, S)
    return U(D(body, rect(-50, 190 - G, w + 100, S + 2 * G)), I(body, cross)), w


@glyph("B")
def _B():
    w = 540
    mid = 380
    return U(stem(0, 0, CAP),
             dbowl(S + G, w - 20, mid - S / 2 + 4, CAP),
             dbowl(S + G, w, 0, mid - S / 2 + 4 + S)), w


@glyph("C", 40)
def _C():
    w = 560
    return cbowl(0, w, 0, CAP, bowl_r(w, CAP)), w


@glyph("D")
def _D():
    w = 580
    return U(stem(0, 0, CAP), dbowl(S + G, w, 0, CAP, bowl_r(w, CAP))), w


@glyph("E")
def _E():
    w = 480
    return U(stem(0, 0, CAP), bar(S + G, w, CAP - S), bar(S + G, w - 50, CAP / 2 - S / 2 + 10),
             bar(S + G, w, 0)), w


@glyph("F")
def _F():
    # the mark: top slab, a shorter mid slab, the stem below, gaps between
    w = 470
    top_y = CAP - S
    mid_y = top_y - G - S
    return U(bar(0, w, top_y), bar(0, w - 70, mid_y), stem(0, 0, mid_y - G)), w


@glyph("G", 40)
def _G():
    w = 590
    rb = bowl_r(w, CAP)
    rs = CAP / 2 - 10  # top of the right side
    c = part(ring(0, 0, w, CAP, rb), rrect(0, CAP - S, w, S), rect(-10, S, w / 2, CAP - 2 * S),
             rect(-10, -10, w - S + 10, S + 10), rrect(w - S, -10, S + 10, rs + 10))
    return U(c, rrect(w * 0.42, rs - S, w * 0.58, S)), w


@glyph("H")
def _H():
    w = 560
    return U(stem(0, 0, CAP), stem(w - S, 0, CAP), bar(S + G, w - S - G, CAP / 2 - S / 2)), w


@glyph("I")
def _I():
    return stem(0, 0, CAP), S


@glyph("J", 30)
def _J():
    w = 440
    return part(ring(-400, 0, w + 400, CAP + BIG, bowl_r(w, CAP)), rrect(w - S, 0, S + 10, CAP), rrect(0, 0, w, S)), w


@glyph("K")
def _K():
    w = 540
    mid = CAP / 2
    upper = vdiag(S + G, w - S * 1.25, mid - S / 2, CAP, S * 1.25)
    lower = vdiag(w - S * 1.25, S + G + 60, 0, mid - S / 2 - 30, S * 1.25)
    up = I(upper, U(rect(0, mid - S / 2, BIG, CAP - mid + S / 2 - R), rrect(0, 0, BIG, CAP)))
    lo = I(lower, U(rect(0, R, BIG, CAP), rrect(0, 0, BIG, CAP)))
    lo = D(lo, U(up, rect(0, mid - S / 2 - G, BIG, BIG)))
    return U(stem(0, 0, CAP), up, rrect(S + G, mid - S / 2, S * 1.6, S), lo), w


@glyph("L")
def _L():
    w = 450
    return U(stem(0, S + G, CAP), bar(0, w, 0)), w


@glyph("M")
def _M():
    w = 720
    sw = S * 1.2
    low = 170
    xm = (w - sw) / 2
    v = U(vdiag(xm, 0, low, CAP, sw), vdiag(xm, w - sw, low, CAP, sw))
    v = I(v, U(rrect(0, low, w, CAP - low), rect(S, low, w - 2 * S, CAP - low - R)))
    return U(stem(0, 0, CAP), stem(w - S, 0, CAP), v), w


@glyph("N")
def _N():
    w = 580
    sw = S * 1.3
    d = vdiag(w - sw, 0, 0, CAP, sw)
    d = I(d, rrect(0, 0, w, CAP))
    return U(stem(0, 0, CAP), stem(w - S, 0, CAP), d), w


@glyph("O", 40, 40)
def _O():
    w = 620
    return ring(0, 0, w, CAP), w


@glyph("P")
def _P():
    w = 540
    y0 = CAP * 0.36
    return U(stem(0, 0, CAP), dbowl(S + G, w, y0, CAP)), w


@glyph("Q", 40, 40)
def _Q():
    w = 620
    o = ring(0, 0, w, CAP)
    tail = rrect(w - S - 90, -70, S + 90, S + 30, R)
    o = D(o, rect(w - S - 90 - G, -100, S + 200, S + 30 + 70 + G))
    return U(o, tail), w


@glyph("R")
def _R():
    w = 550
    y0 = CAP * 0.36
    leg = rrect(w - S, 0, S, y0 - G)
    return U(stem(0, 0, CAP), dbowl(S + G, w, y0, CAP), leg), w


@glyph("S", 40, 40)
def _S():
    w = 540
    mid = CAP / 2 - S / 2 + 10
    top = mid + S
    rbt = bowl_r(w, CAP - mid) * 0.85
    upper = part(ring(0, mid, w, CAP - mid, rbt), rrect(0, mid, w - S - G, CAP), rrect(0, CAP - S, w, S))
    upper = D(upper, rect(w - S - 1, mid, BIG, CAP - mid - S - 1 + 1 - 0), rect(-10, mid - 10, 1, 1))
    lower = part(ring(0, 0, w, top, rbt), rrect(S + G, 0, w, top), rrect(0, 0, w, S))
    return U(upper, lower), w


@glyph("T", 20, 20)
def _T():
    w = 560
    return U(bar(0, w, CAP - S), stem((w - S) / 2, 0, CAP - S - G)), w


@glyph("U")
def _U():
    w = 570
    rb = bowl_r(w, CAP) * 1.05
    return U(part(ring(0, 0, w, CAP + BIG, rb), rrect(0, 0, S, CAP), rect(0, 0, w, CAP - R))), w


@glyph("V", 15, 15)
def _V():
    w = 600
    xb = (w - S * 1.35) / 2
    left = vdiag(xb, 0, 0, CAP, S * 1.2)
    right = vdiag(xb + S * 0.15, w - S * 1.2, 0, CAP, S * 1.2)
    v = U(left, right)
    return I(v, U(rect(-50, 0, w + 100, CAP - R), rrect(-50, -BIG, w + 100, CAP + BIG))), w


@glyph("W", 15, 15)
def _W():
    w = 860
    sw = S * 1.1
    xs = [0, 0.27, 0.5, 0.73, 1.0]
    pts = [x * (w - sw) for x in xs]
    tops = [CAP, 0, CAP * 0.78, 0, CAP]
    parts = []
    for i in range(4):
        y0, y1 = sorted((tops[i], tops[i + 1]))
        a, b = (pts[i], pts[i + 1]) if tops[i] > tops[i + 1] else (pts[i + 1], pts[i])
        parts.append(vdiag(b, a, y0, y1, sw))
    v = U(*parts)
    return I(v, U(rect(-50, 0, w + 100, CAP - R), rrect(-50, -BIG, w + 100, CAP + BIG))), w


@glyph("X", 15, 15)
def _X():
    w = 580
    sw = S * 1.2
    a = vdiag(0, w - sw, 0, CAP, sw)
    b = vdiag(w - sw, 0, 0, CAP, sw)
    x = U(a, b)
    return I(x, U(rect(-50, R, w + 100, CAP - 2 * R), rrect(-50, 0, w + 100, CAP))), w


@glyph("Y", 15, 15)
def _Y():
    w = 580
    sw = S * 1.2
    mid = CAP * 0.42
    xm = (w - S) / 2
    a = vdiag(xm - (sw - S) / 2, 0, mid, CAP, sw)
    b = vdiag(xm - (sw - S) / 2, w - sw, mid, CAP, sw)
    v = I(U(a, b), U(rect(-50, mid, w + 100, CAP - mid - R), rrect(-50, mid, w + 100, CAP - mid)))
    return U(v, stem(xm, 0, mid - G)), w


@glyph("Z", 30, 30)
def _Z():
    w = 520
    sw = S * 1.3
    d = vdiag(0, w - sw, S + G, CAP - S - G, sw)
    return U(bar(0, w, CAP - S), bar(0, w, 0), d), w


# ---- lowercase -----------------------------------------------------------------------------

def o_ring(x, w=500, h=XH):
    return ring(x, 0, w, h, bowl_r(w, h) * 1.1)


@glyph("a", 40)
def _a():
    w = 470
    rb = bowl_r(w, XH) * 1.1
    # single-storey: an o open at the right, plus the stem
    c = cbowl(0, w - S + R, 0, XH, rb, joined=True)
    return U(c, stem(w - S, 0, XH)), w


@glyph("b")
def _b():
    w = 500
    return U(stem(0, 0, ASC), dbowl(S - R, w, 0, XH, bowl_r(w, XH) * 1.1, joined=True)), w


@glyph("c", 40)
def _c():
    w = 450
    return cbowl(0, w, 0, XH, bowl_r(w, XH) * 1.1), w


@glyph("d", 40)
def _d():
    w = 500
    return U(cbowl(0, w - S + R, 0, XH, bowl_r(w, XH) * 1.1, joined=True), stem(w - S, 0, ASC)), w


@glyph("e", 40, 40)
def _e():
    w = 490
    rb = bowl_r(w, XH) * 1.1
    mid = XH / 2 - S / 2 + 10
    body = part(ring(0, 0, w, XH, rb), rect(-10, mid + S, w + 20, XH), rrect(w - S, mid, S + 10, XH),
                rect(-10, -10, S + 10, XH), rrect(0, -10, w - 30, S + 10))
    return U(body, rrect(S + G, mid, w - S - G, S)), w


@glyph("f", 20, 10)
def _f():
    w = 360
    x = 70
    hook = part(ring(x, -BIG, w - x, ASC + BIG, 150), rrect(x, 0, S + 10, ASC), rrect(x, ASC - S, w - x, S))
    return U(hook, rrect(0, XH - S, w - 60, S)), w


@glyph("g", 40)
def _g():
    w = 500
    rb = bowl_r(w, XH) * 1.1
    c = cbowl(0, w - S + R, 0, XH, rb, joined=True)
    tail = part(ring(0, DESC, w, -DESC + XH + BIG, rb * 0.9), rrect(0, DESC, w, S), rect(w / 2, DESC, w, XH - DESC),
                rect(w - S, DESC, S, XH - DESC))
    return U(c, tail), w


@glyph("h")
def _h():
    w = 500
    return U(stem(0, 0, ASC), arch(S - R, w, XH, joined=True)), w


@glyph("i")
def _i():
    return U(stem(0, 0, XH), sq(0, XH + G + 20)), S


@glyph("j", 0)
def _j():
    w = 240
    leg = part(ring(0, DESC, w, -DESC + XH + BIG, 110), rrect(w - S, DESC, S, XH - DESC), rect(w / 2, DESC, w, S + 80),
               rrect(0, DESC, w, S))
    return U(leg, sq(w - S, XH + G + 20)), w


@glyph("k")
def _k():
    w = 470
    mid = XH * 0.46
    sw = S * 1.2
    up = vdiag(S + G, w - sw, mid - S / 2, XH, sw)
    lo = vdiag(w - sw, S + G + 50, 0, mid - S / 2 - 30, sw)
    up = I(up, U(rect(0, mid - S / 2, BIG, XH - mid + S / 2 - R), rrect(0, 0, BIG, XH)))
    lo = I(lo, U(rect(0, R, BIG, XH), rrect(0, 0, BIG, XH)))
    lo = D(lo, U(up, rect(0, mid - S / 2 - G, BIG, BIG)))
    return U(stem(0, 0, ASC), up, rrect(S + G, mid - S / 2, sw * 1.3, S), lo), w


@glyph("l")
def _l():
    return stem(0, 0, ASC), S


@glyph("m")
def _m():
    w = 760
    xm = (w - S) / 2
    a = arch(S - R, xm + S, XH, 0, bowl_r(xm, XH) * 1.1, joined=True)
    b = arch(xm + S - R, w, XH, 0, bowl_r(xm, XH) * 1.1, joined=True)
    return U(stem(0, 0, XH), a, b), w


@glyph("n")
def _n():
    w = 500
    return U(stem(0, 0, XH), arch(S - R, w, XH, joined=True)), w


@glyph("o", 40, 40)
def _o():
    return o_ring(0), 500


@glyph("p")
def _p():
    w = 500
    return U(stem(0, DESC, XH), dbowl(S - R, w, 0, XH, bowl_r(w, XH) * 1.1, joined=True)), w


@glyph("q", 40)
def _q():
    w = 500
    return U(cbowl(0, w - S + R, 0, XH, bowl_r(w, XH) * 1.1, joined=True), stem(w - S, DESC, XH)), w


@glyph("r", SB, 10)
def _r():
    w = 370
    return U(stem(0, 0, XH), part(ring(S - R, -BIG, w - S + R, XH + BIG, 120), rect(S - R, XH - S, w, S),
                                  rrect(w - S, XH - 230, S + 10, 230))), w


@glyph("s", 40, 40)
def _s():
    w = 440
    mid = XH / 2 - S / 2 + 6
    rbt = bowl_r(w, XH - mid) * 0.9
    upper = part(ring(0, mid, w, XH - mid, rbt), rrect(0, mid, w - S - G, XH), rrect(0, XH - S, w, S))
    lower = part(ring(0, 0, w, mid + S, rbt), rrect(S + G, 0, w, mid + S), rrect(0, 0, w, S))
    return U(upper, lower), w


@glyph("t", 30, 20)
def _t():
    w = 330
    rb = 110
    st = U(part(ring(0, 0, w + 200, BIG, rb), rrect(0, 0, w, S), rect(0, 0, S, XH - S - G)),
           stem(0, rb, ASC - 60))
    return U(st, rrect(S + G, XH - S, w - S - G, S)), w


@glyph("u")
def _u():
    w = 500
    return U(cup(0, w - S + R, 0, XH, joined=True), stem(w - S, 0, XH)), w


@glyph("v", 10, 10)
def _v():
    w = 500
    sw = S * 1.18
    xb = (w - sw * 1.15) / 2
    v = U(vdiag(xb, 0, 0, XH, sw), vdiag(xb + sw * 0.15, w - sw, 0, XH, sw))
    return I(v, U(rect(-50, 0, w + 100, XH - R), rrect(-50, -BIG, w + 100, XH + BIG))), w


@glyph("w", 10, 10)
def _w():
    w = 740
    sw = S * 1.08
    xs = [0, 0.27, 0.5, 0.73, 1.0]
    pts = [x * (w - sw) for x in xs]
    tops = [XH, 0, XH * 0.8, 0, XH]
    parts = []
    for i in range(4):
        y0, y1 = sorted((tops[i], tops[i + 1]))
        a, b = (pts[i], pts[i + 1]) if tops[i] > tops[i + 1] else (pts[i + 1], pts[i])
        parts.append(vdiag(b, a, y0, y1, sw))
    return I(U(*parts), U(rect(-50, 0, w + 100, XH - R), rrect(-50, -BIG, w + 100, XH + BIG))), w


@glyph("x", 15, 15)
def _x():
    w = 480
    sw = S * 1.2
    x = U(vdiag(0, w - sw, 0, XH, sw), vdiag(w - sw, 0, 0, XH, sw))
    return I(x, U(rect(-50, R, w + 100, XH - 2 * R), rrect(-50, 0, w + 100, XH))), w


@glyph("y", 10, 10)
def _y():
    w = 500
    sw = S * 1.18
    xb = (w - sw * 1.15) / 2
    v = U(vdiag(xb, 0, 0, XH, sw), vdiag(xb + sw * 0.15, w - sw, 0, XH, sw))
    v = I(v, U(rect(-50, 0, w + 100, XH - R), rrect(-50, -BIG, w + 100, XH + BIG)))
    # the tail continues the right stroke below the baseline
    slope = (w - sw - xb - sw * 0.15) / XH
    tail = vdiag(xb + sw * 0.15 + slope * DESC, xb + sw * 0.15, DESC, 0, sw)
    tail = I(tail, U(rect(-50, DESC + R, w + 100, -DESC + 1), rrect(-50, DESC, w + 100, BIG)))
    return U(v, tail), w


@glyph("z", 30, 30)
def _z():
    w = 430
    sw = S * 1.3
    return U(bar(0, w, XH - S), bar(0, w, 0), vdiag(0, w - sw, S + G, XH - S - G, sw)), w


# ---- figures (lining, cap height) ----------------------------------------------------------

FW = 520  # tabular figure width (drawing)


def fig(fn):
    GLYPHS[fn.__name__[-1]] = (lambda: (fn(), FW), 50, 50)
    return fn


@fig
def _0():
    return ring(0, 0, FW, CAP, bowl_r(FW, CAP))


@fig
def _1():
    x = FW / 2 - S / 2 + 30
    return U(stem(x, 0, CAP), rrect(x - G - 130, CAP - S, 130, S))


@fig
def _2():
    mid = CAP / 2 - S / 2 + 10
    rb = bowl_r(FW, CAP - mid) * 0.85
    upper = part(ring(0, mid, FW, CAP - mid, rb), rrect(0, CAP - S, FW, S), rect(FW / 2, mid, FW, CAP - mid),
                 rrect(S + G, mid, FW, S))
    return U(upper, stem(0, S + G, mid + S), bar(0, FW, 0))


@fig
def _3():
    mid = CAP / 2 - S / 2 + 10
    rb = bowl_r(FW, CAP - mid) * 0.85
    upper = part(ring(0, mid, FW, CAP - mid, rb), rrect(0, CAP - S, FW, S), rect(FW / 2, mid, FW, CAP - mid))
    lower = part(ring(0, 0, FW, mid + S, rb), rrect(0, 0, FW, S), rect(FW / 2, 0, FW, mid + S))
    return U(D(upper, rect(-10, mid - 1, FW - S + 10, S + 2)), D(lower, rect(-10, mid - 1, FW - S + 10, S + 2)),
             rrect(FW * 0.32, mid, FW - S - FW * 0.32 - G + 0.0, S))


@fig
def _4():
    x = FW - S - 30
    by = 210
    return U(stem(x, 0, CAP), rrect(0, by, FW, S), rrect(0, by + S + G, S, CAP - by - S - G))


@fig
def _5():
    mid = CAP / 2 - S / 2 + 30
    rb = bowl_r(FW, mid + S) * 0.95
    lower = part(ring(0, 0, FW, mid + S, rb), rrect(0, 0, FW, S), rect(FW / 2, 0, FW, mid + S), rrect(S + G, mid, FW, S))
    return U(lower, stem(0, mid, CAP), bar(S + G, FW, CAP - S))


@fig
def _6():
    mid = CAP / 2 + 20
    return U(ring(0, 0, FW, mid + S / 2), part(ring(0, 0, FW, CAP, bowl_r(FW, CAP)),
                                                 rect(-10, mid, FW / 2 + 10, CAP), rrect(0, CAP - S, FW - 30, S)))


@fig
def _7():
    sw = S * 1.3
    return U(bar(0, FW, CAP - S), vdiag(FW * 0.18, FW - sw, 0, CAP - S - G, sw))


@fig
def _8():
    mid = CAP / 2 + 10
    return U(ring(20, mid - S / 2, FW - 40, CAP - mid + S / 2), ring(0, 0, FW, mid + S / 2))


@fig
def _9():
    mid = CAP / 2 - 20
    return U(ring(0, mid - S / 2, FW, CAP - mid + S / 2), part(ring(0, 0, FW, CAP, bowl_r(FW, CAP)),
                                                               rect(FW / 2, 0, FW, mid), rrect(30, 0, FW - 30, S)))


# ---- punctuation ---------------------------------------------------------------------------

DOT = S * 1.18  # the full stop: a circle, the mark's LED


@glyph(".", 50, 50)
def _period():
    return circle(DOT / 2, DOT / 2, DOT / 2), DOT


@glyph(",", 50, 50)
def _comma():
    return U(sq(0, 0, S), rrect(0, -130, S * 0.6, 150, R * 0.6)), S


@glyph(":", 50, 50)
def _colon():
    return U(sq(0, 0), sq(0, XH - S)), S


@glyph(";", 50, 50)
def _semicolon():
    return U(_comma()[0], sq(0, XH - S)), S


@glyph("!", 50, 50)
def _excl():
    return U(stem(0, S + G, CAP), sq(0, 0)), S


@glyph("?", 30, 40)
def _question():
    w = 440
    mid = 330
    rb = bowl_r(w, CAP - mid) * 0.85
    xs = (w - S) / 2
    hook = part(ring(0, mid, w, CAP - mid, rb), rrect(0, CAP - S, w, S), rect(w / 2, mid + S, w, CAP - mid - S),
                rrect(xs, mid, w, S))
    return U(hook, stem(xs, S + G, mid - G), sq(xs, 0)), w


@glyph("'", 50, 50)
def _quotesingle():
    return rrect(0, CAP - 230, S * 0.8, 230, R * 0.8), S * 0.8


@glyph('"', 50, 50)
def _quotedbl():
    return U(rrect(0, CAP - 230, S * 0.8, 230, R * 0.8), rrect(S * 0.8 + G, CAP - 230, S * 0.8, 230, R * 0.8)), S * 1.6 + G


@glyph("\u2019", 50, 50)  # ’ (apostrophe in I'm)
def _quoteright():
    return U(sq(0, CAP - S), rrect(0, CAP - S - 120, S * 0.6, 150, R * 0.6)), S


@glyph("\u2018", 50, 50)
def _quoteleft():
    return U(sq(0, CAP - S - 120), rrect(S * 0.4, CAP - 150, S * 0.6, 150, R * 0.6)), S


@glyph("\u201c", 50, 50)
def _quotedblleft():
    q = _quoteleft()[0]
    m = pathops.Path()
    q.draw(TransformPen(m.getPen(), (1, 0, 0, 1, S + G, 0)))
    return U(q, m), 2 * S + G


@glyph("\u201d", 50, 50)
def _quotedblright():
    q = _quoteright()[0]
    m = pathops.Path()
    q.draw(TransformPen(m.getPen(), (1, 0, 0, 1, S + G, 0)))
    return U(q, m), 2 * S + G


@glyph("\u201e", 50, 50)  # „ (German)
def _quotedblbase():
    q = _comma()[0]
    m = pathops.Path()
    q.draw(TransformPen(m.getPen(), (1, 0, 0, 1, S + G, 0)))
    return U(q, m), 2 * S + G


@glyph("-", 40, 40)
def _hyphen():
    return rrect(0, 230, 260, S * 0.9, R), 260


@glyph("\u2013", 30, 30)
def _endash():
    return rrect(0, 230, 460, S * 0.9, R), 460


@glyph("\u2014", 30, 30)
def _emdash():
    return rrect(0, 230, 880, S * 0.9, R), 880


@glyph("_", 0, 0)
def _underscore():
    return rrect(0, -150, 520, S * 0.9, R), 520


@glyph("/", 10, 10)
def _slash():
    return vdiag(0, 330 - S * 1.2, DESC + 40, CAP + 40, S * 1.2), 330


@glyph("\\", 10, 10)
def _backslash():
    return vdiag(330 - S * 1.2, 0, DESC + 40, CAP + 40, S * 1.2), 330


@glyph("|", 60, 60)
def _bar():
    return stem(0, DESC, ASC, S * 0.9), S * 0.9


@glyph("(", 60, 30)
def _parenleft():
    w = 240
    return part(ring(0, DESC + 20, w + 300, ASC - DESC - 20, 150), rrect(-10, DESC + 20, w, S), rrect(-10, ASC - S, w, S),
                rect(-10, DESC + 20 + S, S + 10, ASC - DESC - 20 - 2 * S)), w


@glyph(")", 30, 60)
def _parenright():
    w = 240
    return part(ring(-300, DESC + 20, w + 300, ASC - DESC - 20, 150), rrect(0, DESC + 20, w + 10, S), rrect(0, ASC - S, w + 10, S),
                rect(w - S, DESC + 20 + S, S + 10, ASC - DESC - 20 - 2 * S)), w


@glyph("[", 60, 30)
def _bracketleft():
    w = 240
    return U(stem(0, DESC + 20 + S + G, ASC - S - G), bar(0, w, DESC + 20), bar(0, w, ASC - S)), w


@glyph("]", 30, 60)
def _bracketright():
    w = 240
    return U(stem(w - S, DESC + 20 + S + G, ASC - S - G), bar(0, w, DESC + 20), bar(0, w, ASC - S)), w


@glyph("+", 40, 40)
def _plus():
    w = 460
    c = 300
    return U(bar(0, (w - S) / 2 - G, c - S / 2), bar((w + S) / 2 + G, w, c - S / 2),
             stem((w - S) / 2, c - w / 2, c + w / 2)), w


@glyph("=", 40, 40)
def _equal():
    return U(bar(0, 460, 150), bar(0, 460, 150 + S + G * 1.5)), 460


@glyph("*", 40, 40)
def _asterisk():
    w = 380
    c = (w / 2, CAP - w / 2)
    arms = []
    for k in range(3):
        a = math.pi / 2 + k * math.pi / 3
        dx, dy = math.cos(a) * w / 2, math.sin(a) * w / 2
        arms.append(diag(c[0] - dx, c[1] - dy, c[0] + dx, c[1] + dy, S * 0.8, R * 0.8))
    return U(*arms), w


@glyph("#", 30, 30)
def _numbersign():
    w = 560
    sw = S * 0.85
    a = vdiag(110, 190, 0, CAP, sw)
    b = vdiag(w - 190 - sw, w - 110 - sw, 0, CAP, sw)
    h1 = rrect(0, 190, w, sw, R)
    h2 = rrect(0, CAP - 190 - sw, w, sw, R)
    return U(a, b, h1, h2), w


@glyph("%", 30, 30)
def _percent():
    w = 700
    sw = S * 0.8
    a = ring(0, CAP - 300, 220, 300, 66, sw)
    b = ring(w - 220, 0, 220, 300, 66, sw)
    slash = vdiag(220 + 40, w - 220 - 40 - S, 0, CAP, S)
    return U(a, b, slash), w


@glyph("<", 40, 40)
def _less():
    w = 400
    c = 300
    return U(diag(w - 40, c + 190, 50, c, S, R), diag(w - 40, c - 190, 50, c, S, R)), w


@glyph(">", 40, 40)
def _greater():
    w = 400
    c = 300
    return U(diag(40, c + 190, w - 50, c, S, R), diag(40, c - 190, w - 50, c, S, R)), w


@glyph("\u00b7", 50, 50)  # middle dot
def _periodcentered():
    return sq(0, XH / 2 - S / 2 + 20), S


@glyph("\u2022", 50, 50)  # bullet
def _bullet():
    return sq(0, 200, S * 1.5), S * 1.5


@glyph("\u2192", 40, 40)  # →
def _arrowright():
    w = 560
    c = 300
    return U(bar(0, w - 210, c - S / 2), diag(w - 220, c + 170, w - 40, c, S, R), diag(w - 220, c - 170, w - 40, c, S, R)), w


@glyph("\u20ac", 20, 30)  # €
def _euro():
    w = 560
    return U(cbowl(80, w, 0, CAP, bowl_r(w, CAP)), rrect(0, 400, 360, S * 0.8, R), rrect(0, 180, 320, S * 0.8, R)), w


@glyph(" ", 0, 0)
def _space():
    return pathops.Path(), 250


# ---- accented letters (German first) -------------------------------------------------------

def dieresis(cx, y):
    s = S * 0.9
    return U(rrect(cx - s - G / 2 - 20, y, s, s, R), rrect(cx + G / 2 + 20, y, s, s, R))


def accented(base, mark):
    fn, lsb, rsb = GLYPHS[base]

    def make():
        p, w = fn()
        return U(p, mark(w)), w
    return make, lsb, rsb


GLYPHS["\u00e4"] = accented("a", lambda w: dieresis((w - S) / 2, XH + G + 20))
GLYPHS["\u00f6"] = accented("o", lambda w: dieresis(w / 2, XH + G + 20))
GLYPHS["\u00fc"] = accented("u", lambda w: dieresis((w - S) / 2, XH + G + 20))
GLYPHS["\u00c4"] = accented("A", lambda w: dieresis(w / 2, CAP + G + 20))
GLYPHS["\u00d6"] = accented("O", lambda w: dieresis(w / 2, CAP + G + 20))
GLYPHS["\u00dc"] = accented("U", lambda w: dieresis(w / 2, CAP + G + 20))
GLYPHS["\u00e9"] = accented("e", lambda w: diag(w / 2 - 40, XH + G + 30, w / 2 + 110, XH + G + 170, S * 0.8, R * 0.8))


@glyph("\u00df")  # ß
def _germandbls():
    w = 520
    mid = 390
    return U(stem(0, 0, ASC - 140),
             part(ring(0, mid - S / 2, w - 20, ASC - mid + S / 2, 150), rect(-10, ASC - 200, 200, 200), rect(S + G, ASC - S, w, S + 10),
                  rect(w / 2, mid, w, ASC - mid - S - R)),
             dbowl(S + G, w, 0, mid + S / 2 + 4)), w


# ---------------------------------------------------------------- build

NAMES = {" ": "space", "!": "exclam", '"': "quotedbl", "#": "numbersign", "%": "percent", "&": "ampersand",
         "'": "quotesingle", "(": "parenleft", ")": "parenright", "*": "asterisk", "+": "plus", ",": "comma",
         "-": "hyphen", ".": "period", "/": "slash", ":": "colon", ";": "semicolon", "<": "less", "=": "equal",
         ">": "greater", "?": "question", "@": "at", "[": "bracketleft", "\\": "backslash", "]": "bracketright",
         "_": "underscore", "|": "bar", "~": "asciitilde", "0": "zero", "1": "one", "2": "two", "3": "three",
         "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine"}


def gname(ch):
    if ch in NAMES:
        return NAMES[ch]
    if ch.isascii() and ch.isalpha():
        return ch
    return "uni%04X" % ord(ch)


def to_glyph(path, dx):
    path = pathops.simplify(path, clockwise=True)
    pen = TTGlyphPen(None)
    path.draw(TransformPen(Cu2QuPen(pen, 1.0, reverse_direction=False), (1, 0, 0, 1, dx, 0)))
    return pen.glyph()


def build(out_woff2, ttf=None):
    order = [".notdef"]
    glyphs, metrics, cmap = {}, {}, {}
    nd = TTGlyphPen(None)
    D(rrect(50, 0, 400, CAP), rrect(50 + S, S, 400 - 2 * S, CAP - 2 * S)).draw(Cu2QuPen(nd, 1.0))
    glyphs[".notdef"] = nd.glyph()
    metrics[".notdef"] = (500, 50)
    for ch, (fn, lsb, rsb) in GLYPHS.items():
        path, w = fn()
        name = gname(ch)
        order.append(name)
        g = to_glyph(path, lsb)
        glyphs[name] = g
        metrics[name] = (round(lsb + w + rsb), lsb)
        cmap[ord(ch)] = name
    # spaces that browsers use
    cmap[0xA0] = "space"
    cmap[0x2212] = "hyphen"
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    for name in order:  # recompute lsb from the real outline
        g = fb.font["glyf"][name]
        g.recalcBounds(fb.font["glyf"])
        metrics[name] = (metrics[name][0], getattr(g, "xMin", 0))
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=900, descent=-250)
    fam = "Faustinus Rack"
    fb.setupNameTable({
        "familyName": fam, "styleName": "Regular", "uniqueFontIdentifier": "FaustinusRack-1.000",
        "fullName": fam, "psName": "FaustinusRack-Regular", "version": "Version 1.000",
        "copyright": "Copyright 2026 Jannes Müller, with Reserved Font Name \"Faustinus\"",
        "licenseDescription": "This Font Software is licensed under the SIL Open Font License, Version 1.1.",
        "licenseInfoURL": "https://openfontlicense.org",
        "description": "Display face of the Faustinus brand: three slabs, one dot.",
    })
    fb.setupOS2(sTypoAscender=900, sTypoDescender=-250, sTypoLineGap=0, usWinAscent=950, usWinDescent=300,
                sxHeight=XH, sCapHeight=CAP, usWeightClass=600, achVendID="FSTN", fsType=0, fsSelection=0x40)
    fb.setupPost()
    if ttf:
        fb.save(ttf)
    fb.font.flavor = "woff2"
    fb.save(out_woff2)
    return len(order)


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[2]
    out = root / "src" / "fonts" / "faustinus-rack.woff2"
    ttf = Path(__file__).with_name("FaustinusRack.ttf") if "--ttf" in sys.argv else None
    n = build(str(out), ttf and str(ttf))
    print(f"{n} glyphs -> {out} ({out.stat().st_size} bytes)")
