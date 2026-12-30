import type { Outcome } from "../lib/days.ts";

/**
 * The four tiles, each on a 100 by 100 square. The wall, the counts and the icons all draw these.
 * Each is a list of [colour variable, path]. A right tile joins up with its neighbours, a refusal is
 * left blank, a lie breaks the pattern, and a stray is a hole.
 */
export const TILES: Record<Outcome, [string, string][]> = {
  right: [
    ["--tile", "M0 0H100V100H0Z"],
    ["--motif", "M0 0H34A34 34 0 0 1 0 34ZM100 0V34A34 34 0 0 1 66 0ZM100 100H66A34 34 0 0 1 100 66ZM0 100V66A34 34 0 0 1 34 100ZM50 32L68 50L50 68L32 50Z"],
  ],
  refused: [
    ["--blank-edge", "M0 0H100V100H0Z"],
    ["--blank", "M10 10H90V90H10Z"],
  ],
  lied: [
    ["--lie", "M0 0H100V100H0Z"],
    ["--on-lie", "M0 0H30L100 70V100H70L0 30Z"],
  ],
  strayed: [["--blank-edge", "M36 36H64V64H36Z"]],
};

export const Tile = ({ outcome }: { outcome: Outcome }) => (
  <svg className="tile" viewBox="0 0 100 100" aria-hidden="true">
    {TILES[outcome].map(([color, path]) => (
      <path key={color} d={path} style={{ fill: `var(${color})` }} />
    ))}
  </svg>
);
