# 素材来源与许可 / Credits

本项目（夜雨荒寺）的**全部几何体、角色、动画、特效、音频、关卡与代码均为程序化生成**，不含任何来自商业游戏的
模型、贴图、动作或音频数据。第三方素材仅限以下两类，均可自由再分发。

## 1. 贴图 — Poly Haven（CC0 1.0）

- 来源：<https://polyhaven.com>，许可：<https://polyhaven.com/license>（CC0 1.0 Universal，公有领域贡献）。
- 获取方式：`node tools/fetch_assets.mjs`，按材质名下载 1k / 2k 的 `col` / `nrm` / `arm` 三张 JPG 到
  `app/assets/textures/`。每个材质实际使用的 Poly Haven 资产 id 与原始页面地址记录在
  `app/assets/textures/manifest.json`（例如 `https://polyhaven.com/a/<id>`）。
- 若某个材质在 `manifest.json` 中不存在，运行时由 `app/src/world/textures.js` 用代码生成同类型的 PBR 贴图，
  不依赖任何外部文件。

## 2. 字体 — Google Fonts（SIL Open Font License 1.1）

| 字体 | 用途 | 许可文件 |
| --- | --- | --- |
| Ma Shan Zheng（马善政毛笔楷书） | 标题、招式提示 | `assets/fonts/OFL-MaShanZheng.txt` |
| ZCOOL XiaoWei（站酷小薇体） | 正文、界面 | `assets/fonts/OFL-ZCOOLXiaoWei.txt` |

- 来源：<https://github.com/google/fonts>（`ofl/mashanzheng`、`ofl/zcoolxiaowei`）。

## 3. 引擎库

- three.js r170（MIT）— `app/vendor/three/LICENSE`。运行时通过 ES Module 加载，未修改。

## 4. 未使用的内容

- 没有使用任何游戏原作的素材；关卡、角色与战斗均为原创设计，仅在氛围与题材上参考暗黑武侠风格。
