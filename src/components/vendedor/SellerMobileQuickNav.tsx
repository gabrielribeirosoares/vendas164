import { useEffect, useRef } from "react";
import type { getSellerNavigation } from "@/lib/sellerNavigation";
import { cn } from "@/lib/utils";

export interface SellerTabBadge {
  count: number;
  tone: "destructive" | "amber" | "default";
}

interface SellerMobileQuickNavProps {
  sections: ReturnType<typeof getSellerNavigation>;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  badges: Record<string, SellerTabBadge>;
}

/**
 * Horizontal pill bar on mobile viewports so sellers can jump between sections with one tap.
 */
export function SellerMobileQuickNav({
  sections,
  activeTab,
  onSelectTab,
  badges,
}: SellerMobileQuickNavProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({
      behavior: "auto",
      inline: "nearest",
      block: "nearest",
    });
  }, [activeTab]);

  return (
    <nav
      aria-label="Atalhos das seções do painel"
      className="md:hidden mt-4 -mx-4 px-4 overflow-x-auto scrollbar-none"
    >
      <div className="inline-flex min-w-full gap-2 py-1">
        {sections.map((section) => {
          const Icon = section.icon;
          const isActive = activeTab === section.id;
          const badge = badges[section.id];

          return (
            <button
              key={section.id}
              ref={isActive ? activeRef : undefined}
              type="button"
              onClick={() => onSelectTab(section.id)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "min-h-10 shrink-0 rounded-full px-3.5 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "border border-border/60 bg-card/80 text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{section.title}</span>
              {badge && badge.count > 0 && (
                <span
                  className={cn(
                    "ml-0.5 inline-flex min-w-5 h-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums",
                    isActive
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : badge.tone === "destructive"
                        ? "bg-destructive/15 text-destructive"
                        : badge.tone === "amber"
                          ? "bg-amber-500/15 text-amber-500"
                          : "bg-muted text-foreground",
                  )}
                >
                  {badge.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
