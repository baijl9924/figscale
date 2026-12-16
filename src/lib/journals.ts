export interface JournalPreset {
  id: string
  label: string
  group: string
  /** 物理宽度，mm */
  widthMM: number
}

/** 期刊物理宽度预设，严格按 mm 定义 */
export const JOURNAL_PRESETS: JournalPreset[] = [
  { id: 'nature-1col', label: 'Nature 单栏', group: 'Nature', widthMM: 89 },
  { id: 'nature-2col', label: 'Nature 双栏', group: 'Nature', widthMM: 183 },
  { id: 'science-1col', label: 'Science 单栏', group: 'Science', widthMM: 55 },
  { id: 'science-1.5col', label: 'Science 1.5 栏', group: 'Science', widthMM: 120 },
  { id: 'science-2col', label: 'Science 双栏', group: 'Science', widthMM: 175 },
  { id: 'cell-1col', label: 'Cell 单栏', group: 'Cell', widthMM: 85 },
  { id: 'cell-2col', label: 'Cell 双栏', group: 'Cell', widthMM: 174 },
  { id: 'ieee-2col', label: 'IEEE 双栏', group: 'IEEE', widthMM: 181 },
  { id: 'gb-thesis', label: '国标学位论文', group: '国标学位论文', widthMM: 145 },
  { id: 'custom', label: '自定义宽度', group: '自定义', widthMM: 160 },
]

export const CUSTOM_JOURNAL_ID = 'custom'

export function findJournal(id: string): JournalPreset {
  return JOURNAL_PRESETS.find((j) => j.id === id) ?? JOURNAL_PRESETS[JOURNAL_PRESETS.length - 1]
}

export interface GridPreset {
  id: string
  label: string
  rows: number
  cols: number
}

export const GRID_PRESETS: GridPreset[] = [
  { id: '1x2', label: '1 × 2', rows: 1, cols: 2 },
  { id: '2x1', label: '2 × 1', rows: 2, cols: 1 },
  { id: '2x2', label: '2 × 2', rows: 2, cols: 2 },
  { id: '1x3', label: '1 × 3', rows: 1, cols: 3 },
  { id: '2x3', label: '2 × 3', rows: 2, cols: 3 },
]

export interface AspectPreset {
  id: string
  label: string
  value: number
}

export const ASPECT_PRESETS: AspectPreset[] = [
  { id: '4:3', label: '4 : 3', value: 4 / 3 },
  { id: '3:2', label: '3 : 2', value: 3 / 2 },
  { id: '1:1', label: '1 : 1', value: 1 },
  { id: '16:9', label: '16 : 9', value: 16 / 9 },
  { id: 'golden', label: '黄金比', value: 1.618 },
]
