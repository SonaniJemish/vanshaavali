"""
Takes the flowers out of the meadow part of assets/photo/background.jpg and fills them with grass,
writes assets/photo/background-grass.jpg (the build uses that one). Run: python3 -I tools/remove-flowers.py
"""
import os
import numpy as np, cv2
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'photo')
im = cv2.imread(os.path.join(D, 'background.jpg'))[..., ::-1].astype(np.float32)   # RGB
H, W = im.shape[:2]
for _pass in range(2):
    R, G, B = im[..., 0], im[..., 1], im[..., 2]
    mx, mn = im.max(2), im.min(2)
    sat = (mx - mn) / np.maximum(mx, 1)
    flower = (R > G - 2) | (B > G + 8) | ((mn > 185) & (sat < 0.25))
    lum = im.mean(2)
    dark = lum < cv2.GaussianBlur(lum, (0, 0), 14) * 0.5          # dark cores / stems left behind next to a flower
    near = cv2.dilate(flower.astype(np.uint8), np.ones((13, 13), np.uint8)).astype(bool)
    flower = flower | (dark & near)
    y0 = int(H * 0.64)
    mask = np.zeros((H, W), bool); mask[y0:] = flower[y0:]
    mask = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17))).astype(bool)
    mask[:y0] = False
    ok = (~mask).astype(np.float32)
    def blur(a, s): return cv2.GaussianBlur(a, (0, 0), s)
    # grass colour from the surrounding grass (normalised blur), at two sizes
    fill = np.zeros_like(im)
    for s, wgt in ((6, 0.5), (16, 0.5)):
        num = np.stack([blur(im[..., c] * ok, s) for c in range(3)], -1)
        den = blur(ok, s)[..., None]
        fill += wgt * num / np.maximum(den, 1e-3)
    # grass texture: fine detail from another place of the picture
    low = np.stack([blur(im[..., c], 2.5) for c in range(3)], -1)
    hf = im - low
    hf = hf * ok[..., None]                       # texture only from pixels that are grass
    hf = np.clip(np.roll(hf, (-160, 211), axis=(0, 1)), -22, 22)
    fill = fill + hf * 0.8
    m = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), 2.0)[..., None]
    out = im * (1 - m) + fill * m

    im = out
# leftover dark blobs (stems / flower shadows): small dark patches are filled with the grass around
lum = im.mean(2)
dk = (lum < cv2.GaussianBlur(lum, (0, 0), 25) * 0.58).astype(np.uint8)
dk[:y0] = 0
nl, lab, st, _ = cv2.connectedComponentsWithStats(dk)
small = np.isin(lab, [i for i in range(1, nl) if st[i, cv2.CC_STAT_AREA] < 1800])
small = cv2.dilate(small.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))).astype(np.float32)
ok = 1 - small
num = np.stack([cv2.GaussianBlur(im[..., c] * ok, (0, 0), 9) for c in range(3)], -1)
den = cv2.GaussianBlur(ok, (0, 0), 9)[..., None]
m = cv2.GaussianBlur(small, (0, 0), 2.0)[..., None]
im = im * (1 - m) + (num / np.maximum(den, 1e-3)) * m
cv2.imwrite(os.path.join(D, 'background-grass.jpg'), np.clip(im, 0, 255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 92])
print('flower pixels replaced: %.1f%%' % (100 * mask.mean()))
