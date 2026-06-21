"""Download open ASL glyphs and build high-resolution Learn ASL card media.

Source glyphs: https://github.com/dxiv/gloss/tree/main/public/signs
The source project is MIT licensed and documents that its alphabet/number
glyphs are derived from the public-domain Gallaudet ASL alphabet chart.
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw, ImageOps


ROOT = Path(__file__).resolve().parents[1]
OUTPUT_ROOT = ROOT / "frontend" / "public" / "learn-asl" / "hires"
SOURCE_ROOT = "https://raw.githubusercontent.com/dxiv/gloss/main/public/signs"
CANVAS_SIZE = (768, 432)
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DIGITS = "0123456789"
SUPPORTED_LABELS = (
    "HELLO",
    "GOOD",
    "GOOD MORNING",
    "PLEASE",
    "YES",
    "NO",
    "BYE",
    "PROJECT",
    "PARDON",
    "WHATS UP",
    "LITTLE BIT",
)


def download_png(url: str) -> Image.Image:
    request = Request(url, headers={"User-Agent": "ASL-Graduation-Project/1.0"})
    with urlopen(request, timeout=30) as response:
        return Image.open(BytesIO(response.read())).convert("RGBA")


def contain_on_canvas(source: Image.Image, size: tuple[int, int] = CANVAS_SIZE) -> Image.Image:
    canvas = Image.new("RGBA", size, (0, 0, 0, 0))
    image = trim_glyph(source)
    image = ImageOps.contain(image, (size[0] - 96, size[1] - 48), Image.Resampling.LANCZOS)
    canvas.alpha_composite(image, ((size[0] - image.width) // 2, (size[1] - image.height) // 2))
    draw_frame(canvas)
    return canvas


def trim_glyph(source: Image.Image) -> Image.Image:
    """Remove the source slide frame and crop to the actual hand/label pixels."""
    inset = source.crop((6, 6, source.width - 6, source.height - 6))
    bounds = inset.getchannel("A").getbbox()
    return inset.crop(bounds) if bounds else inset


def draw_frame(canvas: Image.Image) -> None:
    ImageDraw.Draw(canvas).rounded_rectangle(
        (5, 5, canvas.width - 6, canvas.height - 6),
        radius=18,
        outline=(26, 160, 72, 210),
        width=4,
    )


def slug(label: str) -> str:
    return label.lower().replace(" ", "-")


def compose_fingerspelling(label: str, glyphs: dict[str, Image.Image]) -> Image.Image:
    characters = [character for character in label if character in glyphs]
    columns = min(5, len(characters))
    rows = (len(characters) + columns - 1) // columns
    padding, gap = 18, 8
    cell_width = (CANVAS_SIZE[0] - padding * 2 - gap * (columns - 1)) // columns
    cell_height = (CANVAS_SIZE[1] - padding * 2 - gap * (rows - 1)) // rows
    canvas = Image.new("RGBA", CANVAS_SIZE, (0, 0, 0, 0))

    for index, character in enumerate(characters):
        glyph = trim_glyph(glyphs[character])
        glyph = ImageOps.contain(glyph, (cell_width, cell_height), Image.Resampling.LANCZOS)
        column = index % columns
        row = index // columns
        x = padding + column * (cell_width + gap) + (cell_width - glyph.width) // 2
        y = padding + row * (cell_height + gap) + (cell_height - glyph.height) // 2
        canvas.alpha_composite(glyph, (x, y))

    draw_frame(canvas)
    return canvas


def main() -> None:
    glyphs: dict[str, Image.Image] = {}

    for category, characters in (("alphabet", LETTERS), ("numbers", DIGITS)):
        destination = OUTPUT_ROOT / category
        destination.mkdir(parents=True, exist_ok=True)
        for character in characters:
            source = download_png(f"{SOURCE_ROOT}/{category}/{character}.png")
            glyphs[character] = source
            contain_on_canvas(source).save(destination / f"{character}.png", optimize=True)

    for label in SUPPORTED_LABELS:
        category = "phrases" if " " in label else "words"
        destination = OUTPUT_ROOT / category
        destination.mkdir(parents=True, exist_ok=True)
        compose_fingerspelling(label, glyphs).save(destination / f"{slug(label)}.png", optimize=True)

    print(f"Generated {len(LETTERS) + len(DIGITS) + len(SUPPORTED_LABELS)} assets in {OUTPUT_ROOT}")


if __name__ == "__main__":
    main()
