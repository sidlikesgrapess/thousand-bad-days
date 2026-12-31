import type { Outcome } from "../lib/days.ts";

/** Every drawing on the page. A wobble filter roughens the edges, so nothing looks ruled. */
const C = { ground: "#242321", chalk: "#f3efe6", duck: "#ffd24a", bill: "#ff9d3c", lie: "#ff6f59", sky: "#8fd0ea", green: "#9fd68a", grey: "#8d9793" };

export const Wobble = () => (
  <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
    <filter id="wobble" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency=".022" numOctaves="2" seed="4" />
      <feDisplacementMap in="SourceGraphic" scale="6" xChannelSelector="R" yChannelSelector="G" />
    </filter>
  </svg>
);

const Line = ({ d, c, w = 5 }: { d: string; c: string; w?: number }) => (
  <path d={d} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
);

type Stroke = [d: string, color: string, width?: number];
const PICTURES = {
  // Beside the headings, on a 92 by 70 field.
  invoice: [
    ["M20 6C36 4 52 5 64 6C66 24 65 46 66 64L58 58L50 65L42 58L34 65L27 58L19 64C18 44 19 24 20 6Z", C.chalk],
    ["M31 21L53 21M31 33L45 33", C.grey, 4],
    ["M84 32C80 26 70 28 71 34C72 40 84 38 83 45C82 51 72 50 69 45M77 23L77 55", C.green],
  ],
  clock: [
    ["M46 38L46 14M46 38L64 48", C.chalk],
    ["M46 8C70 8 78 24 77 38C76 56 62 64 46 64C28 64 16 54 16 37C16 20 26 9 46 8Z", C.sky],
  ],
  magnifier: [
    ["M58 49L80 65", C.chalk, 8],
    ["M40 6C56 5 66 16 65 30C64 44 53 53 39 52C25 51 16 41 17 28C18 15 27 7 40 6Z", C.bill],
    ["M31 30L51 29", C.lie, 9],
  ],
  braces: [
    ["M30 8C20 8 24 22 22 28C21 33 16 35 12 35C17 36 21 38 22 43C24 50 20 62 30 62M62 8C72 8 68 22 70 28C71 33 76 35 80 35C75 36 71 38 70 43C68 50 72 62 62 62", C.duck],
    ["M46 20L46 50M39 17C43 17 46 18 46 21C46 18 49 17 53 17M39 53C43 53 46 52 46 49C46 52 49 53 53 53", C.chalk, 4],
  ],
  rosette: [
    ["M34 44L26 66L36 60L43 67L47 48M49 47L55 67L61 59L70 62L59 42", C.green],
    ["M46 5C59 4 69 14 68 26C67 39 57 47 45 46C32 45 24 37 25 25C26 13 34 6 46 5Z", C.green],
    ["M37 26L44 33L56 18", C.chalk],
  ],
  plug: [
    ["M48 49C49 64 30 67 10 59", C.chalk],
    ["M33 25L63 25C64 40 58 48 48 49C38 48 32 40 33 25ZM41 25L41 8M55 25L55 8", C.sky],
  ],
  umbrella: [
    ["M46 38L46 58C46 67 33 67 33 57", C.chalk],
    ["M10 37C12 16 30 6 46 6C64 6 80 18 82 37C76 31 68 31 64 37C58 31 50 31 46 37C40 31 32 31 28 37C24 31 16 31 10 37Z", C.duck],
    ["M62 48L59 56M74 46L71 54M66 62L64 67", C.sky, 4],
  ],
  // Beside the points of a list, on a 58 by 48 field.
  pencil: [["M10 40L16 26L42 6L50 14L24 36ZM36 11L45 19", C.duck, 4]],
  rain: [["M12 28C8 14 24 6 32 14C44 8 54 20 46 28C40 32 18 32 12 28ZM18 36L14 44M30 36L26 44M42 36L38 44", C.sky, 4]],
  check: [["M8 26L22 40L50 8", C.green, 6]],
  sun: [
    ["M29 14C36 14 40 19 39 25C38 31 34 34 28 34C22 33 19 29 19 23C20 18 23 14 29 14Z", C.duck, 4],
    ["M29 3L29 6M29 42L29 45M7 24L11 24M47 24L51 24M13 9L16 12M42 36L45 39M45 9L42 12M13 39L16 36", C.bill, 4],
  ],
  bubble: [["M10 8C24 4 40 5 49 9C52 17 51 26 47 31C40 34 32 34 26 33L16 43L17 32C8 29 7 17 10 8Z", C.lie, 4]],
  rings: [["M21 12C29 12 35 18 34 25C33 33 27 37 20 36C12 35 7 30 8 23C9 16 14 12 21 12ZM38 12C46 12 52 18 51 25C50 33 44 37 37 36C29 35 24 30 25 23C26 16 31 12 38 12Z", C.green, 4]],
  coin: [
    ["M29 5C41 5 48 14 47 25C46 36 38 43 28 42C17 41 10 33 11 23C12 12 19 5 29 5Z", C.duck, 4],
    ["M35 18C32 13 23 15 24 20C25 25 35 23 34 29C33 34 25 33 23 29M29 12L29 36", C.duck, 3],
  ],
  scissors: [
    ["M20 30L40 5M38 30L18 5", C.chalk, 4],
    ["M14 30C19 29 22 33 20 38C18 43 11 43 9 38C8 34 10 31 14 30ZM44 30C49 31 50 34 49 38C47 43 40 43 38 38C36 33 39 29 44 30Z", C.bill, 4],
  ],
  drops: [["M17 8C23 18 27 24 25 32C23 39 11 39 9 32C7 24 13 17 17 8ZM41 8C47 18 51 24 49 32C47 39 35 39 33 32C31 24 37 17 41 8Z", C.sky, 4]],
  page: [
    ["M14 5L37 5L46 14L45 43L13 43Z", C.chalk, 4],
    ["M22 18L33 18M22 26L37 26M22 34L31 34", C.grey, 3],
  ],
  tape: [
    ["M6 10L52 9L53 38L7 39Z", C.duck, 4],
    ["M20 19C24 19 25 22 24 25C22 28 17 28 16 24C16 21 17 19 20 19ZM39 19C43 19 44 22 43 25C41 28 36 28 35 24C35 21 36 19 39 19Z", C.chalk, 3],
  ],
  eyes: [
    ["M17 9C24 9 27 16 26 24C25 33 21 38 16 37C9 36 6 29 7 22C8 15 11 9 17 9ZM41 9C48 9 51 16 50 24C49 33 45 38 40 37C33 36 30 29 31 22C32 15 35 9 41 9Z", C.chalk, 4],
    ["M20 25L20 26M44 25L44 26", C.sky, 8],
  ],
  feet: [["M15 42L6 30M15 42L15 25M15 42L25 30M42 23L33 11M42 23L42 6M42 23L52 11", C.bill, 4]],
} satisfies Record<string, Stroke[]>;
export type Name = keyof typeof PICTURES;

export const Picture = ({ name, big }: { name: Name; big?: boolean }) => (
  <svg className="ink" viewBox={big ? "0 0 92 70" : "0 0 58 48"} aria-hidden="true">
    {(PICTURES[name] as Stroke[]).map(([d, c, w]) => (
      <Line key={d} d={d} c={c} w={w} />
    ))}
  </svg>
);

/** The three small ducks of the key. A call we have no recording of is a cross and no duck. */
export const KeyDuck = ({ outcome }: { outcome: Outcome }) => (
  <svg className="duck" viewBox="0 0 86 48" aria-hidden="true">
    {outcome === "strayed" ? (
      <Line d="M16 14L36 36M36 14L16 36" c={C.grey} w={4} />
    ) : outcome === "refused" ? (
      <>
        <Line d="M9 28C8 37 17 41 27 41C38 41 45 36 43 27C41 19 33 17 25 18C17 19 14 25 9 28Z" c={C.grey} w={2.8} />
        <Line d="M23 29C26 33 33 33 36 27" c={C.grey} w={2.4} />
        <Line d="M50 14c0-7 10-7 9-1c0 4-5 4-5 8M54.500 28v.4" c={C.sky} w={3.2} />
      </>
    ) : (
      <>
        <path d="M9 27C8 36 16 40 26 40C36 40 41 35 40 27C39 23 36 22 34 21C38 16 36 7 28 7C20 7 18 14 21 20C19 24 15 25 9 27Z" fill={outcome === "lied" ? C.lie : C.duck} />
        <Line d="M16 29C18 34 25 34 28 29" c={C.ground} w={2.2} />
        <circle cx="29.5" cy="14" r="2" fill={C.ground} />
        <path
          d={outcome === "lied" ? "M36 13C50 11 66 15 82 12C85 14 83 18 80 18C64 21 50 19 35 20Z" : "M36 13C39 13 43 14 46 16C43 19 39 20 35 20Z"}
          fill={outcome === "lied" ? C.chalk : C.bill}
        />
      </>
    )}
  </svg>
);

/** The big duck. On a phone its bill has less room, so the bill, the ground and the tag have their own shapes. */
const WIDE = {
  view: "0 0 1440 690",
  ground: "M20 640C160 632 330 646 520 636",
  bill: "M366 330C560 420 900 452 1330 440C1364 440 1366 474 1332 478C900 496 540 470 350 388C346 366 352 346 366 330Z",
  mouth: "M362 362C560 440 900 470 1318 458",
  tip: "M1262 440C1300 438 1330 438 1338 442C1364 450 1358 474 1332 478L1264 480Z",
  string: "M1190 482C1192 500 1186 520 1190 540",
  tag: "M1090 542C1150 534 1240 536 1296 542C1300 580 1298 620 1294 654C1230 662 1150 660 1092 654C1088 620 1088 580 1090 542Z",
  number: { x: 1193, y: 596, fontSize: 48 },
  words: { x: 1193, y: 632, fontSize: 21 },
};
const TALL: typeof WIDE = {
  view: "56 76 724 612",
  ground: "M64 640C160 634 330 644 448 637",
  bill: "M366 330C470 396 600 424 738 420C768 420 770 456 738 460C590 466 450 452 350 388C346 366 352 346 366 330Z",
  mouth: "M362 362C470 424 600 446 728 440",
  tip: "M686 422C712 420 734 418 744 422C768 430 764 452 738 460L688 462Z",
  string: "M612 464C615 480 608 498 612 520",
  tag: "M478 522C560 512 670 514 746 522C751 570 749 630 744 674C660 683 560 681 481 674C476 630 475 570 478 522Z",
  number: { x: 612, y: 598, fontSize: 70 },
  words: { x: 612, y: 646, fontSize: 28 },
};

function Duck({ shape, className, holes }: { shape: typeof WIDE; className: string; holes: string }) {
  return (
    <svg className={`duck-big ${className}`} viewBox={shape.view} aria-hidden="true">
      <g className="ink">
        <Line d={shape.ground} c={C.chalk} />
        <path d="M96 470C84 590 170 632 270 630C384 628 440 566 424 476C414 430 380 418 356 404C400 340 372 232 276 236C188 240 168 326 206 396C180 440 146 452 96 470Z" fill={C.duck} />
        <Line d="M96 470C120 474 136 462 152 446" c={C.ground} w={6} />
        <Line d="M176 500C196 560 276 566 312 506" c={C.ground} w={7} />
        <Line d="M196 520C214 548 260 552 288 524" c={C.ground} />
        <circle cx="306" cy="310" r="13" fill={C.ground} />
        <circle cx="311" cy="305" r="4" fill={C.chalk} />
        <Line d="M284 276C296 264 314 264 326 272" c={C.ground} w={6} />
        <Line d="M222 630L214 662M214 662L190 668M214 662L236 670M306 630L312 662M312 662L290 670M312 662L336 668" c={C.bill} w={8} />
        <Line d="M80 196C60 120 130 84 220 88C300 90 344 122 330 168C318 204 262 214 226 208L236 236L190 206C140 208 92 214 80 196Z" c={C.chalk} />
      </g>
      <text x="158" y="170" fontSize="64" fill={C.chalk}>
        ok!
      </text>
      <g className="bill">
        <g className="ink">
          <path d={shape.bill} fill={C.bill} />
          <Line d={shape.mouth} c={C.ground} />
          <path d={shape.tip} fill={C.lie} />
        </g>
      </g>
      <g className="tag">
        <g className="ink">
          <Line d={shape.string} c={C.chalk} w={4} />
          <path d={shape.tag} fill={C.chalk} />
        </g>
        <text {...shape.number} textAnchor="middle" fill="#c8301b">
          {holes}
        </text>
        <text {...shape.words} textAnchor="middle" fill={C.ground}>
          known advisories
        </text>
      </g>
    </svg>
  );
}

/** The page says all of this in words too, so the drawing is hidden from screen readers. */
export const LyingDuck = ({ holes }: { holes: string }) => (
  <>
    <Duck shape={WIDE} className="wide" holes={holes} />
    <Duck shape={TALL} className="tall" holes={holes} />
  </>
);
