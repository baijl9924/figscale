import type {
  ComputedLayout,
  FigureItem,
  InsetBox,
  LabelConfig,
  LayoutState,
  PanelSlot,
  ScaleBarConfig,
} from '../types'
import { insetEffectiveDpi, panelEffectiveDpi, round1 } from './geometry'
import { getProcessedCanvas, hasActiveAdjustments } from './imageProcessing'
import { insetMiniScaleBar, magnificationOf, roiPaperMM } from './inset'
import { findJournal } from './journals'
import { formatLabel } from './labels'
import { formatPhysicalLength } from './scalebar'
import { detectRedGreenConflict } from './vision'

export type CheckSeverity = 'ok' | 'warn' | 'error'

export interface QualityAction {
  type: 'fix-cvd' | 'crop-strip'
  panelId: string
  label: string
}

export interface QualityItem {
  id: string
  severity: CheckSeverity
  category: string
  title: string
  detail: string
  action?: QualityAction
}

export interface QualityReport {
  items: QualityItem[]
  errorCount: number
  warnCount: number
  passCount: number
  minPanelDpi: number | null
}

/**
 * 6 维出版级投稿质检引擎（综合 EasyFigAssembler quality.js + PLOS Biology 2021 规范）：
 * 1. 真实有效 DPI（含黑条裁切、视口缩放 zoom 与 Inset 放大框！）
 * 2. 红绿色盲通道像素冲突检测（提供一键无损转「品红/青」修复动作）
 * 3. 电镜仪器黑条残留检测（提供一键自动裁切动作）
 * 4. 物理标尺完整性
 * 5. 期刊物理尺寸（宽度 & 最大页高 maxHeightMM）
 * 6. 终稿字号下限（对比期刊 minFontPt）
 */
export function runQualityAudit(params: {
  layout: LayoutState
  computed: ComputedLayout
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
}): QualityReport {
  const { layout, computed, panels, figureMap, labelConfig, scaleBarConfig, insets } = params
  const journal = findJournal(layout.journalId)
  const items: QualityItem[] = []

  // 1) 真实有效 DPI（面板 + 局部放大框）
  let worstDpi = Number.POSITIVE_INFINITY
  let worstTarget = ''
  let worstNeedPx = ''

  panels.forEach((panel, idx) => {
    const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
    const rect = computed.rects[idx]
    if (!fig || !rect) return
    const res = panelEffectiveDpi(panel, fig, rect)
    if (res.dpi < worstDpi) {
      worstDpi = res.dpi
      worstTarget = `面板 ${formatLabel(panel.label, labelConfig.style)}（${fig.name}${panel.viewport.zoom > 1.01 ? `，放大 ${Math.round(panel.viewport.zoom * 100)}%` : ''}）`
      const needW = Math.round((res.drawnWMM / 25.4) * journal.minDpi)
      worstNeedPx = `${needW} px`
    }
  })

  for (const inset of insets) {
    const pIdx = panels.findIndex((p) => p.id === inset.sourcePanelId)
    if (pIdx < 0) continue
    const panel = panels[pIdx]
    const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!fig) continue
    const dpi = insetEffectiveDpi(inset, fig, panel.adjustments)
    if (dpi < worstDpi) {
      worstDpi = dpi
      worstTarget = `面板 ${formatLabel(panel.label, labelConfig.style)} 的局部放大框`
      worstNeedPx = `${Math.round((inset.wMM / 25.4) * journal.minDpi)} px`
    }
  }

  if (Number.isFinite(worstDpi)) {
    const rounded = Math.round(worstDpi)
    if (worstDpi >= journal.minDpi) {
      items.push({
        id: 'dpi',
        severity: 'ok',
        category: '分辨率',
        title: `最低有效分辨率 ${rounded} dpi（已计入视口缩放）`,
        detail: `所有面板与放大框均满足 ${journal.label} 的 ${journal.minDpi} dpi 印刷底线。`,
      })
    } else if (worstDpi >= 200) {
      items.push({
        id: 'dpi',
        severity: 'warn',
        category: '分辨率',
        title: `有效分辨率偏低：${rounded} dpi`,
        detail: `${worstTarget} 低于 ${journal.minDpi} dpi，建议缩小面板/放大倍率或换 ≥ ${worstNeedPx} 宽原图。`,
      })
    } else {
      items.push({
        id: 'dpi',
        severity: 'error',
        category: '分辨率',
        title: `有效分辨率严重不足：${rounded} dpi`,
        detail: `${worstTarget} 印刷将出现明显马赛克（该打印宽需至少 ${worstNeedPx} 像素）。`,
      })
    }
  }

  // 2) 红绿色盲冲突扫描（带一键修复）
  const conflictPanels: Array<{ panel: PanelSlot; fig: FigureItem }> = []
  for (const panel of panels) {
    const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!fig) continue
    const processed = getProcessedCanvas(fig, panel.adjustments)
    const scan = detectRedGreenConflict(processed)
    if (scan.hasRedGreenConflict) {
      conflictPanels.push({ panel, fig })
    }
  }

  if (conflictPanels.length > 0) {
    for (const { panel, fig } of conflictPanels) {
      items.push({
        id: `cvd-${panel.id}`,
        severity: 'warn',
        category: '色觉无障碍',
        title: `面板 ${formatLabel(panel.label, labelConfig.style)} 存在红绿通道冲突`,
        detail: `「${fig.name}」同时含高饱和红/绿信号，绿盲读者无法区分（PLOS Biology 2021）。`,
        action: {
          type: 'fix-cvd',
          panelId: panel.id,
          label: '一键转品红 / 青安全配色',
        },
      })
    }
  } else if (panels.some((p) => p.figureId)) {
    items.push({
      id: 'cvd-ok',
      severity: 'ok',
      category: '色觉无障碍',
      title: '未检测到红绿色盲通道冲突',
      detail: '已对全部面板完成像素级红/绿共存扫描，可配合顶栏「分屏对比帘」复核。',
    })
  }

  // 3) 电镜仪器底部黑条提醒（带一键裁切）
  for (const panel of panels) {
    const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!fig) continue
    if ((fig.detectedStripPx ?? 0) >= 24 && panel.adjustments.cropBottomPx === 0) {
      items.push({
        id: `strip-${panel.id}`,
        severity: 'warn',
        category: '仪器黑条',
        title: `面板 ${formatLabel(panel.label, labelConfig.style)} 底部检测到 ${fig.detectedStripPx}px 仪器黑栏`,
        detail: `建议无损裁切掉底部原始电镜黑条，改用统一的出版级矢量物理标尺。`,
        action: {
          type: 'crop-strip',
          panelId: panel.id,
          label: `一键裁切底部 ${fig.detectedStripPx}px`,
        },
      })
    }
  }

  // 4) 期刊物理尺寸与最大页高红线
  if (computed.canvasH > journal.maxHeightMM) {
    items.push({
      id: 'height',
      severity: 'error',
      category: '期刊红线',
      title: `画布总高 ${round1(computed.canvasH)}mm 超出 ${journal.label} 上限`,
      detail: `该刊允许单页最大高度 ${journal.maxHeightMM}mm，建议增加列数或使用「智能寻优排版」。`,
    })
  } else {
    items.push({
      id: 'dim',
      severity: 'ok',
      category: '期刊红线',
      title: `物理尺寸 ${round1(computed.canvasW)} × ${round1(computed.canvasH)} mm 合规`,
      detail: `严格匹配 ${journal.label} 栏宽，高度在 ${journal.maxHeightMM}mm 限值内。`,
    })
  }

  // 5) 物理标尺与终稿字号核验
  const uncalibrated = panels.filter((p) => {
    const f = p.figureId ? figureMap.get(p.figureId) : undefined
    return f && !f.umPerPx
  })
  if (uncalibrated.length > 0) {
    items.push({
      id: 'scalebar',
      severity: 'warn',
      category: '物理标尺',
      title: `${uncalibrated.length} 个面板尚未校准物理标尺`,
      detail: `如属显微/组织图像，请按快捷键 R 在原图旧标尺上拉线校准。`,
    })
  } else if (panels.some((p) => p.figureId)) {
    items.push({
      id: 'scalebar-ok',
      severity: 'ok',
      category: '物理标尺',
      title: '全部已载入面板均已完成物理校准',
      detail: scaleBarConfig.enabled ? '标尺随面板缩放与 Inset 倍率自动保持真实物理长度。' : '当前全局标尺处于隐藏状态。',
    })
  }

  const minUsedPt = Math.min(
    labelConfig.enabled ? labelConfig.sizePt : 99,
    scaleBarConfig.enabled && scaleBarConfig.showLabel ? scaleBarConfig.fontPt : 99,
  )
  if (minUsedPt < journal.minFontPt) {
    items.push({
      id: 'font',
      severity: 'warn',
      category: '印刷字号',
      title: `最小字号 ${minUsedPt}pt 低于 ${journal.label} 建议（${journal.minFontPt}pt）`,
      detail: '缩小排版后小字号可能难以辨认，建议在「排版」标签中调大至建议磅值以上。',
    })
  }

  const emptyCount = panels.filter((p) => !p.figureId || !figureMap.has(p.figureId)).length
  if (emptyCount > 0) {
    items.push({
      id: 'empty',
      severity: 'warn',
      category: '版面',
      title: `仍有 ${emptyCount} 个空面板槽位`,
      detail: '请置入实验图或删除多余空槽，避免导出后留下大片空白。',
    })
  }

  // 统计非破坏性调节记录提示
  const adjustedCount = panels.filter((p) => p.figureId && hasActiveAdjustments(p.adjustments)).length
  if (adjustedCount > 0) {
    items.push({
      id: 'integrity',
      severity: 'ok',
      category: '学术诚信',
      title: `${adjustedCount} 个面板含全局线性光学/无损裁切调节`,
      detail: '所有参数均非破坏性记录，导出时可附带含原图 SHA-256 的 provenance.json 溯源清单。',
    })
  }

  return {
    items,
    errorCount: items.filter((i) => i.severity === 'error').length,
    warnCount: items.filter((i) => i.severity === 'warn').length,
    passCount: items.filter((i) => i.severity === 'ok').length,
    minPanelDpi: Number.isFinite(worstDpi) ? Math.round(worstDpi) : null,
  }
}

/** 一键根据当前画布状态自动生成符合期刊规范的中/英文图注草稿（Figure Legend） */
export function generateFigureLegend(params: {
  lang: 'en' | 'zh'
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  computed: ComputedLayout
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
}): string {
  const { lang, panels, figureMap, computed, labelConfig, scaleBarConfig, insets } = params
  const filled = panels
    .map((p, idx) => ({ panel: p, idx, fig: p.figureId ? figureMap.get(p.figureId) : undefined }))
    .filter((x): x is { panel: PanelSlot; idx: number; fig: FigureItem } => Boolean(x.fig))

  if (filled.length === 0) {
    return lang === 'en' ? 'Figure 1. (No panels loaded yet.)' : '图 1.（尚未载入实验图片）'
  }

  const descParts: string[] = []
  const scaleParts: string[] = []

  for (const { panel, idx, fig } of filled) {
    const tag = formatLabel(panel.label, labelConfig.style)
    const remapNote =
      panel.adjustments.cvdRemap === 'magenta-cyan'
        ? lang === 'en'
          ? ' (colorblind-safe magenta/cyan LUT)'
          : '（已转为品红/青色盲安全伪彩）'
        : ''
    descParts.push(lang === 'en' ? `(${tag}) ${fig.name}${remapNote}` : `${tag}，${fig.name}${remapNote}`)

    if (scaleBarConfig.enabled && panel.scaleBar.enabled && fig.umPerPx) {
      scaleParts.push(`${tag}, ${formatPhysicalLength(panel.scaleBar.lengthUM)}`)
    }

    const panelInsets = insets.filter((ins) => ins.sourcePanelId === panel.id)
    for (const ins of panelInsets) {
      const rect = computed.rects[idx]
      if (!rect) continue
      const roi = roiPaperMM(
        { rect, figure: fig, fit: panel.fit, viewport: panel.viewport, adjustments: panel.adjustments },
        ins.roi,
      )
      const mag = magnificationOf(ins.wMM, roi.w)
      const mini = insetMiniScaleBar(ins, fig, panel.adjustments)
      if (lang === 'en') {
        descParts.push(
          `magnified inset of (${tag}) (${mag.toFixed(1)}×${mini ? `, scale bar: ${formatPhysicalLength(mini.lengthUM)}` : ''})`,
        )
      } else {
        descParts.push(
          `${tag} 局部放大视图（${mag.toFixed(1)}×${mini ? `，标尺 ${formatPhysicalLength(mini.lengthUM)}` : ''}）`,
        )
      }
    }
  }

  if (lang === 'en') {
    const scaleSentence = scaleParts.length > 0 ? ` Scale bars: ${scaleParts.join('; ')}.` : ''
    return `Figure 1. Representative multi-panel characterization. ${descParts.join('; ')}.${scaleSentence}`
  }

  const scaleSentence = scaleParts.length > 0 ? ` 比例尺：${scaleParts.join('；')}。` : ''
  return `图 1  多面板显微与表征组图。${descParts.join('；')}。${scaleSentence}`
}
