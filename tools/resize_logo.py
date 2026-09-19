#!/usr/bin/env python3
"""Resize the Savi Gaming RGBA logo PNG without any third-party image library.

Reads an 8-bit RGBA (colour type 6), non-interlaced PNG and writes downscaled
copies using a simple area (box) average so the result stays smooth. Only the
colour type we ship is supported.
"""
import struct
import sys
import zlib

COL_TYPE = 6  # 6 = truecolour + alpha


def _paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def decode_rows(raw, width, height):
    stride = width * 4
    rows = []
    prev = None
    pos = 0
    for _ in range(height):
        ft = raw[pos]
        row = bytearray(raw[pos + 1:pos + 1 + stride])
        pos += 1 + stride
        if ft == 0:
            pass
        elif ft == 1:  # Sub
            for i in range(stride):
                if i >= 4:
                    row[i] = (row[i] + row[i - 4]) & 0xFF
        elif ft == 2:  # Up
            if prev:
                for i in range(stride):
                    row[i] = (row[i] + prev[i]) & 0xFF
        elif ft == 3:  # Average
            for i in range(stride):
                left = row[i - 4] if i >= 4 else 0
                up = prev[i] if prev else 0
                row[i] = (row[i] + ((left + up) >> 1)) & 0xFF
        elif ft == 4:  # Paeth
            for i in range(stride):
                left = row[i - 4] if i >= 4 else 0
                up = prev[i] if prev else 0
                ul = prev[i - 4] if prev and i >= 4 else 0
                row[i] = (row[i] + _paeth(left, up, ul)) & 0xFF
        else:
            raise ValueError(f"bad filter {ft}")
        rows.append(bytes(row))
        prev = row
    return rows


def read_png(path):
    with open(path, "rb") as f:
        data = f.read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    pos = 8
    width = height = None
    bitdepth = coltype = interlace = None
    idat = b""
    while pos < len(data):
        ln = struct.unpack(">I", data[pos:pos + 4])[0]
        typ = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + ln]
        pos += 12 + ln
        if typ == b"IHDR":
            width, height, bitdepth, coltype, _, _, interlace = struct.unpack(">IIBBBBB", chunk)
        elif typ == b"IDAT":
            idat += chunk
        elif typ == b"IEND":
            break
    if None in (width, height):
        raise ValueError("broken PNG")
    if bitdepth != 8 or coltype != COL_TYPE or interlace != 0:
        raise ValueError(f"unsupported PNG: {bitdepth}-bit, colour type {coltype}, interlace {interlace}")
    raw = zlib.decompress(idat)
    if len(raw) != (width * 4 + 1) * height:
        raise ValueError("IDAT size mismatch")
    return width, height, decode_rows(raw, width, height)


def to_premultiplied(pixels):
    out = []
    for row in pixels:
        prem = bytearray()
        for i in range(0, len(row), 4):
            r, g, b, a = row[i], row[i + 1], row[i + 2], row[i + 3]
            prem += bytes([
                r * a // 255,
                g * a // 255,
                b * a // 255,
                a,
            ])
        out.append(bytes(prem))
    return out


def resize(premul, width, height, out_size):
    scale = width / out_size
    out = []
    for oy in range(out_size):
        y0 = int(oy * scale)
        y1 = max(y0 + 1, int((oy + 1) * scale))
        row_accum = [0] * (out_size * 4)
        for sy in range(y0, y1):
            src = premul[sy]
            for ox in range(out_size):
                x0 = int(ox * scale)
                x1 = max(x0 + 1, int((ox + 1) * scale))
                ac = [0, 0, 0, 0]
                count = 0
                for sx in range(x0, x1):
                    base = sx * 4
                    ac[0] += src[base]
                    ac[1] += src[base + 1]
                    ac[2] += src[base + 2]
                    ac[3] += src[base + 3]
                    count += 1
                if count:
                    ac = [v // count for v in ac]
                base = ox * 4
                row_accum[base] = ac[0]
                row_accum[base + 1] = ac[1]
                row_accum[base + 2] = ac[2]
                row_accum[base + 3] = 255
        out.append(row_accum)

    # Un-premultiply before writing.
    final = []
    for row in out:
        b = bytearray()
        for i in range(0, len(row), 4):
            r, g, bl, a = row[i], row[i + 1], row[i + 2], row[i + 3]
            if a == 0:
                b += bytes([0, 0, 0, 0])
            else:
                b += bytes([r * 255 // a, g * 255 // a, bl * 255 // a, a])
        final.append(bytes(b))
    return final


def write_png(path, width, height, rows):
    def chunk(typ, payload):
        out = struct.pack(">I", len(payload)) + typ + payload
        out += struct.pack(">I", zlib.crc32(typ + payload) & 0xFFFFFFFF)
        return out

    ihdr = struct.pack(">IIBBBBB", width, height, 8, COL_TYPE, 0, 0, 0)
    raw = b"".join(b"\x00" + row for row in rows)
    body = (
        b"\x89PNG\r\n\x1a\n" +
        chunk(b"IHDR", ihdr) +
        chunk(b"IDAT", zlib.compress(raw, 9)) +
        chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(body)


def main():
    src = sys.argv[1]
    width, height, pixels = read_png(src)
    premul = to_premultiplied(pixels)
    for out_size, dest in ((96, sys.argv[2]), (384, sys.argv[3])):
        rows = resize(premul, width, height, out_size)
        write_png(dest, out_size, out_size, rows)
        print(f"wrote {dest} ({out_size}x{out_size})")


if __name__ == "__main__":
    main()