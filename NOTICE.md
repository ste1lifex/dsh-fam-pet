# NOTICE

> **本插件是非官方同人作品 / This is an unofficial fan work.**
> 角色与游戏的一切权利归 **Alliance Arts Inc. / WHO YOU** 及原权利人所有。
> 本项目与官方无任何隶属、授权或背书关系。
> *A fan work of “Drunken Goddess Reflux” (Japanese title: PUKEY GODDESS SHOT TRICK). Not affiliated with or endorsed by Alliance Arts Inc. or WHO YOU.*

**本 NOTICE 不授予你对任何第三方素材的权利。** 代码按 MIT（见 `LICENSE`），角色与素材的权利仍在原权利人手里。

---

## 1. 代码

`lib/`、`assets/src/`、`tools/`、`tests/`、`cordis.patch.yml`、`locale/`、`docs/` 里本项目自己写的部分
采用 **MIT**（见 [`LICENSE`](LICENSE)）。

**MIT 覆盖**：`lib/`、`assets/src/`、`tools/`、`tests/`、`cordis.patch.yml`、`locale/`、
`docs/` 的文本、`README.md`、`CHANGELOG.md`、`package.json`。

**不在 MIT 范围**（权利归原权利人，见第 2、3 节）：`assets/pet/*.webm`、`assets/pet/poster.png`、
`icon.png`、`docs/preview/*.png`，以及角色「梵·醺儿 / Femme Soule」的一切形象。

若干实现思路参考了同机安装的 `dsh-closure-pet`（MIT，作者 FSYRG）：

- 拖拽期间的「交互冻结」（按下时拦 `pointerdown`/`mousedown`/`selectstart`，铺挡板，吞掉合成 click）
- `shell.overlay` / `settings.section` 插槽的注册形态
- 峰谷时段与 DeepSeek 计费的折算方式

这些部分按本项目需要重写，不是逐行复制。

## 2. 角色与游戏 IP

| 项 | 内容 |
|---|---|
| 游戏 | 《酒鬼女神的酒诡》/ *Drunken Goddess Reflux*（日文名 *PUKEY GODDESS SHOT TRICK*），Steam app 4150720 |
| 角色 | 梵·醺儿 / Femme Soule（地狱酒吧「万魔殿 Pandemonium」的迎宾酒魔） |
| 权利 | © Alliance Arts Inc. / WHO YOU 及原权利人。保留所有权利。 |
| 关系 | 本项目是个人同人作品，未获官方授权、背书或认可 |

## 3. 素材

`assets/pet/*.webm`（33 段角色动画）、`assets/pet/poster.png` 与 `icon.png` 都是官方素材的加工品：

- 动画取自游戏付费 DLC「Drunken Goddess Reflux - DIGITAL ARTWORKS」（数字画册）里的角色动画帧，
  经抠白底、统一画布、转成 VP9-alpha WebM；`icon.png` 是官方 Key Visual 的角色面部截取。
- 加工流程见 `tools/build-pet-assets.py`，`CLIPS` 表记录了每段动作对应的画册内素材名与用途。
- README 里的两张截图（`docs/preview/hero.png`、`panel.png`）是插件运行画面，同样含角色形象。

**它们不在 MIT 授权范围内。** 可以：在本机用它跑这个插件玩、改代码。不可以：把这些 WebM / 图标
再分发到素材站、Mod 站、其它项目；用于训练生成式 AI；铸造成 NFT；用于商业用途。

如权利方提出异议，会立即移除相应素材。

## 4. 遵循的官方二创指引

本项目按 Alliance Arts 为《酒鬼女神的酒诡》单独发布的
[Fan Content & Streaming Guidelines](https://alliance-arts.co.jp/en/news-detail/2794/)
（2026-12-01 修订版）来做，相关条款原文摘录：

> “Always state clearly that your work is a fan work.”
> “Reposting or using official assets (images, voices, BGM, logos, etc.) as they are,
> or using them by tracing or similar methods (except screenshots and gameplay videos)” — **prohibited**
> “Using official assets to generate AI” / “Minting the Game or fan works as NFTs” — **prohibited**
> “Circumventing or altering the Game's technical protection measures” — **prohibited**

也就是说：

1. **必须标注这是同人作品** —— 本文件开头、[`README.md`](README.md) 与 `assets/pet/NOTICE.md` 都做了声明。
2. 指引允许个人/同人社团非商业地制作与分发同人作品（含付费同人志、同人店、个人网店、社交媒体），
   但**把同人作品发布到 Steam / Epic / 主机商店 / 手机应用商店**不算同人活动，需要先联系官方。
   本插件只通过 GitHub 之类的代码托管自由分发，不属于上述商店渠道。
3. 素材不得原样再分发、不得喂给生成式 AI、不得铸成 NFT。

> 以上是对官方指引的理解，不构成法律意见；最终以官方日文原版为准（指引声明日文版优先）。

## 5. 数据与隐私

插件运行时会写这几个本地文件，**全部只在这台机器上，不收集、不上传任何数据**：

| 位置 | 内容 | 说明 |
|---|---|---|
| `$DSH_HOME/.dshfam.json` | 用户设置（余额阈值、闲时搭话节奏、台词库覆盖）、当日花费与 token 统计、醉度基线 | 宿主侧写入，可随时删除；删了下次启动会重建默认值 |
| `localStorage["dshfam-settings"]` | 显示类设置（大小、透明度、气泡、吸附、镜像、音量） | 存在浏览器/客户端本机 |
| `localStorage["dshfam-pos"]` | 桌宠位置与吸附锚点 | 同上 |
| `localStorage["dshfam-seen"]` | 「低余额提示已播过」「开屏引导已播过」这类一次性标记 | 同上 |

除上述文件外，插件只做两件事：

1. 前端每秒向 **本机回环地址** 的 `/dsh-fam/state` 取一次运行时状态（宿主的 HTTP 服务，不出机器）；
2. 余额数字来自 DSH 自己的账号服务（宿主原本就会调用的 `getBalance`），插件只读结果，不额外发请求。

没有遥测、没有第三方 SDK、不向任何外部服务器发送内容。卸载插件后，删掉 `.dshfam.json` 与上述 `dshfam-*` 键即可完全清理。

## 6. 第三方（仅构建期，运行期零依赖）

- `esbuild`（MIT）—— 打包客户端 bundle
- `ffmpeg`（LGPL/GPL，取决于你的构建）—— 编码 VP9-alpha
- Pillow（HPND）、numpy（BSD）、scipy（BSD，可选）—— 抠图与图像处理
- 运行期：宿主只用 Node 内置模块，客户端 bundle 自包含，不加载任何第三方包

## 7. 免责

- 本项目按**「现状」**提供，不附带任何明示或暗示的担保（包括但不限于可用性、无错误、适合特定用途）。
- 使用、修改、分发本项目带来的任何后果由使用者自行承担；作者不对任何直接或间接损失负责。
- 素材的合法性取决于你所在司法辖区的法律与权利方的态度：**若权利方提出异议，请停止使用并删除相应素材**。
- 本 NOTICE 与 `LICENSE` 都不构成法律意见；涉及再分发或商业用途时，请自行咨询专业人士。
