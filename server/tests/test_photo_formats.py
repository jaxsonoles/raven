"""Photos reach Pillow from outside, so only the formats phones make may be decoded."""
import io

import pytest
from PIL import Image

from raven.coach import BrainError, prepare_image


def photo(fmt: str, **kw) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (8, 8), "red").save(out, fmt, **kw)
    return out.getvalue()


@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP", "GIF", "AVIF"])
def test_phone_formats_are_read(fmt):
    assert prepare_image(photo(fmt)).startswith(b"\xff\xd8")


def test_iphone_multi_picture_jpeg_is_read():
    raw = photo("MPO", save_all=True, append_images=[Image.new("RGB", (8, 8), "blue")])
    assert prepare_image(raw).startswith(b"\xff\xd8")


@pytest.mark.parametrize("fmt", ["TIFF", "BMP", "PPM"])
def test_other_formats_are_refused(fmt):
    with pytest.raises(BrainError):
        prepare_image(photo(fmt))
