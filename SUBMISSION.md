# Folia-RhineLab 本地发布核对

版本号以 mod.json 为准。同步检查 package.json、package-lock.json 和 mod/mod.json。当前采用 Folium 1，部分曲库功能使用宿主兼容接口，具体范围见 README。社区模组未签名。

1. 在装有 Node.js 24 的独立工作目录从待发布的 Git 快照运行 `npm ci`、`npm test` 和 `npm run build`。确认初次安装及旧版升级都可用。
2. 提交前核对新增源码、测试、README 引用的媒体、许可文件和 mod/。确认 mod/client.mjs 中的动态导入指向同目录实际存在的场景模块，移除已被替代的旧模块。请勿上传个人歌曲、账号数据、未授权素材或本地调试副本。
3. 发布时使用与清单一致的标签和同名安装附件。例如 v0.5.17 对应 `dist/folia-rhinelab-0.5.17.zip`。dist 不随 Git 跟踪，正式 Release 需要另附安装包。源码包与宣传片均不能代替安装附件。
4. 在 Folia 桌面端核对翻卡、点歌、歌词页往返、查看器拆解、画面恢复和原生播放器。记录实测环境和已知限制。市场流程以 [Folium Compound](https://github.com/chthollyphile/folium-compound) 的实际要求为准。
