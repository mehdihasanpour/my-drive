# Draws the two app icons: a white drawer on blue.
import struct, zlib

def png(size, path):
    def color(x, y):
        u, v = x / size, y / size
        box = 0.22 <= u <= 0.78 and 0.24 <= v <= 0.76
        cut = box and (0.49 <= v <= 0.51 or (0.42 <= u <= 0.58 and (0.34 <= v <= 0.39 or 0.61 <= v <= 0.66)))
        return b'\xff\xff\xff' if box and not cut else b'\x0b\x7a\x75'
    raw = b''.join(b'\x00' + b''.join(color(x, y) for x in range(size)) for y in range(size))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))

for s in (192, 512):
    png(s, f'app/icon-{s}.png')
