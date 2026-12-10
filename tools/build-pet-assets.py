#!/usr/bin/env python3
"""dsh-fam-pet —— 桌宠素材构建工具

把《酒鬼女神的酒诡》（Drunken Goddess Reflux）数字设定集（DigitalArtbook）里的
角色动画 GIF 变成浏览器可直接播放的透明 WebM（VP9 + Alpha），外加一张静态海报。

支持随醉度递增的三阶段（Stage A 清醒 → Stage B 上头 → Stage C 狂醉/疯癫）完整素材集：
  1. 设定集的 GIF 是「角色 + 近白背景（#fff / #fcfcfc / #fcf8fa）」的 24fps 素材；
  2. 用四周边框连通域抠掉白底，再对边缘一圈做 alpha 反混合（un-blend），
     避免在深色界面留下白边；角色内部的白色高光不连通边框，不会被误抠；
  3. 所有片段统一裁到固定核心画布（保证换状态时角色不跳、不缩水）；
     极少数手臂大开或偏置的疯癫动作按需底边居中微调；
  4. 并行交给本机 ffmpeg 编成 VP9-alpha WebM。

用法：
  python tools/build-pet-assets.py [--artbook <目录>] [--ffmpeg <路径>] [--width 640]

素材来源：本仓库**不提交**官方 GIF（插件运行只需要 assets/pet/ 的成品 WebM），
所以重建要靠你自己买的数字画册。默认找 `<仓库>/DigitalArtbook`（已在 .gitignore 里），
若存在 `assets/source-gifs/` 也会优先用它。

`--artbook` 两种形态都吃：给了 `<目录>/GIF` 就用它，给一个扁平 GIF 目录也直接认。
CLIPS 表就是「哪支官方 GIF → 哪段动作」的唯一真相，共 33 段。
本脚本只在改素材时手动跑；插件运行时不需要 Python，也不需要原设定集。
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image, ImageSequence

try:
    from scipy.ndimage import label as _scipy_label
except Exception:
    _scipy_label = None

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

# 片段表：每项为 dict
#   name: 输出名（不含 .webm）
#   gif: 设定集 GIF 文件名（不含 .gif）
#   note: 中文备注（写进 manifest）
#   loop: 是否循环
#   shift_x: 裁剪前水平平移像素（用于偏置画面的 C05/C06 居中）
#   scale: 裁剪前以底边中心缩放比例（用于极宽挥手/扑屏动作防裁切）
#   trim_empty: 是否裁掉首尾完全空白帧
CLIPS: list[dict] = [
    # —— Stage A 待机（清醒：优雅病娇迎宾）——
    {"name": "idle_a", "gif": "FemmeSoule_Standby_A01", "note": "待机·清醒（微笑迎宾，主循环）", "loop": True},

    # —— Stage B 待机（上头：脸红亢奋、手舞足蹈）——
    {"name": "lean", "gif": "FemmeSoule_Standby_B01", "note": "待机·上头（脸红亢奋喘气）", "loop": True},
    {"name": "idle_b2", "gif": "FemmeSoule_Standby_B02", "note": "待机·上头（左右摇摆狂欢）", "loop": True},

    # —— Stage C 待机（烂醉/狂醉：彻底放飞、画风崩坏）——
    {"name": "idle_c1", "gif": "FemmeSoule_Standby_C01", "note": "待机·烂醉（桌底探头傻笑）", "loop": True},
    {"name": "idle_c3", "gif": "FemmeSoule_Standby_C03", "note": "待机·烂醉（满脸通红眼神失焦）", "loop": True},

    # —— 思考（思考 1：Result_A2 / 思考 2：Result_B2）——
    {"name": "deal", "gif": "FemmeSoule_Result_A2", "note": "思考1·低醉度（Result_A2）", "loop": True},
    {"name": "deal_b", "gif": "FemmeSoule_Result_B2", "note": "思考2·高醉度（Result_B2）", "loop": True},

    # —— 迎宾 / 邀杯 / 点击互动 ——
    {"name": "bow", "gif": "FemmeSoule_Bow", "note": "迎宾鞠躬（万魔殿开场）", "loop": False},
    {"name": "proposal_a", "gif": "FemmeSoule_Proposal_A", "note": "邀杯·清醒（伸手邀约）", "loop": False},
    {"name": "proposal_b", "gif": "FemmeSoule_Proposal_B", "note": "邀杯·微醺（脸红俏皮邀约）", "loop": False},
    {"name": "proposal_c", "gif": "FemmeSoule_Proposal_C", "note": "邀杯·狂醉（满脸通红痴迷邀约）", "loop": False},

    # —— 喝酒（烧 token：优雅抿酒 → 高举一口闷 → 仰倒融化扑屏）——
    {"name": "drink", "gif": "FemmeSoule_Drink_A1", "note": "喝酒·清醒（优雅抿一口）", "loop": False},
    {"name": "drink_a2", "gif": "FemmeSoule_Drink_A2", "note": "喝酒·微醺（烈酒上头电击摆拍）", "loop": False, "scale": 0.84},
    {"name": "drink_b1", "gif": "FemmeSoule_Drink_B1", "note": "喝酒·上头（高举酒杯一口闷）", "loop": False},
    {"name": "drink_b2", "gif": "FemmeSoule_Drink_B2", "note": "喝酒·烂醉（豪饮上头电击摆拍）", "loop": False, "scale": 0.84},
    {"name": "drink_c1", "gif": "FemmeSoule_Drink_C1", "note": "喝酒·狂醉（歪倒仰头狂灌）", "loop": False, "scale": 0.88},
    {"name": "drink_c2", "gif": "FemmeSoule_Drink_C2", "note": "喝酒·极疯（仰倒滴酒融化扑屏）", "loop": False, "scale": 0.74},

    # —— 举杯（一轮结束 / 充值到账）——
    {"name": "cheer", "gif": "FemmeSoule_Cheers_A", "note": "举杯·清醒（优雅干杯）", "loop": False},
    {"name": "cheer_b", "gif": "FemmeSoule_Cheers_B", "note": "举杯·上头（满脸绯红挥拳干杯）", "loop": False},
    {"name": "cheer_c1", "gif": "FemmeSoule_Cheers_C1", "note": "举杯·狂醉（桌底飞举酒杯冒头狂笑）", "loop": False, "trim_empty": True},
    {"name": "cheer_c2", "gif": "FemmeSoule_Cheers_C2", "note": "举杯·烂醉（高举狂欢跌坐桌下）", "loop": False},

    # —— 欢呼 / 认可（工具成功）——
    {"name": "accepted_a", "gif": "FemmeSoule_ProposalAccepted_A", "note": "成功·清醒（欣喜认可）", "loop": False},
    {"name": "accepted_b", "gif": "FemmeSoule_ProposalAccepted_B", "note": "成功·微醺（脸红雀跃认可）", "loop": False},
    {"name": "accepted_c", "gif": "FemmeSoule_ProposalAccepted_C", "note": "成功·狂醉（眼神发疯狂喜）", "loop": False},
    {"name": "victory", "gif": "FemmeSoule_Victory_B", "note": "欢呼·上头（双手指枪魔性大笑）", "loop": False},
    {"name": "victory_c", "gif": "FemmeSoule_Result_C", "note": "欢呼·狂醉（握拳狂舞疯癫大喊）", "loop": False, "scale": 0.88},

    # —— 扫兴 / 被打断 ——
    {"name": "cower_a", "gif": "FemmeSoule_Result_A1", "note": "扫兴·清醒（抱胸不满）", "loop": False},
    {"name": "cower_b", "gif": "FemmeSoule_Result_B1", "note": "扫兴·上头（脸红委屈抱胸）", "loop": False},

    # —— 呕吐 / 呕心吐魂（工具失败 / 报错 / 醉度炸表）——
    {"name": "puke", "gif": "FemmeSoule_Puke_01", "note": "呕吐·清醒（扭头冲到桌边吐）", "loop": False},
    {"name": "puke_hold", "gif": "FemmeSoule_Puke_03", "note": "呕吐·微醺（捂嘴强忍反胃）", "loop": False, "trim_empty": True},
    {"name": "puke_b", "gif": "FemmeSoule_Puke_02", "note": "呕吐·上头（捂肚弯腰干呕）", "loop": False},
    {"name": "puke_c", "gif": "FemmeSoule_Puke_04", "note": "呕吐·烂醉（剧烈反胃爆发）", "loop": False, "trim_empty": True},
    {"name": "puke_soul", "gif": "FemmeSoule_Puke_05", "note": "呕吐·狂醉（头发倒竖黑泥倒流呕心吐魂）", "loop": False},
]

# 统一核心裁剪窗（在 1280x720 原始坐标下）：
# 覆盖所有常规站姿/举杯/洗杯/呕吐/Stage C 动作，同时不因个别大挥手把人物缩成小不点。
CANVAS_BOX = (200, 0, 1080, 720)   # 880x720 → width=640 时输出 640x524

WHITE_TOL = 12          # 离纯白 ≤ 此值且色差 ≤ 10 算「可通行背景色」（覆盖 #fff/#fcfcfc/#fcf8fa）
EDGE_BAND = 2           # 背景外扩几像素算「抗锯齿边」
TARGET_FPS = 24

# ffmpeg 查找顺序：--ffmpeg 参数 > PATH > 几个常见安装位置（Windows / macOS / Linux）
FFMPEG_CANDIDATES = [
    shutil.which("ffmpeg") or "",
    shutil.which("ffmpeg.exe") or "",
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "/usr/bin/ffmpeg",
]


# ————————————————————— 抠白底 —————————————————————
def _dilate(mask: np.ndarray) -> np.ndarray:
    """4 邻域膨胀一格。"""
    out = mask.copy()
    out[1:, :] |= mask[:-1, :]
    out[:-1, :] |= mask[1:, :]
    out[:, 1:] |= mask[:, :-1]
    out[:, :-1] |= mask[:, 1:]
    return out


def _run_components(mask: np.ndarray) -> tuple[np.ndarray, object]:
    """行程式 4 邻域连通域标记：返回每个像素所属连通域编号（-1 = 非 mask）。"""
    h, w = mask.shape
    runs: list[tuple[int, int, int]] = []
    row_runs: list[list[int]] = []
    for y in range(h):
        row = mask[y]
        if not row.any():
            row_runs.append([])
            continue
        padded = np.concatenate(([False], row, [False]))
        edges = np.flatnonzero(padded[1:] != padded[:-1])
        starts, ends = edges[0::2], edges[1::2]
        ids: list[int] = []
        for s, e in zip(starts, ends):
            ids.append(len(runs))
            runs.append((y, int(s), int(e)))
        row_runs.append(ids)

    parent = list(range(len(runs)))

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for y in range(1, h):
        prev, cur = row_runs[y - 1], row_runs[y]
        if not prev or not cur:
            continue
        i = j = 0
        while i < len(prev) and j < len(cur):
            _, ps, pe = runs[prev[i]]
            _, cs, ce = runs[cur[j]]
            if ps < ce and cs < pe:
                union(prev[i], cur[j])
            if pe <= ce:
                i += 1
            else:
                j += 1

    labels = np.full((h, w), -1, dtype=np.int32)
    for rid, (y, s, e) in enumerate(runs):
        labels[y, s:e] = rid
    return labels, find


def background_mask(rgb: np.ndarray) -> np.ndarray:
    """从四周边框出发，把连通的近白低饱和区域判为背景（角色内部高光不受影响）。"""
    mn = rgb.min(axis=2)
    mx = rgb.max(axis=2)
    near_white = (mn >= (255 - WHITE_TOL)) & ((mx - mn) <= 10)
    if not near_white.any():
        return np.zeros(near_white.shape, dtype=bool)

    if _scipy_label is not None:
        labels, _ = _scipy_label(near_white)
        border = np.concatenate([labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]])
        seeds = np.unique(border[border > 0])
        if len(seeds) == 0:
            return np.zeros(near_white.shape, dtype=bool)
        return np.isin(labels, seeds)

    labels, find = _run_components(near_white)

    seeds: set[int] = set()
    border = np.concatenate([labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]])
    for v in border:
        if v >= 0:
            seeds.add(find(int(v)))
    if not seeds:
        return np.zeros(near_white.shape, dtype=bool)

    keep = np.zeros(labels.shape, dtype=bool)
    for rid in np.unique(labels[labels >= 0]):
        if find(int(rid)) in seeds:
            keep |= labels == rid
    return keep


def key_white(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """抠掉白底。返回 (前景色 uint8, alpha uint8)，边缘按覆盖率反混合，不留白边。"""
    f = rgb.astype(np.float32)
    bg = np.array([255.0, 255.0, 255.0], dtype=np.float32)
    inside = ~background_mask(rgb)

    band = inside & _dilate(~inside)
    for _ in range(max(0, EDGE_BAND - 1)):
        band = inside & _dilate(band)

    fg_est = _estimate_foreground(f, inside & ~band)

    dc = bg - f
    df = bg - fg_est
    denom = (df * df).sum(axis=2)
    alpha = np.ones(f.shape[:2], dtype=np.float32)
    part = band & (denom > 1e-3)
    alpha[part] = np.clip((dc * df).sum(axis=2)[part] / denom[part], 0.0, 1.0)
    alpha[~inside] = 0.0

    a3 = alpha[..., None]
    out = np.where(a3 > 1e-3, (f - (1.0 - a3) * bg) / np.maximum(a3, 1e-3), fg_est)
    out = np.clip(out, 0, 255).astype(np.uint8)
    return out, (alpha * 255).round().astype(np.uint8)


def _estimate_foreground(f: np.ndarray, known: np.ndarray, factor: int = 4) -> np.ndarray:
    """把已知前景色向四周扩散，填满未知像素；在 1/factor 的网格上迭代后放大回来。"""
    h, w = f.shape[:2]
    ph, pw = (-h) % factor, (-w) % factor
    if ph or pw:
        f = np.pad(f, ((0, ph), (0, pw), (0, 0)), mode="edge")
        known = np.pad(known, ((0, ph), (0, pw)), mode="edge")
    H, W = f.shape[:2]
    sh, sw = H // factor, W // factor

    small_f = f.reshape(sh, factor, sw, factor, 3).mean(axis=(1, 3))
    small_k = known.reshape(sh, factor, sw, factor).mean(axis=(1, 3)) >= 0.6
    weight = small_k.astype(np.float32)

    cur = np.where(small_k[..., None], small_f, 0.0)
    for _ in range(8):
        acc = np.zeros_like(cur)
        cnt = np.zeros((sh, sw), dtype=np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            acc += np.roll(np.roll(cur, dy, axis=0), dx, axis=1)
            cnt += np.roll(np.roll(weight, dy, axis=0), dx, axis=1)
        fill = (~small_k) & (cnt > 0)
        if not fill.any():
            break
        cur[fill] = acc[fill] / cnt[fill][:, None]
        small_k = small_k | fill
        weight = small_k.astype(np.float32)

    big = np.repeat(np.repeat(cur, factor, axis=0), factor, axis=1)[:h, :w]
    return np.where(known[:h, :w, None], f[:h, :w], big)


def transform_frame(arr: np.ndarray, shift_x: int = 0, scale: float = 1.0) -> np.ndarray:
    """按需对 1280x720 原始帧做底边居中缩放或水平平移，外部补纯白以配合白底抠像。"""
    h, w = arr.shape[:2]
    if abs(scale - 1.0) > 1e-3:
        im = Image.fromarray(arr, "RGB")
        nw = max(1, int(round(w * scale)))
        nh = max(1, int(round(h * scale)))
        resized = im.resize((nw, nh), Image.LANCZOS)
        canvas = Image.new("RGB", (w, h), (255, 255, 255))
        ox = (w - nw) // 2
        oy = h - nh
        canvas.paste(resized, (ox, oy))
        arr = np.asarray(canvas)
    if shift_x != 0:
        out = np.full_like(arr, 255)
        if shift_x > 0:
            out[:, shift_x:] = arr[:, : w - shift_x]
        else:
            sx = -shift_x
            out[:, : w - sx] = arr[:, sx:]
        arr = out
    return arr


def load_frames(path: str, trim_empty: bool = False) -> list[np.ndarray]:
    """读出 GIF 的全部合成帧（RGB），可选裁掉首尾完全空白的帧。"""
    im = Image.open(path)
    frames = [np.asarray(fr.convert("RGB")) for fr in ImageSequence.Iterator(im)]
    if not frames:
        raise SystemExit("空 GIF：" + path)
    if trim_empty:
        def has_content(arr: np.ndarray) -> bool:
            mn = arr.min(axis=2)
            mx = arr.max(axis=2)
            non_white = ~((mn >= (255 - WHITE_TOL)) & ((mx - mn) <= 10))
            return int(non_white.sum()) > 120

        first = next((i for i, fr in enumerate(frames) if has_content(fr)), 0)
        last = next((i for i in range(len(frames) - 1, -1, -1) if has_content(frames[i])), len(frames) - 1)
        if last >= first:
            frames = frames[first : last + 1]
    return frames


def encode_one(
    spec: dict,
    gif_dir: str,
    out_dir: str,
    tmp_root: str,
    ffmpeg: str,
    out_w: int,
    out_h: int,
    crf: int,
) -> tuple[str, dict, float]:
    out_name = spec["name"]
    gif_name = spec["gif"]
    src = os.path.join(gif_dir, gif_name + ".gif")
    frames = load_frames(src, trim_empty=bool(spec.get("trim_empty")))
    shift_x = int(spec.get("shift_x", 0))
    scale = float(spec.get("scale", 1.0))
    x0, y0, x1, y1 = CANVAS_BOX

    seq_dir = os.path.join(tmp_root, out_name)
    os.makedirs(seq_dir, exist_ok=True)
    for i, raw in enumerate(frames):
        arr = transform_frame(raw, shift_x=shift_x, scale=scale)
        rgb = arr[y0:y1, x0:x1, :]
        fg, a = key_white(rgb)
        rgba = np.dstack([fg, a])
        im = Image.fromarray(rgba, "RGBA").resize((out_w, out_h), Image.LANCZOS)
        im.save(os.path.join(seq_dir, "%04d.png" % i))

    webm = os.path.join(out_dir, out_name + ".webm")
    cmd = [
        ffmpeg, "-y", "-loglevel", "error",
        "-framerate", str(TARGET_FPS),
        "-i", os.path.join(seq_dir, "%04d.png"),
        "-c:v", "libvpx-vp9",
        "-pix_fmt", "yuva420p",
        "-auto-alt-ref", "0",
        "-b:v", "0", "-crf", str(crf),
        "-row-mt", "1", "-cpu-used", "2",
        "-an", webm,
    ]
    subprocess.run(cmd, check=True)

    if out_name == "idle_a":
        shutil.copyfile(os.path.join(seq_dir, "0000.png"), os.path.join(out_dir, "poster.png"))

    ms = int(round(len(frames) * 1000.0 / TARGET_FPS))
    size_kb = round(os.path.getsize(webm) / 1024.0, 1)
    meta = {
        "file": out_name + ".webm",
        "frames": len(frames),
        "ms": ms,
        "loop": bool(spec["loop"]),
        "note": spec["note"],
    }
    return out_name, meta, size_kb


def resolve_gif_dir(path: str) -> str:
    """接受 <dir>/GIF（完整画册）或 <dir>（扁平 GIF 目录）两种写法，返回真正的 GIF 目录。"""
    nested = os.path.join(path, "GIF")
    if os.path.isdir(nested):
        return nested
    return path


def main() -> int:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    bundled = os.path.join(root, "assets", "source-gifs")
    artbook = os.path.join(root, "DigitalArtbook")
    ap = argparse.ArgumentParser()
    ap.add_argument("--artbook", default=bundled if os.path.isdir(bundled) else artbook)
    ap.add_argument("--out", default=os.path.join(root, "assets", "pet"))
    ap.add_argument("--manifest", default=os.path.join(root, "assets", "src", "pet", "manifest.json"))
    ap.add_argument("--ffmpeg", default="")
    ap.add_argument("--width", type=int, default=640)
    ap.add_argument("--crf", type=int, default=34)
    ap.add_argument("--jobs", type=int, default=max(2, min(8, (os.cpu_count() or 4))))
    ap.add_argument("--only", default="", help="逗号分隔的片段名，仅重编指定片段并合并进现有 manifest")
    args = ap.parse_args()

    gif_dir = resolve_gif_dir(args.artbook)
    if not os.path.isdir(gif_dir):
        print("找不到素材目录：" + gif_dir + "（可用 --artbook 指定）", file=sys.stderr)
        return 2

    ffmpeg = args.ffmpeg or next((p for p in FFMPEG_CANDIDATES if p and os.path.exists(p)), "")
    if not ffmpeg:
        print("找不到 ffmpeg，请用 --ffmpeg 指定", file=sys.stderr)
        return 2

    os.makedirs(args.out, exist_ok=True)
    os.makedirs(os.path.dirname(args.manifest), exist_ok=True)

    available = []
    for spec in CLIPS:
        src = os.path.join(gif_dir, spec["gif"] + ".gif")
        if not os.path.exists(src):
            print("跳过（缺素材）：" + spec["gif"], file=sys.stderr)
            continue
        available.append(spec)
    if not available:
        print("没有可用片段", file=sys.stderr)
        return 2

    only_set = {s.strip() for s in args.only.split(",") if s.strip()} if args.only else set()
    to_build = [spec for spec in available if (not only_set or spec["name"] in only_set)]
    if not to_build:
        print("没有匹配的片段：" + args.only, file=sys.stderr)
        return 2

    x0, y0, x1, y1 = CANVAS_BOX
    crop_w, crop_h = x1 - x0, y1 - y0
    out_h = int(round(args.width * crop_h / crop_w))
    print("画布：%dx%d → 输出 %dx%d（裁剪 %s），本次编码 %d 段，并行 %d 路" % (
        crop_w, crop_h, args.width, out_h, CANVAS_BOX, len(to_build), args.jobs,
    ))

    results: dict[str, dict] = {}
    if only_set and os.path.exists(args.manifest):
        with open(args.manifest, "r", encoding="utf-8") as f:
            old_manifest = json.load(f)
        results.update(old_manifest.get("clips") or {})
    else:
        # 全量构建时清理旧的不再使用的 .webm
        wanted_files = {spec["name"] + ".webm" for spec in available} | {"poster.png"}
        for fname in os.listdir(args.out):
            if fname.endswith(".webm") and fname not in wanted_files:
                os.remove(os.path.join(args.out, fname))

    tmp_root = tempfile.mkdtemp(prefix="dsh-fam-pet-")
    try:
        with concurrent.futures.ProcessPoolExecutor(max_workers=args.jobs) as ex:
            futs = [
                ex.submit(encode_one, spec, gif_dir, args.out, tmp_root, ffmpeg, args.width, out_h, args.crf)
                for spec in to_build
            ]
            for fut in concurrent.futures.as_completed(futs):
                out_name, meta, size_kb = fut.result()
                results[out_name] = meta
                print("  编码 %-14s %3d 帧 %5d ms  %7.1f KB" % (out_name, meta["frames"], meta["ms"], size_kb), flush=True)
    finally:
        shutil.rmtree(tmp_root, ignore_errors=True)

    manifest = {
        "schema": 1,
        "source": "Drunken Goddess Reflux - Digital Artworks (DLC)",
        "canvas": {"w": args.width, "h": out_h},
        "fps": TARGET_FPS,
        "clips": {spec["name"]: results[spec["name"]] for spec in available if spec["name"] in results},
        "poster": "poster.png",
    }
    with open(args.manifest, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    total = sum(os.path.getsize(os.path.join(args.out, c["file"])) for c in manifest["clips"].values())
    print("\n清单写入 %s" % args.manifest)
    print("WebM 合计 %.1f KB（%d 个片段）" % (total / 1024.0, len(manifest["clips"])))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
