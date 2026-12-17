import type {
  ComputedLayout,
  FigureItem,
  InsetBox,
  IntegrityChecklist,
  LabelConfig,
  LayoutState,
  PanelSlot,
  ScaleBarConfig,
} from '../types'
import { defaultIntegrityChecklist } from '../types'
import { SCIENTIFIC_LUTS } from './colormaps'
import { scanPanelDuplications, type DuplicationMatch } from './forensics'
import { insetEffectiveDpi, panelEffectiveDpi, round1 } from './geometry'
import { computePanelHistogram, getProcessedCanvas, hasActiveAdjustments } from './imageProcessing'
import { insetMiniScaleBar, magnificationOf, roiPaperMM } from './inset'
import { findJournal } from './journals'
import { formatLabel } from './labels'
import { formatPhysicalLength } from './scalebar'
import { detectRedGreenConflict } from './vision'

export type CheckSeverity = 'ok' | 'warn' | 'error'

export interface QualityAction {
  type: 'fix-cvd' | 'crop-strip' | 'highlight-dup' | 'open-hilo' | 'split-channels'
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
  duplications: DuplicationMatch[]
  errorCount: number
  warnCount: number
  passCount: number
  minPanelDpi: number | null
}

/**
 * 8 维出版级与学术诚信实时质检引擎：
 * 1. 投稿前防 PubPeer 误贴查重（ASM / Proofig / Imagetwin 2023–2025：8 姿态旋转/翻转 + 局部视野重叠）
 * 2. 真实有效 DPI（含黑条裁切、视口缩放 zoom 与 Inset 放大框）
 * 3. QUAREP-LiMi 过曝/饱和截断检测 + 非线性 Gamma 显式披露检查（Nature Methods 2023）
 * 4. 红绿色盲通道像素冲突检测（提供一键品红/青安全配色 + 一键拆通道）
 * 5. 电镜仪器底部黑条检测
 * 6. 期刊物理尺寸与最大页高红线
 * 7. 物理标尺完整性
 * 8. 终稿字号下限与对照组公平锁（Matched LUT Lock）核验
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

  // 1) 本地防误贴重复与视野重叠查重（Proofig / Imagetwin 范式）
  const duplications = scanPanelDuplications(panels, figureMap, computed.rects)
  if (duplications.length > 0) {
    for (const dup of duplications) {
      const pct = Math.round(dup.similarity * 100)
      items.push({
        id: dup.id,
        severity: 'error',
        category: '学术诚信查重',
        title: `疑似误贴重复：面板 ${formatLabel(dup.panelALabel, labelConfig.style)} ↔ ${formatLabel(dup.panelBLabel, labelConfig.style)}（${pct}%）`,
        detail: `${dup.transform}。投稿前请核对对照组/处理组是否错贴同一视野（ASM 实证约 3.9% 论文因无意重复贴图被退修）。`,
        action: {
          type: 'highlight-dup',
          panelId: dup.panelAId,
          label: '在画布高亮冲突面板',
        },
      })
    }
  } else if (panels.filter((p) => p.figureId).length >= 2) {
    items.push({
      id: 'dup-ok',
      severity: 'ok',
      category: '学术诚信查重',
      title: '通过本地防误贴查重（8 姿态 + 局部重叠）',
      detail: '已完成全画布 0°/90°/180°/270°/镜像及滑窗视野重叠扫描，未发现重复复用面板。',
    })
  }

  // 2) 真实有效 DPI（面板 + 局部放大框）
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
      worstNeedPx = `${Math.round((res.drawnWMM / 25.4) * journal.minDpi)} px`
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
        detail: `全部面板与放大框均达到 ${journal.label} 的 ${journal.minDpi} dpi 印刷底线。`,
      })
    } else if (worstDpi >= 200) {
      items.push({
        id: 'dpi',
        severity: 'warn',
        category: '分辨率',
        title: `有效分辨率偏低：${rounded} dpi`,
        detail: `${worstTarget} 低于 ${journal.minDpi} dpi，建议缩小面板/放大倍率或换 ≥ ${worstNeedPx} 原图。`,
      })
    } else {
      items.push({
        id: 'dpi',
        severity: 'error',
        category: '分辨率',
        title: `有效分辨率严重不足：${rounded} dpi`,
        detail: `${worstTarget} 印刷将出现明显锯齿（该尺寸需至少 ${worstNeedPx} 像素宽）。`,
      })
    }
  }

  // 3) QUAREP-LiMi 过曝截断 & 非线性 Gamma 检测
  for (const panel of panels) {
    const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!fig) continue
    // 仅对显微/荧光暗场类或用户手动缩窄了白场窗的面板检查过曝截断
    if (panel.adjustments.maxVal < 255 || panel.adjustments.minVal > 0) {
      const hist = computePanelHistogram(fig, panel.adjustments)
      if (hist.overClippedRatio > 0.025) {
        items.push({
          id: `sat-${panel.id}`,
          severity: 'warn',
          category: 'QUAREP-LiMi 过曝',
          title: `面板 ${formatLabel(panel.label, labelConfig.style)} 存在 ${(hist.overClippedRatio * 100).toFixed(1)}% 高光饱和截断`,
          detail: '拉低白场上限导致部分像素被截断为 255，可能失真定量信号（Nature Methods 2023）。',
          action: {
            type: 'open-hilo',
            panelId: panel.id,
            label: '切 HiLo 红蓝过曝视图核验',
          },
        })
      }
    }
    if (Math.abs(panel.adjustments.gamma - 1) > 0.01) {
      items.push({
        id: `gamma-${panel.id}`,
        severity: 'warn',
        category: 'QUAREP-LiMi 线性度',
        title: `面板 ${formatLabel(panel.label, labelConfig.style)} 使用非线性 Gamma (${panel.adjustments.gamma.toFixed(2)})`,
        detail: 'Nature/JCB 要求非线性 Gamma 必须在图注与 Methods 中显式披露，已自动写入披露草稿。',
      })
    }
  }

  // 4) 红绿色盲通道像素冲突检测（带一键修复 + 一键拆通道）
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
      detail: '全画布通过像素级红/绿共存扫描，可随时开启顶栏「分屏对比帘」复核。',
    })
  }

  // 5) 电镜底部黑条检测
  for (const panel of panels) {
    const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!fig) continue
    if ((fig.detectedStripPx ?? 0) >= 24 && panel.adjustments.cropBottomPx === 0) {
      items.push({
        id: `strip-${panel.id}`,
        severity: 'warn',
        category: '仪器黑条',
        title: `面板 ${formatLabel(panel.label, labelConfig.style)} 底部检测到 ${fig.detectedStripPx}px 仪器黑栏`,
        detail: '建议无损裁切原始电镜黑栏，改用统一的出版级矢量物理标尺。',
        action: {
          type: 'crop-strip',
          panelId: panel.id,
          label: `一键裁切底部 ${fig.detectedStripPx}px`,
        },
      })
    }
  }

  // 6) 期刊物理尺寸与最大页高
  if (computed.canvasH > journal.maxHeightMM) {
    items.push({
      id: 'height',
      severity: 'error',
      category: '期刊红线',
      title: `画布总高 ${round1(computed.canvasH)}mm 超出 ${journal.label} 上限`,
      detail: `允许最大页高 ${journal.maxHeightMM}mm，建议使用「Smart Layout 自动寻优」。`,
    })
  } else {
    items.push({
      id: 'dim',
      severity: 'ok',
      category: '期刊红线',
      title: `物理尺寸 ${round1(computed.canvasW)} × ${round1(computed.canvasH)} mm 合规`,
      detail: `匹配 ${journal.label} 栏宽，高度在 ${journal.maxHeightMM}mm 限值内。`,
    })
  }

  // 7) 物理标尺 & 字号（自动豁免标记为非显微/免标尺的面板，如 Western Blot；尊重用户显式取消豁免）
  const isPanelExempt = (p: PanelSlot, f: FigureItem) =>
    p.scaleBarExempt !== undefined ? p.scaleBarExempt : Boolean(f.nonMicroscopy)

  const uncalibrated = panels.filter((p) => {
    const f = p.figureId ? figureMap.get(p.figureId) : undefined
    return f && !f.umPerPx && !isPanelExempt(p, f)
  })
  if (uncalibrated.length > 0) {
    items.push({
      id: 'scalebar',
      severity: 'warn',
      category: '物理标尺',
      title: `${uncalibrated.length} 个面板尚未校准物理标尺`,
      detail: '若为显微图像，按 R 在旧标尺上拉线校准或点击「自动吸附旧标尺」；若为凝胶/统计图可勾选「非显微图免标尺」。',
    })
  } else if (panels.some((p) => p.figureId)) {
    const exemptCount = panels.filter((p) => {
      const f = p.figureId ? figureMap.get(p.figureId) : undefined
      return f && !f.umPerPx && isPanelExempt(p, f)
    }).length
    items.push({
      id: 'scalebar-ok',
      severity: 'ok',
      category: '物理标尺',
      title:
        exemptCount > 0
          ? `显微面板已完成物理校准（${exemptCount} 个非显微图已豁免）`
          : '已载入面板全部完成物理校准',
      detail: scaleBarConfig.enabled ? '主面板与放大框微缩标尺严格按物理尺寸同步换算。' : '当前全局标尺已隐藏。',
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
      detail: '建议在「标号与图注」标签中调大至建议磅值以上。',
    })
  }

  const lockedCount = panels.filter((p) => p.figureId && p.adjustments.lutLocked).length
  const adjustedCount = panels.filter((p) => p.figureId && hasActiveAdjustments(p.adjustments)).length
  if (lockedCount >= 2) {
    items.push({
      id: 'lut-lock',
      severity: 'ok',
      category: '对照组公平锁',
      title: `${lockedCount} 个面板已启用对照组公平锁（Matched LUT）`,
      detail: '锁定组内所有面板严格共享一致的 Min/Max 线性显示窗与色表，符合 QUAREP-LiMi 规范。',
    })
  } else if (adjustedCount > 0) {
    items.push({
      id: 'integrity',
      severity: 'ok',
      category: '学术诚信',
      title: `${adjustedCount} 个面板含非破坏性全局调节记录`,
      detail: '已保留完整原始像素与 SHA-256 哈希，支持导出 provenance.json 与审稿交互 HTML。',
    })
  }

  return {
    items,
    duplications,
    errorCount: items.filter((i) => i.severity === 'error').length,
    warnCount: items.filter((i) => i.severity === 'warn').length,
    passCount: items.filter((i) => i.severity === 'ok').length,
    minPanelDpi: Number.isFinite(worstDpi) ? Math.round(worstDpi) : null,
  }
}

/** 一键生成期刊规范图注（Figure Legend） */
export function generateFigureLegend(params: {
  lang: 'en' | 'zh'
  sheetTitle: string
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  computed: ComputedLayout
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
}): string {
  const { lang, sheetTitle, panels, figureMap, computed, labelConfig, scaleBarConfig, insets } = params
  const filled = panels
    .map((p, idx) => ({ panel: p, idx, fig: p.figureId ? figureMap.get(p.figureId) : undefined }))
    .filter((x): x is { panel: PanelSlot; idx: number; fig: FigureItem } => Boolean(x.fig))

  if (filled.length === 0) {
    return lang === 'en' ? `${sheetTitle}. (No panels loaded yet.)` : `${sheetTitle}。（尚未载入图片）`
  }

  const descParts: string[] = []
  const scaleParts: string[] = []

  for (const { panel, idx, fig } of filled) {
    const tag = formatLabel(panel.label, labelConfig.style)
    const enTag = tag.startsWith('(') && tag.endsWith(')') ? tag : `(${tag})`
    const chLabel = panel.headerTag ? ` [${panel.headerTag}]` : ''
    const lutInfo =
      panel.adjustments.lut !== 'none'
        ? lang === 'en'
          ? ` (${SCIENTIFIC_LUTS[panel.adjustments.lut].short} LUT)`
          : `（${SCIENTIFIC_LUTS[panel.adjustments.lut].short} 色表）`
        : ''
    const displayName = lang === 'en' ? (fig.enName ?? fig.name) : fig.name
    descParts.push(
      lang === 'en'
        ? `${enTag} ${displayName}${chLabel}${lutInfo}`
        : `${tag}，${displayName}${chLabel}${lutInfo}`,
    )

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
      descParts.push(
        lang === 'en'
          ? `magnified inset of ${enTag} (${mag.toFixed(1)}×${mini ? `, scale bar: ${formatPhysicalLength(mini.lengthUM)}` : ''})`
          : `${tag} 局部放大视图（${mag.toFixed(1)}×${mini ? `，标尺 ${formatPhysicalLength(mini.lengthUM)}` : ''}）`,
      )
    }
  }

  if (lang === 'en') {
    const scaleSentence = scaleParts.length > 0 ? ` Scale bars: ${scaleParts.join('; ')}.` : ''
    return `${sheetTitle}. Representative multi-panel figure. ${descParts.join('; ')}.${scaleSentence}`
  }
  const scaleSentence = scaleParts.length > 0 ? ` 比例尺：${scaleParts.join('；')}。` : ''
  return `${sheetTitle}  多面板显微与表征组图。${descParts.join('；')}。${scaleSentence}`
}

/**
 * 生成实事求是的 QUAREP-LiMi (2023) Methods 图像处理与学术诚信声明：
 * - 严格区分「工具自动检测结果」与「作者人工核验确认项」，绝不替作者虚报未完成的色觉核验或原图归档；
 * - 真实报告当前最低有效 DPI、非线性 Gamma、高光过曝预警与查重状态。
 */
export function generateMethodsDisclosure(params: {
  lang: 'en' | 'zh'
  layout: LayoutState
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  quality?: QualityReport
  checklist?: IntegrityChecklist
}): string {
  const { lang, layout, panels, figureMap } = params
  const checklist = params.checklist ?? defaultIntegrityChecklist()
  const journal = findJournal(layout.journalId)
  const filled = panels.filter((p) => p.figureId && figureMap.has(p.figureId))
  const nonLinearPanels = filled.filter((p) => Math.abs(p.adjustments.gamma - 1) > 0.01)
  const lockedPanels = filled.filter((p) => p.adjustments.lutLocked)
  const usedLuts = Array.from(
    new Set(filled.map((p) => p.adjustments.lut).filter((l) => l !== 'none')),
  )
  const hasDemoSamples = filled.some((p) => figureMap.get(p.figureId!)?.origin === 'sample')
  const dups = params.quality?.duplications ?? scanPanelDuplications(panels, figureMap)
  const minDpi = params.quality?.minPanelDpi ?? null
  const hasSaturationWarn = Boolean(
    params.quality?.items.some((i) => i.id.startsWith('sat-') && i.severity !== 'ok'),
  )
  const hasCvdConflict = Boolean(
    params.quality?.items.some((i) => i.id.startsWith('cvd-') && i.severity !== 'ok'),
  )

  if (lang === 'en') {
    const dpiDesc =
      minDpi !== null
        ? minDpi >= journal.minDpi
          ? `effective resolution ≥${minDpi} DPI`
          : `minimum effective resolution ${minDpi} DPI (below ${journal.minDpi} DPI journal target)`
        : 'local physical layout'

    const linearPart =
      nonLinearPanels.length === 0
        ? 'Only global, linear display-range (min/max) adjustments and non-destructive cropping were applied across entire image frames (gamma = 1.0).'
        : `Global display-range adjustments were applied; nonlinear gamma adjustments were used exclusively on panel(s) ${nonLinearPanels.map((p) => `${p.label} (γ=${p.adjustments.gamma.toFixed(2)})`).join(', ')} and recorded in the provenance log.`

    const satPart = hasSaturationWarn
      ? ' [Automated flag: highlight saturation clipping (>2.5% pixels at 255) detected on one or more panels; inspect in HiLo view before submission.]'
      : ''

    const lockPart =
      lockedPanels.length >= 2
        ? ` Matched display windows were locked identically across comparative panels (${lockedPanels.map((p) => p.label).join(', ')}).`
        : ''

    const lutNames = usedLuts.map((l) => SCIENTIFIC_LUTS[l].short).join(', ')
    const cvdPart = checklist.cvdChecked
      ? usedLuts.length > 0
        ? ` Colorblind-accessible look-up tables (${lutNames}) were applied, and the author confirmed color accessibility and grayscale legibility using Machado et al. (2009) CVD & BT.709 simulation.`
        : ' The author confirmed color accessibility and grayscale legibility using Machado et al. (2009) CVD & BT.709 simulation.'
      : usedLuts.length > 0
        ? ` Look-up tables (${lutNames}) were applied. [Author confirmation pending: verify colorblind (Machado 2009) and grayscale legibility before submission${hasCvdConflict ? '; red-green conflict currently flagged' : ''}.]`
        : ` [Author confirmation pending: verify colorblind (Machado 2009) and grayscale legibility before submission${hasCvdConflict ? '; red-green conflict currently flagged' : ''}.]`

    const dupPart =
      dups.length === 0
        ? filled.length >= 2
          ? ' Local pre-submission automated screening (8-pose geometric & sliding-window overlap) flagged 0 duplication conflicts.'
          : ''
        : ` [UNRESOLVED: Automated local screening flagged ${dups.length} potential panel duplication/overlap conflict(s) (${dups.map((d) => `${d.panelALabel}/${d.panelBLabel}`).join(', ')}); resolve before submission.]`

    const archivePart = checklist.rawArchived
      ? hasDemoSamples
        ? ' The author confirms unmodified source files and SHA-256 provenance records are archived (note: figure currently includes built-in procedural sample image(s)).'
        : ' The author confirms unmodified original source images and SHA-256 provenance records are archived locally.'
      : ' [Author confirmation pending: archive unmodified original source images and export provenance.json.]'

    const signoffPart = checklist.ethicsVerified
      ? ''
      : ' [Author confirmation pending: review panel provenance, physical scale bars, and control/treatment consistency.]'

    return `Figure Assembly & Image Processing. Multi-panel figures were assembled locally offline using FigScale v3 at ${journal.enLabel} dimensions (${round1(layout.widthMM)} mm width, ${dpiDesc}). ${linearPart}${satPart}${lockPart}${cvdPart}${dupPart}${archivePart}${signoffPart}`
  }

  const dpiDescZh =
    minDpi !== null
      ? minDpi >= journal.minDpi
        ? `最低有效分辨率 ${minDpi} DPI`
        : `当前最低有效分辨率 ${minDpi} DPI（低于 ${journal.minDpi} DPI 印刷要求）`
      : '按期刊物理栏宽排版'

  const linearPartZh =
    nonLinearPanels.length === 0
      ? '所有面板仅执行全图非破坏性线性显示窗（Min/Max）调节与无损裁切（Gamma = 1.0）。'
      : `图像采用全图非破坏性调节；其中面板 ${nonLinearPanels.map((p) => `${p.label}（γ=${p.adjustments.gamma.toFixed(2)}）`).join('、')} 应用了非线性 Gamma 并在溯源日志中如实记录。`

  const satPartZh = hasSaturationWarn
    ? '【自动预警：检测到部分面板存在 >2.5% 高光饱和截断，建议投稿前通过 HiLo 视图核验。】'
    : ''

  const lockPartZh =
    lockedPanels.length >= 2
      ? `对照组与实验组面板（${lockedPanels.map((p) => p.label).join('、')}）已通过公平锁采用一致的显示窗口。`
      : ''

  const lutNamesZh = usedLuts.map((l) => SCIENTIFIC_LUTS[l].short).join('、')
  const cvdPartZh = checklist.cvdChecked
    ? usedLuts.length > 0
      ? `采用科学色表（${lutNamesZh}），作者已确认完成 Machado (2009) 色盲与 BT.709 灰度盲审核验。`
      : '作者已确认完成 Machado (2009) 色盲模拟与 BT.709 灰度盲审核验。'
    : usedLuts.length > 0
      ? `已选用科学色表（${lutNamesZh}）。【待作者确认：尚未勾选完成色盲（Machado 2009）与黑白灰度核验${hasCvdConflict ? '，且当前存在红绿通道冲突' : ''}。】`
      : `【待作者确认：尚未勾选完成色盲（Machado 2009）与黑白灰度核验${hasCvdConflict ? '，且当前存在红绿通道冲突' : ''}。】`

  const dupPartZh =
    dups.length === 0
      ? filled.length >= 2
        ? '本地 8 姿态几何与滑窗重叠自动自查未检出重复冲突（自动筛查仅作辅助，不替代人工复核）。'
        : ''
      : `【未解决冲突：本地防误贴自查检出 ${dups.length} 处疑似重复或视野重叠（${dups.map((d) => `${d.panelALabel}/${d.panelBLabel}`).join('、')}），请投稿前务必核实替换。】`

  const archivePartZh = checklist.rawArchived
    ? hasDemoSamples
      ? '作者已确认本地归档未裁切原图与 SHA-256 溯源记录（注：当前画布含内置演示示例图）。'
      : '作者已确认本地完整归档未裁切原始实验图与 SHA-256 溯源清单。'
    : '【待作者确认：投稿前请确认已本地归档未裁切原始实验图像及 provenance.json。】'

  const signoffPartZh = checklist.ethicsVerified
    ? ''
    : '【待作者确认：请最终人工复核各面板数据来源、物理标尺与对照组处理一致性。】'

  return `图像组图与处理披露：多面板科研插图使用本地离线工具 FigScale v3 按 ${journal.label} 物理栏宽（${round1(layout.widthMM)} mm，${dpiDescZh}）组装。${linearPartZh}${satPartZh}${lockPartZh}${cvdPartZh}${dupPartZh}${archivePartZh}${signoffPartZh}`
}
