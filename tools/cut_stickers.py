"""Cut the watercolor stickers out of the two sticker sheets.

Background = beige paper connected to the image border. The white sticker
outline stops the flood, so every sticker becomes its own component.
Usage: python3 cut_stickers.py sheet1.webp sheet2.webp out_dir
"""
import sys, numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

def cut(path, first_index, out):
    im = Image.open(path).convert('RGB')
    a = np.asarray(im).astype(int)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # paper: warm (r-b noticeably > 0) and bright; white outline is neutral
    paper = ((r - b) > 11) & (r > 225) & (g > 215)
    lab, n = ndi.label(paper)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(border))
    bg = ndi.binary_opening(bg, iterations=1)
    fg = ~bg
    fg = ndi.binary_fill_holes(fg)
    lab2, n2 = ndi.label(fg)
    sizes = ndi.sum(fg, lab2, range(1, n2 + 1))
    comps = [i + 1 for i, s in enumerate(sizes) if s > 15000]
    boxes = []
    for c in comps:
        ys, xs = np.where(lab2 == c)
        boxes.append((c, ys.min(), ys.max(), xs.min(), xs.max()))
    # reading order: rows by vertical centre
    boxes.sort(key=lambda t: (t[1] + t[2]) / 2)
    rows, cur = [], []
    for bx in boxes:
        if cur and (bx[1] + bx[2]) / 2 - (cur[0][1] + cur[0][2]) / 2 > 180:
            rows.append(cur); cur = []
        cur.append(bx)
    rows.append(cur)
    ordered = [bx for row in rows for bx in sorted(row, key=lambda t: t[3])]
    idx = first_index
    for c, y0, y1, x0, x1 in ordered:
        m = (lab2 == c)
        m = ndi.binary_erosion(m, iterations=1)
        alpha = Image.fromarray((m * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(0.8))
        rgba = im.copy(); rgba.putalpha(alpha)
        pad = 4
        crop = rgba.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))
        crop.thumbnail((600, 600), Image.LANCZOS)
        name = f'{idx:02d}'
        crop.save(f'{out}/{name}.png', optimize=True)
        crop.save(f'{out}/{name}.webp', quality=82, method=6)
        print(name, crop.size)
        idx += 1
    return idx

if __name__ == '__main__':
    s1, s2, out = sys.argv[1:4]
    nxt = cut(s1, 1, out)
    cut(s2, nxt, out)
