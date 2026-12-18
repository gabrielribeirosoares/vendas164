import { AlertTriangle, Clock, Package, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";

interface SmartNotificationsProps {
  dueSoonCount?: number;
  outOfStockCount: number;
  lateOrderCount: number;
  pendingShippingCount: number;
  waitlistCount: number;
  onOpenOrders: (filter: "atrasado" | "envios" | "vencendo") => void;
  onOpenProducts: () => void;
  onOpenWaitlist?: () => void;
}

export function SmartNotifications({
  dueSoonCount = 0,
  outOfStockCount,
  lateOrderCount,
  pendingShippingCount,
  waitlistCount,
  onOpenOrders,
  onOpenProducts,
  onOpenWaitlist,
}: SmartNotificationsProps) {
  const alerts = [
    lateOrderCount > 0 && {
      key: "late",
      icon: ShieldAlert,
      label: "Sinais vencidos",
      count: lateOrderCount,
      tone: "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15",
      badgeTone: "bg-destructive text-destructive-foreground",
      onClick: () => onOpenOrders("atrasado"),
    },
    dueSoonCount > 0 && {
      key: "due-soon",
      icon: Clock,
      label: "Vencendo em 24h",
      count: dueSoonCount,
      tone: "border-primary/30 bg-primary/10 text-foreground hover:bg-primary/15",
      badgeTone: "bg-primary text-primary-foreground",
      onClick: () => onOpenOrders("vencendo"),
    },
    pendingShippingCount > 0 && {
      key: "shipping",
      icon: Package,
      label: "Envios pendentes",
      count: pendingShippingCount,
      tone: "border-sky-500/30 bg-sky-500/10 text-foreground hover:bg-sky-500/15",
      badgeTone: "bg-sky-600 text-white",
      onClick: () => onOpenOrders("envios"),
    },
    waitlistCount > 0 &&
      onOpenWaitlist && {
        key: "waitlist",
        icon: Clock,
        label: "Fila de espera",
        count: waitlistCount,
        tone: "border-amber-500/30 bg-amber-500/10 text-foreground hover:bg-amber-500/15",
        badgeTone: "bg-amber-500 text-white",
        onClick: onOpenWaitlist,
      },
    outOfStockCount > 0 && {
      key: "out-of-stock",
      icon: AlertTriangle,
      label: "Estoque esgotado",
      count: outOfStockCount,
      tone: "border-amber-500/30 bg-amber-500/10 text-foreground hover:bg-amber-500/15",
      badgeTone: "bg-amber-500 text-white",
      onClick: onOpenProducts,
    },
  ].filter(Boolean) as {
    key: string;
    icon: typeof Clock;
    label: string;
    count: number;
    tone: string;
    badgeTone: string;
    onClick: () => void;
  }[];

  if (alerts.length === 0) return null;

  return (
    <section
      aria-label="Atenção hoje"
      className="mt-4 mb-2 rounded-2xl border border-border/50 bg-card/60 p-3 sm:p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Atenção hoje
        </p>
        <span className="text-xs text-muted-foreground">
          Toque para abrir a seção correspondente
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {alerts.map((alert) => {
          const Icon = alert.icon;
          return (
            <button
              key={alert.key}
              type="button"
              onClick={alert.onClick}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                alert.tone,
              )}
            >
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{alert.label}</span>
              <span
                className={cn(
                  "inline-flex min-w-5 h-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums",
                  alert.badgeTone,
                )}
              >
                {alert.count}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
