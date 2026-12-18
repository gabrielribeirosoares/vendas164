import { type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const reducedMotionSubscribers = new Set<(value: boolean) => void>();
let sharedMediaQuery: MediaQueryList | null = null;
let sharedMediaListener: ((event: MediaQueryListEvent) => void) | null = null;

function subscribeReducedMotion(listener: (value: boolean) => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  if (!sharedMediaQuery) {
    sharedMediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  }
  if (!sharedMediaListener) {
    sharedMediaListener = (event: MediaQueryListEvent) => {
      for (const subscriber of reducedMotionSubscribers) {
        subscriber(event.matches);
      }
    };
    sharedMediaQuery.addEventListener("change", sharedMediaListener);
  }

  reducedMotionSubscribers.add(listener);
  listener(sharedMediaQuery.matches);

  return () => {
    reducedMotionSubscribers.delete(listener);
    if (reducedMotionSubscribers.size === 0 && sharedMediaQuery && sharedMediaListener) {
      sharedMediaQuery.removeEventListener("change", sharedMediaListener);
      sharedMediaListener = null;
      sharedMediaQuery = null;
    }
  };
}

/**
 * Returns whether the user prefers reduced motion using a single shared media query listener.
 */
export function usePrefersReducedMotion(): boolean {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => subscribeReducedMotion(setReducedMotion), []);

  return reducedMotion;
}

type ObserverPoolEntry = {
  observer: IntersectionObserver;
  callbacks: WeakMap<Element, () => void>;
  count: number;
};

const observerPool = new Map<string, ObserverPoolEntry>();

function observeOnce(
  element: Element,
  threshold: number | number[],
  rootMargin: string,
  onEnter: () => void,
): () => void {
  const key = `${Array.isArray(threshold) ? threshold.join(",") : threshold}|${rootMargin}`;
  let entry = observerPool.get(key);

  if (!entry) {
    const callbacks = new WeakMap<Element, () => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const item of entries) {
          if (!item.isIntersecting) continue;
          const callback = callbacks.get(item.target);
          callbacks.delete(item.target);
          observer.unobserve(item.target);
          if (callback) callback();
        }
      },
      { threshold, rootMargin },
    );
    entry = { observer, callbacks, count: 0 };
    observerPool.set(key, entry);
  }

  entry.callbacks.set(element, onEnter);
  entry.count += 1;
  entry.observer.observe(element);

  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    const poolEntry = observerPool.get(key);
    if (!poolEntry) return;
    poolEntry.callbacks.delete(element);
    poolEntry.observer.unobserve(element);
    poolEntry.count = Math.max(0, poolEntry.count - 1);
    if (poolEntry.count === 0) {
      poolEntry.observer.disconnect();
      observerPool.delete(key);
    }
  };
}

/**
 * Observes an element and marks it visible once it enters the viewport via a shared observer pool.
 */
export function useInViewOnce<T extends HTMLElement>(options?: IntersectionObserverInit) {
  const ref = useRef<T | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [inView, setInView] = useState(false);
  const threshold = options?.threshold ?? 0.12;
  const rootMargin = options?.rootMargin ?? "0px 0px -40px 0px";

  useEffect(() => {
    if (reducedMotion) {
      setInView(true);
      return;
    }
    if (inView) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    return observeOnce(node, threshold, rootMargin, () => {
      setInView(true);
    });
  }, [inView, reducedMotion, rootMargin, threshold]);

  return { ref, inView: reducedMotion || inView };
}

interface RevealProps {
  children: ReactNode;
  delayMs?: number;
  className?: string;
}

/**
 * Lightweight transform + opacity reveal on scroll, respecting prefers-reduced-motion.
 */
export function Reveal({ children, delayMs = 0, className }: RevealProps) {
  const { ref, inView } = useInViewOnce<HTMLDivElement>();
  const reducedMotion = usePrefersReducedMotion();

  return (
    <div
      ref={ref}
      style={!reducedMotion && delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={cn(
        reducedMotion
          ? "opacity-100 translate-y-0"
          : "transition-[transform,opacity] duration-500 ease-out",
        inView ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

interface AnimatedCounterProps {
  to: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  className?: string;
}

/**
 * Counts smoothly from 0 to `to` once when visible in the viewport.
 */
export function AnimatedCounter({
  to,
  prefix = "",
  suffix = "",
  durationMs = 950,
  className,
}: AnimatedCounterProps) {
  const { ref, inView } = useInViewOnce<HTMLSpanElement>({ threshold: 0.25, rootMargin: "0px" });
  const reducedMotion = usePrefersReducedMotion();
  const [value, setValue] = useState(0);
  const hasAnimatedRef = useRef(false);

  useEffect(() => {
    if (reducedMotion) {
      setValue(to);
      hasAnimatedRef.current = true;
      return;
    }
    if (!inView || hasAnimatedRef.current) return;
    hasAnimatedRef.current = true;

    let frameId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(to * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        setValue(to);
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [durationMs, inView, reducedMotion, to]);

  const displayed = reducedMotion ? to : value;

  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {prefix}
      {displayed.toLocaleString("pt-BR")}
      {suffix}
    </span>
  );
}
