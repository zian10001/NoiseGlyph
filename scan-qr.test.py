"""Test-only, independent QR reader for shape-links.cjs. Needs Pillow and libzbar."""
import base64
import ctypes as c
from ctypes.util import find_library
import io
import json
import sys

from PIL import Image

lib = c.CDLL(find_library('zbar') or 'libzbar.so.0')
ptr = c.c_void_p


def bind(name, result, *args):
    fn = getattr(lib, 'zbar_' + name)
    fn.argtypes, fn.restype = args, result
    return fn


new_scanner = bind('image_scanner_create', ptr)
new_image = bind('image_create', ptr)
set_size = bind('image_set_size', None, ptr, c.c_uint, c.c_uint)
set_format = bind('image_set_format', None, ptr, c.c_ulong)
set_data = bind('image_set_data', None, ptr, ptr, c.c_ulong, ptr)
scan = bind('scan_image', c.c_int, ptr, ptr)
first = bind('image_first_symbol', ptr, ptr)
content = bind('symbol_get_data', c.c_char_p, ptr)
free_image = bind('image_destroy', None, ptr)
free_scanner = bind('image_scanner_destroy', None, ptr)


def decode(scanner, im):
    gray = im.convert('L').tobytes()
    obj = new_image()
    try:
        set_size(obj, *im.size)
        set_format(obj, int.from_bytes(b'Y800', 'little'))
        set_data(obj, gray, len(gray), None)
        if scan(scanner, obj) > 0:
            return content(first(obj)).decode('ascii')
    finally:
        free_image(obj)


def check(posters):
    scanner = new_scanner()
    failures = []
    total = 0
    try:
        for row in posters:
            original = Image.open(io.BytesIO(base64.b64decode(row['png']))).convert('RGB')
            for width in (900, 450, 270, 220):
                thumb = original.resize((width, round(width * 1120 / 900)), Image.Resampling.BOX)
                stream = io.BytesIO()
                thumb.save(stream, 'JPEG', quality=65)
                for label, im in [('RGB', thumb), ('JPEG', Image.open(stream))]:
                    total += 1
                    if decode(scanner, im) != row['url']:
                        failures.append((row['id'], width, label))
    finally:
        free_scanner(scanner)
    if failures:
        raise RuntimeError(f'QR mismatch {failures}')
    print(f'PASS ZBar decoded {total} exact URLs at four sizes with and without JPEG')


if __name__ == '__main__':
    check(json.load(sys.stdin))
