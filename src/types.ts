/** 顶部工具栏交互模式 */
export type EditorTool = 'select' | 'calibrate' | 'inset' | 'annotate'

/** 视觉核验模式（Machado 2009 色觉模型 + BT.709 灰度盲审） */
export type VisionMode = 'normal' | 'grayscale' | 'deuteranopia' | 'protanopia' | 'tritanopia'

/** 面板填充方式 */
export type FitMode = 'contain' | 'cover'

/**
 * 面板无损视口：以归一化源图坐标描述，保证分辨率无关且可跨面板精确同步。
 * zoom 相对适配基线，1 = 100%，5 = 500%。
 */
export interface PanelViewport {
  zoom: number
  cx: number
  cy: number
}

export function defaultViewport(): PanelViewport {
  return { zoom: 1, cx: 0.5, cy: 0.5 }
}

export const MIN_VIEWPORT_ZOOM = 1
export const MAX_VIEWPORT_ZOOM = 5

/** 非破坏性线性光学调节（严守科研伦理：只做全局线性调节，不修改原始像素） */
export interface PanelAdjustments {
  /** 亮度百分比，默认 100（50–180） */
  brightness: number
  /** 对比度百分比，默认 100（50–200） */
  contrast: number
  /** 线性反色（常用于凝胶/电镜暗亮转换） */
  invert: boolean
  /** 正交旋转角度 */
  rotation: 0 | 90 | 180 | 270
  /** 底部无损裁切高度（原图像素），用于切除 SEM/TEM 仪器底部黑色信息栏 */
  cropBottomPx: number
  /** 色盲安全伪彩重映射（PLOS Biology 2021：红绿荧光一键转品红+青） */
  cvdRemap: 'none' | 'magenta-cyan'
}

export function defaultAdjustments(): PanelAdjustments {
  return {
    brightness: 100,
    contrast: 100,
    invert: false,
    rotation: 0,
    cropBottomPx: 0,
    cvdRemap: 'none',
  }
}

/** 单个面板的标尺配置 */
export interface PanelScaleBar {
  enabled: boolean
  /** 标尺代表的真实物理长度（µm） */
  lengthUM: number
}

export function defaultPanelScaleBar(lengthUM = 10): PanelScaleBar {
  return { enabled: true, lengthUM }
}

/** 画布上的单个面板槽位（支持跨行跨列 Spanning Grid） */
export interface PanelSlot {
  id: string
  /** 基准小写标号 a, b, c ... */
  label: string
  figureId: string | null
  fit: FitMode
  viewport: PanelViewport
  syncSelected: boolean
  /** 跨列数（1..4），参考 EasyFigAssembler layoutSpanningGrid */
  colSpan: number
  /** 跨行数（1..3） */
  rowSpan: number
  /** 物理标尺 */
  scaleBar: PanelScaleBar
  /** 非破坏性线性调节 */
  adjustments: PanelAdjustments
}

export interface GridConfig {
  cols: number
  /** 面板间距 mm */
  gapMM: number
  /** 画布四周留白 mm */
  marginMM: number
}

export type AspectMode = 'uniform' | 'natural'

export interface LayoutState {
  journalId: string
  /** 印刷物理宽度 mm */
  widthMM: number
  grid: GridConfig
  /** uniform 统一面板比例；natural 按源图自然宽高比自适应行高 */
  aspectMode: AspectMode
  /** 统一比例模式下的单元格宽高比 */
  panelAspect: number
}

export interface MmRect {
  x: number
  y: number
  w: number
  h: number
}

export interface GridPlacement {
  row: number
  col: number
  rowSpan: number
  colSpan: number
}

export interface ComputedLayout {
  canvasW: number
  canvasH: number
  colWidthMM: number
  rows: number
  rects: MmRect[]
  placements: GridPlacement[]
}

export interface FigureItem {
  id: string
  name: string
  width: number
  height: number
  /** 原始全分辨率离屏画布，永不修改 */
  canvas: HTMLCanvasElement
  previewUrl: string
  origin: 'imported' | 'sample'
  note?: string
  /** 物理校准：每源像素对应的微米数（µm/px） */
  umPerPx: number | null
  /** 校准来源描述（如 TIFF Tag 34118 / 画布拉线校准 / 演示预设） */
  calibrationSource?: string
  /** 原始字节 SHA-256 哈希（用于学术诚信 provenance.json） */
  sha256?: string
  /** 预检测的底部黑条像素高度 */
  detectedStripPx?: number
}

/* ---------------- 面板标号（锁定印刷磅值） ---------------- */

export type LabelStyle = 'lower' | 'upper' | 'paren' | 'upper-paren'
export type LabelFont = 'Arial' | 'Helvetica' | 'Times New Roman'
export type LabelAnchor = 'outside' | 'inside-tl' | 'inside-bl'
export type LabelBackdrop = 'none' | 'white' | 'black'

export interface LabelConfig {
  enabled: boolean
  style: LabelStyle
  font: LabelFont
  sizePt: number
  bold: boolean
  anchor: LabelAnchor
  color: string
  backdrop: LabelBackdrop
}

export function defaultLabelConfig(): LabelConfig {
  return {
    enabled: true,
    style: 'lower',
    font: 'Arial',
    sizePt: 8,
    bold: true,
    anchor: 'inside-tl',
    color: '#111111',
    backdrop: 'white',
  }
}

/* ---------------- 物理标尺（Scale Bar） ---------------- */

export type ScaleBarPosition = 'tl' | 'tr' | 'bl' | 'br'
export type PhysicalUnit = 'nm' | 'µm' | 'mm'

export interface ScaleBarConfig {
  enabled: boolean
  thicknessMM: number
  color: string
  outline: boolean
  showLabel: boolean
  fontPt: number
  font: LabelFont
  bold: boolean
  position: ScaleBarPosition
  padMM: number
}

export function defaultScaleBarConfig(): ScaleBarConfig {
  return {
    enabled: true,
    thicknessMM: 0.45,
    color: '#ffffff',
    outline: true,
    showLabel: true,
    fontPt: 7.5,
    font: 'Arial',
    bold: true,
    position: 'br',
    padMM: 2,
  }
}

/* ---------------- 局部放大连线框（Inset Zoom） ---------------- */

/** ROI：在当前处理后（裁黑条/旋转后）源图中的归一化矩形（0..1） */
export interface InsetRoi {
  x: number
  y: number
  w: number
  h: number
}

export interface InsetBox {
  id: string
  sourcePanelId: string
  roi: InsetRoi
  /** 放大框在画布上的左上角与宽度（mm），高度严格按 ROI 源图比例锁定 */
  xMM: number
  yMM: number
  wMM: number
  connect: boolean
  color: string
  borderMM: number
  /** 在放大框内自动绘制按放大倍率换算的微缩物理标尺 */
  showScaleBar: boolean
}

/* ---------------- 科研矢量标注（按 mm / pt 存储，导出矢量 PDF 无损） ---------------- */

export type AnnotationKind = 'arrow' | 'rect' | 'text'

export interface FigureAnnotation {
  id: string
  kind: AnnotationKind
  /** 起点 / 左上角（画布 mm） */
  x1MM: number
  y1MM: number
  /** 终点 / 右下角（画布 mm；text 类型仅用 x1MM/y1MM） */
  x2MM: number
  y2MM: number
  color: string
  strokeMM: number
  outline: boolean
  text?: string
  fontPt?: number
  bold?: boolean
}

/* ---------------- 撤销/重做历史快照 ---------------- */

export interface EditorSnapshot {
  layout: LayoutState
  panels: PanelSlot[]
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
  annotations: FigureAnnotation[]
  legendText: string
}

export type ExportFormat = 'tiff' | 'png' | 'pdf'
