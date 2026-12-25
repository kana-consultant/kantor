// Sizes at full scale. The building is drawn larger or smaller so that the
// letter fills the panel.
const CELL_WIDTH = 42;
const CELL_HEIGHT = 54;
const WINDOW_WIDTH = 26;
const WINDOW_HEIGHT = 36;
const WINDOW_RADIUS = 3;
const HALO = 20;
const MAX_ZOOM = 1.7;
const PLAIN_ZOOM = 0.55;

const UNLIT = "rgb(255 255 255 / 0.07)";
const LIT = "#f2a41f";
const GLINT = "#ffe0a3";
const HALO_COLOR = "rgb(242 164 31 / 0.6)";

// The windows that stay lit, read as a K.
const letter = [
  "##.....##",
  "##....##.",
  "##...##..",
  "##..##...",
  "##.##....",
  "####.....",
  "##.##....",
  "##..##...",
  "##...##..",
  "##....##.",
  "##.....##",
];
const LETTER_COLUMNS = 9;
const LETTER_ROWS = letter.length;

// The opening, in ms: floors light up from the ground, then the building goes
// dark towards the letter.
const CLOSING_AT = 1650;
const LETTER_AT = 2000;
const OPENING_END = 2700;

// How fast a window reaches its new brightness. Lamps go out slower than they
// come on, and the trail behind the pointer is slower still.
const SWITCH_ON_MS = 90;
const SWITCH_OFF_MS = 220;
const TRAIL_MS = 650;
const POINTER_RADIUS = 88;
const VISIBLE = 0.004;

// The lights never stop, so they are drawn at 30 frames a second when nothing
// moves fast.
const CALM_FRAME_MS = 30;

// A band of light crosses the building every few seconds.
const WAVE_STEP_MS = 75;
const WAVE_LENGTH_MS = 620;

interface Pane {
  column: number;
  row: number;
  x: number;
  y: number;
  isLetter: boolean;
  /** Brightness when lit, from 0 to 1. */
  lamp: number;
  onAt: number;
  offAt: number;
  flickers: boolean;
  /** After the opening every window keeps switching on and off by itself. */
  isOn: boolean;
  changeAt: number;
  twinkleSpeed: number;
  twinklePhase: number;
  level: number;
  /** Extra shine on a window of the letter. */
  glint: number;
  trail: number;
}

/** A lamp lit by someone passing. */
interface Shift {
  pane: Pane;
  from: number;
  until: number;
}

// Going from one auth page to the next mounts a new building. It carries on
// from the last one instead of playing the opening again.
let lastVisit = { clock: 0, leftAt: Number.NEGATIVE_INFINITY };

const between = (min: number, max: number) => min + Math.random() * (max - min);

interface Grid {
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  zoom: number;
}

/** Fits whole windows to the panel, with one more around the letter. */
function fitGrid(width: number, height: number, showLetter: boolean): Grid {
  const zoom = showLetter
    ? Math.min(MAX_ZOOM, width / ((LETTER_COLUMNS + 2) * CELL_WIDTH), height / ((LETTER_ROWS + 2) * CELL_HEIGHT))
    : PLAIN_ZOOM;
  const gapX = (CELL_WIDTH - WINDOW_WIDTH) * zoom;
  const gapY = (CELL_HEIGHT - WINDOW_HEIGHT) * zoom;
  const columns = Math.max(1, Math.floor((width + gapX) / (CELL_WIDTH * zoom)));
  const rows = Math.max(1, Math.floor((height + gapY) / (CELL_HEIGHT * zoom)));
  return { columns, rows, cellWidth: (width + gapX) / columns, cellHeight: (height + gapY) / rows, zoom };
}

function buildPanes(grid: Grid, showLetter: boolean, clock: number): Pane[] {
  const { columns, rows, cellWidth, cellHeight } = grid;
  const reach = Math.hypot(columns, rows) / 2;
  const left = Math.floor((columns - LETTER_COLUMNS) / 2);
  const top = Math.floor((rows - LETTER_ROWS) / 2);

  return Array.from({ length: columns * rows }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const isLetter = showLetter && letter[row - top]?.[column - left] === "#";
    const distance = Math.hypot(column - columns / 2, row - rows / 2) / reach;

    return {
      column,
      row,
      x: column * cellWidth,
      y: row * cellHeight,
      isLetter,
      lamp: between(0.32, 0.75),
      onAt: 120 + (rows - 1 - row) * 75 + column * 16 + between(0, 260),
      offAt: isLetter ? LETTER_AT : CLOSING_AT + (1 - distance) * 550 + between(0, 260),
      flickers: Math.random() < 0.2,
      isOn: clock > OPENING_END && Math.random() < 0.4,
      changeAt: Math.max(clock, CLOSING_AT) + between(700, 3200),
      twinkleSpeed: between(0.0018, 0.0052),
      twinklePhase: between(0, Math.PI * 2),
      level: 0,
      glint: 0,
      trail: 0,
    };
  });
}

function addWindowPath(path: Path2D | CanvasRenderingContext2D, x: number, y: number, zoom: number) {
  if (typeof path.roundRect === "function") {
    path.roundRect(x, y, WINDOW_WIDTH * zoom, WINDOW_HEIGHT * zoom, WINDOW_RADIUS * zoom);
  } else {
    path.rect(x, y, WINDOW_WIDTH * zoom, WINDOW_HEIGHT * zoom);
  }
}

/** A lit window with its halo, painted once and stamped at any brightness. */
function paintLamp(scale: number, color: string) {
  const lamp = document.createElement("canvas");
  lamp.width = Math.ceil((WINDOW_WIDTH + HALO * 2) * scale);
  lamp.height = Math.ceil((WINDOW_HEIGHT + HALO * 2) * scale);
  const context = lamp.getContext("2d");
  if (context) {
    context.scale(scale, scale);
    context.shadowColor = HALO_COLOR;
    context.shadowBlur = HALO * scale;
    context.fillStyle = color;
    context.beginPath();
    addWindowPath(context, HALO, HALO, 1);
    context.fill();
  }
  return lamp;
}

/** Runs the lights of the building on a canvas. Returns the way to stop them. */
export function runFacadeLights(canvas: HTMLCanvasElement, showLetter: boolean) {
  const context = canvas.getContext("2d");
  if (!context) return () => {};

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let clock = performance.now() - lastVisit.leftAt < 1000 ? lastVisit.clock : 0;
  let panes: Pane[] = [];
  let shifts: Shift[] = [];
  let unlit = new Path2D();
  let lamp: HTMLCanvasElement | null = null;
  let shine: HTMLCanvasElement | null = null;
  let scale = 1;
  let nextShiftAt = Math.max(clock, OPENING_END);
  let waveAt = nextShiftAt + 1800;
  let grid = fitGrid(1, 1, false);
  let lastFrameAt = 0;
  let pointerAt = Number.NEGATIVE_INFINITY;
  let frameId = 0;

  const isOpening = () => clock < OPENING_END;

  /** How strongly the passing band of light touches a window, from 0 to 1. */
  function waveOver(pane: Pane) {
    const progress = (clock - waveAt - (pane.column + grid.rows - 1 - pane.row) * WAVE_STEP_MS) / WAVE_LENGTH_MS;
    return progress > 0 && progress < 1 ? Math.sin(progress * Math.PI) : 0;
  }

  const twinkleOf = (pane: Pane) => 0.5 + 0.5 * Math.sin(clock * pane.twinkleSpeed + pane.twinklePhase);

  function targetFor(pane: Pane) {
    if (clock < pane.onAt) return 0;
    if (clock < pane.offAt) {
      const sinceOn = clock - pane.onAt;
      return pane.flickers && sinceOn > 80 && sinceOn < 150 ? pane.lamp * 0.35 : pane.lamp;
    }
    // The letter never dims. Its shine moves instead.
    if (pane.isLetter) return 1;
    return Math.max(pane.isOn ? pane.lamp * (0.5 + 0.5 * twinkleOf(pane)) : 0, waveOver(pane) * 0.38);
  }

  function switchLamps() {
    for (const pane of panes) {
      if (pane.isLetter || clock < pane.changeAt) continue;
      pane.isOn = !pane.isOn;
      if (pane.isOn) pane.lamp = between(0.14, 0.42);
      // Now and then a lamp only blinks.
      const blinks = Math.random() < 0.3;
      pane.changeAt = clock + (blinks ? between(260, 520) : pane.isOn ? between(900, 3400) : between(1100, 4200));
    }
  }

  /** Someone walks down a corridor or takes the lift: lamps follow them. */
  function startShift() {
    const start = panes[Math.floor(Math.random() * panes.length)];
    if (!start) return;
    const isLift = Math.random() < 0.4;
    const direction = Math.random() < 0.5 ? 1 : -1;
    const step = isLift ? 170 : 210;
    for (const pane of panes) {
      if (isLift ? pane.column !== start.column : pane.row !== start.row) continue;
      const distance = (isLift ? pane.row - start.row : pane.column - start.column) * direction;
      if (distance < 0 || distance > 7) continue;
      const from = clock + distance * step;
      shifts.push({ pane, from, until: from + step * 1.4 });
    }
  }

  function paint() {
    if (!context || !lamp || !shine) return;
    const halo = HALO * grid.zoom;
    const width = (WINDOW_WIDTH + HALO * 2) * grid.zoom;
    const height = (WINDOW_HEIGHT + HALO * 2) * grid.zoom;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.globalAlpha = 1;
    context.fillStyle = UNLIT;
    context.fill(unlit);
    for (const pane of panes) {
      const brightness = Math.max(pane.level, pane.trail);
      if (brightness > VISIBLE) {
        context.globalAlpha = brightness;
        context.drawImage(lamp, pane.x - halo, pane.y - halo, width, height);
      }
      if (pane.glint > VISIBLE) {
        context.globalAlpha = pane.glint;
        context.drawImage(shine, pane.x - halo, pane.y - halo, width, height);
      }
    }
  }

  function frame(now: number) {
    const isCalm = !isOpening() && now - pointerAt > TRAIL_MS * 2;
    if (isCalm && now - lastFrameAt < CALM_FRAME_MS) {
      frameId = requestAnimationFrame(frame);
      return;
    }

    // A hidden tab gets no frames: the building waits instead of jumping ahead.
    const elapsed = Math.min(now - lastFrameAt, 100);
    lastFrameAt = now;
    clock += elapsed;

    switchLamps();
    if (clock >= nextShiftAt) {
      startShift();
      nextShiftAt = clock + between(700, 1600);
    }
    if (clock >= waveAt + (grid.columns + grid.rows) * WAVE_STEP_MS + WAVE_LENGTH_MS) {
      waveAt = clock + between(1800, 3200);
    }
    shifts = shifts.filter((shift) => shift.until > clock);
    const passed = new Set(shifts.filter((shift) => shift.from <= clock).map((shift) => shift.pane));

    for (const pane of panes) {
      const target = passed.has(pane) ? Math.max(targetFor(pane), 0.5) : targetFor(pane);
      const pace = target > pane.level ? SWITCH_ON_MS : SWITCH_OFF_MS;
      pane.level += (target - pane.level) * (1 - Math.exp(-elapsed / pace));
      if (pane.isLetter && clock > pane.offAt) {
        // Cubed, so a window glints for a moment and rests in between.
        const glint = Math.max(twinkleOf(pane) ** 3 * 0.55, waveOver(pane) * 0.9);
        pane.glint += (glint - pane.glint) * (1 - Math.exp(-elapsed / SWITCH_ON_MS));
      }
      pane.trail *= Math.exp(-elapsed / TRAIL_MS);
    }
    paint();
    frameId = requestAnimationFrame(frame);
  }

  function stop() {
    cancelAnimationFrame(frameId);
  }

  function layout() {
    stop();
    const { clientWidth: width, clientHeight: height } = canvas;
    // The copy for the other screen size is hidden and has nothing to light.
    if (!width || !height) {
      panes = [];
      return;
    }

    scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    grid = fitGrid(width, height, showLetter);
    lamp = paintLamp(scale * grid.zoom, LIT);
    shine = paintLamp(scale * grid.zoom, GLINT);
    panes = buildPanes(grid, showLetter, clock);
    shifts = [];
    unlit = new Path2D();
    for (const pane of panes) addWindowPath(unlit, pane.x, pane.y, grid.zoom);

    if (reducedMotion.matches) {
      for (const pane of panes) pane.level = pane.isLetter ? 1 : 0;
      paint();
      return;
    }
    for (const pane of panes) pane.level = targetFor(pane);
    paint();
    lastFrameAt = performance.now();
    frameId = requestAnimationFrame(frame);
  }

  function followPointer(event: PointerEvent) {
    if (event.pointerType !== "mouse" || reducedMotion.matches || isOpening()) return;
    pointerAt = performance.now();
    for (const pane of panes) {
      const distance = Math.hypot(
        pane.x + (WINDOW_WIDTH * grid.zoom) / 2 - event.offsetX,
        pane.y + (WINDOW_HEIGHT * grid.zoom) / 2 - event.offsetY,
      );
      if (distance < POINTER_RADIUS) {
        pane.trail = Math.max(pane.trail, (1 - distance / POINTER_RADIUS) * 0.6);
      }
    }
  }

  const observer = new ResizeObserver(layout);
  observer.observe(canvas);
  reducedMotion.addEventListener("change", layout);
  canvas.addEventListener("pointermove", followPointer);

  return () => {
    if (panes.length) lastVisit = { clock, leftAt: performance.now() };
    stop();
    observer.disconnect();
    reducedMotion.removeEventListener("change", layout);
    canvas.removeEventListener("pointermove", followPointer);
  };
}
