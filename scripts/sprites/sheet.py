"""Contact sheet of sprites, to look at them side by side.

python3 scripts/sprites/sheet.py OUT.png COLUMNS CELL BACKGROUND SPRITE.webp ...   (needs Pillow)
"""
import sys

from PIL import Image

out, columns, cell, background = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
files = sys.argv[5:]
rows = -(-len(files) // columns)
sheet = Image.new('RGB', (columns * cell, rows * cell), background)
for i, f in enumerate(files):
    im = Image.open(f).convert('RGBA')
    im.thumbnail((cell, cell))
    sheet.paste(im, ((i % columns) * cell, (i // columns) * cell), im)
sheet.save(out)
