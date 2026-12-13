<div align="center">

# Folia-RhineLab

**在 Folia 首页用三维磨砂玻璃音乐档案浏览当前播放队列**

*独立非官方同人模组 · 灵感源自《明日方舟》特别映像「莱茵生命：访问」 · 需要 Folia 桌面版 0.8.2 或更高版本*

[⬇ 下载最新版](https://github.com/utrgdfg/Folia-RhineLab/releases/latest) · [▶ 观看 1080p 宣传片（47 秒）](https://github.com/utrgdfg/Folia-RhineLab/releases/download/v0.3.0/Folia-RhineLab-v0.3.0-showcase.mp4) · [安装](#install) · [使用说明](#usage)

<br />

<a href="https://github.com/utrgdfg/Folia-RhineLab/releases/download/v0.3.0/Folia-RhineLab-v0.3.0-showcase.mp4" title="点击观看 1080p 完整带原声宣传片">
  <img src="docs/showcase/preview.webp" alt="Folia-RhineLab v0.3.0 实机宣传预览" width="100%" />
</a>

<sub>▲ 实机高光预览（开场动画 → 海浪入场 → 抽取解密 → 360° 六层拆解 → 353 首大歌单丝滑翻阅）· 点击画面观看 <a href="https://github.com/utrgdfg/Folia-RhineLab/releases/download/v0.3.0/Folia-RhineLab-v0.3.0-showcase.mp4">1080p 完整带原声宣传片</a></sub>

</div>

---

## 实机画面预览

| 亮色档案阵列（353 首大歌单 · 经典莱茵橙） | 暗色档案阵列（磨砂黑质感 · 封面微光） |
| :---: | :---: |
| ![亮色档案阵列](docs/showcase/01-array-light.jpg) | ![暗色档案阵列](docs/showcase/02-array-dark.jpg) |
| **开场权限验证与扫描圆环** | **抽取档案与同步涂黑解密** |
| ![开场扫描圆环](docs/showcase/03-boot-scan.jpg) | ![抽取档案涂黑解密](docs/showcase/04-dossier-decrypt.jpg) |
| **解密详情与内部精密齿轮机芯** | **360° 查看器与六层结构拆解** |
| ![解密详情与内部齿轮机芯](docs/showcase/05-dossier-detail.jpg) | ![360° 六层结构拆解](docs/showcase/06-viewer-exploded.jpg) |

---

## 核心特性

- **翻阅播放队列**　每首歌对应一张磨砂玻璃卡片。滚动或拖动即可翻阅，封面、编号和歌名都能直接看到。
- **抽取与拆解**　抽出卡片，玻璃逐渐变得透明，歌曲资料同步解密。你可以旋转查看内部机芯，一键拆开或重组六层结构。
- **开场与歌词舞台**　标志绘制和圆环扫描结束后，卡片如海浪般依次抬起。双击卡片即可点播，伴随拆解动画进入全屏歌词。
- **搜索与调音**　可以在当前队列中找歌，也可以用「全网发现」搜索已登录平台的歌曲。支持 10 段均衡器，还能为每首歌单独保存音效和色卡。
- **个性化外观**　默认使用「PV 原版」布局，也可以切换到「音乐卡片」。支持亮暗主题、预设标志和自定义 SVG / PNG 标志。

---

<a name="install"></a>

## 安装

1. 前往[最新版下载页](https://github.com/utrgdfg/Folia-RhineLab/releases/latest)，在 **Assets** 中下载 `folia-rhinelab-版本号.zip`（如已通过 Awesome-Folia 登记，也可直接在 Folia 模组市场内安装）。跳过 GitHub 自动生成的 `Source code` 压缩包。
2. 在 Folia 桌面版打开「设置 → 模组」，启用社区模组。选择「从 ZIP 安装」，或直接将下载的 ZIP 拖入模组面板。
3. 启用「莱茵生命」。如出现未签名提示，请核对来源和所需权限，确认信任后再继续。更新后可能需要重新确认。
4. 如果档案阵列为空，先在 Folia 播放一首歌，或将歌单加入播放队列。

启用模组时和每次启动 Folia 时，终端都会自动打开一次。点击顶部返回键或切换首页标签即可离开，音乐会继续播放。手动返回后，终端不会再次自动弹出。想再打开时，点击首页的「莱茵生命」或使用命令面板即可。禁用和卸载可在「设置 → 模组」中完成。

---

<a name="usage"></a>

## 使用说明

| 操作 | 效果 |
| --- | --- |
| 左上角标志、`Esc` | 重播开场、跳过或退出当前面板 |
| 滚轮、长按拖动、上下键 | 连续翻阅档案（支持惯性滑行） |
| 左右键 | 切换队列分栏 |
| 单击、双击档案 | 选中档案、触发拆解过渡并点播 |
| `Enter`、`Space` | 点播选中项、切换播放/暂停 |
| 封面、抽取档案 | 播放涂黑解密动画、查看歌曲信息、专属色卡、音效记忆与 360° 拆解 |
| 检索、`/` | 按歌名、歌手、专辑或序号查找当前队列，或切换「全网发现」搜歌 |
| 底部歌名、爱心、歌词 | 定位正在播放的歌曲、切换收藏、打开歌词后点击定位 |

右上角的「显示」面板可以调整界面风格、终端标志、字体、入场动画和音乐律动。偏好设置与自定义标志保存在本机。

- 想在卡片上看同步歌词，打开「卡片顶边歌词」，选择「底栏和卡片顶边」。默认仅在底栏显示。
- 翻阅时如果卡顿，可以把「渲染画质」调到「流畅」。喜欢更柔和的轮廓，可以在「边缘质感」中选择「柔和抗锯齿」。
- 开启系统的「减少动态效果」后，终端会自动跳过开场动画。

---

## 兼容性与声明

基于公开 Folium 2 接口构建（不依赖宿主私有实现），已在 Folia 0.8.2 桌面版验证。在线歌曲封面与时长通过公开的 `folium.omni.describeSong` 读取，「全网发现」需要 Folia 提供可用的已登录音源。外部 Stage 队列暂不支持点播。

本项目为独立非官方同人模组，与 Folia、《明日方舟》及鹰角网络无官方关联。原创代码采用 [Apache-2.0](LICENSE) 许可证。「原作风格」标志的版权归相关权利人所有，不在该许可证的授权范围内。详见[来源与授权](THIRD_PARTY_NOTICES.md)。
