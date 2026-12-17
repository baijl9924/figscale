/** 顶部工具栏交互模式 */
export type EditorTool = 'select' | 'calibrate' | 'inset' | 'annotate'

/** 视觉核验模式（Machado 2009 色觉模拟 + BT.709 盲审灰度 + ImageJ HiLo 过曝体检） */
export type VisionMode =
  | 'normal'
  | 'grayscale'
  | 'deuteranopia'
  | 'protanopia'
  | 'tritanopia'
  | 'hilo'

/** 面板填充方式 */
export type FitMode = 'contain' | 'cover'

/** 单通道提取模式（支持 QuickFigures / PLOS Biology 2021 荧光拆通道） */
export type ChannelExtractMode = 'rgb' | 'red' | 'green' | 'blue'

/** 伪彩科学色表（Crameri Nature Communications 2020 + PLOS Biology 2021 品红/青） */
export type ScientificLutId =
  | 'none'
  | 'magenta-cyan'
  | 'grays'
  | 'viridis'
  | 'cividis'
  | 'batlow'
  | 'inferno'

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

/**
 * QUAREP-LiMi (Nature Methods 2023) 合规非破坏性线性调节：
 * - 使用显微镜标准 Min/Max 线性显示窗口（0..255），替代模糊百分比；
 * - gamma 严格默认 1.0（线性），仅用户显式改动时记录并在 Methods 披露中标明；
 * - lutLocked 开启后与同组对照组面板共享完全一致的 Min/Max 与色表参数。
 */
export interface PanelAdjustments {
  /** 线性显示黑场下限（0–254） */
  minVal: number
  /** 线性显示白场上限（1–255） */
  maxVal: number
  /** 线性度（默认 1.0 = 严格线性；非 1.0 触发 QUAREP-LiMi 显式披露提醒） */
  gamma: number
  /** 线性反色 */
  invert: boolean
  /** 正交旋转 */
  rotation: 0 | 90 | 180 | 270
  /** 底部无损裁切高度（原图像素，切除电镜黑栏） */
  cropBottomPx: number
  /** 通道提取模式（用于一键拆荧光单通道灰度图） */
  channelMode: ChannelExtractMode
  /** 科学感知均匀色表 / 色盲安全重映射 */
  lut: ScientificLutId
  /** 是否在面板右侧附带伪彩 Colorbar */
  showColorbar: boolean
  /** 对照组公平锁（Control-Treatment Matched LUT Lock） */
  lutLocked: boolean
}

export function defaultAdjustments(): PanelAdjustments {
  return {
    minVal: 0,
    maxVal: 255,
    gamma: 1,
    invert: false,
    rotation: 0,
    cropBottomPx: 0,
    channelMode: 'rgb',
    lut: 'none',
    showColorbar: false,
    lutLocked: false,
  }
}

export interface PanelScaleBar {
  enabled: boolean
  lengthUM: number
}

export function defaultPanelScaleBar(lengthUM = 10): PanelScaleBar {
  return { enabled: true, lengthUM }
}

export interface PanelSlot {
  id: string
  label: string
  figureId: string | null
  /** 可选顶部短标签（如拆通道生成的 "Nuclei (Ch1)" / "F-actin (Ch2)" / "Merge"） */
  headerTag?: string
  /** 非显微图像（如 Western Blot / 统计图），豁免物理长度标尺校准预警 */
  scaleBarExempt?: boolean
  fit: FitMode
  viewport: PanelViewport
  syncSelected: boolean
  colSpan: number
  rowSpan: number
  scaleBar: PanelScaleBar
  adjustments: PanelAdjustments
}

export interface GridConfig {
  cols: number
  gapMM: number
  marginMM: number
}

export type AspectMode = 'uniform' | 'natural'

export interface LayoutState {
  journalId: string
  widthMM: number
  grid: GridConfig
  aspectMode: AspectMode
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
  /** 可选英文标准名（用于英文 Figure Legend，避免中英文混杂） */
  enName?: string
  width: number
  height: number
  canvas: HTMLCanvasElement
  previewUrl: string
  origin: 'imported' | 'sample'
  note?: string
  umPerPx: number | null
  /** 非显微图像（如 Western Blot 凝胶条带），无需物理长度标尺 */
  nonMicroscopy?: boolean
  calibrationSource?: string
  sha256?: string
  detectedStripPx?: number
}

/* ---------------- 面板标号 ---------------- */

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

/* ---------------- 物理标尺 ---------------- */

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
  xMM: number
  yMM: number
  wMM: number
  connect: boolean
  color: string
  borderMM: number
  showScaleBar: boolean
}

/* ---------------- 科研矢量标注 ---------------- */

export type AnnotationKind = 'arrow' | 'rect' | 'text'

export interface FigureAnnotation {
  id: string
  kind: AnnotationKind
  x1MM: number
  y1MM: number
  x2MM: number
  y2MM: number
  color: string
  strokeMM: number
  outline: boolean
  text?: string
  fontPt?: number
  bold?: boolean
}

/* ---------------- 作者学术诚信核验确认清单 ---------------- */

export interface IntegrityChecklist {
  /** 已完成色盲（Machado 2009）与黑白灰度可读性核验 */
  cvdChecked: boolean
  /** 已本地归档未裁切原始实验图与仪器元数据 */
  rawArchived: boolean
  /** 已人工复核全部面板来源、物理标尺与对照组处理一致性 */
  ethicsVerified: boolean
}

export function defaultIntegrityChecklist(): IntegrityChecklist {
  return {
    cvdChecked: false,
    rawArchived: false,
    ethicsVerified: false,
  }
}

/* ---------------- 多图工程页签（Fig 1 / Fig 2 / Fig S1） ---------------- */

export interface FigureSheet {
  id: string
  title: string
  layout: LayoutState
  panels: PanelSlot[]
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
  annotations: FigureAnnotation[]
  legendText: string
  /** 可选自定义 Methods 披露文稿（持久化于图版，导出时优先使用） */
  methodsText?: string
  checklist: IntegrityChecklist
}

export interface EditorSnapshot {
  sheets: FigureSheet[]
  activeSheetId: string
  /** 与图版同步快照的素材库浅拷贝（保留离屏 canvas 引用，避免清空/删图后撤销丢图） */
  figures?: FigureItem[]
}

export type ExportFormat = 'tiff' | 'png' | 'pdf' | 'svg' | 'html'
