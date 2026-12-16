import type { ArchiveCatalog } from './data'

export type ArchiveCell = { lane: number; row: number }
export type ArchiveNavigation = { axis: 'row' | 'lane'; direction: number } | { cell: ArchiveCell }

// These are initial GPU capacity and physical spacing, not library cardinality.
export const LOOP_COLUMNS = 9
export const LOOP_ROWS = 32
// Joint fit of the 787 gate and both ranks, with the original GLB aspect.
// Unlike the film, a file can change roles without changing its face scale.
export const COLUMN_SPACING = 5.343
export const ROW_SPACING = .437
export const SHEET_DEPTH_SCALE = .385
export const SHELF_LIFT = .361
export const shelfCamera = {
  yaw: 65.75, elevation: 18.25, distance: 41.4, span: 5.984,
  x: -2.345, y: .53, z: .481
} as const
const POOL_LANES = [0, 1, 2, 3, 4, -2, -1, 5, 6]

export function wrap(value: number, count: number) { return ((value % count) + count) % count }
export function nearestOccurrence(value: number, center: number, period: number) {
  return value + Math.floor((center - value + period / 2) / period) * period
}
export function fileAtCell({ lane, row }: ArchiveCell, catalog: ArchiveCatalog): number {
  const files = catalog.columnFiles(lane)
  return files[wrap(row - 12, files.length)]
}
export function selectionCell(index: number, current: ArchiveCell, navigation: ArchiveNavigation | undefined, catalog: ArchiveCatalog): ArchiveCell {
  if (navigation && 'cell' in navigation) return { ...navigation.cell }
  const next = catalog.fileLocation(index)
  const row = nearestOccurrence(next.row, current.row, catalog.columnFiles(next.lane).length)
  if (navigation?.axis === 'row') return { lane: current.lane, row: current.row + navigation.direction }
  return {
    lane: navigation?.axis === 'lane' ? current.lane + navigation.direction : nearestOccurrence(next.lane, current.lane, catalog.laneCount),
    row,
  }
}
export function poolCell(index: number): ArchiveCell {
  return { lane: POOL_LANES[Math.floor(index / LOOP_ROWS)], row: index % LOOP_ROWS }
}
export function cellKey(cell: ArchiveCell) { return `${cell.lane}:${cell.row}` }
export function sameCell(a: ArchiveCell, b: ArchiveCell) { return a.lane === b.lane && a.row === b.row }
