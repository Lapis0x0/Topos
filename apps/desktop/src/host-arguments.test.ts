import { parseArgs } from 'node:util'
import { describe, expect, it } from 'vitest'
import { hostArguments } from './host-arguments.ts'

describe('hostArguments', () => {
  it('passes values that begin with a dash', () => {
    const string = { type: 'string' } as const
    const { values } = parseArgs({
      args: hostArguments('-vault', '-_token', '/client', '-data'),
      options: { vault: string, port: string, token: string, static: string, data: string },
    })
    expect({ ...values }).toEqual({ vault: '-vault', port: '0', token: '-_token', static: '/client', data: '-data' })
  })
})
