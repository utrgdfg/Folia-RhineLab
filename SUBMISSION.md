# Folia-RhineLab 本地发布核对

版本号以 mod.json 为准。同步检查 package.json、package-lock.json 和 mod/mod.json。当前采用 Folium 1，部分曲库功能使用宿主兼容接口，具体范围见 README。社区模组未签名。

1. 使用 Node.js 24，运行 `npm ci`、`npm test`。提交前运行 `npm run sync:mod`，用同一次构建更新项目的 `mod/` 和安装 ZIP。检查并提交变更后，从待发布的 Git 快照运行 `npm run check:mod`。此命令重新构建，逐文件检查 `mod/`，通过后写出 ZIP。发布流程采用相同检查。普通 `npm run build` 仍只生成 ZIP。确认初次安装及旧版升级都可用。
2. 提交前核对新增源码、测试、README 引用的媒体、许可文件和 mod/。确认 mod/client.mjs 中的动态导入指向同目录实际存在的场景模块，移除已被替代的旧模块。请勿上传个人歌曲、账号数据、未授权素材或本地调试副本。
3. 推送与清单一致的三段数字版本标签时，Release 工作流会构建并附上安装包。例如 v0.5.20 对应 `dist/folia-rhinelab-0.5.20.zip`。可在 `.github/release-notes/v0.5.20.md` 提供本版更新说明。遇到同名草稿或已发布版本时流程停止，保留原说明和附件。dist 不随 Git 跟踪。发布后下载附件并与本地包核对 SHA-256。
4. 在 Folia 桌面端核对翻卡、点歌、歌词页往返、查看器拆解、画面恢复和原生播放器。记录实测环境和已知限制。市场流程以 [Folium Compound](https://github.com/chthollyphile/folium-compound) 的实际要求为准。
