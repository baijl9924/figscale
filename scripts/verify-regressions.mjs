import assert from 'node:assert/strict'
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
        stroke() {},
        fillText() {},
        strokeText() {},
        drawImage() {},
        getImageData: () => imgData,
        putImageData() {},
        measureText: (txt) => ({ width: txt.length * 14 }),
        set fillStyle(_) {},
        set strokeStyle(_) {},
        set lineWidth(_) {},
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
} finally {
  await server.close()
}
