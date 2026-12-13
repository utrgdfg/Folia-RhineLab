# Awesome-Folia 模组市场登记与发布指南（v0.3.1）

根据 Folium 模组市场维护者在 `#344` 的说明：由于本项目为《明日方舟》「莱茵生命」同人视觉主题模组，品牌授权不适合由 Folium 官方签名担保，因此不收入签名仓库，而是通过 **Awesome-Folia** 正规通道进入 Folia 模组市场，并在每个 GitHub Release 附上 `folia-rhinelab-<版本>.zip` 以支持**应用内一键安装**。

---

## 第一步：构建并发布 GitHub Release

1. 在本机运行测试与构建，生成符合 Awesome-Folia 应用内安装命名规范的安装包 `dist/folia-rhinelab-<版本>.zip`（全小写，与 `mod.json` 的 `id` 和 `version` 严格一致）：

```powershell
npm test
npm run build
```

2. 提交源码、同步 `mod/`、打 `v0.3.1` Tag 并推送，然后在 GitHub Releases 创建正式 Release（**不能勾选 Pre-release 预发布**），上传 `dist/folia-rhinelab-0.3.1.zip`（可同时附带宣传视频等其他附件）。
3. 以后每次更新只要发新的正式 Release 并附上 `folia-rhinelab-<新版本>.zip`，Awesome-Folia 会定时自动同步，**不用再重新开 Issue**。

---

## 第二步：在 Awesome-Folia 提交登记表单

打开官方登记表单：
https://github.com/chthollyphile/folium-compound/issues/new?template=awesome-entry.yml

按下表直接复制填写：

| 表单字段 | 建议填写内容 |
| :--- | :--- |
| **标题** | `[Awesome-Folia] 莱茵生命 · Folia-RhineLab` |
| **登记 id / Entry id** | `folia-rhinelab` |
| **名称 / Name** | `莱茵生命 · Folia-RhineLab` |
| **类型 / Kind** | `其他 / Other (other)` |
| **链接 / Link** | `https://github.com/utrgdfg/Folia-RhineLab` |
| **作者 / Authors** | `utrgdfg`（或留空默认填提交者账号） |
| **分类 / Category** | `界面与交互 / Interface (interface)` |
| **许可证 / License** | `Apache-2.0` |
| **应用内安装 / In-app install** | `提供：每个 Release 附 <登记 id>-<版本>.zip / Yes (release)` |

### 「简介 / Description」可直接复制以下文案（600 字以内）

```markdown
在 Folia 首页提供可旋转、可拆解的三维磨砂玻璃音乐档案视图，浏览并点播当前播放队列。独立非官方同人模组，灵感源自《明日方舟》特别映像「莱茵生命：访问」，与 Folia 及《明日方舟》/鹰角网络无官方关联。

主要特性：
- 三维磨砂玻璃档案阵列：512 格封面合图覆盖大歌单快滑，支持 25fps 开场动画、海浪入场、从全屏歌词返回重播入场动画并定位当前播放曲目、惯性拖拽翻阅。
- 抽取档案与 360° 拆解：抽取档案同步文档涂黑解密动画、内部双环精密齿轮机芯、单曲专属色卡与 10 段均衡器音效记忆；支持 360° 六层结构一键拆解与重组，双击点播触发拆解过渡进入全屏歌词舞台。
- 个性化设置：支持 PV 原版（默认，适配 Folia 原生底部胶囊）与音乐卡片双布局、亮暗主题、高清锐利/柔和抗锯齿双选，以及默认/极简/原作风格（非默认可选同人预设，不纳入 Apache-2.0 授权）/本地自定义安全 SVG 或 PNG 四种终端标志。
- 完整播放与检索：同步歌词、10 段声学调音台、当前队列检索与经由 folium.omni 的全网发现。

需要 Folia 桌面版 >= 0.8.2，基于公开 Folium 2 接口构建，不依赖宿主私有实现。
```

### 勾选「确认 / Confirmations」全部项目后提交即可
提交后等待机器人自动格式检查并核验最新 Release 里的 `folia-rhinelab-0.3.1.zip`，维护者确认评论 `/list <校验码>` 后就会收录进 Folia 模组市场（原 `#344` 可在登记完成后或按需关闭）。
