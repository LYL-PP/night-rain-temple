# 第六轮修改前的项目快照（第五轮成果）

保存时间：2026-12-07，第六轮任何改动之前。

## 内容

| 路径 | 说明 |
|---|---|
| `src/` | `app/src` 的完整副本（第六轮开始前的全部源码） |
| `css/` | `app/css` 的完整副本 |
| `index.html` | `app/index.html` |
| `tools/` | `tools/*.mjs` 全部脚本（不含 `tools/_wt` 垃圾目录与 `tools/blender`） |
| `package.json` | 依赖清单 |

**未复制**：`app/assets`（267 MB，贴图 / 关卡 / 字体）与 `app/vendor`（three.js）——第六轮不修改这两个目录，
恢复时直接沿用现存的 `app/assets` 与 `app/vendor` 即可。

## 恢复步骤

```bash
cd <项目根>
cp -r 第六轮结果/快照_第六轮前/src/.      app/src/
cp -r 第六轮结果/快照_第六轮前/css/.      app/css/
cp    第六轮结果/快照_第六轮前/index.html app/index.html
cp    第六轮结果/快照_第六轮前/tools/*.mjs tools/
```

然后 `node tools/check.mjs`（应为 38/38）与 `node tools/smoke.mjs --seed 3 --port 8791`（应为 31/31 + 7/7）即可确认回到第五轮状态。

## 快照时的验证状态

- `node tools/check.mjs` → 38/38 files parse
- `node tools/smoke.mjs --seed 3 --port 8791` → 脚本化机制检查 31/31 PASS，bot 对战 7/7 PASS
- `第五轮结果/游玩视频_第五轮.webm`（53.0 s）为该状态的实战录像
