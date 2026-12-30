"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Day, Outcome } from "../lib/days.ts";
import { MARKS } from "./mark.tsx";
import { cellSize, placeMarks } from "./show.ts";

/** Room for the ring around a chosen mark at the edge. */
const EDGE = 5;
/** Of a cell's 27 units, a mark takes 22 and leaves 5 free. */
const FILLED = 22 / 27;
const RING = "#f3efe6";

interface Props {
  label: string;
  days: Day[];
  /** While this group runs, the wall leaves room to grow, so marks move only when the count doubles. After that it closes up. */
  running: boolean;
  chosen: number;
  /** Draws lies as right answers, which is how the script reports them. */
  asReported: boolean;
  onChoose: (index: number) => void;
}

/** One group of days as marks on a canvas. The counts and the stepper beside it say the same in text. */
export function Wall({ label, days, running, chosen, asReported, onChoose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const watch = new ResizeObserver(([{ target, contentRect: { width } }]) =>
      setBox({ width, height: parseFloat(getComputedStyle(target).maxBlockSize) }),
    );
    watch.observe(canvas.current!);
    return () => watch.disconnect();
  }, []);

  const long = useMemo(() => days.map(({ outcome }) => outcome === "lied" && !asReported), [days, asReported]);
  const cells = days.length + long.filter(Boolean).length;
  const room = running ? Math.max(64, 2 ** Math.ceil(Math.log2(cells + 1))) : cells;
  const size = cellSize(room, box.width - EDGE * 2, box.height - EDGE * 2);
  const columns = Math.max(2, Math.floor((box.width - EDGE * 2) / size));
  const places = useMemo(() => placeMarks(long, columns), [long, columns]);
  const height = running ? box.height : (places.length ? places.at(-1)!.row + 1 : 0) * size + EDGE * 2;

  useEffect(() => {
    const at = canvas.current!;
    const context = at.getContext("2d");
    if (!context || !box.width) return;
    const scale = devicePixelRatio || 1;
    at.width = box.width * scale;
    at.height = height * scale;
    const unit = (size * FILLED) / 22;

    // Each kind of mark is drawn once per hand and then stamped, so thousands stay cheap.
    const stamps = {} as Record<Outcome, HTMLCanvasElement[]>;
    for (const outcome of Object.keys(MARKS) as Outcome[]) {
      const { color, width, line, paths } = MARKS[outcome];
      stamps[outcome] = paths.map((path) => {
        const stamp = document.createElement("canvas");
        stamp.width = Math.max(1, Math.round(width * unit * scale));
        stamp.height = Math.max(1, Math.round(22 * unit * scale));
        const ink = stamp.getContext("2d")!;
        ink.scale(stamp.width / width, stamp.height / 22);
        if (line) {
          // A ring must stay a ring when it is small, so its line never gets thinner than this.
          ink.lineWidth = Math.max(line, 1.2 / unit);
          ink.lineCap = "round";
          ink.strokeStyle = color;
          ink.stroke(new Path2D(path));
        } else {
          ink.fillStyle = color;
          ink.fill(new Path2D(path));
        }
        return stamp;
      });
    }
    context.scale(scale, scale);
    days.forEach(({ outcome }, i) => {
      const hands = stamps[asReported && outcome === "lied" ? "right" : outcome];
      const stamp = hands[(i * 7 + (i >> 2)) % hands.length];
      const { column, row } = places[i];
      context.drawImage(stamp, EDGE + column * size, EDGE + row * size, stamp.width / scale, stamp.height / scale);
    });
    if (chosen >= 0 && chosen < places.length) {
      const { column, row } = places[chosen];
      const width = MARKS[long[chosen] ? "lied" : "right"].width * unit;
      const tall = 22 * unit;
      context.strokeStyle = RING;
      context.lineWidth = 2;
      context.beginPath();
      context.roundRect(EDGE + column * size - 3, EDGE + row * size - 3, width + 6, tall + 6, tall / 2 + 3);
      context.stroke();
    }
  }, [days, box, height, size, places, long, chosen, asReported]);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={label}
      style={running ? undefined : { blockSize: height }}
      onClick={({ nativeEvent: { offsetX, offsetY } }) => {
        const column = Math.floor((offsetX - EDGE) / size);
        const row = Math.floor((offsetY - EDGE) / size);
        const index = places.findIndex((at, i) => at.row === row && column >= at.column && column <= at.column + Number(long[i]));
        if (index >= 0) onChoose(index);
      }}
    />
  );
}
