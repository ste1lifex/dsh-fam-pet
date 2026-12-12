#!/usr/bin/env python3
"""从 icon.png 生成多尺寸 Windows ICO（16/24/32/48/64/128/256）。

    python tools/build-icon.py <输入 png> <输出 ico>

只给 256 一档时，Windows 任务栏缩到 32px 会把它平滑成糊图；多尺寸后
每个 DPI 都能命中接近原生的档位。
"""
import sys
from PIL import Image

SIZES = [16, 24, 32, 48, 64, 128, 256]


def main() -> int:
    if len(sys.argv) != 3:
        print('usage: build-icon.py <in.png> <out.ico>', file=sys.stderr)
        return 2
    src, dst = sys.argv[1], sys.argv[2]
    im = Image.open(src).convert('RGBA')
    if im.size != (256, 256):
        im = im.resize((256, 256), Image.LANCZOS)
    im.save(dst, format='ICO', sizes=[(s, s) for s in SIZES])
    print('ICO 已生成: %s (%s)' % (dst, '/'.join(str(s) for s in SIZES)))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
