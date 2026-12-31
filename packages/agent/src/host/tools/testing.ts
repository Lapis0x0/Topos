import type { CliTools } from '../../core/cli-runtime/cli-host.ts'

/** No tools at all, for a test that is about something else. */
export const NO_TOOLS: CliTools = {
  list: () => [],
  call: async (name) => ({ text: `There is no tool named ${name}.`, isError: true }),
  serve: async () => ({ url: 'http://127.0.0.1:0/mcp', headers: {} }),
}
