/** 画布上一次可拖放的面板槽位 */
export interface PanelSlot {
  id: string
  /** 面板标号：a, b, c ... z, aa（基准小写，渲染时按全局风格格式化） */
  label: string
  /** 关联的图片；null 表示空面板 */
  figureId: string | null
  /** 填充方式：cover 裁切铺满 / contain 完整不裁切 */
  fit: FitMode
  /** 无损视口：源图始终完整保留，此仅描述显示窗口 */
  viewport: PanelViewport
  /** 是否已加入同步裁剪组（Sync ROI） */
  syncSelected: boolean
  /** 该面板的物理标尺（长度随放大倍率变化，印刷长度自动换算） */
  scaleBar: PanelScaleBar
}

export type FitMode = 'contain' | 'cover'

/**
 * 面板视口：以归一化源图坐标描述，保证分辨率无关且可跨面板精确同步。
 * zoom 相对「适配」基线，1 = 100%（完整适配），5 = 500%。
 */
export interface PanelViewport {
  zoom: number
  /** 视口中心在源图中的归一化坐标，0.5 = 图像中心 */
  cx: number
  cy: number
}

/** 新建视口（避免共享引用） */
export function defaultViewport(): PanelViewport {
  return { zoom: 1, cx: 0.5, cy: 0.5 }
}

export const MIN_VIEWPORT_ZOOM = 1
export const MAX_VIEWPORT_ZOOM = 5

/** 面板比例（宽 / 高） */
export interface GridConfig {
  rows: number
  cols: number
  /** 面板之间的间距，mm */
  gapMM: number
  /** 画布四周留白，mm */
  marginMM: number
}

export interface LayoutState {
  /** 期刊预设 id，'custom' 表示自定义宽度 */
  journalId: string
  /** 印刷物理宽度，mm（严格按 mm 定义） */
  widthMM: number
  grid: GridConfig
  /** 面板宽高比 */
  panelAspect: number
}

/** 单位为 mm 的矩形 */
export interface MmRect {
  x: number
  y: number
  w: number
  h: number
}

export interface ComputedLayout {
  /** 画布物理宽度 mm */
  canvasW: number
  /** 画布物理高度 mm（由网格与面板比例推导） */
  canvasH: number
  /** 单个面板宽度 mm */
  panelW: number
  /** 单个面板高度 mm */
  panelH: number
  /** 各面板在画布中的 mm 位置 */
  rects: MmRect[]
}

export interface FigureItem {
  id: string
  name: string
  /** 原始像素宽 */
  width: number
  /** 原始像素高 */
  height: number
  /** 离屏画布，保留全分辨率位图用于印刷级绘制 */
  canvas: HTMLCanvasElement
  /** 缩略图 data URL（用于左栏图库） */
  previewUrl: string
  origin: 'imported' | 'sample'
  /** 来源备注，例如 "SEM · 标尺 10 µm" */
  note?: string
  /** 物理校准：每源像素代表的物理长度（µm/px）；null 表示尚未校准 */
  umPerPx: number | null
}

/* ---------------- 面板标号（锁定印刷磅值） ---------------- */

export type LabelStyle = 'lower' | 'upper' | 'paren'
export type LabelFont = 'Arial' | 'Helvetica' | 'Times New Roman'
export type LabelAnchor = 'outside' | 'inside-tl' | 'inside-bl'
export type LabelBackdrop = 'none' | 'white' | 'black'

export interface LabelConfig {
  enabled: boolean
  style: LabelStyle
  font: LabelFont
  /** 物理字号 pt（6–12，默认 8），严格按 pt→mm 比例渲染 */
  sizePt: number
  bold: boolean
  anchor: LabelAnchor
  /** 文字颜色 */
  color: string
  /** 可选衬底：纯白 / 黑半透明 */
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
    backdrop: 'none',
  }
}

/* ---------------- 物理标尺（Scale Bar） ---------------- */

/** 标尺锚定在面板的哪个角 */
export type ScaleBarPosition = 'tl' | 'tr' | 'bl' | 'br'

/** 物理长度单位 */
export type PhysicalUnit = 'nm' | 'µm' | 'mm'

/**
 * 全局标尺外观配置。
 * 线宽 / 内边距按物理 mm 设定，字号按 pt 设定，
 * 因此同一标尺在任意面板尺寸与单栏 / 双栏下印刷尺寸严格一致。
 */
export interface ScaleBarConfig {
  enabled: boolean
  /** 标尺线宽，物理 mm */
  thicknessMM: number
  /** 标尺与文字颜色 */
  color: string
  /** 在深浅背景上都可读：为标尺描一圈对比色 */
  outline: boolean
  /** 是否显示长度文字（如 "10 µm"） */
  showLabel: boolean
  /** 文字字号 pt */
  fontPt: number
  font: LabelFont
  bold: boolean
  position: ScaleBarPosition
  /** 标尺距面板内边缘，mm */
  padMM: number
}

export function defaultScaleBarConfig(): ScaleBarConfig {
  return {
    enabled: true,
    thicknessMM: 0.4,
    color: '#ffffff',
    outline: true,
    showLabel: true,
    fontPt: 8,
    font: 'Arial',
    bold: true,
    position: 'br',
    padMM: 1.8,
  }
}

/** 单个面板的标尺：只定义「代表的物理长度」，实际印刷长度由校准与放大倍率推导 */
export interface PanelScaleBar {
  enabled: boolean
  /** 标尺代表的真实物理长度，µm */
  lengthUM: number
}

export function defaultPanelScaleBar(lengthUM = 10): PanelScaleBar {
  return { enabled: true, lengthUM }
}

/* ---------------- 局部放大连线框（Inset Zoom） ---------------- */

/** ROI：源图归一化矩形（0..1） */
export interface InsetRoi {
  x: number
  y: number
  w: number
  h: number
}

/**
 * 局部放大连线框：把某个源面板中一块 ROI 放大后，画在画布上另一处，
 * 并用折线把 ROI 与该放大框相连（QuickFigures Inset Tool 范式）。
 * 高度由 ROI 源图比例锁定（hMM = wMM × ROI 源图高宽比），绝不拉伸。
 */
export interface InsetBox {
  id: string
  /** 被放大的源面板 id */
  sourcePanelId: string
  /** ROI 在源图中的归一化矩形 */
  roi: InsetRoi
  /** 放大框在画布上的左上角与宽度，mm */
  xMM: number
  yMM: number
  wMM: number
  /** 是否绘制连接折线 */
  connect: boolean
  color: string
  /** 放大框边框线宽，mm */
  borderMM: number
}
