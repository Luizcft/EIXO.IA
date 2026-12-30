from PIL import Image

src = 'public/logo.png'
out = 'build/icon.ico'

base = Image.open(src).convert('RGBA')
canvas = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
w, h = base.size
scale = min(256 / w, 256 / h)
new_w, new_h = max(1, round(w * scale)), max(1, round(h * scale))
resized = base.resize((new_w, new_h), Image.LANCZOS)
canvas.paste(resized, ((256 - new_w) // 2, (256 - new_h) // 2))
sizes = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
canvas.save(out, sizes=sizes, format='ICO')
print('ico salvo em', out)
