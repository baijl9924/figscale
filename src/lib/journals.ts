export interface JournalPreset {
  id: string
  label: string
  enLabel: string
  group: string
  /** 物理宽度 mm */
  widthMM: number
  /** 期刊单页允许最大高度 mm（源自各刊官方投稿指南与 EasyFigAssembler journal_rules.json） */
  maxHeightMM: number
  /** 终稿最小建议字号 pt */
  minFontPt: number
  /** 最小半色调/显微图分辨率 dpi */
  minDpi: number
}

export const JOURNAL_PRESETS: JournalPreset[] = [
  { id: 'nature-1col', label: 'Nature 单栏', enLabel: 'Nature single-column', group: 'Nature', widthMM: 89, maxHeightMM: 185, minFontPt: 7, minDpi: 300 },
  { id: 'nature-2col', label: 'Nature 双栏', enLabel: 'Nature double-column', group: 'Nature', widthMM: 183, maxHeightMM: 185, minFontPt: 7, minDpi: 300 },
  { id: 'science-1col', label: 'Science 单栏', enLabel: 'Science single-column', group: 'Science', widthMM: 55, maxHeightMM: 230, minFontPt: 6, minDpi: 300 },
  { id: 'science-1.5col', label: 'Science 1.5 栏', enLabel: 'Science 1.5-column', group: 'Science', widthMM: 120, maxHeightMM: 230, minFontPt: 6, minDpi: 300 },
  { id: 'science-2col', label: 'Science 双栏', enLabel: 'Science double-column', group: 'Science', widthMM: 175, maxHeightMM: 230, minFontPt: 6, minDpi: 300 },
  { id: 'cell-1col', label: 'Cell 单栏', enLabel: 'Cell single-column', group: 'Cell', widthMM: 85, maxHeightMM: 225, minFontPt: 6, minDpi: 300 },
  { id: 'cell-2col', label: 'Cell 双栏', enLabel: 'Cell double-column', group: 'Cell', widthMM: 174, maxHeightMM: 225, minFontPt: 6, minDpi: 300 },
  { id: 'ieee-2col', label: 'IEEE 双栏', enLabel: 'IEEE double-column', group: 'IEEE', widthMM: 181, maxHeightMM: 235, minFontPt: 7, minDpi: 300 },
  { id: 'gb-thesis', label: '国标学位论文', enLabel: 'GB thesis standard', group: '学位论文', widthMM: 145, maxHeightMM: 210, minFontPt: 7.5, minDpi: 300 },
  { id: 'custom', label: '自定义宽度', enLabel: 'custom physical', group: '自定义', widthMM: 160, maxHeightMM: 240, minFontPt: 6, minDpi: 300 },
]

export const CUSTOM_JOURNAL_ID = 'custom'

export function findJournal(id: string): JournalPreset {
  return JOURNAL_PRESETS.find((j) => j.id === id) ?? JOURNAL_PRESETS[JOURNAL_PRESETS.length - 1]
}

export interface SpanningLayoutTemplate {
  id: string
  label: string
  subtitle: string
  cols: number
  /** 每个面板的 (colSpan, rowSpan) 模板 */
  slots: Array<{ colSpan: number; rowSpan: number }>
}

/**
 * 出版级多图版式库：包含常规等分网格与顶刊高频非均匀跨栏版式（借鉴 EasyFigAssembler Spanning Grid）。
 */
export const LAYOUT_TEMPLATES: SpanningLayoutTemplate[] = [
  {
    id: '2x2',
    label: '2 × 2',
    subtitle: '经典四联图',
    cols: 2,
    slots: [
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
    ],
  },
  {
    id: 'hero-left-3',
    label: '左 1 + 右 2',
    subtitle: '主图跨行焦点',
    cols: 3,
    slots: [
      { colSpan: 2, rowSpan: 2 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
    ],
  },
  {
    id: 'hero-top-4',
    label: '上 1 + 下 3',
    subtitle: '宽幅通栏 + 三联',
    cols: 3,
    slots: [
      { colSpan: 3, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
    ],
  },
  {
    id: '1x2',
    label: '1 × 2',
    subtitle: '双图对照',
    cols: 2,
    slots: [
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
    ],
  },
  {
    id: '1x3',
    label: '1 × 3',
    subtitle: '三联横排',
    cols: 3,
    slots: [
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
    ],
  },
  {
    id: 'hero-left-5',
    label: '左 1 + 右 4',
    subtitle: '全景 + 局部对比',
    cols: 4,
    slots: [
      { colSpan: 2, rowSpan: 2 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
    ],
  },
  {
    id: '2x3',
    label: '2 × 3',
    subtitle: '六联矩阵',
    cols: 3,
    slots: [
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
    ],
  },
  {
    id: '2x1',
    label: '2 × 1',
    subtitle: '双图纵排',
    cols: 1,
    slots: [
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
    ],
  },
]

export interface AspectPreset {
  id: string
  label: string
  value: number
}

export const ASPECT_PRESETS: AspectPreset[] = [
  { id: '4:3', label: '4:3', value: 4 / 3 },
  { id: '3:2', label: '3:2', value: 3 / 2 },
  { id: '1:1', label: '1:1', value: 1 },
  { id: '16:9', label: '16:9', value: 16 / 9 },
]
