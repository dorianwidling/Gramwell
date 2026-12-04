"""Regenerates the Android launcher icons and splash screens from public/maskable-512.png.
Run after changing the app icon:  python3 scripts/android-icons.py"""
import glob, os
from PIL import Image, ImageDraw

root = os.path.join(os.path.dirname(__file__), '..')
res = os.path.join(root, 'android/app/src/main/res')
src = Image.open(os.path.join(root, 'public/maskable-512.png')).convert('RGBA')
bg = src.getpixel((8, 8))

sizes = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
for d, s in sizes.items():
    out = os.path.join(res, f'mipmap-{d}')
    # Adaptive icon foreground: 108dp canvas; the maskable art already keeps its symbol in the safe zone.
    src.resize((s * 108 // 48,) * 2, Image.LANCZOS).save(os.path.join(out, 'ic_launcher_foreground.png'))
    sq = src.resize((s, s), Image.LANCZOS)
    mask = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, s * 4 - 1, s * 4 - 1), radius=s * 4 // 5, fill=255)
    legacy = Image.new('RGBA', (s, s), (0, 0, 0, 0)); legacy.paste(sq, (0, 0), mask.resize((s, s), Image.LANCZOS))
    legacy.save(os.path.join(out, 'ic_launcher.png'))
    circle = Image.new('L', (s * 4, s * 4), 0); ImageDraw.Draw(circle).ellipse((0, 0, s * 4 - 1, s * 4 - 1), fill=255)
    rnd = Image.new('RGBA', (s, s), (0, 0, 0, 0)); rnd.paste(sq, (0, 0), circle.resize((s, s), Image.LANCZOS))
    rnd.save(os.path.join(out, 'ic_launcher_round.png'))

with open(os.path.join(res, 'values/ic_launcher_background.xml'), 'w') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#%02X%02X%02X</color>\n</resources>\n' % bg[:3])

# Splash: the icon's symbol centred on its dark background.
for path in glob.glob(os.path.join(res, 'drawable*/splash.png')):
    w, h = Image.open(path).size
    img = Image.new('RGB', (w, h), bg[:3])
    s = min(w, h) // 2
    img.paste(src.resize((s, s), Image.LANCZOS).convert('RGB'), ((w - s) // 2, (h - s) // 2))
    img.save(path)
print('icons and splash updated')
