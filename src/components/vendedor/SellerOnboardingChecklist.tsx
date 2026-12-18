import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Circle, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SellerOnboardingChecklistProps {
  store: {
    id: string;
    name: string;
    slug: string;
    logo_url?: string | null;
    primary_color?: string | null;
    pix_key?: string | null;
  };
  productCount: number;
  hasOnlinePayment: boolean;
  hasShared: boolean;
  onSelectTab: (tab: string) => void;
  onShareStore: () => void;
}

/**
 * Guides new store owners through initial store setup steps and automatically hides
 * once completed, dismissed, or when the store is already active.
 */
export function SellerOnboardingChecklist({
  store,
  productCount,
  hasOnlinePayment,
  hasShared,
  onSelectTab,
  onShareStore,
}: SellerOnboardingChecklistProps) {
  const storageKey = `seller_checklist_dismissed_${store.id}`;
  const [dismissed, setDismissed] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setDismissed(window.localStorage.getItem(storageKey) === "true");
    setHydrated(true);
  }, [storageKey]);

  const hasBranding =
    Boolean(store.logo_url) ||
    (Boolean(store.primary_color) && store.primary_color?.toLowerCase() !== "#e11d48");
  const hasPayment = Boolean(store.pix_key?.trim()) || hasOnlinePayment;
  const hasProducts = productCount > 0;

  const steps = [
    {
      id: "branding",
      title: "Personalizar logo e cor da loja",
      done: hasBranding,
      cta: "Personalizar",
      onAction: () => onSelectTab("loja"),
    },
    {
      id: "payment",
      title: "Configurar recebimento (PIX, InfinitePay ou Mercado Pago)",
      done: hasPayment,
      cta: "Configurar",
      onAction: () => onSelectTab("pagamentos"),
    },
    {
      id: "product",
      title: "Cadastrar a primeira miniatura",
      done: hasProducts,
      cta: "Cadastrar",
      onAction: () => onSelectTab("produtos"),
    },
    {
      id: "share",
      title: "Compartilhar o link da loja no grupo",
      done: hasShared,
      cta: "Copiar link",
      onAction: onShareStore,
    },
  ];

  const completedCount = steps.filter((step) => step.done).length;
  const isEstablishedStore = productCount >= 5 && hasPayment;

  if (!hydrated || dismissed || completedCount === steps.length || isEstablishedStore) {
    return null;
  }

  const progressPercent = Math.round((completedCount / steps.length) * 100);

  function handleDismiss() {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(storageKey, "true");
    }
    setDismissed(true);
  }

  return (
    <section
      aria-label="Primeiros passos da sua loja"
      className="mt-5 rounded-2xl border border-primary/25 bg-card/80 p-4 sm:p-5 shadow-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex size-7 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <Sparkles className="size-4" aria-hidden="true" />
            </span>
            <h3 className="text-sm sm:text-base font-bold text-foreground">
              Primeiros passos da sua loja
            </h3>
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary tabular-nums">
              {completedCount} de {steps.length} concluídos
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Deixe sua vitrine pronta para receber reservas em poucos minutos.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dispensar checklist inicial"
          title="Fechar checklist"
          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      </div>

      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={completedCount}
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
        {steps.map((step) => (
          <div
            key={step.id}
            className={cn(
              "flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-xs transition-colors",
              step.done
                ? "border-emerald-500/25 bg-emerald-500/5 text-muted-foreground"
                : "border-border/60 bg-background/50 text-foreground",
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {step.done ? (
                <CheckCircle2 className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />
              ) : (
                <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span className={cn("font-medium leading-snug", step.done && "line-through")}>
                {step.title}
              </span>
            </div>

            {!step.done && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={step.onAction}
                className="h-8 shrink-0 gap-1 px-2.5 text-xs font-semibold"
              >
                {step.cta}
                <ArrowRight className="size-3" aria-hidden="true" />
              </Button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
