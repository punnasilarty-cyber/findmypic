"""Builds story-sheet.jpg: the home page cards (PHOTOS in story.js) in one 2048 px sheet of 256 px cells,
cropped to the card's 3:4 like story.js did in the browser, with every detected face blurred.
Face boxes ([x, y, w, h] as fractions of the photo) come from the faces table, saved in story-faces.json:
re-export them when PHOTOS changes. A face the detector missed stays sharp, so look at the sheet before using it.
Run: python tools/story_sheet.py"""
import io, json, os, re, urllib.request
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
URL = 'https://bukvoafoxemoppmsrekf.supabase.co/storage/v1/object/public/thumbs/%s.jpg'
CELL, CELLS = 256, 8

src = open(os.path.join(ROOT, 'story.js'), encoding='utf-8').read()
ids = re.findall(r"'([0-9a-f-]{36})'", src[src.index('const PHOTOS'):src.index('];')])
faces = json.load(open(os.path.join(HERE, 'story-faces.json'), encoding='utf-8'))
sheet = Image.new('RGB', (CELL * CELLS, CELL * CELLS), (28, 28, 32))

for i, pid in enumerate(ids):
    photo = Image.open(io.BytesIO(urllib.request.urlopen(URL % pid, timeout=30).read())).convert('RGB')
    W, H = photo.size
    # blur faces on the whole photo first, so a face cut by the crop edge is blurred too
    for x, y, w, h in faces.get(pid, []):
        cx, cy, r = (x + w / 2) * W, (y + h / 2) * H, max(w * W, h * H) * 0.95
        box = tuple(int(v) for v in (cx - r, cy - r, cx + r, cy + r))
        blurred = photo.filter(ImageFilter.GaussianBlur(max(4, r * 0.45)))
        mask = Image.new('L', photo.size, 0)
        ImageDraw.Draw(mask).ellipse(box, fill=255)
        photo.paste(blurred, (0, 0), mask.filter(ImageFilter.GaussianBlur(max(2, r * 0.2))))
    wide = min(W, H * 0.75)
    tall = wide / 0.75
    card = photo.crop((int((W - wide) / 2), int((H - tall) / 2), int((W + wide) / 2), int((H + tall) / 2))).resize((CELL, CELL), Image.LANCZOS)
    sheet.paste(card, ((i % CELLS) * CELL, (i // CELLS) * CELL))
    print(i, pid, len(faces.get(pid, [])), 'faces')

out = os.path.join(ROOT, 'story-sheet.jpg')
sheet.save(out, quality=82, optimize=True, progressive=True)
print(out, os.path.getsize(out), 'bytes')
