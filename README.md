# 图尺 FigScale v3

纯浏览器本地、零上传防泄密的科研论文多图组图、物理标尺校准、学术诚信排雷与出版级导出工作台。

## 核心能力（v3 全栈重构）

### 1. 投稿前学术诚信防误贴查重（Pre-submission Forensics）
- **本地 8 姿态重复与局部视野重叠扫描**：吸收 ASM / Proofig / Imagetwin (2023–2025) 范式，在浏览器本地实时检测全画布面板间的同源复用、D4 群 8 种几何变换（0° / 90° / 180° / 270° × 水平翻转，基于亮度/对比度不变 ZNCC）以及多区块滑窗局部视野重叠，同时自动豁免合法的荧光拆分单通道对照面板。
- **画布红色虚线预警框**：一键在画布高亮冲突面板对，投稿前阻断无意误贴导致的退修与撤稿风险。

### 2. QUAREP-LiMi 图像伦理与直方图科学工作台
- **实时 256-bin 对数直方图 + 线性 Min/Max 显示窗**：替代黑盒亮度/对比度滑块，严格遵循 *Nature Methods* (2023) QUAREP-LiMi 社区规范；支持 ImageJ 风格的 `自动 0.2%` 与 `复位 0–255`，实时统计死黑（`<=2`）与过曝饱和（`>=253`）像素占比。
- **ImageJ HiLo 红蓝过曝核验帘**：在画布上以可拖动分屏帘实时透视过曝截断（纯红 `#ef233c`）与死黑截断（纯蓝 `#1d4ed8`）区域。
- **对照组公平锁（Matched LUT Lock）**：为 Control / Treated 等对照面板开启公平锁后，组内所有面板严格共享一致的 `Min / Max / Gamma / 色表`，从工具层面杜绝“只调实验组、不调对照组”的科研不端风险。
- **作者核验确认清单与实事求是的 Methods 披露**：提供三项人工确认签认项（色觉/灰度核验、原图本地归档、来源与标尺一致性），仅当自动质检无错无警且作者确认全部勾选时 `provenance.json` 的 `quarepLiMiCompliant` 才标记为 `true`，杜绝工具替作者虚报未完成的科研声明。

### 3. Crameri 科学色表 & 一键荧光单通道拆分
- **感知均匀科学色表（Scientific LUTs）**：内置 Crameri (*Nature Communications* 2020) 与 *PLOS Biology* (2021) 推荐色表：`品红/青 (M/C)`、`单通道灰度`、`Batlow`、`Viridis`、`Cividis`、`Inferno`，并支持直接在面板内绘制带数值刻度的 **Colorbar 色标条**。
- **一键拆荧光单通道组图**：从单张双/多通道荧光图一键新建独立图版（`Ch1 灰度 | Ch2 灰度 | Merge 品红/青`），自动加注角标短签并开启多面板同步 ROI 裁剪。
- **Machado et al. (2009) 色盲与黑白盲审核验**：实时分屏帘预览绿盲（Deuteranopia）、红盲（Protanopia）、蓝盲（Tritanopia）、BT.709 灰度印刷及 HiLo 过曝视图。

### 4. 多图工作簿、跨栏排版与自动视觉吸附旧标尺
- **多图版工作簿（Multi-Figure Tabs）与可拖拽侧栏**：单工程内自由切换、双击重命名与新建多张论文插图（`Fig 1` / `Fig 2 · Split` / `Fig S1`），全局共享素材库与撤销/重做历史栈；左右侧栏支持拖拽改宽、双击复位与一键收起/展开。
- **跨行跨列 Spanning Grid + Smart Layout**：内置 Nature / Science / Cell / IEEE / 国标学位论文物理栏宽与最大页高红线，支持 `colSpan × rowSpan` 跨栏排版与基于有效 DPI 的自动寻优。
- **物理标尺自动吸附 + 4× 放大镜拉线校准**：
  - 自动解析蔡司 SmartSEM (`Tag 34118`)、赛默飞 FEI (`Tag 34682`)、OME-TIFF 与 ImageJ TIFF 物理标尺头；
  - 参考 SEM Scale-Bar Metrology 视觉算法，一键**自动吸附** SEM/STEM 底部纯白水平旧标尺线段，输入真实数值后同步替换为矢量标尺并无损裁去底部黑色仪器栏；
  - 支持 `R` 手动拉线（带 4× 放大镜十字准星）、`Z` 框选局部放大连线（Inset Zoom，自动换算放大倍数与微缩标尺）与 `A` 矢量箭头/方框/显著性文字标注。

### 5. 全格式 100% 本地出版级导出 & 审稿自证包
- **Baseline TIFF 6.0 (`.tif`)**：手写 24-bit RGB 无压缩编码器，标准写入 `XResolution` / `YResolution` (`300` / `600 DPI`) 与 `ResolutionUnit = 2`。
- **印刷级矢量 PDF (`.pdf`)**：按真实毫米建页，标号、标尺、放大连线与矢量标注无损缩放。
- **Illustrator / Inkscape 可编辑分层 SVG (`.svg`)**：物理毫米 `viewBox`，严格拆分为 `#layer-panels`、`#layer-scalebars`、`#layer-insets`、`#layer-annotations`、`#layer-labels` 五大图层。
- **交互式审稿自证包 (`.html`)**：单文件离线网页，内置终稿、图注、QUAREP-LiMi Methods 披露、查重报告，以及每个子图可拖动的**未裁切原始图 vs 处理后图**分屏对比滑块与 `SHA-256` 哈希清单。
- **高分无损 PNG (`.png`) + `provenance.json` (v3) + `.figscale.json` 多图工程存取**。

## 吸收的学术文献与开源项目

- Schmied, C. et al. / QUAREP-LiMi (2023). *Community-developed checklists for publishing images and image analyses*. **Nature Methods**, 20: 1933–1946.
- Crameri, F., Shephard, G. E., & Heron, P. J. (2020). *The misuse of colour in science communication*. **Nature Communications**, 11: 5444.
- Jambor, H. et al. (2021). *Creating clear and informative image-based figures for scientific publications*. **PLOS Biology**, 19(3): e3001161.
- Bik, E. M. et al. & ASM / Proofig / Imagetwin literature (2016–2025) on automated pre-submission image duplication & overlap screening.
- Mazo, G. (2021). *QuickFigures: A toolkit and ImageJ PlugIn to quickly transform microscope images into scientific figures*. **PLOS ONE**, 16(11): e0240280.
- Aigouy, B. & Mirouse, V. (2013). *ScientiFig: a tool to build publication-ready scientific figures*. **Nature Methods**, 10(11): 1048.
- Machado, G. M., Oliveira, M. M., & Fernandes, L. A. F. (2009). *A Physiologically-based Model for Simulation of Color Vision Deficiency*. **IEEE TVCG**, 15(6): 1291–1298.
- Open-source design references: `Pharmaco-OmicsLab/EasyFigAssembler`, `ome/omero-figure`, `QuickFigures`, `ImageJ/Fiji`, `BioInfograph`.

## 本地开发与构建

```bash
npm install
npm run dev
npm run lint
npm test
npm run build
```
