import { expect, it } from 'vitest'
import { placeWindow } from './bounds.ts'

const screen = { x: 0, y: 25, width: 1440, height: 875 }
const second = { x: 1440, y: 0, width: 1920, height: 1080 }
const usual = { width: 960, height: 700 }
const over = { x: 100, y: 50, width: 1280, height: 820 }

it('opens a window where it was, while that is on a screen', () => {
  const saved = { x: 1500, y: 40, width: 800, height: 600 }
  expect(placeWindow(saved, [screen, second], usual, over)).toEqual(saved)
  const middle = { x: 260, y: 110, ...usual }
  // that screen is gone, its title bar is above every one, or nothing was kept
  expect(placeWindow(saved, [screen], usual, over)).toEqual(middle)
  expect(placeWindow({ ...saved, x: 10, y: -50 }, [screen], usual, over)).toEqual(middle)
  expect(placeWindow(undefined, [screen], usual, over)).toEqual(middle)
  expect(placeWindow({ x: 1 } as never, [screen], usual, over)).toEqual(middle)
})
