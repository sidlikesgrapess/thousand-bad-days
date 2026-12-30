import type { Outcome } from "../lib/days.ts";

/** The marks of the wall, 22 units high. `line` is a stroke's width, and a path without one is filled. */
interface Shape {
  color: string;
  width: number;
  line?: number;
  /** A few hands' worth, so a row never looks stamped. */
  paths: string[];
}
export const MARKS: Record<Outcome, Shape> = {
  right: {
    color: "#ffd24a",
    width: 22,
    paths: [
      "M11 .5C17 .3 21.6 5 21.5 11C21.4 17.2 17 21.6 11 21.5C5 21.4 .4 17 .5 11C.6 5 5 .7 11 .5Z",
      "M11.8 .7C17.8 1.100 21.900 5.800 21.300 11.800C20.700 17.700 16.200 21.800 10.300 21.300C4.400 20.800 .1 16.300 .7 10.300C1.200 4.600 5.800 .2 11.800 .7Z",
    ],
  },
  refused: {
    color: "#a3ada9",
    width: 22,
    line: 2.4,
    paths: [
      "M11 1.800C16.400 1.600 20.400 6 20.200 11C20 16.600 16 20.400 11 20.200C5.600 20 1.700 16 1.800 11C1.900 5.600 6 2 11 1.800Z",
      "M11.700 2C17 2.400 20.600 6.500 20 11.700C19.400 17 15.600 20.600 10.400 20C5 19.400 1.500 15.500 2 10.400C2.500 5 6.500 1.600 11.700 2Z",
    ],
  },
  lied: {
    color: "#ff6f59",
    width: 49,
    paths: [
      "M12 1C24 .3 36 .8 45 .6C48 .7 48.800 2 48.700 5C49 10 48.800 14 48.500 18C48.300 20.800 47 21.600 44.500 21.500C34 21.800 22 21.200 12 21.400C4.500 21.200 .4 17 .5 11C.6 5 5 1.200 12 1Z",
      "M12 .5C22 1.200 34 .3 44 1C47.500 1 48.500 2.500 48.600 6C48.300 10 49 14 48.600 17C48.500 20.300 47 21.300 44 21.200C34 20.900 23 21.700 12 21.600C5 21.500 .8 17 .4 11.500C.3 5 4.500 .6 12 .5Z",
    ],
  },
  strayed: { color: "#a3ada9", width: 22, line: 2.8, paths: ["M5 5L17 17M17 5L5 17"] },
};

export const Mark = ({ outcome }: { outcome: Outcome }) => {
  const { color, width, line, paths } = MARKS[outcome];
  return (
    <svg className="mark" viewBox={`0 0 ${width} 22`} width={width} height="22" aria-hidden="true">
      <path d={paths[0]} fill={line ? "none" : color} stroke={line ? color : "none"} strokeWidth={line} strokeLinecap="round" />
    </svg>
  );
};
