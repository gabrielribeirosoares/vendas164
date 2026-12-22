import { LoyaltyPendingBadge } from "@/components/loyalty/LoyaltyPendingBadge";
import { getSellerNavigation } from "@/lib/sellerNavigation";
import { createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  ExternalLink,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  Sparkles,
  Settings,
  Crown,
  Calendar,
  Plus,
  QrCode,
  RefreshCw,
  Share2,
  ArrowRightLeft,
} from "lucide-react";
import { toast } from "sonner";
import { AppHeader } from "@/components/AppHeader";
import { getStoreFullUrl, getStoreDisplayDomain, redirectToMainIfOnSubdomain, withStorePreviewVersion } from "@/lib/subdomain";
import { fetchStorePaymentConfig } from "@/lib/orderPayment";
import { PhoneInput } from "@/components/PhoneInput";
import { getCustomerFromCache } from "@/lib/customerCache";
import { getReadableTextColor } from "@/lib/storeCustomizations";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { brl, slugify } from "@/lib/format";
import { useSession } from "@/lib/session";
import { BrandingTab } from "@/components/vendedor/StoreSettings";
import { SmartNotifications } from "@/components/vendedor/SmartNotifications";
import { SellerSectionHeader } from "@/components/vendedor/SellerSectionHeader";
import { SellerOnboardingChecklist } from "@/components/vendedor/SellerOnboardingChecklist";
import { SellerMobileQuickNav, type SellerTabBadge } from "@/components/vendedor/SellerMobileQuickNav";
import { StoreShareQrDialog } from "@/components/vendedor/StoreShareQrDialog";
import { AdminCreateStoreDialog } from "@/components/vendedor/AdminCreateStoreDialog";
import { AdminTransferStoreDialog } from "@/components/vendedor/AdminTransferStoreDialog";
import { isDemoEmail } from "@/lib/adminStoreHelpers";
import type { WaitlistRow } from "@/components/vendedor/WaitlistManager";

// Abas pesadas carregadas sob demanda (code splitting)
const LoyaltyClub = lazy(() => import("@/components/loyalty/LoyaltyClub").then(m => ({ default: m.LoyaltyClub })));
const OrdersTab = lazy(() => import("@/components/vendedor/OrderManager").then((m) => ({ default: m.OrdersTab })));
const ProductsTab = lazy(() => import("@/components/vendedor/ProductManager").then((m) => ({ default: m.ProductsTab })));
const ClientsTab = lazy(() => import("@/components/vendedor/ClientsManager").then((m) => ({ default: m.ClientsTab })));
const PaymentSettingsTab = lazy(() => import("@/components/vendedor/PaymentSettingsTab").then((m) => ({ default: m.PaymentSettingsTab })));
const FiscalSettingsTab = lazy(() => import("@/components/vendedor/FiscalSettingsTab").then((m) => ({ default: m.FiscalSettingsTab })));
const TrackingIntegration = lazy(() => import("@/components/vendedor/TrackingIntegration").then((m) => ({ default: m.TrackingIntegration })));
const WaitlistManager = lazy(() => import("@/components/vendedor/WaitlistManager").then((m) => ({ default: m.WaitlistManager })));
const ManualReservationDialog = lazy(() => import("@/components/vendedor/ManualReservationDialog").then((m) => ({ default: m.ManualReservationDialog })));

function TabFallback() {
  return (
    <div className="space-y-3 mt-5" aria-busy="true" aria-label="Carregando">
      <div className="h-10 rounded-lg bg-muted animate-pulse" />
      <div className="h-32 rounded-lg bg-muted animate-pulse" />
      <div className="h-32 rounded-lg bg-muted animate-pulse" />
    </div>
  );
}

export function parseStoreSubscription(store: any) {
  const status = store?.status;

  // Assinante ativo permanente (definido pelo admin ou status 'active')
  if (status === "subscriber" || status === "active" || status === "active_subscriber") {
    return {
      type: "subscriber" as const,
      isSubscriber: true,
      isTrial: false,
      isRejected: false,
      isPending: false,
      daysRemaining: 0,
      expiredDays: 0,
      label: "Assinante Ativo",
      badgeColor: "emerald",
    };
  }

  if (status === "rejected" || status === "suspended") {
    return {
      type: "rejected" as const,
      isSubscriber: false,
      isTrial: false,
      isRejected: true,
      isPending: false,
      daysRemaining: 0,
      expiredDays: 0,
      label: "Suspenso / Bloqueado",
      badgeColor: "destructive",
    };
  }

  if (status === "pending") {
    return {
      type: "pending" as const,
      isSubscriber: false,
      isTrial: false,
      isRejected: false,
      isPending: true,
      daysRemaining: 0,
      expiredDays: 0,
      label: "Aguardando Aprovação",
      badgeColor: "amber",
    };
  }

  // Se for trial com data personalizada (ex: "trial:2026-09-30") ou "trial"
  let expiryTime: number;
  if (typeof status === "string" && status.startsWith("trial:")) {
    const dateStr = status.replace("trial:", "");
    expiryTime = new Date(`${dateStr}T23:59:59`).getTime();
  } else {
    // Trial padrão de 14 dias a partir de created_at
    const createdTime = store?.created_at ? new Date(store.created_at).getTime() : Date.now();
    expiryTime = createdTime + 14 * 24 * 60 * 60 * 1000;
  }

  const now = Date.now();
  const diffDays = (expiryTime - now) / (1000 * 60 * 60 * 24);
  const remaining = Math.max(0, Math.ceil(diffDays));

  if (remaining > 0) {
    return {
      type: "trial" as const,
      isSubscriber: false,
      isTrial: true,
      isRejected: false,
      isPending: false,
      daysRemaining: remaining,
      expiredDays: 0,
      label: `Trial: ${remaining}d restantes`,
      badgeColor: "emerald",
    };
  }

  const expiredAgo = Math.max(1, Math.ceil(-diffDays));
  return {
    type: "expired" as const,
    isSubscriber: false,
    isTrial: false,
    isRejected: false,
    isPending: false,
    daysRemaining: 0,
    expiredDays: expiredAgo,
    label: `Trial Expirado (+${expiredAgo}d)`,
    badgeColor: "amber",
  };
}

export const Route = createFileRoute("/_authenticated/vendedor")({
  validateSearch: (search: Record<string, unknown>): { tab?: string; storeId?: string } => {
    return {
      tab: typeof search.tab === "string" ? search.tab : undefined,
      storeId: typeof search.storeId === "string" ? search.storeId : undefined,
    };
  },
  head: () => ({
    meta: [
      { title: "Painel do lojista" },
      {
        name: "description",
        content:
          "Gerencie pré-vendas, pronta entrega, unidades, sinais recebidos, saldo a receber e a identidade da sua loja.",
      },
      { property: "og:title", content: "Painel do lojista" },
      { property: "og:description", content: "Gestão completa de pré-vendas e pronta entrega de miniaturas." },
    ],
  }),
  component: SellerDashboard,
});

function SellerDashboard() {
  const { user, loading: sessionLoading } = useSession();
  const queryClient = useQueryClient();
  const navigate = Route.useNavigate();
  const search = Route.useSearch() as { tab?: string; storeId?: string };
  const activeTab = search.tab || "produtos";

  const {
    data: isAdmin = false,
    isError: isAdminCheckError,
    isFetching: isAdminChecking,
    refetch: retryAdminCheck,
  } = useQuery({
    queryKey: ["is-platform-admin", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("is_platform_admin");
      if (error) throw error;
      return data === true;
    },
  });

  const managedStoreId = isAdmin && search.storeId ? search.storeId : undefined;
  const setActiveTab = (tab: string) =>
    navigate({
      search: managedStoreId ? { tab, storeId: managedStoreId } : { tab },
      replace: true,
    });
  const openAdminManagedStore = (targetStoreId: string) =>
    navigate({ search: { tab: "produtos", storeId: targetStoreId }, replace: true });
  const exitAdminManagedStore = (tab = "admin_moderation") =>
    navigate({ search: { tab }, replace: true });
  const [onlyOutOfStock, setOnlyOutOfStock] = useState(false);
  const [orderFocus, setOrderFocus] = useState<"atrasado" | "envios" | "vencendo" | undefined>();
  const [trialDismissed, setTrialDismissed] = useState(false);
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [hasSharedStore, setHasSharedStore] = useState(false);
  const [manualReservationWaitlist, setManualReservationWaitlist] = useState<{
    product: any;
    user: { id: string; name?: string | null; phone?: string | null };
  } | null>(null);

  // If accessed from a store subdomain (e.g. teste.localhost:8080/vendedor),
  // redirect back to the main platform domain.
  useEffect(() => {
    redirectToMainIfOnSubdomain();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const bling = params.get("bling");
    if (bling === "connected") {
      toast.success("Bling conectado com sucesso.");
      navigate({ search: { tab: "produtos" }, replace: true });
    } else if (bling === "error") {
      toast.error(params.get("reason") || "Não foi possível conectar o Bling.");
      navigate({ search: { tab: "produtos" }, replace: true });
    }
  }, [navigate]);

  const { data: store, isLoading } = useQuery({
    queryKey: ["my-store", user?.id, managedStoreId ?? "own"],
    enabled: !!user,
    queryFn: async () => {
      const baseQuery = supabase.from("stores").select("*");
      const { data, error } = managedStoreId
        ? await baseQuery.eq("id", managedStoreId).maybeSingle()
        : await baseQuery.eq("owner_id", user!.id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const subInfo = useMemo(() => {
    return parseStoreSubscription(store);
  }, [store]);

  useEffect(() => {
    if (!store?.id || typeof window === "undefined") {
      setHasSharedStore(false);
      return;
    }
    setHasSharedStore(window.localStorage.getItem(`seller_checklist_shared_${store.id}`) === "true");
  }, [store?.id]);

  function markStoreShared() {
    setHasSharedStore(true);
    if (store?.id && typeof window !== "undefined") {
      window.localStorage.setItem(`seller_checklist_shared_${store.id}`, "true");
    }
  }

  const showTrialBanner = subInfo.isTrial && !trialDismissed && !localStorage.getItem(`dismiss_trial_${store?.id}`);

  const handleDismissTrial = () => {
    if (store?.id) {
      localStorage.setItem(`dismiss_trial_${store.id}`, "true");
    }
    setTrialDismissed(true);
  };

  useEffect(() => {
    if (store?.name) {
      if (activeTab === "reservas") {
        document.title = `${store.name} — Reservas`;
      } else if (activeTab === "loja") {
        document.title = `${store.name} — Personalização`;
      } else if (activeTab === "pronta_entrega") {
        document.title = `${store.name} — Pronta Entrega`;
      } else if (activeTab === "rodinhas") {
        document.title = `${store.name} — Rodinhas`;
      } else if (activeTab === "clientes") {
        document.title = `${store.name} — Clientes`;
      } else if (activeTab === "fila_espera") {
        document.title = `${store.name} — Fila de Espera`;
      } else if (activeTab === "rastreamento") {
        document.title = `${store.name} — Rastreamento`;
      } else {
        document.title = `${store.name} — Pré-vendas`;
      }
    }
  }, [store?.name, activeTab]);


  useEffect(() => {
    if (store && activeTab === "rodinhas" && !store.wheels_enabled) {
      void navigate({ search: managedStoreId ? { tab: "produtos", storeId: managedStoreId } : { tab: "produtos" }, replace: true });
    }
  }, [store, activeTab, managedStoreId, navigate]);

  const needsProducts = ["produtos", "pronta_entrega", "rodinhas", "reservas", "fila_espera"].includes(activeTab) || !!manualReservationWaitlist;
  const needsFullWaitlist = activeTab === "fila_espera";
  const needsWaitlistProductIds = ["produtos", "pronta_entrega"].includes(activeTab);

  const { data: alertCounts = { outOfStock: 0, dueSoon: 0, lateOrders: 0, pendingShipping: 0, waitlist: 0, totalProducts: 0 } } = useQuery({
    queryKey: ["store-alert-counts", store?.id],
    enabled: !!store,
    refetchInterval: 60_000,
    queryFn: async () => {
      const now = new Date().toISOString();
      const [outOfStock, lateOrders, pendingShipping, waitlistCount, dueSoon, totalProducts] = await Promise.all([
        supabase.from("products").select("id", { count: "exact", head: true }).eq("store_id", store!.id).eq("is_open", true).eq("stock", 0),
        supabase.from("orders").select("id", { count: "exact", head: true }).eq("store_id", store!.id).eq("payment_status", "aguardando_sinal").lt("reservation_expires_at", now),
        supabase.from("orders").select("id", { count: "exact", head: true }).eq("store_id", store!.id).eq("payment_status", "quitado").not("delivery_status", "in", "(enviado,em_transito,cancelado,entregue)"),
        supabase.from("waitlist").select("id", { count: "exact", head: true }).eq("store_id", store!.id),
        supabase.from("orders").select("id", { count: "exact", head: true }).eq("store_id", store!.id).eq("payment_status", "aguardando_sinal").neq("delivery_status", "cancelado").gt("reservation_expires_at", now).lte("reservation_expires_at", new Date(Date.now() + 86400000).toISOString()),
        supabase.from("products").select("id", { count: "exact", head: true }).eq("store_id", store!.id),
      ]);

      const error = outOfStock.error || lateOrders.error || pendingShipping.error || waitlistCount.error || dueSoon.error || totalProducts.error;
      if (error) throw error;
      return {
        outOfStock: outOfStock.count ?? 0,
        dueSoon: dueSoon.count ?? 0,
        lateOrders: lateOrders.count ?? 0,
        pendingShipping: pendingShipping.count ?? 0,
        waitlist: waitlistCount.count ?? 0,
        totalProducts: totalProducts.count ?? 0,
      };
    },
  });

  const { data: onlinePaymentConfig } = useQuery({
    queryKey: ["store-payment-config", store?.id],
    enabled: !!store?.id && !store.pix_key,
    staleTime: 60 * 1000,
    queryFn: () => fetchStorePaymentConfig(store!.id),
  });
  const hasOnlinePayment = Boolean(
    onlinePaymentConfig?.infinitePayEnabled || onlinePaymentConfig?.isConfigured,
  );

  const tabBadges = useMemo<Record<string, SellerTabBadge>>(() => {
    const badges: Record<string, SellerTabBadge> = {};
    const orderPending = alertCounts.lateOrders + alertCounts.dueSoon + alertCounts.pendingShipping;
    if (orderPending > 0) {
      badges.reservas = {
        count: orderPending,
        tone: alertCounts.lateOrders > 0 ? "destructive" : "amber",
      };
    }
    if (alertCounts.waitlist > 0) {
      badges.fila_espera = { count: alertCounts.waitlist, tone: "amber" };
    }
    if (alertCounts.outOfStock > 0) {
      badges.produtos = { count: alertCounts.outOfStock, tone: "amber" };
    }
    if (alertCounts.pendingShipping > 0) {
      badges.rastreamento = { count: alertCounts.pendingShipping, tone: "default" };
    }
    return badges;
  }, [alertCounts]);

  const { data: products, isError: productsError, refetch: retryProducts } = useQuery({
    queryKey: ["store-products", store?.id],
    enabled: !!store && needsProducts,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .eq("store_id", store!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: waitlistProductIds = [] } = useQuery({
    queryKey: ["store-waitlist-product-ids", store?.id],
    enabled: !!store && needsWaitlistProductIds,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("waitlist")
        .select("product_id")
        .eq("store_id", store!.id);
      if (error) throw error;
      return data ?? [];
    },
  });

  const {
    data: waitlist = [],
    isLoading: waitlistLoading,
    isError: waitlistError,
    refetch: refetchWaitlist,
  } = useQuery({
    queryKey: ["store-waitlist", store?.id],
    enabled: !!store && needsFullWaitlist,
    queryFn: async (): Promise<WaitlistRow[]> => {
      const { data, error } = await supabase
        .from("waitlist")
        .select("*, products(*)")
        .eq("store_id", store!.id)
        .order("created_at", { ascending: true });

      if (error) throw error;
      const rows = (data ?? []) as any[];
      const userIds = [...new Set(rows.map((r) => r.user_id))];
      const { data: people } = userIds.length
        ? await supabase.from("profiles").select("id, name, email, phone").in("id", userIds)
        : { data: [] };
      const byId = new Map((people ?? []).map((p) => [p.id, p]));
      return rows.map((r) => {
        const p = byId.get(r.user_id);
        const cached = getCustomerFromCache(r.user_id);
        const name = p?.name || cached?.name || null;
        const email = p?.email || cached?.email || null;
        const phone = p?.phone || cached?.phone || null;

        const profileData = (p || cached)
          ? {
              name,
              email,
              phone,
            }
          : null;

        return { ...r, profiles: profileData };
      });
    },
  });

  const waitlistCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const rows = needsFullWaitlist ? waitlist : waitlistProductIds;
    for (const item of rows) {
      counts[item.product_id] = (counts[item.product_id] || 0) + 1;
    }
    return counts;
  }, [needsFullWaitlist, waitlist, waitlistProductIds]);

  if (sessionLoading || isLoading) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-6xl px-4 py-10 space-y-6" aria-busy="true" aria-label="Carregando painel do lojista">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-8 w-52 rounded-lg" />
              <Skeleton className="h-4 w-40 rounded-md" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-9 w-28 rounded-lg" />
              <Skeleton className="h-9 w-36 rounded-lg" />
              <Skeleton className="h-9 w-28 rounded-lg" />
            </div>
          </div>

          <div className="flex gap-2 md:hidden overflow-hidden">
            <Skeleton className="h-10 w-28 shrink-0 rounded-full" />
            <Skeleton className="h-10 w-32 shrink-0 rounded-full" />
            <Skeleton className="h-10 w-28 shrink-0 rounded-full" />
          </div>

          <div className="md:grid md:grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)] md:gap-6">
            <div className="hidden md:flex flex-col gap-2 rounded-xl border border-border/50 bg-card/70 p-3">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-4 w-24 mt-3" />
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
            </div>

            <div className="space-y-4">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Skeleton className="h-44 w-full rounded-2xl" />
                <Skeleton className="h-44 w-full rounded-2xl" />
                <Skeleton className="h-44 w-full rounded-2xl hidden lg:block" />
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <p className="p-8 text-center text-sm text-muted-foreground">
          Sessão não encontrada. Por favor, faça login novamente.
        </p>
      </div>
    );
  }

  if (!store) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <CreateStore onCreated={() => queryClient.invalidateQueries()} userId={user.id} userEmail={user.email} />
      </div>
    );
  }

  if (subInfo.isRejected && !managedStoreId) {
    return (
      <div className="min-h-screen">
        <AppHeader store={store} />
        <main className="mx-auto max-w-xl px-4 py-12">
          <Card className="panel border-destructive/30 bg-destructive/5">
            <CardHeader className="text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-2">
                <ShieldAlert className="size-8" />
              </div>
              <CardTitle className="text-2xl font-bold text-destructive">Loja Suspensa / Não Aprovada</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-center">
              <p className="text-muted-foreground text-sm">
                A loja <strong>{store.name}</strong> está suspensa ou desativada pelo administrador.
              </p>
              {(store as any).rejection_reason && (
                <div className="rounded-xl border border-destructive/20 bg-background/60 p-4 text-left">
                  <p className="text-xs font-semibold text-destructive uppercase tracking-wider mb-1">Observação do Administrador:</p>
                  <p className="text-sm text-foreground">{(store as any).rejection_reason}</p>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Entre em contato com o suporte do site se precisar de mais detalhes ou para regularizar sua conta.
              </p>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  const storeThemeColor = store.primary_color || "#e11d48";
  const storeThemeStyle = {
    "--primary": storeThemeColor,
    "--ring": storeThemeColor,
    "--primary-foreground": getReadableTextColor(storeThemeColor),
  } as CSSProperties;
  const storeShareUrl = withStorePreviewVersion(
    getStoreFullUrl(store.slug),
    store.logo_url || store.favicon_url,
  );
  const storeNavigationSections = getSellerNavigation(!!store.wheels_enabled, isAdmin);

  function handleCopyStoreLink() {
    navigator.clipboard.writeText(storeShareUrl);
    markStoreShared();
    toast.success("Link da loja copiado!");
  }

  return (
    <div className="min-h-screen" style={storeThemeStyle}>
      <AppHeader store={store} />
      <main className="mx-auto max-w-6xl px-4 py-10">
        {managedStoreId && store && store.owner_id !== user?.id && (
          <Alert className="mb-6 border-amber-500/40 bg-amber-500/10">
            <ShieldCheck className="size-4 text-amber-600" />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <span>
                <strong>Modo Admin:</strong> gerenciando a loja <strong>{store.name}</strong> (
                <span className="font-mono">/loja/{store.slug}</span>). Alterações aqui afetam diretamente essa loja.
              </span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => exitAdminManagedStore("admin_moderation")}>
                  Voltar à Moderação
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={() => exitAdminManagedStore("produtos")}>
                  Voltar para minha loja
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {isAdminCheckError && (
          <Alert variant="destructive" className="mb-6">
            <ShieldAlert className="size-4" />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>
                Não foi possível verificar suas permissões administrativas. As funções comuns da loja continuam disponíveis.
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isAdminChecking}
                onClick={() => void retryAdminCheck()}
                className="gap-2"
              >
                <RefreshCw className={`size-4 ${isAdminChecking ? "animate-spin" : ""}`} />
                Tentar novamente
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* Banner de Boas-Vindas / Trial Liberado (Apenas se estiver em Trial) */}
        {showTrialBanner && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-gradient-to-r from-emerald-500/10 via-background to-primary/10 p-4 shadow-sm relative">
            <div className="flex items-center gap-3 pr-6 sm:pr-0">
              <div className="size-10 rounded-xl bg-emerald-500/20 text-emerald-600 flex items-center justify-center shrink-0">
                <Sparkles className="size-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-foreground">Período de Teste Gratuito ({subInfo.daysRemaining} {subInfo.daysRemaining === 1 ? "dia restante" : "dias restantes"})</span>
                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 bg-emerald-500/10 text-[10px]">
                    Acesso Total Liberado
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Cadastre seus lançamentos e pronta entrega, compartilhe o link com colecionadores e receba pagamentos via PIX sem taxas.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDismissTrial}
              className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-muted/40 transition-colors"
              title="Fechar aviso"
            >
              <XCircle className="size-4" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{store.name}</h1>
              {subInfo.isSubscriber && (
                <Badge className="bg-emerald-600 text-white gap-1 text-[11px] font-semibold">
                  <Crown className="size-3" /> Assinante Pro
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground font-mono">{getStoreDisplayDomain(store.slug)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {isAdmin && (
              <Button
                variant={activeTab === "admin_moderation" ? "default" : "outline"}
                className="gap-2 border-primary/40 text-primary hover:bg-primary/5 text-xs"
                onClick={() => setActiveTab("admin_moderation")}
              >
                <ShieldCheck className="size-4" /> Moderação ({activeTab === "admin_moderation" ? "Aberta" : "Admin"})
              </Button>
            )}

            <Button
              variant="outline"
              size="sm"
              className="text-xs gap-1.5"
              asChild
            >
              <a href={getStoreFullUrl(store.slug)} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-3.5" /> Ver minha loja
              </a>
            </Button>

            <Button
              variant="secondary"
              size="sm"
              className="text-xs"
              onClick={handleCopyStoreLink}
            >
              <Copy className="size-3.5 mr-1" /> Copiar link da loja
            </Button>

            <Button
              variant="outline"
              size="sm"
              className="text-xs gap-1.5"
              asChild
            >
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Confira as novidades de pré-venda e pronta entrega da ${store.name}: ${storeShareUrl}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={markStoreShared}
              >
                <Share2 className="size-3.5 text-emerald-500" /> WhatsApp
              </a>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-xs gap-1.5"
              onClick={() => {
                markStoreShared();
                setQrDialogOpen(true);
              }}
            >
              <QrCode className="size-3.5" /> QR Code
            </Button>
          </div>
        </div>

        <StoreShareQrDialog
          open={qrDialogOpen}
          onOpenChange={setQrDialogOpen}
          storeName={store.name}
          storeUrl={storeShareUrl}
          displayDomain={getStoreDisplayDomain(store.slug)}
          onCopyLink={handleCopyStoreLink}
        />

        <SmartNotifications
          dueSoonCount={alertCounts.dueSoon}
          outOfStockCount={alertCounts.outOfStock}
          lateOrderCount={alertCounts.lateOrders}
          pendingShippingCount={alertCounts.pendingShipping}
          waitlistCount={alertCounts.waitlist}
          onOpenOrders={filter => { setOrderFocus(filter); setActiveTab("reservas"); }}
          onOpenProducts={() => { setOnlyOutOfStock(true); setActiveTab("produtos"); }}
          onOpenWaitlist={() => setActiveTab("fila_espera")}
        />

        <SellerOnboardingChecklist
          store={store}
          productCount={products?.length ?? alertCounts.totalProducts}
          hasOnlinePayment={hasOnlinePayment}
          hasShared={hasSharedStore}
          onSelectTab={setActiveTab}
          onShareStore={handleCopyStoreLink}
        />

        <SellerMobileQuickNav
          sections={storeNavigationSections}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          badges={tabBadges}
        />

        <Tabs value={activeTab} onValueChange={setActiveTab} orientation="vertical" className="mt-5 md:mt-8 md:grid md:grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)] md:items-start md:gap-6">
          <TabsList className="hidden md:flex md:sticky md:top-24 h-auto w-full flex-col items-stretch justify-start gap-1 rounded-xl border border-border/50 bg-card/70 p-2 shadow-sm">
            {storeNavigationSections.map((section, index, sections) => {
              const Icon = section.icon;
              const badge = tabBadges[section.id];
              return <div key={section.id} className="min-w-0">
                {(index === 0 || section.group !== sections[index - 1].group) && <span className="block px-3 pb-2 pt-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{section.group}</span>}
                <TabsTrigger value={section.id} className="h-auto min-h-11 w-full justify-start gap-2.5 whitespace-normal rounded-lg px-3 py-3 text-left text-sm leading-snug text-muted-foreground data-[state=active]:text-foreground">
                  <Icon className="size-4 shrink-0" /><span className="min-w-0 flex-1 break-words">{section.title}</span>
                  {badge && badge.count > 0 && (
                    <span
                      className={`ml-auto inline-flex min-w-5 h-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${
                        badge.tone === "destructive"
                          ? "bg-destructive/15 text-destructive"
                          : badge.tone === "amber"
                            ? "bg-amber-500/15 text-amber-500"
                            : "bg-muted text-foreground"
                      }`}
                    >
                      {badge.count}
                    </span>
                  )}
                  {section.id === "fidelidade" && <LoyaltyPendingBadge storeId={store.id} />}
                </TabsTrigger>
              </div>;
            })}
          </TabsList>

          <div className="min-w-0">
            <SellerSectionHeader activeSection={activeTab} storeName={store.name} />

          <Suspense fallback={<TabFallback />}>
          <TabsContent value="produtos" className="mt-5">
            {productsError ? <SellerDataError onRetry={() => void retryProducts()} /> : <ProductsTab onlyOutOfStock={onlyOutOfStock} onClearStockFilter={() => setOnlyOutOfStock(false)} mode="pre_venda" store={store} products={products ?? []} userId={user!.id} onSelectTab={setActiveTab} waitlistCounts={waitlistCounts} />}
          </TabsContent>

          {store.wheels_enabled && <TabsContent value="rodinhas" className="mt-5">
            {productsError ? <SellerDataError onRetry={() => void retryProducts()} /> : <ProductsTab onlyOutOfStock={onlyOutOfStock} onClearStockFilter={() => setOnlyOutOfStock(false)} mode="rodinhas" store={store} products={products ?? []} userId={user!.id} onSelectTab={setActiveTab} waitlistCounts={waitlistCounts} />}
          </TabsContent>}
          <TabsContent value="pronta_entrega" className="mt-5">
            {productsError ? <SellerDataError onRetry={() => void retryProducts()} /> : <ProductsTab onlyOutOfStock={onlyOutOfStock} onClearStockFilter={() => setOnlyOutOfStock(false)} mode="pronta_entrega" store={store} products={products ?? []} userId={user!.id} onSelectTab={setActiveTab} waitlistCounts={waitlistCounts} />}
          </TabsContent>

          <TabsContent value="reservas" className="mt-5 space-y-6">
            {productsError ? <SellerDataError onRetry={() => void retryProducts()} /> : <OrdersTab focusFilter={orderFocus} onClearFocus={() => setOrderFocus(undefined)} storeId={store.id} storeSlug={store.slug} storeColor={store.primary_color} storeName={store.name} products={products ?? []} orders={[]} />}
          </TabsContent>

          <TabsContent value="fidelidade" className="mt-5"><LoyaltyClub storeId={store.id} seller /></TabsContent>
          <TabsContent value="clientes" className="mt-5">
            <ClientsTab orders={[]} storeId={store?.id} />
          </TabsContent>

          <TabsContent value="fila_espera" className="mt-5">
            {waitlistError || productsError ? <SellerDataError onRetry={() => { void refetchWaitlist(); void retryProducts(); }} /> : (
            <WaitlistManager
              store={store}
              waitlist={waitlist}
              products={products ?? []}
              isLoading={waitlistLoading}
              onRefresh={() => refetchWaitlist()}
              onOpenManualReservation={(product, user) => {
                setManualReservationWaitlist({ product, user });
              }}
            />
            )}
          </TabsContent>

          <TabsContent value="rastreamento" className="mt-5 space-y-6">
            <TrackingIntegration storeId={store.id} />
          </TabsContent>

          <TabsContent value="loja" className="mt-5">
            <BrandingTab store={store} userId={user!.id} />
          </TabsContent>

          <TabsContent value="pagamentos" className="mt-5">
            <PaymentSettingsTab
              storeId={store.id}
              storeName={store.name}
              legacyPixKey={store.pix_key || ""}
            />
          </TabsContent>

          <TabsContent value="fiscal" className="mt-5">
            <FiscalSettingsTab store={store} />
          </TabsContent>

          {isAdmin && (
            <TabsContent value="admin_moderation" className="mt-5">
              <AdminModerationPanel onManageStore={openAdminManagedStore} />
            </TabsContent>
          )}
          </Suspense>
          </div>
        </Tabs>

        {manualReservationWaitlist && (
          <Suspense fallback={null}>
          <ManualReservationDialog
            open={!!manualReservationWaitlist}
            onClose={() => setManualReservationWaitlist(null)}
            onSuccess={() => {
              queryClient.invalidateQueries({ queryKey: ["store-orders", store?.id] });
              queryClient.invalidateQueries({ queryKey: ["seller-orders-page", store?.id] });
              queryClient.invalidateQueries({ queryKey: ["seller-clients-page", store?.id] });
              queryClient.invalidateQueries({ queryKey: ["store-products", store?.id] });
              queryClient.invalidateQueries({ queryKey: ["store-waitlist", store?.id] });
              queryClient.invalidateQueries({ queryKey: ["store-waitlist-product-ids", store?.id] });
              queryClient.invalidateQueries({ queryKey: ["store-alert-counts", store?.id] });
              setManualReservationWaitlist(null);
            }}
            storeId={store.id}
            storeColor={store.primary_color}
            storePixKey={store.pix_key}
            products={products ?? []}
            preSelectedProduct={manualReservationWaitlist.product}
            preSelectedUser={manualReservationWaitlist.user}
          />
          </Suspense>
        )}
      </main>
    </div>
  );
}

function SellerDataError({ onRetry }: { onRetry: () => void }) {
  return (
    <Alert variant="destructive" className="flex flex-wrap items-center justify-between gap-3">
      <AlertDescription>Não foi possível carregar os dados desta seção. Confira a conexão e tente novamente.</AlertDescription>
      <Button type="button" size="sm" variant="outline" onClick={onRetry} className="gap-2">
        <RefreshCw className="size-4" /> Tentar novamente
      </Button>
    </Alert>
  );
}

function CreateStore({ userId, userEmail, onCreated }: { userId: string; userEmail?: string; onCreated: () => void; isAdmin?: boolean }) {
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [contactEmail, setContactEmail] = useState(userEmail || "");
  const [contactInstagram, setContactInstagram] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanSlug = slugify(cleanName);
    if (!cleanSlug) return toast.error("Por favor, insira um nome válido para a loja.");

    setSaving(true);

    const { data: existing } = await supabase
      .from("stores")
      .select("id")
      .eq("slug", cleanSlug)
      .maybeSingle();

    if (existing) {
      setSaving(false);
      return toast.error("Já existe uma loja cadastrada com este nome. Por favor, escolha outro nome para sua loja.");
    }

    // Calcula 14 dias a partir de hoje para o trial
    const targetDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
    const initialStatus = `trial:${targetDate}`;

    const formattedInstagram = contactInstagram.trim()
      ? (contactInstagram.trim().startsWith("@") ? contactInstagram.trim() : `@${contactInstagram.trim()}`)
      : null;

    const insertPayload: any = {
      owner_id: userId,
      name: cleanName,
      slug: cleanSlug,
      whatsapp_number: whatsapp.trim() || null,
      contact_email: contactEmail.trim() || null,
      contact_instagram: formattedInstagram,
      description: description.trim() || null,
      status: initialStatus,
    };

    let { error } = await supabase.from("stores").insert(insertPayload);

    if (error && (error.code === "PGRST204" || error.message?.includes("status"))) {
      delete insertPayload.status;
      const retry = await supabase.from("stores").insert(insertPayload);
      error = retry.error;
    }

    setSaving(false);
    if (error) return toast.error("Não foi possível criar a loja.");
    
    toast.success("🎉 Loja criada com sucesso! Período de teste de 14 dias liberado.");
    onCreated();
  }

  return (
    <main className="mx-auto max-w-lg px-4 py-12">
      <Card className="panel border-border/60">
        <CardHeader>
          <CardTitle className="text-2xl">Abrir minha loja</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="store-name">Nome da loja</Label>
              <Input
                id="store-name"
                required
                maxLength={60}
                placeholder="Ex: Garagem Diecast 1:64"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <p className="text-xs text-muted-foreground font-mono rounded-lg border border-border/50 bg-muted/40 px-3 py-2 truncate">
                Link da loja:{" "}
                <span className="text-foreground font-semibold">
                  {getStoreDisplayDomain(slugify(name.trim()) || "sua-loja")}
                </span>
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="store-whats">WhatsApp de Atendimento</Label>
              <PhoneInput
                id="store-whats"
                required
                value={whatsapp}
                onChange={setWhatsapp}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="store-email">E-mail de Contato</Label>
                <Input
                  id="store-email"
                  type="email"
                  placeholder="contato@sualoja.com"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="store-insta">Perfil do Instagram</Label>
                <Input
                  id="store-insta"
                  placeholder="@sualoja"
                  value={contactInstagram}
                  onChange={(e) => setContactInstagram(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="store-desc">Descrição</Label>
              <Textarea
                id="store-desc"
                maxLength={280}
                placeholder="Conte um pouco sobre sua loja e quais marcas você comercializa..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <Button type="submit" className="w-full font-bold" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Criar loja
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}

function AdminModerationPanel({
  onManageStore,
}: {
  onManageStore: (storeId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [createStoreOpen, setCreateStoreOpen] = useState(false);
  const [transferStoreTarget, setTransferStoreTarget] = useState<any>(null);
  // Estado do Modal de Gerenciamento de Assinatura e Dias de Teste
  const [wheelsSaving, setWheelsSaving] = useState<string | null>(null);
  async function toggleWheels(st: {id:string; wheels_enabled?:boolean}) {
    setWheelsSaving(st.id);
    try {
      const {error} = await supabase.rpc("set_store_wheels_enabled", {_store_id:st.id,_enabled:!st.wheels_enabled});
      if(error) throw error;
      await queryClient.invalidateQueries({queryKey:["admin-all-stores"]});
      await queryClient.invalidateQueries({queryKey:["my-store"]});
      await queryClient.invalidateQueries({queryKey:["my-store-header"]});
      toast.success(st.wheels_enabled ? "Aba Rodinhas desabilitada." : "Aba Rodinhas habilitada para esta loja.");
    } catch {toast.error("Não foi possível alterar a liberação das rodinhas.");}
    finally {setWheelsSaving(null);}
  }
  const [managingStore, setManagingStore] = useState<any>(null);
  const [selectedPlanType, setSelectedPlanType] = useState<"subscriber" | "trial" | "rejected">("subscriber");
  const [customDays, setCustomDays] = useState<number>(14);
  const [customExpiryDate, setCustomExpiryDate] = useState<string>("");
  const [adminNote, setAdminNote] = useState<string>("");
  const { data: allStores, isLoading } = useQuery({
    queryKey: ["admin-all-stores"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stores")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;

      const ownerIds = [...new Set((data ?? []).map((s) => s.owner_id))];
      const { data: profiles } = ownerIds.length
        ? await supabase.from("profiles").select("id, name, email, phone").in("id", ownerIds)
        : { data: [] };
        
      const storeIds = (data ?? []).map(s => s.id);
      const { data: orders } = storeIds.length
        ? await supabase.from("orders").select("store_id, total_price, payment_status, products(*)").in("store_id", storeIds)
        : { data: [] };
      
      const salesMap = new Map();
      orders?.forEach(order => {
         if (order.payment_status === "cancelado" || (order as any).delivery_status === "cancelado") return;
         const current = salesMap.get(order.store_id) || { total_amount: 0, total_orders: 0, total_profit: 0, has_cost: false };
         current.total_orders += 1;
         current.total_amount += order.total_price || 0;
         
         const cost = (order.products as any)?.cost_price;
         if (cost != null && Number(cost) > 0) {
           current.has_cost = true;
           current.total_profit += (order.total_price || 0) - Number(cost);
         }
         
         salesMap.set(order.store_id, current);
      });
      
      const profilesMap = new Map((profiles ?? []).map((p) => [p.id, p]));
      return (data ?? []).map((s) => ({
        ...s,
        owner: profilesMap.get(s.owner_id) ?? null,
        sales: salesMap.get(s.id) ?? { total_amount: 0, total_orders: 0 }
      }));
    },
  });

  const openManageModal = (st: any) => {
    setManagingStore(st);
    const sub = parseStoreSubscription(st);
    if (sub.isSubscriber) {
      setSelectedPlanType("subscriber");
    } else if (sub.isRejected) {
      setSelectedPlanType("rejected");
    } else {
      setSelectedPlanType("trial");
    }
    setCustomDays(14);
    const targetDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
    setCustomExpiryDate(targetDate);
    setAdminNote(st.rejection_reason || "");
  };

  const handleAddDays = (days: number) => {
    setCustomDays(days);
    const targetDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
    setCustomExpiryDate(targetDate);
  };

  async function saveStoreSubscription() {
    if (!managingStore) return;
    setSubmitting(true);

    let newStatus = "active";
    if (selectedPlanType === "subscriber") {
      newStatus = "active"; // Assinante Ativo permanente
    } else if (selectedPlanType === "rejected") {
      newStatus = "rejected";
    } else if (selectedPlanType === "trial") {
      const dateToSave = customExpiryDate || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
      newStatus = `trial:${dateToSave}`;
    }

    const updatePayload: any = { status: newStatus };
    if (adminNote.trim()) {
      updatePayload.rejection_reason = adminNote.trim();
    }

    let { error, data } = await supabase
      .from("stores")
      .update(updatePayload)
      .eq("id", managingStore.id)
      .select();

    if (error && (error.code === "PGRST204" || error.message?.includes("rejection_reason"))) {
      delete updatePayload.rejection_reason;
      const retry = await supabase.from("stores").update(updatePayload).eq("id", managingStore.id).select();
      error = retry.error;
      data = retry.data;
    }

    setSubmitting(false);

    if (error) {
      toast.error(`Erro ao atualizar assinatura: ${error.message}`);
      return;
    }

    if (!data || data.length === 0) {
      toast.error("Alteração bloqueada pelo Supabase.");
      return;
    }

    toast.success(`Loja "${managingStore.name}" atualizada com sucesso!`);
    setManagingStore(null);
    queryClient.invalidateQueries();
  }

  const allStoresList = allStores ?? [];
  const rejectedStores = allStoresList.filter((s: any) => parseStoreSubscription(s).isRejected);
  const activeAndTrialStores = allStoresList.filter((s: any) => !parseStoreSubscription(s).isRejected);

  const subscribersCount = allStoresList.filter((s: any) => parseStoreSubscription(s).isSubscriber).length;
  const trialActiveCount = allStoresList.filter((s: any) => parseStoreSubscription(s).isTrial).length;
  const trialExpiredCount = allStoresList.filter((s: any) => parseStoreSubscription(s).type === "expired").length;

  if (isLoading) {
    return (
      <Card className="panel border-border/60">
        <CardContent className="p-8 text-center text-sm text-muted-foreground">
          <Loader2 className="mx-auto size-6 animate-spin mb-2" /> Carregando solicitações de lojas…
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* METRICAS GLOBAIS DA PLATAFORMA */}
      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="panel border-primary/30 bg-primary/5 p-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase">Total de Lojas</p>
          <p className="text-2xl font-bold text-foreground mt-1">{allStoresList.length}</p>
          <p className="text-[11px] text-muted-foreground mt-1">
            {subscribersCount} assinantes · {trialActiveCount} em teste
          </p>
        </Card>
        <Card className="panel border-emerald-500/40 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase">Assinantes Pagantes</p>
            <Crown className="size-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{subscribersCount}</p>
          <p className="text-[11px] text-muted-foreground mt-1">Mensalidade ativa</p>
        </Card>
        <Card className="panel border-cyan-500/30 bg-cyan-500/5 p-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase">Em Período de Teste</p>
          <p className="text-2xl font-bold text-cyan-600 dark:text-cyan-400 mt-1">{trialActiveCount}</p>
          <p className="text-[11px] text-muted-foreground mt-1">Dias de teste liberados</p>
        </Card>
        <Card className="panel border-amber-500/30 bg-amber-500/5 p-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase">Trial Expirado (+14d)</p>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">{trialExpiredCount}</p>
          <p className="text-[11px] text-muted-foreground mt-1">Prontas para fechar plano</p>
        </Card>
      </div>

      {/* PAINEL PRINCIPAL DE LOJAS */}
      <Card className="panel border-border/60">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                <ShieldCheck className="size-5 text-primary" /> Gerenciamento de Lojas & Assinaturas ({activeAndTrialStores.length})
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                Defina lojas como <strong>Assinantes Ativos</strong>, adicione mais <strong>dias de teste</strong> ou suspenda contas.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Button size="sm" onClick={() => setCreateStoreOpen(true)} className="gap-1.5 text-xs font-semibold">
                <Plus className="size-3.5" /> Criar nova loja
              </Button>
              <Badge className="bg-emerald-600 text-white text-xs gap-1">
                <Crown className="size-3" /> {subscribersCount} Assinantes
              </Badge>
              <Badge variant="outline" className="border-cyan-500/40 text-cyan-600 bg-cyan-500/10 text-xs">
                {trialActiveCount} em Teste
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {activeAndTrialStores.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center border border-dashed rounded-xl">
              Nenhuma loja cadastrada no momento.
            </p>
          ) : (
            <div className="space-y-3">
              {activeAndTrialStores.map((st: any) => {
                const sub = parseStoreSubscription(st);
                const cleanPhone = (st.whatsapp_number || st.owner?.phone || "").replace(/\D/g, "");
                const waMessage = encodeURIComponent(
                  sub.isSubscriber
                    ? `Olá ${st.owner?.name || "Lojista"}! Sou do Vendas 164. Passando para conferir como estão suas vendas da loja ${st.name}.`
                    : `Olá ${st.owner?.name || "Lojista"}! Vi que sua loja ${st.name} está no período de teste do Vendas 164 (${sub.label}). Gostaria de tirar alguma dúvida ou fechar a assinatura mensal?`
                );

                return (
                  <div
                    key={st.id}
                    className={`flex flex-col gap-3 rounded-xl border p-3.5 transition-colors ${
                      sub.isSubscriber
                        ? "border-emerald-500/30 bg-emerald-500/5"
                        : sub.isTrial
                        ? "border-cyan-500/30 bg-cyan-500/5"
                        : "border-amber-500/30 bg-amber-500/5"
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-foreground">{st.name}</span>
                        <span className="text-muted-foreground font-mono text-[11px]">(/loja/{st.slug})</span>
                        
                        {sub.isSubscriber && (
                          <Badge className="bg-emerald-600 text-white gap-1 text-[10px] py-0 font-bold">
                            <Crown className="size-3" /> Assinante Ativo
                          </Badge>
                        )}
                        {sub.isTrial && (
                          <Badge variant="outline" className="border-cyan-500/40 text-cyan-600 bg-cyan-500/10 text-[10px] py-0 font-medium">
                            🟢 {sub.label}
                          </Badge>
                        )}
                        {sub.type === "expired" && (
                          <Badge variant="outline" className="border-amber-500/40 text-amber-600 bg-amber-500/10 text-[10px] py-0 font-medium">
                            🟡 {sub.label}
                          </Badge>
                        )}
                        {isDemoEmail(st.owner?.email) && (
                          <Badge variant="outline" className="border-violet-500/40 text-violet-600 bg-violet-500/10 text-[10px] py-0 font-semibold">
                            Demo
                          </Badge>
                        )}
                      </div>
                      <div className="text-muted-foreground text-xs">
                        Dono: <strong>{st.owner?.name || "N/A"}</strong> ({st.owner?.email || "Sem e-mail"})
                        {(st.whatsapp_number || st.owner?.phone) && (
                          <span className="ml-2 text-emerald-600 font-medium">
                            📱 {st.whatsapp_number || st.owner?.phone}
                          </span>
                        )}
                        <span className="ml-2 text-muted-foreground/80">
                          · Cadastro: {new Date(st.created_at).toLocaleDateString("pt-BR")}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-xs">
                        <Badge variant="secondary" className="text-[10px] py-0">
                          {st.sales?.total_orders || 0} pedidos
                        </Badge>
                        <Badge variant="secondary" className="text-[10px] py-0 text-emerald-600">
                          {st.sales?.has_cost ? `Lucro: ${brl(st.sales.total_profit)}` : `Vendas: ${brl(st.sales?.total_amount || 0)}`}
                        </Badge>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-border/30">
                      <Button
                        size="sm"
                        variant="default"
                        className="text-xs gap-1.5 bg-primary text-primary-foreground font-semibold"
                        onClick={() => openManageModal(st)}
                      >
                        <Settings className="size-3.5" /> Gerenciar Assinatura / Dias
                      </Button>

                      <Button
                        size="sm"
                        variant="secondary"
                        className="text-xs gap-1.5"
                        onClick={() => onManageStore(st.id)}
                      >
                        <ExternalLink className="size-3.5" /> Abrir painel
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs gap-1.5"
                        onClick={() => setTransferStoreTarget(st)}
                      >
                        <ArrowRightLeft className="size-3.5" /> Transferir dono
                      </Button>

                      <Button size="sm" variant="outline" disabled={wheelsSaving !== null} aria-pressed={!!st.wheels_enabled} onClick={() => void toggleWheels(st)}>
                        {st.wheels_enabled ? "Desabilitar rodinhas" : "Habilitar rodinhas"}
                      </Button>
                      {cleanPhone && (
                        <Button
                          asChild
                          size="sm"
                          variant="outline"
                          className="text-xs gap-1 border-emerald-500/30 text-emerald-600 hover:bg-emerald-500/10"
                        >
                          <a
                            href={`https://wa.me/55${cleanPhone.replace(/^55/, "")}?text=${waMessage}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            📱 WhatsApp
                          </a>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* LOJAS SUSPENSAS OU RECUSADAS */}
      {rejectedStores.length > 0 && (
        <Card className="panel border-destructive/40 bg-destructive/5">
          <CardHeader>
            <CardTitle className="text-lg font-bold flex items-center gap-2 text-destructive">
              <XCircle className="size-5" /> Lojas Suspensas / Bloqueadas ({rejectedStores.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {rejectedStores.map((st: any) => (
                <div key={st.id} className="flex flex-col gap-3 border-b border-border/40 pb-3 pt-2 text-xs">
                  <div>
                    <span className="font-bold text-foreground">{st.name}</span>{" "}
                    <span className="text-muted-foreground">(/loja/{st.slug})</span>
                    <div className="text-muted-foreground">Dono: {st.owner?.name || "N/A"} ({st.owner?.email})</div>
                    {st.rejection_reason && (
                      <p className="text-[11px] text-destructive mt-0.5">Motivo: {st.rejection_reason}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="text-xs gap-1.5"
                      onClick={() => onManageStore(st.id)}
                    >
                      <ExternalLink className="size-3.5" /> Abrir painel
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs gap-1.5"
                      onClick={() => setTransferStoreTarget(st)}
                    >
                      <ArrowRightLeft className="size-3.5" /> Transferir dono
                    </Button>
                    <Button
                      size="sm"
                      className="text-xs gap-1.5"
                      variant="outline"
                      onClick={() => openManageModal(st)}
                    >
                      <Settings className="size-3.5" /> Reativar / Alterar
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* MODAL DE GERENCIAMENTO DE ASSINATURA E DIAS DE TESTE */}
      <Dialog open={!!managingStore} onOpenChange={(open) => !open && setManagingStore(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <Crown className="size-5 text-primary" /> Gerenciar Assinatura & Período de Teste
            </DialogTitle>
          </DialogHeader>

          {managingStore && (
            <div className="space-y-5 py-2 overflow-y-auto pr-1">
              <div className="rounded-xl border border-border/60 bg-muted/40 p-3.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-foreground">{managingStore.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">/loja/{managingStore.slug}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  Dono: <strong>{managingStore.owner?.name || "Não informado"}</strong> ({managingStore.owner?.email})
                </div>
                <div className="text-xs text-muted-foreground">
                  Status Atual: <strong className="text-foreground">{parseStoreSubscription(managingStore).label}</strong>
                </div>
              </div>

              <div className="space-y-3">
                <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Escolha o Status da Conta
                </Label>

                <div className="grid gap-2.5">
                  {/* Opção 1: Assinante Ativo */}
                  <div
                    onClick={() => setSelectedPlanType("subscriber")}
                    className={`cursor-pointer rounded-xl border p-3 flex items-start gap-3 transition-all ${
                      selectedPlanType === "subscriber"
                        ? "border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500"
                        : "border-border/60 hover:bg-muted/30"
                    }`}
                  >
                    <div className="size-8 rounded-lg bg-emerald-500/20 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
                      <Crown className="size-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <strong className="text-sm text-foreground">⭐ Cliente Assinante Ativo</strong>
                        <Badge className="bg-emerald-600 text-white text-[10px] py-0">Ilimitado</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Mensalidade paga. Acesso total permanente liberado sem avisos ou bloqueios de trial.
                      </p>
                    </div>
                  </div>

                  {/* Opção 2: Período de Teste (Adicionar Dias) */}
                  <div
                    onClick={() => setSelectedPlanType("trial")}
                    className={`cursor-pointer rounded-xl border p-3 flex items-start gap-3 transition-all ${
                      selectedPlanType === "trial"
                        ? "border-cyan-500 bg-cyan-500/10 ring-1 ring-cyan-500"
                        : "border-border/60 hover:bg-muted/30"
                    }`}
                  >
                    <div className="size-8 rounded-lg bg-cyan-500/20 text-cyan-600 flex items-center justify-center shrink-0 mt-0.5">
                      <Calendar className="size-4" />
                    </div>
                    <div className="space-y-2 flex-1">
                      <div>
                        <strong className="text-sm text-foreground">🟢 Em Período de Teste (Trial)</strong>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Adicione mais dias ou defina a data limite para o lojista testar o sistema.
                        </p>
                      </div>

                      {selectedPlanType === "trial" && (
                        <div className="pt-2 space-y-2.5 border-t border-border/40">
                          <span className="text-xs font-semibold text-foreground block">Adicionar dias a partir de hoje:</span>
                          <div className="flex flex-wrap gap-2">
                            {[
                              { label: "+7 Dias", days: 7 },
                              { label: "+14 Dias", days: 14 },
                              { label: "+30 Dias (1 Mês)", days: 30 },
                              { label: "+60 Dias", days: 60 },
                            ].map((btn) => (
                              <Button
                                key={btn.days}
                                type="button"
                                size="sm"
                                variant={customDays === btn.days ? "default" : "outline"}
                                className="text-xs gap-1"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleAddDays(btn.days);
                                }}
                              >
                                <Plus className="size-3" /> {btn.label}
                              </Button>
                            ))}
                          </div>

                          <div className="pt-1 space-y-1">
                            <Label htmlFor="custom-date" className="text-xs text-muted-foreground">
                              Data limite de expiração do teste:
                            </Label>
                            <Input
                              id="custom-date"
                              type="date"
                              value={customExpiryDate}
                              onChange={(e) => setCustomExpiryDate(e.target.value)}
                              className="text-xs bg-background"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Opção 3: Suspender Loja */}
                  <div
                    onClick={() => setSelectedPlanType("rejected")}
                    className={`cursor-pointer rounded-xl border p-3 flex items-start gap-3 transition-all ${
                      selectedPlanType === "rejected"
                        ? "border-destructive bg-destructive/10 ring-1 ring-destructive"
                        : "border-border/60 hover:bg-muted/30"
                    }`}
                  >
                    <div className="size-8 rounded-lg bg-destructive/20 text-destructive flex items-center justify-center shrink-0 mt-0.5">
                      <XCircle className="size-4" />
                    </div>
                    <div>
                      <strong className="text-sm text-foreground">🔴 Suspender / Desativar Loja</strong>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Bloqueia o acesso da loja temporariamente por falta de pagamento ou moderação.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-note" className="text-xs">Observação / Anotação Interna (opcional):</Label>
                <Input
                  id="admin-note"
                  placeholder="Ex: Mensalidade paga no PIX em 30/08, plano até 100 clientes..."
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  className="text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border/40">
                <Button variant="outline" onClick={() => setManagingStore(null)} disabled={submitting}>
                  Cancelar
                </Button>
                <Button
                  onClick={saveStoreSubscription}
                  disabled={submitting}
                  className="gap-1.5 bg-primary text-primary-foreground font-bold"
                >
                  {submitting && <Loader2 className="size-4 animate-spin" />}
                  Salvar Alterações
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AdminCreateStoreDialog
        open={createStoreOpen}
        onOpenChange={setCreateStoreOpen}
        onManageStore={onManageStore}
      />
      <AdminTransferStoreDialog
        store={transferStoreTarget}
        onClose={() => setTransferStoreTarget(null)}
      />
    </div>
  );
}
