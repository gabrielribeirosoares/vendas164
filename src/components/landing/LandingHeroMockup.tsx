import { type MouseEvent, useEffect, useRef, useState } from "react";
import { CheckCircle2, RefreshCw, Wallet } from "lucide-react";
import { usePrefersReducedMotion } from "./LandingEffects";
import { cn } from "@/lib/utils";

const MICRO_CARDS = [
  {
    id: "confirmada",
    label: "Reserva confirmada",
    icon: CheckCircle2,
    tone: "text-emerald-500",
    delayMs: 120,
  },
  {
    id: "liberada",
    label: "Vaga liberada pra fila",
    icon: RefreshCw,
    tone: "text-amber-500",
    delayMs: 340,
  },
  {
    id: "pix",
    label: "Pix recebido",
    icon: Wallet,
    tone: "text-emerald-500",
    delayMs: 560,
  },
];

/**
 * Displays the two real system screenshots (seller pre-sales panel and product reservation screen)
 * with zero-rerender 3D tilt on desktop, gentle CSS float on mobile, and sequential micro-cards.
 */
export function LandingHeroMockup() {
  const reducedMotion = usePrefersReducedMotion();
  const [canTilt, setCanTilt] = useState(false);
  const tiltRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    setCanTilt(finePointer.matches);
    const onChange = (event: MediaQueryListEvent) => setCanTilt(event.matches);
    finePointer.addEventListener("change", onChange);
    return () => {
      finePointer.removeEventListener("change", onChange);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  function applyTransform(transformValue: string, transitionValue: string) {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const el = tiltRef.current;
      if (!el) return;
      el.style.transition = transitionValue;
      el.style.transform = transformValue;
    });
  }

  function handleMouseMove(event: MouseEvent<HTMLDivElement>) {
    if (reducedMotion || !canTilt) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    const rx = (-py * 6).toFixed(2);
    const ry = (px * 7).toFixed(2);
    applyTransform(`perspective(1100px) rotateX(${rx}deg) rotateY(${ry}deg)`, "transform 110ms ease-out");
  }

  function handleMouseLeave() {
    if (!canTilt) return;
    applyTransform("perspective(1100px) rotateX(0deg) rotateY(0deg)", "transform 380ms ease-out");
  }

  return (
    <div
      className="relative mx-auto w-full max-w-[620px]"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      <div
        ref={tiltRef}
        className={cn(
          "relative sm:pb-10",
          !canTilt && !reducedMotion && "landing-float",
        )}
      >
        {/* Tela principal: Painel do lojista dentro de moldura simples de navegador */}
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85)]">
          <div className="flex items-center gap-2 border-b border-border/60 bg-muted/40 px-3.5 py-2">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="size-2.5 rounded-full bg-rose-500/70" />
              <span className="size-2.5 rounded-full bg-amber-400/70" />
              <span className="size-2.5 rounded-full bg-emerald-500/70" />
            </div>
            <span className="ml-1 truncate text-[11px] font-medium text-muted-foreground">
              vendas164.com.br/loja/loja-exemplo-1-64
            </span>
          </div>
          <img
            src="/landing/hero-painel-pre-vendas.jpg"
            alt="Painel de pré-vendas do Vendas 1:64"
            width={1196}
            height={767}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            className="block w-full h-auto"
          />
        </div>

        {/* Card menor sobreposto no canto inferior (desktop) / abaixo (mobile): Página do produto/reserva */}
        <div className="mt-3 sm:mt-0 sm:absolute sm:-bottom-4 sm:right-0 sm:w-[56%] overflow-hidden rounded-2xl border border-border/85 bg-card shadow-[0_20px_50px_-16px_rgba(0,0,0,0.9)]">
          <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3 py-1.5">
            <span className="text-[11px] font-semibold text-foreground">Página da miniatura</span>
            <span className="text-[11px] text-muted-foreground">Reserva online</span>
          </div>
          <img
            src="/landing/hero-produto-reserva.jpg"
            alt="Página de reserva de miniatura 1:64"
            width={1023}
            height={712}
            loading="eager"
            decoding="async"
            className="block w-full h-auto"
          />
        </div>
      </div>

      {/* Micro-cards sequenciais sem cobrir texto das telas */}
      <div className="mt-4 sm:mt-6 flex flex-wrap items-center justify-center gap-2">
        {MICRO_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.id}
              style={!reducedMotion ? { animationDelay: `${card.delayMs}ms` } : undefined}
              className={cn(
                "flex items-center gap-1.5 rounded-full border border-border/70 bg-card/95 px-3 py-1.5 text-xs font-semibold text-foreground shadow-sm",
                !reducedMotion && "landing-micro-card",
              )}
            >
              <Icon className={cn("size-3.5 shrink-0", card.tone)} />
              <span>{card.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
