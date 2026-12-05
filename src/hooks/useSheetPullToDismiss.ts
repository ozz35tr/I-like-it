import { useEffect, useRef } from 'react';
import type React from 'react';

interface UseSheetPullToDismissOptions {
  onClose: () => void;
  disabled?: boolean;
  /** Viewport width below which mouse dragging is also enabled (for mobile bottom-sheet previews). Touch/pen dragging works whenever the modal isn't disabled. */
  mouseBreakpointPx?: number;
}

export function useSheetPullToDismiss({
  onClose,
  disabled = false,
  mouseBreakpointPx = 640,
}: UseSheetPullToDismissOptions) {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const closingTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startY: number;
    currentY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
  }>({
    active: false,
    pointerId: null,
    startY: 0,
    currentY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
  });

  useEffect(() => {
    return () => {
      if (closingTimerRef.current !== null) {
        window.clearTimeout(closingTimerRef.current);
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (disabled) return;
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      if (typeof window !== 'undefined' && window.innerWidth >= mouseBreakpointPx) return;
    }
    const target = e.target as Element | null;
    if (target?.closest('button, a, input, textarea, select')) return;
    if (closingTimerRef.current !== null) return;

    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      currentY: 0,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
    };

    if (sheetRef.current) {
      sheetRef.current.style.transition = 'none';
    }
    if (backdropRef.current) {
      backdropRef.current.style.transition = 'none';
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const deltaY = Math.max(0, e.clientY - drag.startY);
    const now = performance.now();
    const dt = now - drag.lastTime;
    if (dt > 0) {
      drag.velocityY = (e.clientY - drag.lastY) / dt;
    }
    drag.lastY = e.clientY;
    drag.lastTime = now;
    drag.currentY = deltaY;

    if (sheetRef.current) {
      sheetRef.current.style.transform = `translate3d(0, ${deltaY}px, 0)`;
    }
    if (backdropRef.current) {
      const sheetHeight = sheetRef.current?.offsetHeight || 520;
      const progress = Math.min(1, deltaY / sheetHeight);
      backdropRef.current.style.opacity = String(Math.max(0.15, 1 - progress * 0.85));
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLElement>, cancelled = false) => {
    const drag = dragStateRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const { currentY, velocityY } = drag;
    drag.active = false;
    drag.pointerId = null;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release failure
    }

    const sheetHeight = sheetRef.current?.offsetHeight || 520;
    const dismissThreshold = Math.min(140, Math.max(75, sheetHeight * 0.22));
    const shouldClose =
      !cancelled &&
      !disabled &&
      (currentY >= dismissThreshold || (currentY > 28 && velocityY > 0.45));

    if (shouldClose) {
      if (sheetRef.current) {
        sheetRef.current.style.transition = 'transform 190ms cubic-bezier(0.22, 1, 0.36, 1)';
        sheetRef.current.style.transform = 'translate3d(0, 100%, 0)';
      }
      if (backdropRef.current) {
        backdropRef.current.style.transition = 'opacity 190ms ease-out';
        backdropRef.current.style.opacity = '0';
      }
      closingTimerRef.current = window.setTimeout(() => {
        closingTimerRef.current = null;
        onCloseRef.current();
      }, 180);
      return;
    }

    if (sheetRef.current) {
      sheetRef.current.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      sheetRef.current.style.transform = 'translate3d(0, 0, 0)';
    }
    if (backdropRef.current) {
      backdropRef.current.style.transition = 'opacity 220ms ease-out';
      backdropRef.current.style.opacity = '1';
    }
  };

  const dragHandlers = {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => finishDrag(e, false),
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => finishDrag(e, true),
  };

  return {
    backdropRef,
    sheetRef,
    dragHandlers,
  };
}
