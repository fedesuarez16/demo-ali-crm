'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Contenedor con scroll horizontal pensado para mouse de escritorio.
 *
 * El scrollbar nativo no sirve en todos los equipos: en macOS es overlay (invisible
 * hasta que usás el trackpad) y en tableros altos queda abajo de todo, fuera de la
 * pantalla. Este componente oculta el nativo y dibuja barras propias, siempre
 * visibles y sincronizadas, arriba y/o abajo (la de abajo puede quedar pegada al
 * borde inferior de la ventana). Además:
 * - flechas a los costados de cada barra,
 * - click en el riel = avanza una "página",
 * - rueda del mouse sobre la barra = desplazamiento horizontal,
 * - opcional: arrastrar el fondo del contenido para desplazar (drag-to-pan).
 */

type BarSize = 'sm' | 'md';

interface HorizontalScrollAreaProps {
  children: React.ReactNode;
  className?: string;
  /** Clases del viewport que scrollea (el que contiene a children). */
  viewportClassName?: string;
  showTopBar?: boolean;
  showBottomBar?: boolean;
  /** La barra inferior queda fija al borde inferior de la ventana mientras el contenido está visible. */
  stickyBottomBar?: boolean;
  /** Paso de las flechas, en px. Por defecto 80% del ancho visible. */
  scrollStep?: number;
  /** Arrastrar el fondo del contenido con el mouse para desplazar. */
  dragToPan?: boolean;
  /** Al arrastrar algo (drag & drop HTML5) cerca de los bordes, desplaza automáticamente. */
  autoScrollOnDrag?: boolean;
  /** Rueda vertical sobre el contenido = desplazamiento horizontal (útil para filas de chips). */
  wheelToHorizontal?: boolean;
  barSize?: BarSize;
  ariaLabel?: string;
}

interface ScrollMetrics {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}

const MIN_THUMB_PX = 40;
const PAN_THRESHOLD_PX = 4;
const DRAG_EDGE_ZONE_PX = 90;
// Elementos donde el mousedown NO inicia el arrastre del tablero (tienen su propia interacción).
const NO_PAN_SELECTOR =
  '[draggable="true"],button,a,input,textarea,select,label,[role="button"],[contenteditable="true"],[data-no-pan]';

export default function HorizontalScrollArea({
  children,
  className = '',
  viewportClassName = '',
  showTopBar = true,
  showBottomBar = true,
  stickyBottomBar = false,
  scrollStep,
  dragToPan = false,
  autoScrollOnDrag = false,
  wheelToHorizontal = false,
  barSize = 'md',
  ariaLabel = 'Desplazamiento horizontal',
}: HorizontalScrollAreaProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [metrics, setMetrics] = useState<ScrollMetrics>({ scrollLeft: 0, scrollWidth: 0, clientWidth: 0 });

  const measure = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const next = { scrollLeft: el.scrollLeft, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    setMetrics((prev) =>
      prev.scrollLeft === next.scrollLeft &&
      prev.scrollWidth === next.scrollWidth &&
      prev.clientWidth === next.clientWidth
        ? prev
        : next
    );
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // El ancho del contenido cambia cuando se agregan/ocultan columnas o chips.
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener('scroll', measure);
      ro.disconnect();
      mo.disconnect();
    };
  }, [measure]);

  // Rueda vertical -> horizontal sobre el contenido (listener no pasivo para poder preventDefault).
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !wheelToHorizontal) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return; // trackpad horizontal: dejar el nativo
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const atStart = el.scrollLeft <= 0 && e.deltaY < 0;
      const atEnd = el.scrollLeft >= max - 1 && e.deltaY > 0;
      if (atStart || atEnd) return; // en el borde, que siga scrolleando la página
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [wheelToHorizontal]);

  // Arrastrar el fondo para desplazar (solo mouse; touch/trackpad ya scrollean nativo).
  const panRef = useRef<{ startX: number; startScroll: number; moved: boolean; pointerId: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragToPan || e.pointerType !== 'mouse' || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest(NO_PAN_SELECTOR)) return;
    const el = viewportRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    panRef.current = { startX: e.clientX, startScroll: el.scrollLeft, moved: false, pointerId: e.pointerId };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const el = viewportRef.current;
    if (!pan || !el) return;
    const dx = e.clientX - pan.startX;
    if (!pan.moved) {
      if (Math.abs(dx) < PAN_THRESHOLD_PX) return;
      pan.moved = true;
      setIsPanning(true);
      el.setPointerCapture(pan.pointerId);
    }
    e.preventDefault();
    el.scrollLeft = pan.startScroll - dx;
  };

  const endPan = () => {
    const pan = panRef.current;
    const el = viewportRef.current;
    panRef.current = null;
    if (!pan?.moved) return;
    setIsPanning(false);
    if (el?.hasPointerCapture(pan.pointerId)) el.releasePointerCapture(pan.pointerId);
    // Evita que el "soltar" después de arrastrar dispare un click sobre una tarjeta.
    const swallow = (ev: MouseEvent) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
  };

  // dragover se dispara en loop mientras se arrastra, aunque el puntero esté quieto:
  // alcanza con desplazar un poco en cada evento según la cercanía al borde.
  const onDragOverViewport = (e: React.DragEvent<HTMLDivElement>) => {
    if (!autoScrollOnDrag) return;
    const el = viewportRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const rect = el.getBoundingClientRect();
    const fromLeft = e.clientX - rect.left;
    const fromRight = rect.right - e.clientX;
    if (fromLeft < DRAG_EDGE_ZONE_PX) {
      el.scrollLeft -= Math.ceil((DRAG_EDGE_ZONE_PX - Math.max(0, fromLeft)) / 3);
    } else if (fromRight < DRAG_EDGE_ZONE_PX) {
      el.scrollLeft += Math.ceil((DRAG_EDGE_ZONE_PX - Math.max(0, fromRight)) / 3);
    }
  };

  const scrollByStep = (direction: -1 | 1) => {
    const el = viewportRef.current;
    if (!el) return;
    const step = scrollStep ?? Math.max(120, Math.round(el.clientWidth * 0.8));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  const scrollToRatio = (ratio: number) => {
    const el = viewportRef.current;
    if (!el) return;
    el.scrollLeft = ratio * (el.scrollWidth - el.clientWidth);
  };

  const hasOverflow = metrics.scrollWidth > metrics.clientWidth + 1;

  const bar = (position: 'top' | 'bottom') => (
    <ScrollBar
      key={position}
      metrics={metrics}
      size={barSize}
      ariaLabel={`${ariaLabel} (${position === 'top' ? 'arriba' : 'abajo'})`}
      onStep={scrollByStep}
      onScrollToRatio={scrollToRatio}
      onWheelDelta={(delta) => {
        const el = viewportRef.current;
        if (el) el.scrollLeft += delta;
      }}
    />
  );

  return (
    <div className={`min-w-0 max-w-full ${className}`}>
      {showTopBar && hasOverflow && <div className="mb-1.5">{bar('top')}</div>}
      <div
        ref={viewportRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onDragOver={onDragOverViewport}
        className={`no-scrollbar w-full min-w-0 max-w-full overflow-x-auto overflow-y-visible ${
          dragToPan && hasOverflow ? (isPanning ? 'cursor-grabbing select-none' : 'cursor-grab') : ''
        } ${viewportClassName}`}
      >
        {children}
      </div>
      {showBottomBar && hasOverflow && (
        <div
          className={
            stickyBottomBar
              ? 'sticky bottom-0 z-20 -mx-1 mt-1 bg-white/90 px-1 py-1.5 backdrop-blur supports-[backdrop-filter]:bg-white/70'
              : 'mt-1.5'
          }
        >
          {bar('bottom')}
        </div>
      )}
    </div>
  );
}

interface ScrollBarProps {
  metrics: ScrollMetrics;
  size: BarSize;
  ariaLabel: string;
  onStep: (direction: -1 | 1) => void;
  onScrollToRatio: (ratio: number) => void;
  onWheelDelta: (delta: number) => void;
}

function ScrollBar({ metrics, size, ariaLabel, onStep, onScrollToRatio, onWheelDelta }: ScrollBarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  const dragRef = useRef<{ startX: number; startLeft: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const onWheelDeltaRef = useRef(onWheelDelta);
  onWheelDeltaRef.current = onWheelDelta;

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const update = () => setTrackWidth(track.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(track);
    return () => ro.disconnect();
  }, []);

  // Wheel sobre la barra: siempre horizontal (no pasivo para poder bloquear el scroll de la página).
  useEffect(() => {
    const track = trackRef.current?.parentElement;
    if (!track) return;
    const onWheel = (e: WheelEvent) => {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta) return;
      e.preventDefault();
      onWheelDeltaRef.current(delta);
    };
    track.addEventListener('wheel', onWheel, { passive: false });
    return () => track.removeEventListener('wheel', onWheel);
  }, []);

  const { scrollLeft, scrollWidth, clientWidth } = metrics;
  const maxScroll = Math.max(0, scrollWidth - clientWidth);
  const thumbWidth = scrollWidth > 0 ? Math.max(MIN_THUMB_PX, (clientWidth / scrollWidth) * trackWidth) : trackWidth;
  const maxThumbLeft = Math.max(0, trackWidth - thumbWidth);
  const ratio = maxScroll > 0 ? scrollLeft / maxScroll : 0;
  const thumbLeft = ratio * maxThumbLeft;
  const canLeft = scrollLeft > 1;
  const canRight = scrollLeft < maxScroll - 1;

  const onThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startLeft: thumbLeft };
    setIsDragging(true);
  };

  const onThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || maxThumbLeft <= 0) return;
    const nextLeft = Math.min(maxThumbLeft, Math.max(0, drag.startLeft + (e.clientX - drag.startX)));
    onScrollToRatio(nextLeft / maxThumbLeft);
  };

  const onThumbPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // Click en el riel: avanza/retrocede una página hacia donde se hizo click.
  const onTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    onStep(x < thumbLeft ? -1 : 1);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onStep(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onStep(1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      onScrollToRatio(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onScrollToRatio(1);
    }
  };

  const trackHeight = size === 'sm' ? 'h-2.5' : 'h-3.5';
  const buttonSize = size === 'sm' ? 'h-5 w-5' : 'h-6 w-6';
  const iconSize = size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5';
  const buttonClass = `${buttonSize} flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 shadow-sm transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-30`;

  return (
    <div className="flex items-center gap-1.5" data-no-pan>
      <button type="button" aria-label="Desplazar a la izquierda" disabled={!canLeft} onClick={() => onStep(-1)} className={buttonClass}>
        <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
      </button>
      <div
        ref={trackRef}
        role="scrollbar"
        aria-label={ariaLabel}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onTrackPointerDown}
        className={`relative ${trackHeight} min-w-0 flex-1 cursor-pointer rounded-full bg-slate-200/80 outline-none focus-visible:ring-2 focus-visible:ring-slate-400`}
      >
        <div
          onPointerDown={onThumbPointerDown}
          onPointerMove={onThumbPointerMove}
          onPointerUp={onThumbPointerUp}
          onPointerCancel={onThumbPointerUp}
          style={{ width: thumbWidth, transform: `translateX(${thumbLeft}px)` }}
          className={`absolute inset-y-0 left-0 touch-none rounded-full transition-colors ${
            isDragging ? 'cursor-grabbing bg-slate-600' : 'cursor-grab bg-slate-400 hover:bg-slate-500'
          }`}
        />
      </div>
      <button type="button" aria-label="Desplazar a la derecha" disabled={!canRight} onClick={() => onStep(1)} className={buttonClass}>
        <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
      </button>
    </div>
  );
}
