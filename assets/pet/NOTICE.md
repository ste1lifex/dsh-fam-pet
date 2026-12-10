# 本目录的素材不是 MIT 授权

这里的 **33 段 `*.webm`** 与 `poster.png` 是**游戏官方素材的转制品**（源自《酒鬼女神的酒诡》的付费 DLC
「DIGITAL ARTWORKS」数字画册）。

- **不在**本项目的 MIT 许可范围内，也不授予任何再分发权利。
- 由你自己购买的 DLC 生成，**仅限本机个人使用**；请勿提交到公开仓库、网盘或素材站。
- 不得用于训练生成式 AI，不得铸造成 NFT，不得商用。
- 角色 梵·醺儿 / Femme Soule 的一切权利归 Alliance Arts Inc. / WHO YOU 及原权利人所有。
  本插件是非官方同人作品，与官方无隶属关系。

完整说明见 [仓库根目录的 `NOTICE.md`](../../NOTICE.md) 与官方
[Fan Content & Streaming Guidelines](https://alliance-arts.co.jp/en/news-detail/2794/)。

## 重新生成

```bash
# 重建需要你自己买的数字画册解出来的素材目录
python tools/build-pet-assets.py --artbook <你的 DigitalArtbook 目录>
# 只重编某几段
python tools/build-pet-assets.py --artbook <画册> --only deal,puke_c
```

需要：Python 3.10+、Pillow、numpy（可选 scipy 加速连通域），以及 `ffmpeg`
（在 PATH 里即可，或用 `--ffmpeg <路径>` 指定）。输出画布 640×524、VP9-alpha、24fps。
