// YOLO's notificationService: which events are told, and how.
import type { NotificationOptions } from '../settings/settings.ts'

export interface NotificationEvent {
  type: 'approval_required' | 'task_completed'
  title: string
  body: string
  /** Events of the same key are one, also when another window of the app hears of it. */
  key: string
}

export const isWindowFocused = (): boolean => document.visibilityState !== 'hidden' && document.hasFocus()

export function shouldNotify(options: NotificationOptions | undefined, type: NotificationEvent['type'], focused: boolean): boolean {
  if (!options?.enabled) return false
  // the default is to leave the person be while they look at the app
  if ((options.timing ?? 'when-unfocused') === 'when-unfocused' && focused) return false
  return (type === 'approval_required' ? options.notifyOnApprovalRequired : options.notifyOnTaskCompleted) ?? true
}

/** Two rising notes for an approval, one lower for the end of a task. */
export function createSound(): (type: NotificationEvent['type']) => Promise<void> {
  let context: AudioContext | null = null
  const tone = async (frequency: number, durationMs: number, startOffsetMs: number, gainValue: number) => {
    if (typeof AudioContext === 'undefined') return
    context ??= new AudioContext()
    if (context.state === 'suspended') await context.resume()
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const startAt = context.currentTime + startOffsetMs / 1000
    const endAt = startAt + durationMs / 1000
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(frequency, startAt)
    gain.gain.setValueAtTime(0.0001, startAt)
    gain.gain.exponentialRampToValueAtTime(gainValue, startAt + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(startAt)
    oscillator.stop(endAt)
  }
  return async (type) => {
    if (type === 'approval_required') await Promise.all([tone(880, 120, 0, 0.11), tone(1174, 160, 140, 0.095)])
    else await tone(740, 240, 0, 0.09)
  }
}

/** Run `tell` in one of the app's open windows only. */
export function once(key: string, tell: () => void): void {
  if (!navigator.locks) return tell()
  void navigator.locks.request(`topos-agent-notice:${key}`, { ifAvailable: true }, async (lock) => {
    if (!lock) return
    tell()
    await new Promise((done) => setTimeout(done, 2000))
  })
}
