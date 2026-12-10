/**
 * A TV size in `--u`, the responsive TV unit (docs/DESIGN.md, Type): `u(8)` is `calc(8 * var(--u))`.
 * Use it for sizes set from TSX inside `Screen` (avatar sizes, inline styles); never `vh`.
 */
export function u(n: number): string {
  return `calc(${n} * var(--u))`;
}
