"""
Left side of the background: the lake is replaced by green meadow and a small Gujarati village (Bhavnagar style).
Reads  assets/photo/background.jpg, grass-foreground.png (meadow texture), village-raw.png (village on a plain light background)
Writes assets/photo/background-village.jpg. Run: python3 -I tools/make-bg-village.py
"""
import os
import numpy as np, cv2
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'photo')
bg = cv2.imread(os.path.join(D, 'background.jpg'))[..., ::-1].astype(np.float32)
H, W = bg.shape[:2]

# ---- 1. water mask (left part only) ----
R, G, B = bg[..., 0], bg[..., 1], bg[..., 2]
water = (B > R + 22) & (B > G - 8)
rows = np.zeros((H, W), bool); rows[398:540, :] = True
water &= rows
xs = np.arange(W)[None, :].repeat(H, 0)
water &= xs < 1000
water = cv2.morphologyEx(water.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
water = cv2.morphologyEx(water, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
# keep only the big connected lake, not stray blue pixels
n, lab, st, _ = cv2.connectedComponentsWithStats(water)
big = max(range(1, n), key=lambda i: st[i, cv2.CC_STAT_AREA])
water = (lab == big).astype(np.uint8)
water = cv2.dilate(water, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
# lake is removed on the left; the cut ends at x = 710..800 (that part is behind the tree anyway)
fade = np.clip((800 - np.arange(W)) / 90.0, 0, 1)[None, :]
m = water.astype(np.float32) * fade
m = cv2.GaussianBlur(m, (0, 0), 2.0)[..., None]

# ---- 2. meadow texture that replaces the water ----
gen = cv2.imread(os.path.join(D, 'grass-foreground.png'))[..., ::-1].astype(np.float32)
gen = gen[40:330, :, :]                                     # the far, finely painted part of the generated meadow
gen = cv2.resize(gen, (W, int(gen.shape[0] * W / gen.shape[1] * 0.75)), interpolation=cv2.INTER_AREA)
tex = np.zeros((H, W, 3), np.float32)
th = gen.shape[0]
for y in range(H):
    tex[y] = gen[(y * 1) % th]
# fit the colour to the meadow around the lake (normalised blur of the non-water pixels)
ok = (1 - np.clip(m[..., 0] + (water.astype(np.float32) * 0), 0, 1))
ok = (ok * (np.arange(H)[:, None] > 380) * (np.arange(H)[:, None] < 640)).astype(np.float32)
def nb(a, s):
    num = np.stack([cv2.GaussianBlur(a[..., c] * ok, (0, 0), s) for c in range(3)], -1)
    return num / np.maximum(cv2.GaussianBlur(ok, (0, 0), s)[..., None], 1e-3)
target = nb(bg, 40)
lowt = np.stack([cv2.GaussianBlur(tex[..., c], (0, 0), 40) for c in range(3)], -1)
tex = tex + (target - lowt) * 0.65
# far away = a bit hazier and lighter towards the horizon
yy = np.clip((np.arange(H) - 398) / 130.0, 0, 1)[:, None, None]
tex = tex * (0.80 + 0.20 * yy) + np.array([208, 228, 176], np.float32) * (0.20 * (1 - yy))
out = bg * (1 - m) + tex * m

# ---- 3. the village (cut out of its plain background) ----
v = cv2.imread(os.path.join(D, 'village-raw.png'))[..., ::-1]
h, w = v.shape[:2]
border = np.concatenate([v[0], v[-1], v[:, 0], v[:, -1]]).astype(np.float32)
bc = np.median(border, 0)
dist = np.sqrt(((v.astype(np.float32) - bc) ** 2).sum(2))
cand = (dist < 16).astype(np.uint8)
ff = np.zeros((h + 2, w + 2), np.uint8)
bgmask = np.zeros((h, w), np.uint8)
n, lab = cv2.connectedComponents(cand)
edge_labels = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bgmask = np.isin(lab, list(edge_labels)).astype(np.uint8)
alpha = 1 - bgmask.astype(np.float32)
alpha = cv2.erode(alpha, np.ones((3, 3), np.uint8))
alpha = cv2.GaussianBlur(alpha, (0, 0), 1.1)
ys, xs_ = np.where(alpha > 0.5)
x0, x1, y0, y1 = xs_.min(), xs_.max(), ys.min(), ys.max()
v = v[y0:y1 + 1, x0:x1 + 1].astype(np.float32); alpha = alpha[y0:y1 + 1, x0:x1 + 1]
VW = 560                                                    # width in the background picture
VH = int(v.shape[0] * VW / v.shape[1])
v = cv2.resize(v, (VW, VH), interpolation=cv2.INTER_AREA); alpha = cv2.resize(alpha, (VW, VH), interpolation=cv2.INTER_AREA)
# far away: pale, slightly blue haze
haze = np.array([196, 214, 200], np.float32)
v = v * 0.82 + haze * 0.18
px, base = 10, 508                                          # left edge and ground line of the village
vy0 = base - VH
region_water = m[..., 0]
a = alpha.copy()
# only where the lake was (so bushes and hills in front keep their place)
wmask = np.clip(region_water[vy0:base, px:px + VW] * 3.0, 0, 1)
a = a * (0.35 + 0.65 * wmask)
sl = (slice(vy0, base), slice(px, px + VW))
out[sl] = out[sl] * (1 - a[..., None]) + v * a[..., None]
cv2.imwrite(os.path.join(D, 'background-village.jpg'), np.clip(out, 0, 255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 92])
print('water px: %.1f%%, village %dx%d at (%d,%d)' % (100 * water.mean(), VW, VH, px, vy0))
