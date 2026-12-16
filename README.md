# 图尺 FigScale v2

纯浏览器本地、零上传防泄密的科研论文多图组图、物理标尺校准与出版级导出工作台。

## 核心能力

- **跨行跨列 Spanning Grid + Smart Layout**：内置 Nature / Science / Cell / IEEE / 国标学位论文物理栏宽与最大页高规则，支持 `colSpan × rowSpan` 非均匀跨栏排版（左 1+右 2、上 1+下 3 等）及基于有效 DPI 与页高红线的自动寻优。
- **精密毫米刻度尺 & 直觉画布工具**：
  - `V` 选择与无损视口平移/缩放 + 多图同步 ROI 裁剪；
  - `R` 画布拉线校准物理标尺（带 4× 实时像素放大镜十字准星），并自动解析蔡司 SmartSEM (`Tag 34118`)、赛默飞 FEI (`Tag 34682`)、OME-TIFF 与 ImageJ TIFF 物理标尺头；
  - `Z` 画布直接框选生成局部放大连线图（Inset Zoom），自动换算并绘制放大框内微缩物理标尺；
  - `A` 画布矢量科研标注（带对比描边的箭头、高亮框、显著性星号与文字标签）。
- **非破坏性线性调节与色盲安全核验**：
  - SEM / TEM 底部黑色仪器信息栏一键检测与无损裁切；
  - 线性亮度、对比度、旋转、反色；
  - Machado et al. (2009) 线性 RGB 色盲模拟 + BT.709 盲审黑白打印预览，配备画布可拖动**分屏对比帘**，并提供红绿荧光**一键转为品红 / 青安全配色**。
- **出版级全格式 100% 本地离线导出**：
  - **Baseline TIFF 6.0 (`.tif`)**：手写 24-bit RGB 无压缩编码器，标准写入 `XResolution` / `YResolution` (`300` / `600 DPI`) 与 `ResolutionUnit = 2`；
  - **印刷级矢量 PDF (`.pdf`)**：按物理毫米建页，标号、标尺、放大连线、箭头与英文/星号文字全矢量输出；
  - **高分无损 PNG (`.png`)**：注入标准 `pHYs` 物理分辨率块；
  - **学术诚信溯源清单 (`provenance.json`)**：记录原图 Web Crypto `SHA-256` 哈希、标尺校准来源与全部非破坏性线性调节参数；
  - 支持单面板导出、中/英期刊图注（Figure Legend）自动生成及 `.figscale.json` 工程存取。

## 遵循学术与开源参考

- Jambor, H. et al. (2021). *Creating clear and informative image-based figures for scientific publications*. **PLOS Biology**, 19(3): e3001161.
- Aigouy, B. & Mirouse, V. (2013). *ScientiFig: a tool to build publication-ready scientific figures*. **Nature Methods**, 10(11): 1048.
- Mazo, G. (2021). *QuickFigures: A toolkit and ImageJ PlugIn to quickly transform microscope images into scientific figures*. **PLOS ONE**, 16(11): e0240280.
- Machado, G. M., Oliveira, M. M., & Fernandes, L. A. F. (2009). *A Physiologically-based Model for Simulation of Color Vision Deficiency*. **IEEE TVCG**, 15(6): 1291–1298.
- Architectural inspiration from open-source projects `Pharmaco-OmicsLab/EasyFigAssembler` and `ome/omero-figure`.

## 本地开发与构建

```bash
npm install
npm run dev
npm run lint
npm run build
```
