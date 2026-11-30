/**
 * How big the panel is, and how the person changes it.
 *
 * The brief is the same one `position.ts` opens with, one step further on. The
 * widget drives the app underneath itself, so where the panel sits matters —
 * and so does how much of the app it covers. A 380px column is right for "find
 * the Acme contacts" and wrong for a twenty-step run whose step rows are each
 * ellipsised to nothing, and the person looking at the screen is the only one
 * who knows which of those they are doing.
 *
 * ## The unit is pixels, and that is not the same decision as position
 *
 * A remembered POSITION cannot be pixels: an offset of 1,100px in a window that
 * is now 600px wide puts the panel somewhere with no header to grab and no way
 * back, so position is a fraction of the free space and `position.ts` argues
 * that at length. A remembered SIZE has no such failure mode, because the
 * clamp is in the stylesheet and not in JavaScript:
 *
 * ```css
 * width: min(var(--dk-panel-w), calc(100vw - var(--dk-gap) * 2));
 * ```
 *
 * A stored width larger than the window is capped by `min()` on every frame,
 * for free, in the one place that always knows the viewport. So the stored
 * number is what the person chose, in the unit they chose it in, and it comes
 * back whole when they open the app on the big monitor again. That is why this
 * file keeps the `min()` rather than writing a resolved pixel size: a resized
 * panel must still shrink when the window does.
 *
 * The floor is in JavaScript, because it is a statement about the panel's
 * contents rather than about the viewport — see `MIN_W`. It is deliberately
 * NOT a `min-width` in the stylesheet: that would fight the `min()` above and
 * win, and a panel that refuses to shrink below 280px in a 300px window is a
 * panel hanging off the edge of a phone.
 *
 * ## The handle is on the corner that can actually move
 *
 * `resize: both` was tried first and it is wrong here, which is worth writing
 * down because it is the cheap answer and it looks like it should work. The
 * panel is positioned by `:host`, which carries a `translate` of `-x * 100%`,
 * so at the default bottom-right the element's own box is what holds its
 * bottom-right corner on the viewport's bottom-right corner. Grow such a box
 * down-and-right — which is the only thing a native handle does — and the
 * translate immediately pulls the extra width back off the left side: the panel
 * grows AWAY from the pointer, and the handle the person is holding does not
 * move at all. Native resize also writes `width` and `height` as ordinary
 * inline properties, which replaces the `min()` above rather than feeding it,
 * and reports nothing a `pointerup` could persist.
 *
 * So the handle is custom, it lives inside the shadow root like everything
 * else here, and it sits on the corner DIAGONALLY OPPOSITE the one the panel is
 * anchored to — top-left for a bottom-right panel. That corner is the one the
 * arithmetic lets move, so it tracks the pointer exactly:
 *
 *   left edge = gap + fx * (vw - 2*gap - w)
 *   d(left)/dw = -fx
 *
 * At `fx = 1` a pixel of width moves the left edge a pixel left, so the gain is
 * 1. At `fx = 0.5` the panel is centred and grows both ways, so the edge moves
 * half a pixel per pixel of width and the gain is 2. The handle is only ever
 * put on the near side when `fx >= 0.5`, so the gain is in `[1, 2]` and there
 * is no axis on which it divides by something near zero.
 */

import type { ElementLike, EventLike, StorageLike, WindowLike } from "./dom.ts";
import type { Fraction } from "./position.ts";
import { defaultStorage, loadJson, saveJson, SLOP } from "./position.ts";

export interface Size {
  /** CSS pixels. */
  w: number;
  h: number;
}

/**
 * The default panel, and the `:host` declaration this has to agree with.
 *
 * Duplicated from `css.ts` rather than derived from it, because the stylesheet
 * is a string and parsing it to find a number would be worse than two numbers
 * that are checked: `test/widget.test.ts` asserts these are the values the
 * stylesheet declares, so the drift is a test failure rather than a panel that
 * resets to a size nobody chose.
 */
export const DEFAULT_W = 380;
export const DEFAULT_H = 520;

/**
 * The smallest panel worth having, in CSS pixels.
 *
 * Not a round number picked for looking like one. The width is what the header
 * needs before it stops being a header: a grip, a title, a gear and a minimise
 * button, each 8px of padding either side, and a title that still reads as a
 * word rather than an ellipsis. Below about 280 the step rows — which are
 * single-line and ellipsised on purpose — lose the verb name as well as the
 * arguments, and a trace that does not say which verb ran is not a trace.
 *
 * The height is the chrome plus a transcript: a header and a composer are
 * about 96px between them, and under about 150px of log the panel can show one
 * message and the line saying what it is about to do, which is the minimum for
 * watching something work. Anything smaller is the launcher's job, and the
 * launcher already exists.
 */
export const MIN_W = 280;
export const MIN_H = 240;

/**
 * The ceiling on a value that comes out of storage, which is not the same thing
 * as the ceiling on the panel.
 *
 * The panel's real maximum is the viewport, applied in CSS on every frame, and
 * that is the one that matters. This only stops a corrupt or absurd stored
 * number — someone else's key, a value written by a bug — from being kept and
 * written back. It is far above any real monitor on purpose: a width stored on
 * a 6K display and read on a laptop must come back whole, because the person is
 * going to open the app on that display again.
 */
const MAX_STORED = 10000;

/** The keyboard step, in pixels. Coarse for the same reason the positioner's
 *  nudge is: the goal is "bigger than this", and a 1px step would take two
 *  hundred presses to get there. */
const STEP = 32;

export function sizeKey(app: string): string {
  return `driverkit:widget:size:${app}`;
}

/** A remembered size, or null if there is not one to be had. Each axis is
 *  taken on its own, so a blob half-written by an older version still yields
 *  the half that is readable — the same field-by-field forgiveness
 *  `settings.ts` applies for the same reason. */
export function read(storage: StorageLike | undefined, app: string): Partial<Size> | null {
  return loadJson(storage, sizeKey(app), (value) => {
    const at = value as { w?: unknown; h?: unknown } | null;
    if (!at || typeof at !== "object") return null;
    const w = px(at.w, MIN_W);
    const h = px(at.h, MIN_H);
    if (w === null && h === null) return null;
    return { ...(w === null ? {} : { w }), ...(h === null ? {} : { h }) };
  });
}

export function write(storage: StorageLike | undefined, app: string, size: Size): void {
  saveJson(storage, sizeKey(app), size);
}

/** One axis out of storage: a finite number inside the sane band, or null for
 *  every other thing a JSON value can be. */
function px(value: unknown, floor: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < floor || value > MAX_STORED) return null;
  return Math.round(value);
}

/** Which corner the handle is on, derived from where the panel is anchored:
 *  the far side on each axis, which is the side that moves. */
export function corner(at: Fraction): { x: "l" | "r"; y: "t" | "b" } {
  return { x: at.fx >= 0.5 ? "l" : "r", y: at.fy >= 0.5 ? "t" : "b" };
}

export interface SizerOptions {
  /** The widget's host element: what `:host` sizes, what the custom properties
   *  are written to, and the box `getBoundingClientRect` reports. */
  host: ElementLike;
  /** The corner grip. Its class is rewritten as the panel moves, so the
   *  element is this file's to own. */
  grip: ElementLike;
  /** Namespaces the storage key, exactly as the position's does. */
  app: string;
  window?: WindowLike;
  storage?: StorageLike;
  /** Default true. False means the size works for this session and is not
   *  remembered — the same switch, with the same meaning, that the positioner
   *  takes. A person who said "write nothing down about me on this machine"
   *  did not mean "except the width". */
  persist?: boolean;
  /** Default true. False leaves the panel at whatever size the stylesheet says
   *  and never writes a property. */
  resizable?: boolean;
  /** Must match `--dk-gap`. Used for the viewport ceiling, so a drag cannot
   *  push an edge under the edge of the window even for one frame. */
  gap?: number;
  /** Re-run the positioner's clamp. **Not optional in practice.** A panel the
   *  person has widened has less free space to be a fraction of, and the panel
   *  that was flush with the right edge of a narrow window is off the left of
   *  it one drag later. The positioner already does this arithmetic for a
   *  window resize; a panel resize is the same event seen from the other side. */
  reflow?: () => void;
  announce?: (text: string) => void;
}

export interface Sizer {
  /** Where the panel is now, so the grip can sit on the corner that moves.
   *  Driven by the positioner's `onPlace`. */
  anchor: (at: Fraction) => void;
  /** Arrow keys, from the grip. Right and Down grow, Left and Up shrink —
   *  which is NOT the direction the grip happens to point, deliberately: see
   *  `key`. Returns true if the key was used. */
  key: (event: EventLike) => boolean;
  /** Back to the stylesheet's size. What a click on the grip does. */
  reset: () => void;
  /**
   * True if the click that just arrived is the tail of a resize and belongs to
   * the resize.
   *
   * The same contract `Positioner.handle` returns, and needed for the same
   * reason: a drag of the grip ends in a click on the grip, and the grip's
   * click resets the size. Without this, every resize would end by throwing
   * away the size it had just produced.
   */
  swallows: () => boolean;
  /** The chosen size, or null while the stylesheet is still in charge. */
  chosen: () => Size | null;
  dispose: () => void;
}

export function sizer(options: SizerOptions): Sizer {
  const host = options.host;
  const grip = options.grip;
  const win = options.window ?? (globalThis as WindowLike);
  const gap = options.gap ?? 16;
  const enabled = options.resizable !== false;
  // Resolved here and not handed in, so this file reaches for `localStorage`
  // through the one wrapped accessor the package has. Exactly what
  // `positioner` does with the same two options.
  const persist = options.persist !== false;
  const storage = persist ? (options.storage ?? defaultStorage()) : undefined;

  /** The size somebody chose, or null while nobody has — in which case
   *  `css.ts` is in charge, the same silence `position.ts` keeps for the same
   *  reason: a custom property written inline outranks the host app's own
   *  stylesheet forever. */
  let chosen: Size | null = null;
  /** The panel's anchor, as the grip's placement needs it. Starts at the
   *  `:host` default in `css.ts` — bottom-right — because `onPlace` does not
   *  fire while there is no measurable box, and a grip has to be somewhere. */
  let at: Fraction = { fx: 1, fy: 1 };
  let disposed = false;
  /** The gesture in flight, and the two flags that outlive it by one event.
   *  Declared up here with the rest of the state rather than beside the
   *  handlers, because `paint()` reads `sizing` and `paint()` runs before this
   *  function has returned. */
  let drag: { id?: number; x: number; y: number; w: number; h: number; at: Fraction; moved: boolean } | null = null;
  let sizing = false;
  let swallow = false;

  const remembered = read(storage, options.app);
  if (remembered) {
    // Whole, against the DEFAULT and not against the measured box: the panel
    // may not be in the document yet, and an axis the stored blob did not have
    // is an axis the person never resized.
    apply(
      { w: remembered.w ?? DEFAULT_W, h: remembered.h ?? DEFAULT_H },
      { save: false },
    );
  }
  paint();

  if (enabled) {
    grip.addEventListener("pointerdown", onDown);
    grip.addEventListener("pointermove", onMove);
    grip.addEventListener("pointerup", onUp);
    // A pointer the browser took for a scroll, or a pen that left the tablet,
    // is a pointer that is not coming back. Same three endings the drag
    // handler in `position.ts` listens for, and for the same reason.
    grip.addEventListener("pointercancel", onUp);
    grip.addEventListener("lostpointercapture", onUp);
  }

  return { anchor, key, reset, swallows, chosen: () => (chosen ? { ...chosen } : null), dispose };

  // -- applying ------------------------------------------------------------

  function apply(size: Size, opts: { save: boolean }): void {
    if (!enabled) return;
    const next = { w: clampW(size.w), h: clampH(size.h) };
    chosen = next;
    host.style?.setProperty("--dk-panel-w", `${next.w}px`);
    host.style?.setProperty("--dk-panel-h", `${next.h}px`);
    // After the properties are written, so the positioner measures the box the
    // person just asked for rather than the one before it.
    options.reflow?.();
    if (opts.save) write(storage, options.app, next);
  }

  function reset(): void {
    if (!enabled || disposed) return;
    apply({ w: DEFAULT_W, h: DEFAULT_H }, { save: true });
    say();
  }

  function anchor(next: Fraction): void {
    at = next;
    paint();
  }

  function paint(): void {
    const c = corner(at);
    grip.className = `dk-size dk-size-${c.x} dk-size-${c.y}${sizing ? " dk-size-on" : ""}`;
  }

  function say(): void {
    const m = measure();
    const w = Math.round(chosen?.w ?? m?.w ?? DEFAULT_W);
    const h = Math.round(chosen?.h ?? m?.h ?? DEFAULT_H);
    options.announce?.(`Panel resized to ${w} by ${h} pixels`);
  }

  // -- the clamps ----------------------------------------------------------

  /**
   * The floor, and nothing else.
   *
   * Deliberately NOT the viewport: a size that arrived from storage is kept
   * whole, because the person chose it on the monitor they are going to open
   * this app on again, and the stylesheet's `min()` is already capping what
   * they actually see on this screen. Capping the stored number as well would
   * quietly shrink a 2,000px panel to a laptop's width the first time it was
   * opened on a laptop, and the big screen would never get it back.
   */
  function clampW(w: number): number {
    if (!Number.isFinite(w)) return DEFAULT_W;
    return Math.round(Math.min(Math.max(w, MIN_W), MAX_STORED));
  }

  function clampH(h: number): number {
    if (!Number.isFinite(h)) return DEFAULT_H;
    return Math.round(Math.min(Math.max(h, MIN_H), MAX_STORED));
  }

  /**
   * The viewport ceiling, applied to a GESTURE and not to a stored value.
   *
   * The difference is the whole of the paragraph above. A drag or a keypress is
   * happening on this screen, now, and a person who keeps pulling past the edge
   * of the window would otherwise be building up a number that renders
   * identically and then has to be dragged back through all that dead travel
   * before anything responds. A remembered size is a statement about a screen
   * that may not be this one.
   */
  function fitW(w: number): number {
    const vw = win.innerWidth;
    if (vw === undefined || vw <= 0) return w;
    return Math.min(w, Math.max(vw - gap * 2, MIN_W));
  }

  function fitH(h: number): number {
    const vh = win.innerHeight;
    if (vh === undefined || vh <= 0) return h;
    return Math.min(h, Math.max(vh - gap * 2, MIN_H));
  }

  function measure(): Size | null {
    const rect = host.getBoundingClientRect?.();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return { w: rect.width, h: rect.height };
  }

  // -- dragging ------------------------------------------------------------

  function swallows(): boolean {
    const was = swallow;
    swallow = false;
    return was;
  }

  function onDown(e: EventLike): void {
    // Cleared on every press and not only on the ones that start a resize, so
    // a gesture that ended without a click cannot leave a flag that eats the
    // person's next real press of this same grip.
    swallow = false;
    if (disposed) return;
    if (e.button !== undefined && e.button !== 0) return;
    // The measured box and not `chosen`, so the first drag starts from
    // whatever the stylesheet actually produced — including a host app that
    // set its own `--dk-panel-w`, and including the `min()` cap in a window
    // narrower than the default panel.
    const m = measure() ?? { w: DEFAULT_W, h: DEFAULT_H };
    drag = {
      ...(e.pointerId === undefined ? {} : { id: e.pointerId }),
      x: e.clientX ?? 0,
      y: e.clientY ?? 0,
      w: m.w,
      h: m.h,
      // Frozen for the gesture. The anchor cannot change mid-drag — nothing is
      // moving the panel — and re-reading it would let a clamp that fired at
      // one edge flip which way the grip grows halfway through.
      at,
      moved: false,
    };
    e.preventDefault?.();
    if (e.pointerId !== undefined) grip.setPointerCapture?.(e.pointerId);
  }

  function onMove(e: EventLike): void {
    if (!drag || !mine(e, drag.id)) return;
    const dx = (e.clientX ?? 0) - drag.x;
    const dy = (e.clientY ?? 0) - drag.y;
    // Below the slop nothing changes, so a click on the grip is a click and
    // not a one-pixel resize followed by a reset that never fires.
    if (!drag.moved && Math.hypot(dx, dy) < SLOP) return;
    drag.moved = true;
    sizing = true;
    const c = corner(drag.at);
    // The gain that keeps the grip under the pointer. See the file header: the
    // handle is only ever on the near side of an axis when the anchor fraction
    // is at least a half, so neither denominator is below 0.5.
    const dw = c.x === "l" ? -dx / Math.max(drag.at.fx, 0.5) : dx / Math.max(1 - drag.at.fx, 0.5);
    const dh = c.y === "t" ? -dy / Math.max(drag.at.fy, 0.5) : dy / Math.max(1 - drag.at.fy, 0.5);
    apply({ w: fitW(drag.w + dw), h: fitH(drag.h + dh) }, { save: false });
    paint();
  }

  function onUp(e: EventLike): void {
    if (!drag || !mine(e, drag.id)) return;
    const moved = drag.moved;
    const id = drag.id;
    drag = null;
    sizing = false;
    paint();
    if (id !== undefined) grip.releasePointerCapture?.(id);
    if (!moved || !chosen) return;
    // The click that follows a resize belongs to the resize. Without this the
    // grip's own click handler would reset the size the gesture just chose.
    swallow = true;
    write(storage, options.app, chosen);
    say();
  }

  function mine(e: EventLike, id: number | undefined): boolean {
    return id === undefined || e.pointerId === undefined || e.pointerId === id;
  }

  // -- keyboard ------------------------------------------------------------

  /**
   * Bare arrows on the grip resize; Alt and an arrow is left alone, because
   * that is how the panel MOVES from anywhere in the widget and a resize
   * feature that ate it would have broken the thing it is sitting next to.
   *
   * Right and Down grow, Left and Up shrink, whichever corner the grip is
   * currently on. That is the one decision here that disagrees with the
   * pointer: a drag has a grip to follow and an arrow key does not, and
   * "down-right is bigger" is the thing people already know. A grip that
   * reversed its arrow keys when the panel moved to the left edge would be a
   * control whose keyboard behaviour depends on a fact nobody can see.
   *
   * There is no modified form — no Alt+Arrow to leap to the biggest size the
   * window allows. A resize has no equivalent of a corner: a corner is a place
   * the panel belongs nearly all the time, and "as big as the window" is not a
   * size anybody wants their chat panel left at. A click or Enter resets to the
   * default, which is the one jump worth having.
   */
  function key(event: EventLike): boolean {
    if (!enabled || disposed) return false;
    if (event.altKey === true) return false;
    const dir = ARROWS[event.key ?? ""];
    if (!dir) return false;
    const m = measure();
    const from = chosen ?? m ?? { w: DEFAULT_W, h: DEFAULT_H };
    event.preventDefault?.();
    apply(
      { w: fitW(from.w + dir.x * STEP), h: fitH(from.h + dir.y * STEP) },
      { save: true },
    );
    say();
    return true;
  }

  function dispose(): void {
    disposed = true;
    drag = null;
  }
}

const ARROWS: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};
