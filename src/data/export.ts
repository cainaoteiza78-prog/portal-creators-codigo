import writeExcelFile from 'write-excel-file/browser'

type Cell = string | number | null

export interface SheetSpec {
  sheet: string
  header: string[]
  rows: Cell[][]
  widths?: number[]
}

/** Gera e baixa um .xlsx com uma aba por relatório.
 *  No app nativo (Capacitor) o download vira "compartilhar arquivo" — etapa das lojas. */
export async function exportXlsx(fileName: string, sheets: SheetSpec[]) {
  await writeExcelFile(
    sheets.map((s) => ({
      sheet: s.sheet,
      data: [s.header.map((h) => ({ value: h, fontWeight: 'bold' as const })), ...s.rows],
      columns: s.widths?.map((width) => ({ width })),
      stickyRowsCount: 1,
    })),
  ).toFile(fileName)
}
