# 第三方声明

本独立同人模组与 Folia、鹰角网络及下列项目无官方关联。开源许可仅覆盖各作者有权许可的部分。

- 同项目的 RhineLab-Wallpaper v0.1.19 至 v0.1.23（d4968c5，Apache-2.0）提供玻璃光照、边缘处理、分频律动、双环机芯和连带、无限环标注与抽卡运镜、明暗扫光、启动和档案袋排版改进。已针对 Folia 的播放、视口及生命周期调整。未引入壁纸宿主接口、外部搜图服务或私有标志。

- [Rhine Lab Music](https://github.com/RelaxFish01/rhine-lab-music/tree/973e5988f505fc15a69e1609897f43d8621d7d0c) 的 scene、inspection-overlay、startup、types 和 RhineScene.vue 的接线逻辑按 Apache-2.0 复用。见 LICENSE 和 licenses/Rhine-Lab-Music-NOTICE.txt。修改了数据来源、标签、资源寻址、标志和启动文字，未引入 LX Music 播放器。
- [RhineLabUI](https://github.com/LBEILC/RhineLabUI/tree/12cc5e4013acb9408f753ff71de6b8492299b7c8) © 2026 LBEILC（含 PR #15 渲染裁剪与 AO/阴影复用优化，贡献者 PacificSauryMan）。两份原始 GLB、建模与材质、开场 25fps 轨迹、同步文档解密、视锥裁剪及模型查看器均按 MIT 复用，见 licenses/RhineLabUI-MIT.txt。查看器适配 Shadow DOM，移除手柄、壁纸、原版角色名及独立商业字形文件。
- [RhineLabFilm v1.0.0](https://github.com/LBEILC/RhineLabFilm/releases/tag/v1.0.0) © 2026 LBEILC。参考并改编作者原创程序中的相机标定、夹层与端面光照、移动槽灯、局部扩散、显影和转台运动算法。无限环另参考场景 12 的 helical、rail、bound、dolly、serials、extraction、skylight 与 dossier，在本地分析 142 个姿态后重新拟合周期曲线，使用自行生成的几何、编号和分层透射，改写为实时 TypeScript 与 GLSL。原 MIT 版权声明及许可全文与 licenses/RhineLabUI-MIT.txt 相同，随包保留。学习工程、数据表、贴图、模型、字体、对白、工程渲染与对照原片未从该项目引入发行包，其他素材的权利范围见 [MATERIALS.md](https://github.com/LBEILC/RhineLabFilm/blob/main/MATERIALS.md)。
- [3D 专辑墙](https://github.com/3559422548-hub/album-wall-folia/tree/f160b9606b67ea7226bbe0e8261e7eeff23d8754) © 2026 Zr!no-Genzy。参考并改写入口、延迟加载、队列和清理方式，见 licenses/Album-Wall-MIT.txt。
- [Three.js](https://github.com/mrdoob/three) 0.183.2 含 addons，见 licenses/Three-MIT.txt。
- Folia 和 Folium 仅作为外部宿主。歌曲、封面、歌词均来自运行时宿主，安装包不含音乐、游戏 PV、采样音频、MiSans 或 Novecento 字形文件。
- **终端标志与官方视觉素材独立声明**：
  - 默认终端标志（双六边形示波器）与极简风格标志（光学双环十字）均为本项目原创几何图形。
  - 从 v0.5.17 起，公开源码和安装包移除旧版“原作风格”标志的矢量素材。旧版曾使用由 RhineLabUI（LBEILC，12cc5e40）重建的轮廓，相关标志设计归鹰角网络等权利方所有，未纳入 Apache-2.0 授权。旧版选择会自动回退到本项目原创的默认标志。
  - 用户通过「自定义」导入的本地 SVG / PNG 仅保存在本机 `folium.storage`，SVG 经严格白名单清洗（禁止脚本、事件处理器与外部资源加载），PNG 经离屏画布重编码后仅本地使用，不上传至任何服务器。
- 明日方舟、莱茵生命、游戏视觉设计和模型中可能保留的文字标识等权利属于各自权利人。公开分发前须复核品牌和同人授权，代码许可证不授予这些权利。
