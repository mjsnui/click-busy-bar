"""Generate the pixel artwork and short PCM sounds packaged with Click."""

import math
from pathlib import Path
import struct
from subprocess import check_output
import zlib

SRC = Path(__file__).resolve().parents[1] / "src"
ART = Path(__file__).resolve().parent / "artwork"
REAR_INK = (18, 18, 18)


class Canvas:
    def __init__(self, width, height):
        self.width = width
        self.height = height
        self.pixels = bytearray(width * height * 4)

    def rect(self, x, y, width, height, color):
        pixel = bytes((*color, 255))
        for row in range(y, y + height):
            start = 4 * (row * self.width + x)
            self.pixels[start:start + width * 4] = pixel * width

    def paste(self, source, x, y, flip=False):
        for row in range(max(0, -y), min(source.height, self.height - y)):
            for col in range(max(0, -x), min(source.width, self.width - x)):
                src = 4 * (row * source.width + (source.width - col - 1 if flip else col))
                pixel = source.pixels[src:src + 4]
                if pixel[3]:
                    dst = 4 * ((y + row) * self.width + x + col)
                    self.pixels[dst:dst + 4] = pixel

    def tint(self, color):
        for index in range(0, len(self.pixels), 4):
            if self.pixels[index + 3]:
                self.pixels[index:index + 3] = bytes(color)

    def save(self, path):
        def chunk(kind, data):
            return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

        stride = self.width * 4
        rows = b"".join(b"\x00" + self.pixels[i:i + stride] for i in range(0, len(self.pixels), stride))
        header = struct.pack(">IIBBBBB", self.width, self.height, 8, 6, 0, 0, 0)
        path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
                         + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


DIGITS = ("abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg",
          "abc", "abcdefg", "abcdfg", "")


def make_digits(directory):
    def make_digit(active, width):
        rear = Canvas(width, 27)
        rear_segments = {
            "a": (2, 0, width - 4, 3), "g": (2, 12, width - 4, 3), "d": (2, 24, width - 4, 3),
            "f": (0, 2, 3, 10), "b": (width - 3, 2, 3, 10),
            "e": (0, 15, 3, 10), "c": (width - 3, 15, 3, 10),
        }
        for name, (x, y, segment_width, height) in rear_segments.items():
            color = REAR_INK if name in active else (145, 145, 145)
            if segment_width > height:
                rear.rect(x + 1, y, segment_width - 2, height, color)
                rear.rect(x, y + 1, segment_width, 1, color)
            else:
                rear.rect(x, y + 1, segment_width, height - 2, color)
                rear.rect(x + 1, y, 1, height, color)
        return rear

    for digit, active in enumerate(DIGITS):
        make_digit(active, 16).save(directory / f"rear_{digit}.png")

    ten = Canvas(26, 27)
    ten.paste(make_digit(DIGITS[1], 12), 0, 0)
    ten.paste(make_digit(DIGITS[0], 12), 14, 0)
    ten.save(directory / "rear_ten_beats.png")


def figma_sprite(name, width, height):
    sprite = Canvas(width, height)
    # Sample the centers from a larger render so SVG edges on integer
    # coordinates do not bleed into adjacent device pixels.
    data = check_output([
        "magick", "-density", "768", "-background", "none", str(ART / f"{name}.svg"),
        "-sample", f"{width}x{height}!", "-depth", "8", "rgba:-",
    ])
    if len(data) != len(sprite.pixels):
        raise ValueError(f"Unexpected raster dimensions for {name}")
    sprite.pixels[:] = data
    return sprite


FRONT_THEMES = {
    "neutral": ("scale-gold", "scale-dim", "needle-center", "beat-gold", "beat-dim", "selector", (0, 0, 0), (255, 220, 132), (255, 220, 132)),
    "lcd": ("lcd-scale", "lcd-scale-dim", "lcd-needle", "lcd-beat", "lcd-beat-dim", "lcd-selector", (255, 191, 78), (34, 18, 6), (34, 18, 6)),
    "earthy": ("earthy-scale", "earthy-scale-dim", "earthy-needle", "earthy-beat", "earthy-beat-dim", "selector", (0, 0, 0), (205, 151, 91), (74, 125, 126)),
}


def make_front(directory, theme, art, beat_digits):
    scale, scale_dim, still, lit, unlit, selector, background, needle_color, beat_color = art
    prefix = f"front_{theme}"
    front = Canvas(72, 16)
    front.rect(0, 0, 72, 16, background)
    if theme == "lcd":
        front.paste(figma_sprite("lcd-highlight", 72, 1), 0, 0)
        front.paste(figma_sprite("lcd-shadow", 74, 1), -2, 15)

    gold = figma_sprite(scale, 1, 1)
    dim = figma_sprite(scale_dim, 1, 1)
    for x, y in ((0, 15), (6, 9), (12, 15)):
        front.paste(gold, x, y)
    for x, y in ((1, 12), (3, 10), (9, 10), (11, 12)):
        front.paste(dim, x, y)
    if theme == "lcd":
        front.paste(figma_sprite("lcd-overlay", 1, 1), 12, 15)
        for x, y in ((0, 0), (0, 15), (71, 0), (71, 15)):
            front.rect(x, y, 1, 1, (0, 0, 0))
    front.save(directory / f"{prefix}_panel.png")
    figma_sprite(selector, 3, 2).save(directory / f"{prefix}_selector.png")

    for count in range(1, 11):
        digit = Canvas(8, 10)
        digit.paste(beat_digits, -(count - 1) * digit.width, 0)
        digit.tint(beat_color)
        if count == 10:
            # Sample the fade at the centers of screen columns 68–71.
            for x in range(4, digit.width):
                fade = (x - 3.5) / 4
                color = tuple(round(ink + (paper - ink) * fade) for ink, paper in zip(beat_color, background))
                for y in range(digit.height):
                    if digit.pixels[(y * digit.width + x) * 4 + 3]:
                        digit.rect(x, y, 1, 1, color)
        digit.save(directory / f"{prefix}_count_{count}.png")

    center = Canvas(7, 4)
    right = Canvas(7, 4)
    left = Canvas(7, 4)
    swung = figma_sprite("needle-right", 4, 6)
    swung.tint(needle_color)
    center.paste(figma_sprite(still, 1, 4), 3, 0)
    right.paste(swung, 3, -2)
    left.paste(swung, 0, -2, flip=True)
    for key, sprite in (("center", center), ("right", right), ("left", left)):
        sprite.save(directory / f"{prefix}_needle_{key}.png")

    beat_lit = figma_sprite(lit, 3, 5)
    beat_dim = figma_sprite(unlit, 3, 5)
    columns = 5
    for count in range(1, 11):
        for active in range(count + 1):
            rail = Canvas(23, 12)
            for i in range(count):
                row, col = divmod(i, columns)
                y = row * 7 if count > columns else 4
                rail.paste(beat_lit if i == max(0, active - 1) else beat_dim, col * 5, y)
            rail.save(directory / f"{prefix}_beats_{count}_{active}.png")


def make_rear(directory):
    rear = Canvas(160, 80)
    rear.rect(0, 0, 160, 80, (0, 0, 0))
    rear.rect(3, 2, 142, 56, (102, 102, 102))
    rear.rect(2, 3, 144, 54, (102, 102, 102))
    rear.rect(3, 3, 142, 54, (187, 187, 187))
    rear.rect(3, 3, 142, 1, (221, 221, 221))
    rear.rect(3, 56, 142, 1, (136, 136, 136))
    rear.rect(46, 6, 1, 38, (119, 119, 119))
    rear.rect(111, 6, 1, 38, (119, 119, 119))
    rear.rect(5, 48, 136, 1, (119, 119, 119))

    for x, y, size in ((8, 33, 1), (10, 29, 1), (13, 26, 1),
                        (18, 24, 2), (24, 26, 1), (27, 29, 1), (29, 33, 1)):
        rear.rect(x, y, size, size, REAR_INK)
    rear.rect(17, 42, 4, 2, REAR_INK)
    rear.save(directory / "rear_panel.png")

    figma_sprite("rear-needle-center", 2, 9).save(directory / "needle_center.png")
    needle_left = figma_sprite("rear-needle-left", 9, 8)
    needle_left.save(directory / "needle_left.png")
    needle_right = Canvas(9, 8)
    needle_right.paste(needle_left, 0, 0, flip=True)
    needle_right.save(directory / "needle_right.png")

    for name in ("rear-sound-on", "rear-sound-off"):
        figma_sprite(name, 8, 8).save(directory / f"{name.replace('-', '_')}.png")

    start = figma_sprite("rear-start", 25, 6)
    ok = figma_sprite("rear-ok", 10, 10)
    for tap in (False, True):
        controls = Canvas(148, 21)
        controls.rect(0, 0, 148, 21, (0, 0, 0))
        if tap:
            controls.paste(ok, 3, 1)
            controls.rect(16, 6, 5, 1, (221, 221, 221))
        else:
            controls.paste(start, 3, 1)
            controls.paste(ok, 3, 9)
            controls.rect(31, 4, 5, 1, (221, 221, 221))
            controls.rect(16, 14, 5, 1, (221, 221, 221))
        controls.save(directory / ("rear_tap_hints.png" if tap else "rear_play_hints.png"))


def make_click(path, frequency, duration, level):
    # The device expects raw 44.1 kHz mono signed 16-bit little-endian PCM.
    rate = 44100
    samples = bytearray()
    for sample in range(round(rate * duration)):
        t = sample / rate
        envelope = min(t / 0.0014, 1) * math.exp(-t / (duration / 4)) * min((duration - t) / 0.004, 1)
        wave = (math.sin(math.tau * frequency * t) + 0.19 * math.sin(math.tau * frequency * 2 * t)) / 1.19
        samples += struct.pack("<h", round(32767 * level * envelope * wave))
    path.write_bytes(samples)


def main():
    images = SRC / "images"
    sounds = SRC / "sounds"
    images.mkdir(exist_ok=True)
    sounds.mkdir(exist_ok=True)

    make_digits(images)
    beat_digits = figma_sprite("front-beat-digits", 80, 10)
    for theme, art in FRONT_THEMES.items():
        make_front(images, theme, art, beat_digits)
    make_rear(images)
    (sounds / "silence.snd").write_bytes(b"\x00\x00" * 441)
    make_click(sounds / "accent.snd", 1640, 0.038, 0.85)
    make_click(sounds / "beat.snd", 1090, 0.030, 0.67)
    make_click(sounds / "division.snd", 820, 0.023, 0.43)


if __name__ == "__main__":
    main()
