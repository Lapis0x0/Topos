/// <reference lib="webworker" />

// MathJax in a worker, with SVG output and no DOM: the output tree (its lite
// DOM) is read into shapes (./layout.ts) and those are what leave the worker.
// The packages are those YOLO's boards were written with (Obsidian's set); no
// loader is here, so each is in from the start.

import { MathJaxTexFont } from '@mathjax/mathjax-tex-font/mjs/svg.js'
import { liteAdaptor } from '@mathjax/src/mjs/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from '@mathjax/src/mjs/handlers/html.js'
import { TeX } from '@mathjax/src/mjs/input/tex.js'
import '@mathjax/src/mjs/input/tex/action/ActionConfiguration.js'
import '@mathjax/src/mjs/input/tex/ams/AmsConfiguration.js'
import '@mathjax/src/mjs/input/tex/amscd/AmsCdConfiguration.js'
import '@mathjax/src/mjs/input/tex/base/BaseConfiguration.js'
import '@mathjax/src/mjs/input/tex/bbox/BboxConfiguration.js'
import '@mathjax/src/mjs/input/tex/boldsymbol/BoldsymbolConfiguration.js'
import '@mathjax/src/mjs/input/tex/braket/BraketConfiguration.js'
import '@mathjax/src/mjs/input/tex/bussproofs/BussproofsConfiguration.js'
import '@mathjax/src/mjs/input/tex/cancel/CancelConfiguration.js'
import '@mathjax/src/mjs/input/tex/cases/CasesConfiguration.js'
import '@mathjax/src/mjs/input/tex/centernot/CenternotConfiguration.js'
import '@mathjax/src/mjs/input/tex/color/ColorConfiguration.js'
import '@mathjax/src/mjs/input/tex/colortbl/ColortblConfiguration.js'
import '@mathjax/src/mjs/input/tex/configmacros/ConfigMacrosConfiguration.js'
import '@mathjax/src/mjs/input/tex/empheq/EmpheqConfiguration.js'
import '@mathjax/src/mjs/input/tex/enclose/EncloseConfiguration.js'
import '@mathjax/src/mjs/input/tex/extpfeil/ExtpfeilConfiguration.js'
import '@mathjax/src/mjs/input/tex/gensymb/GensymbConfiguration.js'
import '@mathjax/src/mjs/input/tex/html/HtmlConfiguration.js'
import '@mathjax/src/mjs/input/tex/mathtools/MathtoolsConfiguration.js'
import '@mathjax/src/mjs/input/tex/mhchem/MhchemConfiguration.js'
import '@mathjax/src/mjs/input/tex/newcommand/NewcommandConfiguration.js'
import '@mathjax/src/mjs/input/tex/noerrors/NoErrorsConfiguration.js'
import '@mathjax/src/mjs/input/tex/noundefined/NoUndefinedConfiguration.js'
import '@mathjax/src/mjs/input/tex/tagformat/TagFormatConfiguration.js'
import '@mathjax/src/mjs/input/tex/textcomp/TextcompConfiguration.js'
import '@mathjax/src/mjs/input/tex/textmacros/TextMacrosConfiguration.js'
import '@mathjax/src/mjs/input/tex/unicode/UnicodeConfiguration.js'
import '@mathjax/src/mjs/input/tex/upgreek/UpgreekConfiguration.js'
import '@mathjax/src/mjs/input/tex/verb/VerbConfiguration.js'
import { mathjax } from '@mathjax/src/mjs/mathjax.js'
import { SVG } from '@mathjax/src/mjs/output/svg.js'

import type { MathLayout, MathRequest } from '../platform/types.ts'

import { readLayout } from './layout.ts'

declare const self: DedicatedWorkerGlobalScope

const PACKAGES = [
  'base',
  'ams',
  'newcommand',
  'textmacros',
  'noundefined',
  'configmacros',
  'action',
  'amscd',
  'bbox',
  'boldsymbol',
  'braket',
  'bussproofs',
  'cancel',
  'cases',
  'centernot',
  'color',
  'colortbl',
  'empheq',
  'enclose',
  'extpfeil',
  'gensymb',
  'html',
  'mathtools',
  'mhchem',
  'noerrors',
  'tagformat',
  'textcomp',
  'unicode',
  'upgreek',
  'verb',
]

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)
const document = mathjax.document('', {
  InputJax: new TeX({ packages: PACKAGES }),
  // Each glyph its own path, not a `<use>` of one defined elsewhere.
  OutputJax: new SVG({ fontData: MathJaxTexFont, fontCache: 'none' }),
})

self.onmessage = (event: MessageEvent<{ id: number; payload: readonly MathRequest[] }>) => {
  const { id, payload } = event.data
  const result = payload.map(({ tex, display }): MathLayout | null => {
    try {
      return readLayout(adaptor, document.convert(tex, { display }))
    } catch {
      return null
    }
  })
  self.postMessage({ id, result })
}
