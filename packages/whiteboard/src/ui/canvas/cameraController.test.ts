// The camera's "I moved" notification, which is what a screen-space follower
// that is not the toolbar hangs off (the Quick Ask panel anchored to an open
// card editor). Covered here rather than through the
// canvas because the contract is the camera's: every transform write, once
// each, and nothing after the disposer runs.

import type { BoardViewContext } from '../../platform/types.ts'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CAMERA } from '../../domain/fileFormat.ts'

import { CameraController } from './cameraController.ts'

function fakeElement(): HTMLElement {
  return {
    style: { setProperty: () => undefined },
  } as unknown as HTMLElement
}

function createController(options: { world?: HTMLElement; isOverviewActive?: () => boolean } = {}): CameraController {
  const win = {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    matchMedia: () => ({ matches: false }),
  }
  const context = {
    getWindow: () => win,
  } as unknown as BoardViewContext
  return new CameraController(context, fakeElement(), options.world ?? fakeElement(), [], [], {
    isParseFailed: () => false,
    isEditingWheelTarget: () => false,
    scrollFocusedCardBy: () => false,
    zoomFocusedPortalBy: () => false,
    setInteracting: () => undefined,
    getSelectedNodes: () => [],
    getAllNodes: () => [],
    commitCamera: () => undefined,
    afterCameraReset: () => undefined,
    isOverviewActive: options.isOverviewActive ?? (() => false),
  })
}

describe('CameraController.subscribeViewChange', () => {
  it('notifies on every camera write and stops once disposed', () => {
    const controller = createController()
    let moves = 0
    const unsubscribe = controller.subscribeViewChange(() => {
      moves += 1
    })

    controller.loadCamera({ ...DEFAULT_CAMERA, x: 40 })
    expect(moves).toBe(1)

    // A pan writes the transform per frame, and each of those is a move.
    controller.updatePan(controller.view, { x: 0, y: 0 }, { x: 12, y: 0 })
    controller.updatePan(controller.view, { x: 0, y: 0 }, { x: 24, y: 0 })
    expect(moves).toBe(3)

    unsubscribe()
    controller.loadCamera({ ...DEFAULT_CAMERA, x: 80 })
    expect(moves).toBe(3)
  })

  it('keeps subscribers independent', () => {
    const controller = createController()
    let first = 0
    let second = 0
    const disposeFirst = controller.subscribeViewChange(() => {
      first += 1
    })
    controller.subscribeViewChange(() => {
      second += 1
    })

    controller.loadCamera({ ...DEFAULT_CAMERA, x: 10 })
    disposeFirst()
    controller.loadCamera({ ...DEFAULT_CAMERA, x: 20 })

    expect(first).toBe(1)
    expect(second).toBe(2)
  })
})

describe("a card's line", () => {
  it('is a pixel on screen zoomed out, its own width zoomed in, and brought up to date as the overview ends', () => {
    const written: string[] = []
    const world = {
      style: { setProperty: (name: string, value: string) => name === '--topos-whiteboard-card-stroke-width' && written.push(value) },
    } as unknown as HTMLElement
    let overview = false
    const controller = createController({ world, isOverviewActive: () => overview })
    controller.loadCamera({ ...DEFAULT_CAMERA, scale: 0.5 })
    controller.loadCamera({ ...DEFAULT_CAMERA, scale: 2 })
    expect(written).toEqual(['2px', '1px'])

    overview = true
    controller.loadCamera({ ...DEFAULT_CAMERA, scale: 0.25 })
    expect(written).toHaveLength(2)
    controller.flushOverviewChromeZoomScale()
    expect(written.at(-1)).toBe('4px')
  })
})
