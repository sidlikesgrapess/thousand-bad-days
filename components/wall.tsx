"use client";
import { useEffect, useRef, useState } from "react";
import type { Day, Outcome } from "../lib/days.ts";
import { tileSize } from "./show.ts";
import { TILES } from "./tile.tsx";

/** Room for the ring around a chosen tile at the edge. */
const EDGE = 5;

interface Props {
  label: string;
  days: Day[];
  /** While this group runs, the wall leaves room to grow, so tiles move only when the count doubles. After that it closes up. */
  running: boolean;
  chosen: number;
  /** Draws lies as right answers, which is how the script reports them. */
  asReported: boolean;
  onChoose: (index: number) => void;
}

/** One group of days as tiles on a canvas. The counts and the stepper beside it say the same in text. */
export function Wall({ label, days, running, chosen, asReported, onChoose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [theme, setTheme] = useState(0);

  useEffect(() => {
    const watch = new ResizeObserver(([{ target, contentRect: { width } }]) =>
      setBox({ width, height: parseFloat(getComputedStyle(target).maxBlockSize) }),
    );
    watch.observe(canvas.current!);
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const change = () => setTheme((n) => n + 1);
    dark.addEventListener("change", change);
    return () => {
      watch.disconnect();
      dark.removeEventListener("change", change);
    };
  }, []);

  const room = running ? Math.max(64, 2 ** Math.ceil(Math.log2(days.length + 1))) : days.length;
  const size = tileSize(room, box.width - EDGE * 2, box.height - EDGE * 2);
  const columns = Math.max(1, Math.floor((box.width - EDGE * 2) / size));
  const height = running ? box.height : Math.ceil(days.length / columns) * size + EDGE * 2;

  useEffect(() => {
    const at = canvas.current!;
    const context = at.getContext("2d");
    if (!context || !box.width) return;
    const scale = devicePixelRatio || 1;
    at.width = box.width * scale;
    at.height = height * scale;
    const style = getComputedStyle(at);
    const grout = size > 5 ? 1 : 0;
    const drawn = size - grout;

    // Each kind of tile is drawn once and then stamped, so thousands stay cheap.
    const stamps = {} as Record<Outcome, HTMLCanvasElement>;
    for (const outcome of Object.keys(TILES) as Outcome[]) {
      const stamp = (stamps[outcome] = document.createElement("canvas"));
      stamp.width = stamp.height = Math.max(1, Math.round(drawn * scale));
      const ink = stamp.getContext("2d")!;
      ink.scale(stamp.width / 100, stamp.width / 100);
      for (const [color, path] of TILES[outcome]) {
        ink.fillStyle = style.getPropertyValue(color);
        ink.fill(new Path2D(path));
      }
    }
    context.scale(scale, scale);
    const place = (i: number) => [EDGE + (i % columns) * size, EDGE + Math.floor(i / columns) * size] as const;
    days.forEach(({ outcome }, i) => {
      const [x, y] = place(i);
      context.drawImage(stamps[asReported && outcome === "lied" ? "right" : outcome], x, y, drawn, drawn);
    });
    if (chosen >= 0 && chosen < days.length) {
      const [x, y] = place(chosen);
      for (const [color, out, width] of [["--ink", 2.5, 5], ["--ground", 1, 1.5]] as const) {
        context.strokeStyle = style.getPropertyValue(color);
        context.lineWidth = width;
        context.strokeRect(x - out, y - out, drawn + out * 2, drawn + out * 2);
      }
    }
  }, [days, box, height, size, columns, chosen, asReported, theme]);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={label}
      style={running ? undefined : { blockSize: height }}
      onClick={({ nativeEvent: { offsetX, offsetY } }) => {
        const column = Math.floor((offsetX - EDGE) / size);
        const index = Math.floor((offsetY - EDGE) / size) * columns + column;
        if (column >= 0 && column < columns && index in days) onChoose(index);
      }}
    />
  );
}
