/** The cells of a table that are selected, counted from 0; row 0 is the header. */
export interface CellRange {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

export interface TableSelection {
  /** The selected cells as a table of their own, under their headers and beside the first column. */
  content: string
  /** Lines of the source, from 1. */
  startLine: number
  endLine: number
}

/**
 * The selected cells of the table whose header is at line `headerLine` (from
 * 1) of `lines`, with what a reader needs to make sense of them: the header
 * row, the first column, and `...` where columns are left out.
 */
export function tableSelection(lines: readonly string[], headerLine: number, range: CellRange): TableSelection | null {
  const header = cellsOf(lines[headerLine - 1] ?? '')
  const end = Math.min(header.length - 1, range.endColumn)
  if (range.startColumn > end) return null
  const columns: (number | null)[] = []
  if (range.startColumn > 0) columns.push(0)
  if (range.startColumn > 1) columns.push(null)
  for (let column = range.startColumn; column <= end; column++) columns.push(column)
  if (end < header.length - 1) columns.push(null)

  const pick = (cells: readonly string[]) => `| ${columns.map((column) => (column === null ? '...' : (cells[column] ?? ''))).join(' | ')} |`
  // the delimiter row is in the source but not among the rows shown
  const lineOf = (row: number) => (row === 0 ? headerLine : headerLine + 1 + row)
  const rows: string[] = []
  for (let row = Math.max(1, range.startRow); row <= range.endRow; row++) {
    const line = lines[lineOf(row) - 1]
    if (line?.includes('|')) rows.push(pick(cellsOf(line)))
  }
  return {
    content: [pick(header), `| ${columns.map(() => '---').join(' | ')} |`, ...rows].join('\n'),
    startLine: lineOf(range.startRow),
    endLine: Math.max(lineOf(range.startRow), lineOf(range.endRow)),
  }
}

function cellsOf(line: string): string[] {
  const inner = line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim())
}

const cellAt = (node: Node | null, table: HTMLTableElement): HTMLTableCellElement | null => {
  const element = node instanceof Element ? node : node?.parentElement
  const cell = element?.closest<HTMLTableCellElement>('td, th')
  return cell && table.contains(cell) ? cell : null
}

/** The cells a selection in the page reaches over, when both its ends are in `table`. */
export function cellRange(table: HTMLTableElement, selection: Range): CellRange | null {
  const start = cellAt(selection.startContainer, table)
  const end = cellAt(selection.endContainer, table)
  if (!start || !end) return null
  const rowOf = (cell: HTMLTableCellElement) => [...table.rows].indexOf(cell.parentElement as HTMLTableRowElement)
  const rows = [rowOf(start), rowOf(end)]
  const columns = [start.cellIndex, end.cellIndex]
  return {
    startRow: Math.min(...rows),
    endRow: Math.max(...rows),
    startColumn: Math.min(...columns),
    endColumn: Math.max(...columns),
  }
}
