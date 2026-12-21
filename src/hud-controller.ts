import type { HudPill } from "./view-model.ts";

const HUD_DISMISS_MS = 1_600;

export interface HudController {
  open(): void;
  close(): void;
  clearPill(): void;
  showPill(pill: HudPill, keepOverlay: boolean): void;
  dispose(): void;
}

/**
 * Serializes overlay open/close calls and manages transient completion pills
 * so rapid gesture transitions never leave the overlay stuck open.
 */
export function createHudController(
  setPill: (pill: HudPill | null) => void,
  isIdle: () => boolean,
  invalidate: () => void,
): HudController {
  let queue = Promise.resolve<unknown>(undefined);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function enqueue(open: boolean) {
    const overlay = $metrix.overlay;
    if (!overlay) return;
    queue = queue
      .then(() =>
        open
          ? overlay.open({ displays: "cursor", clickThrough: true, showEscapeHint: false })
          : overlay.close(),
      )
      .catch(() => {});
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return {
    open() {
      enqueue(true);
    },
    close() {
      clearTimer();
      setPill(null);
      enqueue(false);
      invalidate();
    },
    clearPill() {
      clearTimer();
      setPill(null);
    },
    showPill(pill, keepOverlay) {
      clearTimer();
      if (!keepOverlay) {
        setPill(null);
        invalidate();
        return;
      }
      setPill(pill);
      invalidate();
      enqueue(true);
      timer = setTimeout(() => {
        timer = null;
        setPill(null);
        if (isIdle()) enqueue(false);
        invalidate();
      }, HUD_DISMISS_MS);
    },
    dispose() {
      clearTimer();
      setPill(null);
      enqueue(false);
    },
  };
}
