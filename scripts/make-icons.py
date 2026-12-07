"""Site icons from the logo (run again if the logo changes): python scripts/make-icons.py

- public/favicon.ico: 16, 32, 48 and 96 px in one file. Browsers and Google ask for /favicon.ico; Google shows it
  next to the site in search results (it wants a size that is a multiple of 48 px).
- public/icon-512.png: the large square icon listed in public/site.webmanifest.

The logo (public/new-khan-logo-2026.png, 1600 x 1091, transparent) is centred on a white square, like the existing
favicon-32.png / favicon-192.png.
"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, "..", "public")
logo = Image.open(os.path.join(PUBLIC, "new-khan-logo-2026.png")).convert("RGBA")


def square(size, margin=0.04):
    """The logo on a white square of `size` px, `margin` (fraction of size) on the left and right."""
    canvas = Image.new("RGBA", (size, size), (255, 255, 255, 255))
    width = round(size * (1 - 2 * margin))
    height = round(logo.height * width / logo.width)
    small = logo.resize((width, height), Image.LANCZOS)
    canvas.alpha_composite(small, ((size - width) // 2, (size - height) // 2))
    return canvas.convert("RGB")


big = square(512)
big.save(os.path.join(PUBLIC, "icon-512.png"), optimize=True)
# Each size drawn from the large logo (sharper than shrinking a small icon).
sizes = [16, 32, 48, 96]
frames = [square(s) for s in sizes]
frames[-1].save(os.path.join(PUBLIC, "favicon.ico"), format="ICO", sizes=[(s, s) for s in sizes], append_images=frames[:-1])
print("icons: public/favicon.ico (" + ", ".join(f"{s}px" for s in sizes) + "), public/icon-512.png")
