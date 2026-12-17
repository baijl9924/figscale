import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})

try {
  const tiffMod = await server.ssrLoadModule('/src/lib/tiff.ts')
  const scaleMod = await server.ssrLoadModule('/src/lib/scalebar.ts')
  const qualityMod = await server.ssrLoadModule('/src/lib/quality.ts')
  const exportMod = await server.ssrLoadModule('/src/lib/export.ts')
  const typesMod = await server.ssrLoadModule('/src/types.ts')

  /* =====================================================================
   * 1. P0 Regression: OME-TIFF attribute-order & unit parsing (20 nm/px)
   * ===================================================================== */
  const xmlA =
    '<?xml version="1.0" encoding="UTF-8"?><OME xmlns="http://www.openmicroscopy.org/Schemas/OME/2016-06"><Image ID="Image:0"><Pixels ID="Pixels:0" SizeX="512" SizeY="512" PhysicalSizeX="20" PhysicalSizeXUnit="nm"/></Image></OME>'
  const xmlB =
    '<?xml version="1.0" encoding="UTF-8"?><OME xmlns="http://www.openmicroscopy.org/Schemas/OME/2016-06"><Image ID="Image:0"><Pixels ID="Pixels:0" PhysicalSizeXUnit="nm" SizeX="512" PhysicalSizeX="20" SizeY="512"/></Image></OME>'
  const xmlC =
    '<OME><Image><Pixels PhysicalSizeX="20" PhysicalSizeY="20" PhysicalSizeXUnit="nm" PhysicalSizeYUnit="nm"/></Image></OME>'
  const xmlD =
    "<ome:OME><ome:Image><ome:Pixels SizeX='512' PhysicalSizeXUnit='&#181;m' PhysicalSizeX='0.02'/></ome:Image></ome:OME>\0\0"
  const xmlGreekMu =
    '<OME><Image><Pixels PhysicalSizeXUnit="μm" PhysicalSizeX="0.02"/></Image></OME>'
  const xmlPixelUnit =
    '<OME><Image><Pixels PhysicalSizeXUnit="pixel" PhysicalSizeX="20"/></Image></OME>'

  const calA = tiffMod.extractTiffCalibration({ width: 512, height: 512, t270: xmlA }, 512)
  const calB = tiffMod.extractTiffCalibration({ width: 512, height: 512, t270: xmlB }, 512)
  const calC = tiffMod.extractTiffCalibration({ width: 512, height: 512, t270: xmlC }, 512)
  const calD = tiffMod.extractTiffCalibration({ width: 512, height: 512, t270: xmlD }, 512)
  const calMu = tiffMod.extractTiffCalibration({ width: 512, height: 512, t270: xmlGreekMu }, 512)
  const calPx = tiffMod.extractTiffCalibration({ width: 512, height: 512, t270: xmlPixelUnit }, 512)

  // Also test raw UTF-8 byte array (how UTIF returns binary TIFF ASCII tags)
  const xmlBBytes = new TextEncoder().encode(xmlB + '\0')
  const calBBytes = tiffMod.extractTiffCalibration({ width: 512, height: 512, t270: xmlBBytes }, 512)

  for (const [name, cal] of [
    ['Image A (SizeX before Unit)', calA],
    ['Image B (Unit before SizeX)', calB],
    ['Image B (UTF-8 Uint8Array + NUL)', calBBytes],
    ['Image C (SizeY between SizeX & Unit)', calC],
    ['Image D (ome:Pixels + single quotes + &#181;m + NUL)', calD],
    ['Greek μm (U+03BC)', calMu],
  ]) {
    assert.ok(Math.abs(cal.umPerPx - 0.02) < 1e-9, `${name}: expected 0.02 um/px, got ${cal.umPerPx}`)
    const barUM = scaleMod.suggestBarLength({ width: 512, umPerPx: cal.umPerPx })
    assert.equal(barUM, 2, `${name}: expected suggested scale bar 2 um, got ${barUM}`)
  }
  assert.equal(calPx.umPerPx, null, 'Non-physical "pixel" unit must return null calibration')
  console.log('PASS [P0]: OME-TIFF attribute-order, UTF-8/NUL, namespace, and unit parsing (all 20 nm/px -> 2 um)')

  /* =====================================================================
   * 2. P1 Regression: Honest Methods disclosure & quarepLiMiCompliant
   * ===================================================================== */
  const layout = {
    journalId: 'nature-2col',
    widthMM: 183,
    grid: { cols: 2, gapMM: 2.5, marginMM: 2 },
    aspectMode: 'uniform',
    panelAspect: 4 / 3,
  }
  const fakeCanvas = { width: 1600, height: 1200 }
  const fig1 = {
    id: 'f1',
    name: 'SEM_A.tif',
    width: 1600,
    height: 1200,
    canvas: fakeCanvas,
    previewUrl: '',
    origin: 'imported',
    umPerPx: 0.02,
    calibrationSource: 'OME-TIFF (nm)',
    sha256: 'a'.repeat(64),
  }
  const panels = [
    {
      id: 'p1',
      label: 'A',
      figureId: 'f1',
      headerTag: '对照组',
      fit: 'cover',
      viewport: typesMod.defaultViewport(),
      syncSelected: false,
      colSpan: 1,
      rowSpan: 1,
      scaleBar: typesMod.defaultPanelScaleBar(2),
      adjustments: typesMod.defaultAdjustments(),
    },
  ]
  const figureMap = new Map([['f1', fig1]])
  const cleanQuality = {
    items: [],
    duplications: [],
    errorCount: 0,
    warnCount: 0,
    passCount: 5,
    minPanelDpi: 360,
  }
  const warnedQuality = {
    items: [{ id: 'sat-p1', severity: 'warn', category: '过曝', title: '过曝', detail: '' }],
    duplications: [],
    errorCount: 0,
    warnCount: 1,
    passCount: 4,
    minPanelDpi: 360,
  }

  const unchecked = typesMod.defaultIntegrityChecklist()
  const allChecked = { cvdChecked: true, rawArchived: true, ethicsVerified: true }

  // Case 2a: Automated clean, but author has NOT checked checklist -> MUST NOT be compliant or claim CVD/archiving!
  const methodsUncheckedEn = qualityMod.generateMethodsDisclosure({
    lang: 'en',
    layout,
    panels,
    figureMap,
    quality: cleanQuality,
    checklist: unchecked,
  })
  assert.ok(
    methodsUncheckedEn.includes('Author confirmation pending'),
    'Unchecked Methods must state Author confirmation pending',
  )
  assert.ok(
    !methodsUncheckedEn.includes('the author confirmed color accessibility'),
    'Unchecked Methods must NOT claim CVD check was completed',
  )
  assert.ok(
    !methodsUncheckedEn.includes('are archived locally'),
    'Unchecked Methods must NOT claim raw source files are archived',
  )

  const manifestUnchecked = exportMod.buildProvenanceManifest({
    sheetTitle: 'Fig 1',
    layout,
    canvasW: 183,
    canvasH: 100,
    dpi: 300,
    panels,
    figureMap,
    insets: [],
    annotations: [],
    legendText: 'Fig 1.',
    methodsDisclosure: methodsUncheckedEn,
    quality: cleanQuality,
    checklist: unchecked,
  })
  assert.equal(manifestUnchecked.quarepLiMiCompliant, false)
  assert.equal(manifestUnchecked.quarepLiMiStatus, 'needs_author_confirmation')

  // Case 2b: All checklist boxes checked, BUT automated audit has a warning (0 duplications!) -> STILL NOT compliant!
  const manifestWarned = exportMod.buildProvenanceManifest({
    sheetTitle: 'Fig 1',
    layout,
    canvasW: 183,
    canvasH: 100,
    dpi: 300,
    panels,
    figureMap,
    insets: [],
    annotations: [],
    legendText: 'Fig 1.',
    methodsDisclosure: '',
    quality: warnedQuality,
    checklist: allChecked,
  })
  assert.equal(manifestWarned.quarepLiMiCompliant, false)
  assert.equal(manifestWarned.quarepLiMiStatus, 'issues_flagged')

  // Case 2c: Automated clean AND all 3 author checklist boxes checked -> compliant & clean Methods text!
  const methodsConfirmedEn = qualityMod.generateMethodsDisclosure({
    lang: 'en',
    layout,
    panels,
    figureMap,
    quality: cleanQuality,
    checklist: allChecked,
  })
  assert.ok(!methodsConfirmedEn.includes('Author confirmation pending'))
  assert.ok(methodsConfirmedEn.includes('author confirmed color accessibility'))
  assert.ok(methodsConfirmedEn.includes('archived locally'))

  const manifestReady = exportMod.buildProvenanceManifest({
    sheetTitle: 'Fig 1',
    layout,
    canvasW: 183,
    canvasH: 100,
    dpi: 300,
    panels,
    figureMap,
    insets: [],
    annotations: [],
    legendText: 'Fig 1.',
    methodsDisclosure: methodsConfirmedEn,
    quality: cleanQuality,
    checklist: allChecked,
  })
  assert.equal(manifestReady.quarepLiMiCompliant, true)
  assert.equal(manifestReady.quarepLiMiStatus, 'verified_by_author')
  console.log('PASS [P1 Integrity]: Honest Methods disclosure & author-gated quarepLiMiCompliant verified')

  /* =====================================================================
   * 3. P1 Regression: SVG & PDF Colorbar parity + PDF CJK headerTag
   * ===================================================================== */
  // Minimal valid 1x1 white PNG data URL for headless jsPDF/SVG canvas stub
  const TINY_PNG_DATA_URL =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='

  const makeMockCanvas = (w = 100, h = 100) => {
    const imgData = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }
    return {
      width: w,
      height: h,
      getContext: () => ({
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        scale() {},
        fillRect() {},
        strokeRect() {},
        beginPath() {},
        closePath() {},
        rect() {},
        clip() {},
        moveTo() {},
        lineTo() {},
        arcTo() {},
        fill() {},
        stroke() {},
        setLineDash() {},
        fillText() {},
        strokeText() {},
        drawImage() {},
        getImageData: () => imgData,
        putImageData() {},
        measureText: (txt) => ({ width: txt.length * 14 }),
        set fillStyle(_) {},
        set strokeStyle(_) {},
        set lineWidth(_) {},
        set lineJoin(_) {},
        set lineCap(_) {},
        set font(_) {},
        set textAlign(_) {},
        set textBaseline(_) {},
        set imageSmoothingEnabled(_) {},
        set imageSmoothingQuality(_) {},
        set globalAlpha(_) {},
      }),
      toDataURL: () => TINY_PNG_DATA_URL,
    }
  }
  globalThis.document = {
    createElement: (tag) => (tag === 'canvas' ? makeMockCanvas(100, 100) : {}),
  }

  const realStubCanvas = makeMockCanvas(800, 600)
  const figExport = { ...fig1, canvas: realStubCanvas, width: 800, height: 600 }
  const exportFigMap = new Map([['f1', figExport]])
  const rect0 = { x: 2, y: 2, w: 88, h: 66 }

  const makeInput = (opts) => ({
    canvasW: 92,
    canvasH: 70,
    rects: [rect0],
    panels: [
      {
        ...panels[0],
        headerTag: opts.headerTag ?? '',
        adjustments: {
          ...typesMod.defaultAdjustments(),
          lut: opts.lut ?? 'viridis',
          showColorbar: opts.showColorbar ?? false,
        },
      },
    ],
    figureMap: exportFigMap,
    labelConfig: typesMod.defaultLabelConfig(),
    scaleBarConfig: typesMod.defaultScaleBarConfig(),
    insets: [],
    annotations: [],
  })

  // 3a) SVG Viridis colorbar OFF vs ON
  const svgOff = exportMod.buildEditableSvg(makeInput({ lut: 'viridis', showColorbar: false }), 300)
  const svgOn = exportMod.buildEditableSvg(makeInput({ lut: 'viridis', showColorbar: true }), 300)
  assert.notEqual(svgOff, svgOn, 'SVG with colorbar ON must differ from colorbar OFF')
  assert.ok(!svgOff.includes('layer-colorbars'), 'SVG with colorbar OFF must not include layer-colorbars')
  assert.ok(svgOn.includes('id="layer-colorbars"'), 'SVG with colorbar ON must include layer-colorbars')
  assert.ok(svgOn.includes('id="lut-grad-0"'), 'SVG with colorbar ON must define Viridis linearGradient')
  assert.ok(svgOn.includes('>Max</text>') && svgOn.includes('>Min</text>'), 'SVG colorbar must include Max/Min labels')

  // 3b) SVG Chinese headerTag
  const svgZh = exportMod.buildEditableSvg(makeInput({ headerTag: '对照组' }), 300)
  assert.ok(svgZh.includes('>对照组</text>'), 'SVG must preserve Chinese headerTag text')

  // 3c) PDF Viridis colorbar OFF vs ON & PDF Chinese headerTag OFF vs ON
  const pdfBase = await exportMod.buildFigurePdf(makeInput({ lut: 'viridis', showColorbar: false, headerTag: '' }), 300)
  const pdfColorbar = await exportMod.buildFigurePdf(makeInput({ lut: 'viridis', showColorbar: true, headerTag: '' }), 300)
  const pdfZhTag = await exportMod.buildFigurePdf(makeInput({ lut: 'viridis', showColorbar: false, headerTag: '对照组' }), 300)

  const bufBase = Buffer.from(pdfBase.output('arraybuffer'))
  const bufColorbar = Buffer.from(pdfColorbar.output('arraybuffer'))
  const bufZhTag = Buffer.from(pdfZhTag.output('arraybuffer'))
  const pageBase = pdfBase.internal.pages[1].join('\n')
  const pageColorbar = pdfColorbar.internal.pages[1].join('\n')
  const pageZhTag = pdfZhTag.internal.pages[1].join('\n')

  assert.notEqual(
    bufBase.toString('hex'),
    bufColorbar.toString('hex'),
    'PDF with Viridis colorbar ON must differ from colorbar OFF',
  )
  assert.ok(
    pageColorbar.includes('(Max) Tj') && pageColorbar.includes('(Min) Tj'),
    'PDF page stream with colorbar ON must contain vector Max and Min labels',
  )
  assert.ok(
    !pageBase.includes('(Max) Tj'),
    'PDF page stream with colorbar OFF must not contain Max label',
  )
  assert.notEqual(
    bufBase.toString('hex'),
    bufZhTag.toString('hex'),
    'PDF with Chinese headerTag "对照组" must differ from empty headerTag',
  )
  const countDo = (stream) => (stream.match(/\bDo\b/g) ?? []).length
  assert.equal(
    countDo(pageZhTag),
    countDo(pageBase) + 1,
    `PDF with Chinese headerTag must place +1 high-DPI tag image XObject (base=${countDo(pageBase)}, zhTag=${countDo(pageZhTag)})`,
  )
  console.log(
    `PASS [P1 Export Parity]: SVG colorbar + CJK tag, PDF vector colorbar (${bufBase.length}B -> ${bufColorbar.length}B), PDF Chinese headerTag XObjects (${countDo(pageBase)} -> ${countDo(pageZhTag)})`,
  )

  /* =====================================================================
   * 4. P1 Regression: STEM nm metrology, English Legend purity, WB QA exemption
   * ===================================================================== */
  const samplesMod = await server.ssrLoadModule('/src/lib/samples/index.ts')
  const geomMod = await server.ssrLoadModule('/src/lib/geometry.ts')
  const insetMod = await server.ssrLoadModule('/src/lib/inset.ts')

  const stemSpec = samplesMod.SAMPLE_SPECS.find((s) => s.key === 'sem-lattice')
  assert.ok(stemSpec, 'sem-lattice sample must exist')
  assert.ok(stemSpec.umPerPx > 0 && stemSpec.umPerPx < 0.0001, `STEM umPerPx must be in nm scale, got ${stemSpec.umPerPx}`)
  const stemBarUM = scaleMod.suggestBarLength({ width: 1200, umPerPx: stemSpec.umPerPx })
  assert.ok(
    scaleMod.formatPhysicalLength(stemBarUM).endsWith(' nm'),
    `STEM scale bar must format in nm, got ${scaleMod.formatPhysicalLength(stemBarUM)}`,
  )

  const wbFig = {
    id: 'f-wb',
    name: 'Western Blot 条带',
    enName: 'Western blot bands',
    width: 2160,
    height: 744,
    canvas: makeMockCanvas(2160, 744),
    previewUrl: '',
    origin: 'sample',
    umPerPx: null,
    nonMicroscopy: true,
  }
  const semFig = {
    id: 'f-sem',
    name: 'SEM 纳米微球',
    enName: 'SEM nanospheres',
    width: 2400,
    height: 1800,
    canvas: makeMockCanvas(2400, 1800),
    previewUrl: '',
    origin: 'sample',
    umPerPx: 10 / 264,
    detectedStripPx: 151,
  }
  const wbLayout = {
    journalId: 'cell-2col',
    widthMM: 174,
    grid: { cols: 2, gapMM: 2.5, marginMM: 2 },
    aspectMode: 'uniform',
    panelAspect: 4 / 3,
  }
  const wbPanels = [
    {
      id: 'pw1',
      label: 'A',
      figureId: 'f-wb',
      scaleBarExempt: true,
      fit: 'contain',
      viewport: typesMod.defaultViewport(),
      syncSelected: false,
      colSpan: 2,
      rowSpan: 1,
      scaleBar: { enabled: false, lengthUM: 10 },
      adjustments: typesMod.defaultAdjustments(),
    },
    {
      id: 'pw2',
      label: 'B',
      figureId: 'f-sem',
      fit: 'cover',
      viewport: typesMod.defaultViewport(),
      syncSelected: false,
      colSpan: 1,
      rowSpan: 1,
      scaleBar: typesMod.defaultPanelScaleBar(10),
      adjustments: { ...typesMod.defaultAdjustments(), cropBottomPx: 151 },
    },
  ]
  const wbFigMap = new Map([
    ['f-wb', wbFig],
    ['f-sem', semFig],
  ])
  const wbComputed = geomMod.computeLayout(wbLayout, wbPanels, wbFigMap)
  const wbAudit = qualityMod.runQualityAudit({
    layout: wbLayout,
    computed: wbComputed,
    panels: wbPanels,
    figureMap: wbFigMap,
    labelConfig: typesMod.defaultLabelConfig(),
    scaleBarConfig: typesMod.defaultScaleBarConfig(),
    insets: [],
  })
  assert.ok(
    !wbAudit.items.some((i) => i.id === 'scalebar' && i.severity === 'warn'),
    'Non-microscopy Western Blot panel must not trigger uncalibrated scalebar warning',
  )

  // Verify English Legend has zero leaked CJK characters for built-in samples
  const legendEn = qualityMod.generateFigureLegend({
    lang: 'en',
    sheetTitle: 'Fig 1',
    panels: wbPanels,
    figureMap: wbFigMap,
    computed: wbComputed,
    labelConfig: typesMod.defaultLabelConfig(),
    scaleBarConfig: typesMod.defaultScaleBarConfig(),
    insets: [],
  })
  assert.ok(!/[\u4e00-\u9fff]/.test(legendEn), `English Legend must not leak CJK text: ${legendEn}`)
  assert.ok(legendEn.includes('Western blot bands') && legendEn.includes('SEM nanospheres'))

  // Verify Nature 1+2 default inset magnification >= 1.5x AND inset DPI >= 300 dpi
  const heroLayout = {
    journalId: 'nature-2col',
    widthMM: 183,
    grid: { cols: 3, gapMM: 2.5, marginMM: 2 },
    aspectMode: 'uniform',
    panelAspect: 4 / 3,
  }
  const heroPanel = {
    id: 'hp0',
    label: 'A',
    figureId: 'f-sem',
    fit: 'cover',
    viewport: typesMod.defaultViewport(),
    syncSelected: false,
    colSpan: 2,
    rowSpan: 2,
    scaleBar: typesMod.defaultPanelScaleBar(10),
    adjustments: { ...typesMod.defaultAdjustments(), cropBottomPx: 151 },
  }
  const heroComputed = geomMod.computeLayout(heroLayout, [heroPanel], wbFigMap)
  const heroInset = {
    id: 'hi0',
    sourcePanelId: 'hp0',
    roi: { x: 0.36, y: 0.27, w: 0.16, h: 0.16 },
    xMM: heroComputed.rects[0].x + 3.5,
    yMM: heroComputed.rects[0].y + heroComputed.rects[0].h - 25.5,
    wMM: 32,
    connect: true,
    color: '#f59e0b',
    borderMM: 0.42,
    showScaleBar: true,
  }
  const roiRectMM = insetMod.roiPaperMM(
    {
      rect: heroComputed.rects[0],
      figure: semFig,
      fit: heroPanel.fit,
      viewport: heroPanel.viewport,
      adjustments: heroPanel.adjustments,
    },
    heroInset.roi,
  )
  const heroMag = insetMod.magnificationOf(heroInset.wMM, roiRectMM.w)
  const heroInsetDpi = geomMod.insetEffectiveDpi(heroInset, semFig, heroPanel.adjustments)
  assert.ok(heroMag >= 1.5, `Hero inset magnification must be >=1.5x, got ${heroMag.toFixed(2)}x`)
  assert.ok(heroInsetDpi >= 300, `Hero inset DPI must be >=300 dpi, got ${Math.round(heroInsetDpi)} dpi`)
  console.log(
    `PASS [P1 Metrology & Polish]: STEM nm bar (${scaleMod.formatPhysicalLength(stemBarUM)}), WB exempt, clean EN Legend, hero inset ${heroMag.toFixed(2)}x @ ${Math.round(heroInsetDpi)} dpi`,
  )

  /* =====================================================================
   * 5. P0/P1 Bugfix Regressions:
   *    - HiLo grayscale white clipping vs paper margin
   *    - Methods disclosure cvd-ok false positive
   *    - English Legend ((A)) double-wrapping
   *    - Forensics inverted duplicate detection
   *    - Illustrator-safe SVG (no rgba / paint-order, rect outline)
   *    - Reviewer HTML aligned compare pair + full SHA-256 + DPI
   *    - Explicit scaleBarExempt=false overrides figure.nonMicroscopy
   * ===================================================================== */
  const visionMod = await server.ssrLoadModule('/src/lib/vision.ts')
  const forensicsMod = await server.ssrLoadModule('/src/lib/forensics.ts')

  // 5a) HiLo grayscale white clipping inside panel turns RED while white margin stays off-white
  const hiloData = new Uint8ClampedArray(10 * 10 * 4)
  hiloData.fill(255) // entire 10x10 starts pure white (paper + saturated grayscale inside panel)
  // Put a dead-black pixel at (3,3) inside panel rect [2..6, 2..6]
  const blackIdx = (3 * 10 + 3) * 4
  hiloData[blackIdx] = 0
  hiloData[blackIdx + 1] = 0
  hiloData[blackIdx + 2] = 0
  const hiloImg = { data: hiloData, width: 10, height: 10 }
  visionMod.applyVisionMatrixToImageData(hiloImg, 'hilo', [{ x: 2, y: 2, w: 4, h: 4 }])
  // Margin pixel (0,0) must remain neutral paper (246, 247, 249)
  assert.deepEqual([hiloData[0], hiloData[1], hiloData[2]], [246, 247, 249], 'HiLo paper margin must stay off-white')
  // Saturated grayscale white pixel (4,4) inside panel MUST turn pure RED (239, 35, 60)
  const satIdx = (4 * 10 + 4) * 4
  assert.deepEqual([hiloData[satIdx], hiloData[satIdx + 1], hiloData[satIdx + 2]], [239, 35, 60], 'HiLo grayscale 255 pixel inside panel must turn RED')
  // Under-clipped pixel (3,3) inside panel MUST turn pure BLUE (29, 78, 216)
  assert.deepEqual([hiloData[blackIdx], hiloData[blackIdx + 1], hiloData[blackIdx + 2]], [29, 78, 216], 'HiLo 0 pixel inside panel must turn BLUE')

  // 5b) Methods disclosure must NOT flag CVD conflict when quality contains id='cvd-ok'
  const cvdOkQuality = {
    items: [{ id: 'cvd-ok', severity: 'ok', category: '色觉无障碍', title: '无冲突', detail: '' }],
    duplications: [],
    errorCount: 0,
    warnCount: 0,
    passCount: 1,
    minPanelDpi: 360,
  }
  const methodsCvdOkEn = qualityMod.generateMethodsDisclosure({
    lang: 'en',
    layout,
    panels,
    figureMap,
    quality: cvdOkQuality,
    checklist: unchecked,
  })
  const methodsCvdOkZh = qualityMod.generateMethodsDisclosure({
    lang: 'zh',
    layout,
    panels,
    figureMap,
    quality: cvdOkQuality,
    checklist: unchecked,
  })
  assert.ok(!methodsCvdOkEn.includes('red-green conflict currently flagged'), 'EN Methods must not false-flag cvd-ok')
  assert.ok(!methodsCvdOkZh.includes('且当前存在红绿通道冲突'), 'ZH Methods must not false-flag cvd-ok')

  // 5c) English Legend must not double-wrap parenthesized label styles ((A)) / ((a))
  const parenLegendEn = qualityMod.generateFigureLegend({
    lang: 'en',
    sheetTitle: 'Fig 1',
    panels: [heroPanel],
    figureMap: wbFigMap,
    computed: heroComputed,
    labelConfig: { ...typesMod.defaultLabelConfig(), style: 'upper-paren' },
    scaleBarConfig: typesMod.defaultScaleBarConfig(),
    insets: [heroInset],
  })
  assert.ok(!parenLegendEn.includes('(('), `EN Legend must not produce double parens: ${parenLegendEn}`)
  assert.ok(parenLegendEn.includes('(A) SEM nanospheres') && parenLegendEn.includes('magnified inset of (A)'))

  // 5d) Forensics ZNCC must catch inverted duplicates (zncc = -1 -> |zncc| = 1)
  const patA = new Float32Array([10, 40, 200, 180, 30, 90, 240, 15])
  const patInv = Float32Array.from(patA, (v) => 255 - v)
  assert.ok(Math.abs(forensicsMod.zncc(patA, patInv) + 1) < 1e-5, 'ZNCC of inverted pattern must be -1')

  // 5e) Illustrator-safe SVG: no rgba() fill/stroke, no paint-order="stroke", rect outline rendered
  const svgAi = exportMod.buildEditableSvg(
    {
      ...makeInput({ lut: 'viridis', showColorbar: true, headerTag: 'Control' }),
      annotations: [
        {
          id: 'ann-rect',
          kind: 'rect',
          x1MM: 10,
          y1MM: 10,
          x2MM: 30,
          y2MM: 25,
          color: '#f59e0b',
          strokeMM: 0.4,
          outline: true,
        },
      ],
    },
    300,
  )
  assert.ok(!svgAi.includes('rgba('), 'Illustrator-safe SVG must use hex + fill-opacity/stroke-opacity, not rgba()')
  assert.ok(!svgAi.includes('paint-order="stroke"'), 'Illustrator-safe SVG must not rely on paint-order="stroke"')
  const annStart = svgAi.indexOf('id="layer-annotations"')
  const annEnd = svgAi.indexOf('</g>', annStart)
  const annSection = svgAi.slice(annStart, annEnd)
  assert.equal((annSection.match(/<rect\b/g) ?? []).length, 2, 'Outlined rect annotation in SVG must render halo + stroke')

  // 5f) Reviewer HTML full SHA-256, DPI honored, and aligned compare dimensions for cropped+rotated panel
  const alignedPair = exportMod.buildAlignedComparePair(
    { ...figExport, width: 2400, height: 1800, canvas: makeMockCanvas(2400, 1800) },
    { ...typesMod.defaultAdjustments(), cropBottomPx: 151, rotation: 90 },
    760,
  )
  assert.deepEqual(
    { w: alignedPair.width, h: alignedPair.height },
    { w: 1800, h: 2400 },
    'Aligned compare pair for 90°-rotated cropped SEM must preserve exact full rotated dimensions',
  )
  const reviewerHtml = exportMod.buildReviewerHtml({
    sheetTitle: 'Fig 1',
    input: makeInput({ lut: 'viridis', showColorbar: false, headerTag: 'Control' }),
    dpi: 300,
    legendText: 'Fig 1.',
    methodsDisclosure: 'Custom Methods Disclosure',
    quality: cvdOkQuality,
    checklist: allChecked,
  })
  assert.ok(reviewerHtml.includes('a'.repeat(64)), 'Reviewer HTML must include full 64-char SHA-256 hash')
  assert.ok(reviewerHtml.includes('@ 300 DPI'), 'Reviewer HTML must honor requested DPI')
  assert.ok(reviewerHtml.includes('Custom Methods Disclosure'), 'Reviewer HTML must preserve custom Methods disclosure')

  // 5g) Explicit scaleBarExempt: false overrides figure.nonMicroscopy
  const wbAuditOverride = qualityMod.runQualityAudit({
    layout: wbLayout,
    computed: wbComputed,
    panels: [{ ...wbPanels[0], scaleBarExempt: false }, wbPanels[1]],
    figureMap: wbFigMap,
    labelConfig: typesMod.defaultLabelConfig(),
    scaleBarConfig: typesMod.defaultScaleBarConfig(),
    insets: [],
  })
  assert.ok(
    wbAuditOverride.items.some((i) => i.id === 'scalebar' && i.severity === 'warn'),
    'Explicit scaleBarExempt=false must re-enable uncalibrated scalebar warning',
  )

  // 5h) One-click safe palette / vision mode preview must NEVER auto-check cvdChecked
  const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  assert.ok(
    !appSource.includes('cvdChecked: true'),
    'App.tsx must never auto-check checklist.cvdChecked when switching vision modes or clicking fix-cvd',
  )
  const magentaPanels = [
    { ...panels[0], adjustments: { ...typesMod.defaultAdjustments(), lut: 'magenta-cyan' } },
  ]
  const methodsMagentaUncheckedEn = qualityMod.generateMethodsDisclosure({
    lang: 'en',
    layout,
    panels: magentaPanels,
    figureMap,
    quality: cvdOkQuality,
    checklist: unchecked,
  })
  const methodsMagentaUncheckedZh = qualityMod.generateMethodsDisclosure({
    lang: 'zh',
    layout,
    panels: magentaPanels,
    figureMap,
    quality: cvdOkQuality,
    checklist: unchecked,
  })
  assert.ok(
    methodsMagentaUncheckedEn.includes('Author confirmation pending') &&
      !methodsMagentaUncheckedEn.includes('author confirmed color accessibility'),
    'Applying magenta-cyan LUT alone must not claim EN CVD/grayscale verification',
  )
  assert.ok(
    methodsMagentaUncheckedZh.includes('待作者确认') &&
      !methodsMagentaUncheckedZh.includes('作者已确认完成 Machado (2009) 色盲与 BT.709 灰度'),
    'Applying magenta-cyan LUT alone must not claim ZH CVD/grayscale verification',
  )

  console.log(
    'PASS [P0/P1 Bugfixes]: HiLo grayscale clipping, cvd-ok Methods fix, EN Legend parens, inverted ZNCC, Illustrator SVG, Reviewer HTML alignment/SHA-256, WB exempt toggle, manual-only cvdChecked sign-off',
  )
} finally {
  await server.close()
}
