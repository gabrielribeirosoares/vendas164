import { summarizeReservation } from "@/lib/reservationSummary";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkCheck, Car, CheckCircle2, CheckSquare, Copy, CreditCard, ExternalLink, Layers, Loader2, MessageCircle, Package, Search, Sparkles, Store as StoreIcon, Truck, User, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { AppHeader } from "@/components/AppHeader";
import { getStoreBrandImageUrl } from "@/lib/imageUrls";
import { AppFooter } from "@/components/AppFooter";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { InterfaceState } from "@/components/InterfaceState";
import { ProductThumbnail } from "@/components/ProductThumbnail";
import { PhoneInput } from "@/components/PhoneInput";
import { Countdown } from "@/components/Countdown";
import type { PixItemDetail } from "@/components/PixPaymentDialog";

// Diálogos de pagamento carregados apenas quando abertos
const PixPaymentDialog = lazy(() => import("@/components/PixPaymentDialog").then((m) => ({ default: m.PixPaymentDialog })));
const CheckoutPaymentDialog = lazy(() => import("@/components/CheckoutPaymentDialog").then((m) => ({ default: m.CheckoutPaymentDialog })));
import { DeliveryBadge, PaymentBadge } from "@/components/StatusBadge";
import { BuyerOrderNFeCard, type BuyerAuthorizedNFe } from "@/components/store/BuyerOrderNFeCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { OrderInstallmentsDialog } from "@/components/vendedor/OrderInstallmentsDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { brl, getProductSignalAmount, isOrderProntaEntrega, whatsappLink } from "@/lib/format";
import { formatStockRemaining } from "@/lib/stock";
import { useSession } from "@/lib/session";
import { getStoreFullUrl, redirectToMainIfOnSubdomain } from "@/lib/subdomain";
import { getOrderPaymentInfo } from "@/lib/orderPayment";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({
    meta: [
      { title: "Minhas reservas" },
      {
        name: "description",
        content: "Acompanhe suas reservas de miniaturas, sinais pagos, saldo devedor e prazos.",
      },
      { property: "og:title", content: "Minhas reservas" },
      { property: "og:description", content: "Painel do colecionador." },
    ],
  }),
  component: CustomerDashboard,
});

const PAGE_SIZE = 10;

function CustomerDashboard() {
  return (
    <ErrorBoundary>
      <CustomerDashboardContent />
    </ErrorBoundary>
  );
}

function CustomerDashboardContent() {
  const { user, loading: sessionLoading } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [phonePromptOpen, setPhonePromptOpen] = useState(false);
  const [garageSearchQuery, setGarageSearchQuery] = useState("");
  const [ordersSearchQuery, setOrdersSearchQuery] = useState("");
  const [ordersStoreFilter, setOrdersStoreFilter] = useState<string>("all");
  const [ordersStatusFilter, setOrdersStatusFilter] = useState<"all" | "payable" | "sinal_pago" | "quitado">("all");
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [pixModalData, setPixModalData] = useState<{
    open: boolean;
    pixKey: string;
    amount?: number;
    storeName?: string;
    storePhone?: string | null;
    orderId?: string;
    title?: string;
    description?: string;
    items?: PixItemDetail[];
  } | null>(null);
  const [checkoutModalData, setCheckoutModalData] = useState<{
    open: boolean;
    storeId: string;
    storeName: string;
    orderIds: string[];
    amount: number;
    maxInstallments?: number;
  } | null>(null);
  const [mpReturnAttemptId, setMpReturnAttemptId] = useState<string | null>(null);
  const [mpReturnState, setMpReturnState] = useState<"checking" | "pending" | "approved" | "failed" | null>(null);
  const [mpReturnAmount, setMpReturnAmount] = useState<number | null>(null);
  const [statusCheckNonce, setStatusCheckNonce] = useState(0);

  // Redirect to main domain if accessed from a store subdomain
  useEffect(() => {
    redirectToMainIfOnSubdomain();
  }, []);

  // Captura o retorno do Checkout Pro e mantém um identificador para consultar o webhook.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const mpStatus = url.searchParams.get("status") || url.searchParams.get("collection_status");
    const attemptId = url.searchParams.get("payment_attempt_id");
    const ipStatus = url.searchParams.get("infinitepay");

    if (ipStatus) {
      if (ipStatus === "confirmed") {
        toast.success("Pagamento confirmado pela InfinitePay!");
        queryClient.invalidateQueries({ queryKey: ["my-orders"] });
      } else if (ipStatus === "pending") {
        toast.info("Pagamento em verificação pela InfinitePay. Atualize em instantes para conferir o status.");
      }
      url.searchParams.delete("infinitepay");
      window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    }

    if (mpStatus) {
      if (attemptId && /^[0-9a-f-]{36}$/i.test(attemptId)) {
        setMpReturnAttemptId(attemptId);
        setMpReturnState("checking");
        toast.info("Voltando do Mercado Pago. Estamos verificando a confirmação do Pix...");
      } else if (mpStatus === "approved") {
        toast.info("O Mercado Pago informou a aprovação. Atualize suas reservas para conferir o status.");
        queryClient.invalidateQueries({ queryKey: ["my-orders"] });
      } else if (mpStatus === "pending" || mpStatus === "in_process") {
        toast.info("Pagamento em processamento pelo Mercado Pago. O pedido será atualizado assim que compensado.");
      } else if (mpStatus === "failure" || mpStatus === "rejected") {
        toast.error("O Mercado Pago não concluiu o pagamento. Confira o status antes de tentar novamente.");
      }

      url.searchParams.delete("status");
      url.searchParams.delete("collection_status");
      url.searchParams.delete("payment_attempt_id");
      window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    }
  }, [queryClient]);

  // Consulta o status persistido pelo webhook. O parâmetro de retorno do gateway nunca é tratado como confirmação.
  useEffect(() => {
    if (!mpReturnAttemptId || !user) return;
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    const checkStatus = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) return;
        const response = await fetch(`/api/mercadopago/payment-status?attemptId=${encodeURIComponent(mpReturnAttemptId)}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!response.ok) return;
        const result = await response.json() as { status: string; amount?: number };
        if (!active) return;
        if (typeof result.amount === "number") setMpReturnAmount(result.amount);
        if (result.status === "approved") {
          setMpReturnState("approved");
          await queryClient.invalidateQueries({ queryKey: ["my-orders"] });
          toast.success("Pix confirmado! O status das suas reservas foi atualizado.");
          if (timer) clearInterval(timer);
        } else if (result.status === "failed") {
          setMpReturnState("failed");
          await queryClient.invalidateQueries({ queryKey: ["my-orders"] });
          if (timer) clearInterval(timer);
        } else {
          setMpReturnState("pending");
        }
      } catch {
        // Mantém a consulta periódica; falhas transitórias não alteram o estado financeiro.
      }
    };

    void checkStatus();
    timer = setInterval(() => {
      attempts += 1;
      if (attempts >= 30) {
        if (active) setMpReturnState((current) => current === "approved" || current === "failed" ? current : "pending");
        if (timer) clearInterval(timer);
        return;
      }
      void checkStatus();
    }, 3000);

    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [mpReturnAttemptId, queryClient, statusCheckNonce, user]);

  const { data: profile } = useQuery({
    queryKey: ["my-profile", user?.id],
    enabled: !!user,
    retry: 2,
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user!.id)
        .maybeSingle();
      return data;
    },
  });

  // Abrir modal de WhatsApp no primeiro acesso para usuários sem telefone (ex: login com Google)
  useEffect(() => {
    if (profile && !profile.phone && typeof window !== "undefined") {
      const dismissed = sessionStorage.getItem("dismissed_phone_prompt");
      if (!dismissed) {
        setPhonePromptOpen(true);
      }
    }
  }, [profile]);

  const ordersQuery = useInfiniteQuery({
    queryKey: ["my-orders", user?.id, profile?.phone],
    enabled: !!user,
    retry: 2,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      // Obter telefone para sincronização (do perfil ou direto da tabela se perfil ainda estiver carregando)
      let userPhone = profile?.phone;
      if (!userPhone && user?.id) {
        const { data: p } = await supabase
          .from("profiles")
          .select("phone")
          .eq("id", user.id)
          .maybeSingle();
        userPhone = p?.phone;
      }

      // Sincronizar reservas guest anteriores pelo WhatsApp se o cliente tiver telefone
      if (userPhone) {
        try {
          await supabase.rpc("migrate_reservations_by_phone", {
            p_new_user_id: user!.id,
            p_phone: userPhone,
          });
        } catch (err) {
          console.warn("Aviso ao migrar reservas:", err);
        }
      }

      // Buscar ordens atualizadas do usuário (excluindo canceladas)
      const { data, error } = await supabase
        .from("orders")
        .select("*, products(*), stores(name, slug, whatsapp_number, pix_key, owner_id), order_installments(*)")
        .eq("user_id", user!.id)
        .neq("payment_status", "cancelado").neq("delivery_status", "cancelado").neq("delivery_status", "entregue")
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .limit(PAGE_SIZE)
        .range(pageParam * PAGE_SIZE, (pageParam + 1) * PAGE_SIZE - 1);
      if (error) throw error;

      // Filtrar pedidos que na verdade são reservas de convidados (GUEST) da própria loja do lojista
      const realOrders = (data ?? []).filter((o: any) => {
        const isGuestForMyStore =
          o.stores?.owner_id === user!.id &&
          (o.pix_key?.startsWith("GUEST:") || o.pix_key?.startsWith('{"manual_guest":true'));
        return !isGuestForMyStore;
      });

      return { rows: realOrders, hasMore: (data ?? []).length === PAGE_SIZE };
    },
    getNextPageParam: (lastPage, pages) => lastPage.hasMore ? pages.length : undefined,
  });

  const orders = useMemo(() => ordersQuery.data?.pages.flatMap(page => page.rows) ?? [], [ordersQuery.data]);
  const ordersLoading = ordersQuery.isLoading;
  const orderIdsForNfe = useMemo(() => orders.map((o: any) => o.id as string), [orders]);

  const { data: buyerNfeDocs = [] } = useQuery({
    queryKey: ["buyer-panel-nfe-docs", user?.id, orderIdsForNfe],
    enabled: !!user && orderIdsForNfe.length > 0,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<BuyerAuthorizedNFe[]> => {
      try {
        const { data, error } = await supabase
          .from("nfe_documents")
          .select("id, order_id, number, series, access_key, protocol_number, xml_authorized, authorized_at")
          .in("order_id", orderIdsForNfe)
          .eq("status", "authorized");
        if (error) return [];
        return (data ?? []) as BuyerAuthorizedNFe[];
      } catch {
        return [];
      }
    },
  });

  const nfeByOrderId = useMemo(() => {
    const map = new Map<string, BuyerAuthorizedNFe>();
    for (const doc of buyerNfeDocs) {
      map.set(doc.order_id, doc);
    }
    return map;
  }, [buyerNfeDocs]);

  const { data: garageOrders } = useQuery({
    queryKey: ["my-garage", user?.id, profile?.phone],
    enabled: !!user,
    retry: 2,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("*, products(*), stores(name, slug, whatsapp_number, pix_key, owner_id), order_installments(*)")
        .eq("user_id", user!.id)
        .eq("delivery_status", "entregue")
        .order("created_at", { ascending: false });
      if (error) throw error;

      const realOrders = (data ?? []).filter((o: any) => {
        const isGuestForMyStore =
          o.stores?.owner_id === user!.id &&
          (o.pix_key?.startsWith("GUEST:") || o.pix_key?.startsWith('{"manual_guest":true'));
        return !isGuestForMyStore;
      });

      return realOrders;
    },
  });

  useEffect(() => {
    const storeName = orders?.[0]?.stores?.name;
    if (storeName) {
      document.title = `${storeName} — Minhas reservas`;
    } else {
      document.title = "Minhas reservas";
    }
  }, [orders]);

  const { data: feed } = useQuery({
    queryKey: ["followed-feed", user?.id],
    enabled: !!user,
    retry: 2,
    queryFn: async () => {
      const { data: links } = await supabase
        .from("customer_store_link")
        .select("store_id, stores(id, name, slug, logo_url, owner_id)")
        .eq("user_id", user!.id);
      const filtered = (links ?? []).filter((l: any) => l.stores && l.stores.owner_id !== user!.id);
      const ids = filtered.map((l: any) => l.store_id);
      if (ids.length === 0) return { links: [], products: [] };
      const { data: products } = await supabase
        .from("products")
        .select("*, stores(name, slug, primary_color)")
        .in("store_id", ids)
        .eq("is_open", true)
        .order("created_at", { ascending: false });
      return { links: filtered, products: products ?? [] };
    },
  });

  const waitlistQuery = useInfiniteQuery({
    queryKey: ["my-waitlist", user?.id],
    enabled: !!user,
    retry: 2,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await supabase
        .from("waitlist")
        .select("id, created_at, products(brand, model), stores(name)")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .limit(PAGE_SIZE)
        .range(pageParam * PAGE_SIZE, (pageParam + 1) * PAGE_SIZE - 1);
      if (error) throw error;
      return data ?? [];
    },
    getNextPageParam: (lastPage, pages) => lastPage.length === PAGE_SIZE ? pages.length : undefined,
  });

  const waitlist = useMemo(() => waitlistQuery.data?.pages.flat() ?? [], [waitlistQuery.data]);

  // Separar pedidos em andamento vs entregues/na garagem
  const active = useMemo(() => (orders ?? []).filter((o: any) => {
    if (o.payment_status === "cancelado" || o.delivery_status === "cancelado") return false;
    if (o.delivery_status === "entregue") return false;
    return true;
  }), [orders]);
  
  const activeGarage = useMemo(() => (garageOrders ?? []).filter((o: any) => {
    if (o.payment_status === "cancelado" || o.delivery_status === "cancelado") return false;
    return true;
  }), [garageOrders]);

  const pendingOrders = active;

  // Cada pedido é exibido individualmente pois cada um tem suas próprias parcelas
  const groupedPendingOrders = useMemo(() => {
    return pendingOrders.map(o => ({ order: o, quantity: 1 }));
  }, [pendingOrders]);

  const availableOrderStores = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of pendingOrders) {
      if (o.store_id && o.stores?.name && !map.has(o.store_id)) {
        map.set(o.store_id, o.stores.name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [pendingOrders]);

  const filteredPendingOrders = useMemo(() => {
    const q = ordersSearchQuery.trim().toLowerCase();
    const cleanQ = q.replace(/^#/, "");
    return groupedPendingOrders.filter(({ order, quantity }) => {
      if (ordersStoreFilter !== "all" && order.store_id !== ordersStoreFilter) return false;
      if (ordersStatusFilter === "payable" && !getOrderPaymentInfo(order, quantity).isPayable) return false;
      if (ordersStatusFilter === "sinal_pago" && order.payment_status !== "sinal_pago") return false;
      if (ordersStatusFilter === "quitado" && order.payment_status !== "quitado") return false;
      if (!q) return true;
      const model = (order.products?.model || "").toLowerCase();
      const brand = (order.products?.brand || "").toLowerCase();
      const variant = (order.variant_name || "").toLowerCase();
      const storeName = (order.stores?.name || "").toLowerCase();
      const orderId = (order.id || "").toLowerCase();
      return (
        model.includes(q) ||
        brand.includes(q) ||
        variant.includes(q) ||
        storeName.includes(q) ||
        (cleanQ.length > 0 && orderId.includes(cleanQ))
      );
    });
  }, [groupedPendingOrders, ordersSearchQuery, ordersStoreFilter, ordersStatusFilter]);
  const deliveredOrders = activeGarage;

  const filteredDeliveredOrders = useMemo(() => {
    return deliveredOrders.filter((o: any) => {
      if (!garageSearchQuery.trim()) return true;
      const q = garageSearchQuery.toLowerCase().trim();
      const cleanQ = q.replace(/^#/, "");
      // Usar snapshot quando o produto foi deletado
      const prodModel = (o.products?.model || (o as any).product_model || "").toLowerCase();
      const prodBrand = (o.products?.brand || (o as any).product_brand || "").toLowerCase();
      const storeName = (o.stores?.name || "").toLowerCase();
      const orderId = (o.id || "").toLowerCase();
      return (
        prodModel.includes(q) ||
        prodBrand.includes(q) ||
        storeName.includes(q) ||
        orderId.includes(q) ||
        (cleanQ.length > 0 && orderId.includes(cleanQ))
      );
    });
  }, [deliveredOrders, garageSearchQuery]);

  const groupedDeliveredOrders = useMemo(() => {
    const map = new Map<string, { order: (typeof pendingOrders)[0]; quantity: number; ids: string[] }>();
    for (const o of filteredDeliveredOrders) {
      const key = `${o.product_id}_${o.variant_id || ""}_${o.payment_status}_${o.delivery_status}_${o.store_id}`;
      if (map.has(key)) {
        const item = map.get(key)!;
        item.quantity += 1;
        item.ids.push(o.id);
      } else {
        map.set(key, { order: o, quantity: 1, ids: [o.id] });
      }
    }
    return Array.from(map.values());
  }, [filteredDeliveredOrders]);

  const financial = useMemo(() => summarizeReservation(active), [active]);
  const total = financial.total;
  const paid = financial.received;

  // Informações de pagamento compartilhadas via src/lib/orderPayment.ts

  const handleToggleOrderSelection = (order: any, _qty: number = 1) => {
    const isSelected = selectedOrderIds.includes(order.id);
    if (isSelected) {
      setSelectedOrderIds(prev => prev.filter(id => id !== order.id));
      return;
    }

    // Se já existem itens selecionados, verificar se são da mesma loja
    if (selectedOrderIds.length > 0) {
      const firstSelected = pendingOrders.find(po => po.id === selectedOrderIds[0]);
      if (firstSelected && firstSelected.store_id !== order.store_id) {
        toast.error(
          `Você só pode pagar reservas da mesma loja juntas (${firstSelected.stores?.name || "loja anterior"}). Desmarque as anteriores para trocar de loja.`
        );
        return;
      }
    }

    setSelectedOrderIds(prev => [...prev, order.id]);
  };

  const handleSelectAllFromStore = (storeId: string) => {
    const storePayable = pendingOrders.filter(o => {
      if (o.store_id !== storeId) return false;
      const info = getOrderPaymentInfo(o, 1);
      return info.isPayable;
    });

    if (storePayable.length === 0) {
      toast.info("Nenhuma reserva pendente de pagamento nesta loja.");
      return;
    }

    const ids = storePayable.map(o => o.id);
    setSelectedOrderIds(ids);
    const storeName = storePayable[0]?.stores?.name || "loja";
    toast.success(`${ids.length} reserva(s) selecionada(s) da loja ${storeName}`);
  };

  const selectedOrdersData = useMemo(() => {
    if (selectedOrderIds.length === 0) return null;
    const selectedList = pendingOrders.filter(o => selectedOrderIds.includes(o.id));
    if (selectedList.length === 0) return null;

    const firstOrder = selectedList[0];
    const store = firstOrder.stores;
    const storeName = store?.name || "Loja";
    const storePhone = store?.whatsapp_number || null;

    const items: PixItemDetail[] = selectedList.map(o => {
      const info = getOrderPaymentInfo(o, 1);
      return {
        orderId: o.id,
        productName: info.productName,
        quantity: 1,
        amount: info.amount,
        type: info.type,
      };
    });

    const totalAmount = items.reduce((sum, it) => sum + it.amount, 0);
    const pixKey = getOrderPaymentInfo(firstOrder, 1).pixKey;

    return {
      count: selectedList.length,
      storeName,
      storeSlug: store?.slug || null,
      storePhone,
      pixKey,
      totalAmount,
      items,
      storeId: firstOrder.store_id,
    };
  }, [selectedOrderIds, pendingOrders]);

  // Identifica lojas que possuem 2 ou mais reservas pendentes de pagamento
  const storesWithMultiplePayable = useMemo(() => {
    const storeMap = new Map<string, { storeId: string; storeName: string; count: number; totalAmount: number }>();

    for (const o of pendingOrders) {
      const info = getOrderPaymentInfo(o, 1);
      if (!info.isPayable) continue;
      const sId = o.store_id || "unknown";
      const sName = o.stores?.name || "Loja";
      if (storeMap.has(sId)) {
        const item = storeMap.get(sId)!;
        item.count += 1;
        item.totalAmount += info.amount;
      } else {
        storeMap.set(sId, { storeId: sId, storeName: sName, count: 1, totalAmount: info.amount });
      }
    }

    return Array.from(storeMap.values()).filter(s => s.count >= 2);
  }, [pendingOrders]);

  const handlePaySelectedOrders = () => {
    if (!selectedOrdersData) return;

    if (selectedOrdersData.storeSlug) {
      navigate({
        to: "/loja/$slug/pagar",
        params: { slug: selectedOrdersData.storeSlug },
        search: { pedidos: selectedOrderIds.join(",") },
      });
      return;
    }

    const selectedList = pendingOrders.filter(o => selectedOrderIds.includes(o.id));
    const maxInstallments = selectedList.length > 0
      ? Math.min(...selectedList.map(o => Number(o.installment_count || (o.products as any)?.max_installments || 1)))
      : 1;

    setCheckoutModalData({
      open: true,
      storeId: selectedOrdersData.storeId,
      storeName: selectedOrdersData.storeName,
      orderIds: selectedOrderIds,
      amount: selectedOrdersData.totalAmount,
      maxInstallments,
    });
  };

  if (sessionLoading || ordersLoading) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main role="status" aria-label="Carregando suas reservas" className="mx-auto max-w-6xl px-4 py-10">
          <Skeleton className="h-8 w-48 mb-6" />
          <div className="grid gap-4 sm:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Card key={i} className="border-border/30 bg-muted/15">
                <CardContent className="p-5">
                  <Skeleton className="h-3 w-24 mb-3" />
                  <Skeleton className="h-8 w-full" />
                </CardContent>
              </Card>
            ))}
          </div>
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <p className="p-8 text-center text-sm text-muted-foreground">Sessão não encontrada. Por favor, faça login novamente.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-6xl px-4 py-10">
        {mpReturnState && (
          <div className={`mt-6 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
            mpReturnState === "approved"
              ? "border-emerald-500/30 bg-emerald-500/10"
              : mpReturnState === "failed"
                ? "border-destructive/30 bg-destructive/10"
                : "border-primary/25 bg-primary/5"
          }`} role="status" aria-live="polite">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 shrink-0">
                {mpReturnState === "approved" ? <CheckCircle2 className="size-5 text-emerald-600" /> :
                  mpReturnState === "failed" ? <CreditCard className="size-5 text-destructive" /> :
                    <Loader2 className="size-5 animate-spin text-primary" />}
              </div>
              <div>
                <p className="text-sm font-semibold">
                  {mpReturnState === "approved" ? "Pix confirmado" :
                    mpReturnState === "failed" ? "Não foi possível concluir esta cobrança" :
                      mpReturnState === "checking" ? "Confirmando seu pagamento..." : "Pagamento ainda em confirmação"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {mpReturnState === "approved"
                    ? `Pagamento de ${brl(mpReturnAmount || 0)} recebido. O saldo e a situação da reserva estão atualizados abaixo.`
                    : mpReturnState === "failed"
                      ? "Confira a situação da reserva antes de iniciar outra cobrança."
                      : "Se você já pagou o Pix, não pague novamente. Estamos aguardando a confirmação segura do Mercado Pago."}
                </p>
              </div>
            </div>
            {mpReturnState !== "approved" && mpReturnState !== "failed" && (
              <Button variant="outline" size="sm" className="shrink-0" onClick={() => setStatusCheckNonce((value) => value + 1)}>
                Verificar novamente
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Meu painel</h1>
            <p className="mt-1 text-sm text-muted-foreground">Acompanhe reservas, prazos e saldos com as lojas que você segue.</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setEditProfileOpen(true)}
            className="gap-2 border-border/40 hover:bg-accent/50"
          >
            <User className="size-4 text-primary" />
            <span>Editar meu perfil</span>
          </Button>
        </div>

        <EditProfileDialog
          user={user}
          profile={profile}
          open={editProfileOpen}
          onOpenChange={setEditProfileOpen}
        />

        <SyncPhoneModal
          user={user}
          profile={profile}
          open={phonePromptOpen}
          onOpenChange={setPhonePromptOpen}
        />

        {/* Banner de aviso amigável quando o cliente ainda não tem WhatsApp cadastrado */}
        {profile && !profile.phone && (
          <div className="mt-6 p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
                <MessageCircle className="size-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Sincronize suas reservas pelo WhatsApp</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Informe seu WhatsApp para que o sistema encontre e liste automaticamente seus pedidos e miniaturas feitos diretamente com os lojistas.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 w-full sm:w-auto"
              onClick={() => setPhonePromptOpen(true)}
            >
              Vincular WhatsApp
            </Button>
          </div>
        )}

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <StatCard label="Valor total" value={brl(total)} />
          <StatCard label="Valor pago" value={brl(paid)} accent />
          <StatCard label="Saldo a pagar" value={brl(total - paid)} />
        </div>

        {feed?.links && feed.links.length > 0 && (
          <div className="mt-8">
            <h2 className="text-base font-semibold flex items-center gap-2 text-foreground">
              <StoreIcon className="size-4 text-primary" /> Lojas onde sou cliente
            </h2>
            <div className="mt-3 flex flex-wrap gap-2.5">
              {feed.links.map((l) => (
                <a key={l.store_id} href={getStoreFullUrl(l.stores?.slug ?? "")}>
                  <Card className="border-border/30 bg-muted/20 hover:bg-muted/40 transition-colors">
                    <CardContent className="flex items-center gap-3 p-3 px-4">
                      {l.stores?.logo_url ? (
                        <img
                          src={getStoreBrandImageUrl(l.stores.logo_url, 64)}
                          alt={l.stores.name}
                          className="size-8 rounded-lg object-cover border border-border/30"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary font-bold text-xs">
                          {l.stores?.name ? l.stores.name[0].toUpperCase() : "L"}
                        </span>
                      )}
                      <div>
                        <p className="text-sm font-semibold text-foreground">{l.stores?.name}</p>
                      </div>
                    </CardContent>
                  </Card>
                </a>
              ))}
            </div>
          </div>
        )}

        <Tabs defaultValue="reservas" className="mt-10">
          <TabsList className="w-full h-auto flex flex-wrap gap-1 justify-start sm:justify-center p-1 max-w-full bg-muted/30">
            <TabsTrigger value="reservas" className="text-xs sm:text-sm">Reservas e pagamentos</TabsTrigger>
            <TabsTrigger value="garagem" className="gap-1.5 text-xs sm:text-sm font-semibold">
              <Car className="size-3.5 text-primary" />
              <span>Minha Garagem ({deliveredOrders.length})</span>
            </TabsTrigger>
            <TabsTrigger value="lojas" className="text-xs sm:text-sm">Lojas seguidas</TabsTrigger>
            <TabsTrigger value="fila" className="text-xs sm:text-sm">Fila de espera</TabsTrigger>
          </TabsList>

          <TabsContent value="reservas" className="mt-5 space-y-3 overflow-x-hidden">
            {groupedPendingOrders.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-border/30 bg-card/40 p-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                  <Input
                    value={ordersSearchQuery}
                    onChange={(e) => setOrdersSearchQuery(e.target.value)}
                    placeholder="Buscar reserva por modelo, marca ou loja..."
                    className="h-9 bg-background/60 pl-9 pr-8 text-xs sm:text-sm"
                  />
                  {ordersSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setOrdersSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label="Limpar busca"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: "Todas" },
                      { id: "payable", label: "Pendentes de pagamento" },
                      { id: "sinal_pago", label: "Sinal pago" },
                      { id: "quitado", label: "Quitados" },
                    ] as const
                  ).map((opt) => (
                    <Button
                      key={opt.id}
                      type="button"
                      size="sm"
                      variant={ordersStatusFilter === opt.id ? "default" : "outline"}
                      className="h-7 rounded-full px-3 text-xs"
                      onClick={() => setOrdersStatusFilter(opt.id)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>

                {availableOrderStores.length >= 2 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[11px] font-medium text-muted-foreground mr-1">Loja:</span>
                    <Button
                      type="button"
                      size="sm"
                      variant={ordersStoreFilter === "all" ? "secondary" : "ghost"}
                      className="h-6 rounded-full px-2.5 text-[11px]"
                      onClick={() => setOrdersStoreFilter("all")}
                    >
                      Todas
                    </Button>
                    {availableOrderStores.map((st) => (
                      <Button
                        key={st.id}
                        type="button"
                        size="sm"
                        variant={ordersStoreFilter === st.id ? "secondary" : "ghost"}
                        className="h-6 rounded-full px-2.5 text-[11px]"
                        onClick={() => setOrdersStoreFilter(st.id)}
                      >
                        {st.name}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {storesWithMultiplePayable.length > 0 && selectedOrderIds.length === 0 && (
              <div className="p-3.5 bg-primary/5 border border-primary/20 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs mb-1">
                <div className="flex items-center gap-2.5 text-foreground">
                  <div className="p-2 rounded-lg bg-primary/10 text-primary shrink-0">
                    <Layers className="size-4" />
                  </div>
                  <div>
                    <span className="font-semibold block">Pagamento consolidado</span>
                    <span className="text-muted-foreground text-[11px]">
                      Selecione reservas da mesma loja para conferir um único total. Na próxima etapa, escolha uma das formas de pagamento disponíveis.
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  {storesWithMultiplePayable.map((st) => (
                    <Button
                      key={st.storeId}
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs gap-1.5 border-primary/30 text-primary hover:bg-primary/10 font-medium"
                      onClick={() => handleSelectAllFromStore(st.storeId)}
                    >
                      <CheckSquare className="size-3.5" /> Selecionar {st.storeName} ({st.count})
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {filteredPendingOrders.map(({ order: o, quantity: qty }) => {
              const payInfo = getOrderPaymentInfo(o, qty);
              const isSelected = selectedOrderIds.includes(o.id);

              return (
                <Card
                  key={o.id}
                  className={`border-border/30 bg-card/60 overflow-hidden transition-all duration-200 ${
                    isSelected ? "ring-2 ring-primary/30 bg-primary/5 border-primary/40" : ""
                  }`}
                >
                  <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
                    {payInfo.isPayable && (
                      <div className="flex items-center justify-between pb-2.5 border-b border-border/20">
                        <label
                          htmlFor={`select-order-${o.id}`}
                          className="flex items-center gap-2 text-xs font-medium cursor-pointer text-muted-foreground hover:text-foreground select-none"
                        >
                          <Checkbox
                            id={`select-order-${o.id}`}
                            checked={isSelected}
                            onCheckedChange={() => handleToggleOrderSelection(o, qty)}
                            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                          />
                          <span className={isSelected ? "font-semibold text-primary" : ""}>
                            {isSelected ? "Selecionada para pagamento conjunto" : "Selecionar para pagar junto com outras"}
                          </span>
                        </label>
                        {isSelected && (
                          <Badge className="bg-primary text-primary-foreground text-[11px] font-bold">
                            {payInfo.type === "sinal" ? "Sinal: " : "Saldo: "}
                            {brl(payInfo.amount)}
                          </Badge>
                        )}
                      </div>
                    )}
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
                    <div className="size-10 shrink-0 overflow-hidden rounded-xl bg-muted sm:size-12">
                      {(o.variant_image_url || o.products?.image_url) ? (
                        <ProductThumbnail
                          src={o.variant_image_url || o.products?.image_url || ""}
                          alt={o.products?.model}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-muted-foreground">
                          <Package className="size-4 sm:size-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs uppercase tracking-wide text-muted-foreground flex flex-wrap items-center gap-1.5">
                        <span>{o.products?.brand} · {o.stores?.name}</span>
                        {qty > 1 && (
                          <span className="text-[11px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                            {qty}x unidades acumuladas
                          </span>
                        )}
                      </div>
                      <h3 className="font-semibold text-base flex flex-wrap items-center gap-2">
                        {o.products?.model}{o.variant_name ? ` — ${o.variant_name}` : ""}
                        {qty > 1 && (
                          <span className="text-xs font-normal text-muted-foreground font-mono">({qty} unidades)</span>
                        )}
                      </h3>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {(() => {
                          const currentPaymentStatus = o.payment_status;
                          return (
                            <>
                              <PaymentBadge status={currentPaymentStatus} />
                              <DeliveryBadge status={o.delivery_status} />
                              {currentPaymentStatus === "aguardando_sinal" && o.reservation_expires_at ? (
                                <Countdown expiresAt={o.reservation_expires_at} />
                              ) : (currentPaymentStatus === "sem_sinal" || currentPaymentStatus === "pagar_na_chegada") && (o.products as any)?.release_date ? (
                                <span className="text-xs text-muted-foreground font-mono">
                                  Pagar na chegada ({new Date((o.products as any).release_date + "T00:00:00").toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" })})
                                </span>
                              ) : null}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                    {(() => {
                      const signalInfo = getProductSignalAmount(o.products, qty);
                      const expectedSignal = signalInfo.amount;
                      const isPronta = isOrderProntaEntrega(o);
                      const isAguardando = o.payment_status === "aguardando_sinal";
                      const isSinalPago = o.payment_status === "sinal_pago";
                      const isQuitado = o.payment_status === "quitado";
                      const isSemSinal = o.payment_status === "sem_sinal" || o.payment_status === "pagar_na_chegada";

                      return (
                        <div className="text-sm lg:text-right space-y-0.5">
                          <p className="text-xs text-muted-foreground">Total: <span className="font-medium text-foreground">{brl(Number(o.total_price) * qty)} {o.installment_count && o.installment_count > 1 ? `(${o.installment_count}x)` : ""}</span></p>
                          <div className="mt-1 mb-3 flex flex-col gap-3">
                              {(() => {
                                const installments = o.order_installments || [];
                                const paidInsts = installments.filter((i: any) => i.status === "paid");
                                const totalPaidInsts = paidInsts.reduce((acc: number, curr: any) => acc + Number(curr.amount), 0);
                                const signalPaid = (o.payment_status === "sinal_pago" || o.payment_status === "quitado") ? Number(o.down_payment || 0) * qty : 0;
                                const totalOrder = Number(o.total_price) * qty;
                                const totalPaid = o.payment_status === "quitado" ? totalOrder : Math.min(totalOrder, totalPaidInsts + signalPaid);
                                const progress = totalOrder > 0 ? Math.min(100, Math.round((totalPaid / totalOrder) * 100)) : 0;
                                
                                return (
                                  <div className="text-left space-y-1.5 p-3 bg-muted/40 rounded-xl border border-border/50">
                                    <div className="flex justify-between text-xs mb-1">
                                      <span className="font-semibold text-foreground/80">Progresso do Pagamento</span>
                                      <span className="font-bold text-primary">{progress}%</span>
                                    </div>
                                    <div className="w-full bg-muted/80 rounded-full h-2 overflow-hidden border border-border/30">
                                      <div className="bg-primary h-full rounded-full transition-all duration-700 ease-in-out" style={{ width: `${progress}%` }} />
                                    </div>
                                    <p className="text-xs text-muted-foreground mt-2">
                                      Você já pagou <strong className="text-foreground">{brl(totalPaid)}</strong> de {brl(totalOrder)}
                                    </p>
                                  </div>
                                );
                              })()}
                              
                              <div className="flex justify-start lg:justify-end">
                                <OrderInstallmentsDialog
                                  orderId={o.id}
                                  quantity={qty}
                                  downPayment={Number(o.down_payment)}
                                  totalPrice={Number(o.total_price) * qty}
                                  installmentCount={o.installment_count}
                                  customerName={profile?.name || "Você"}
                                  productName={`${o.products?.brand || ''} ${o.products?.model || ''}`}
                                  isCustomer={true}
                                />
                              </div>
                            </div>
                          {isAguardando ? (
                            <>
                              <p className="text-sm font-bold text-primary">
                                Sinal a pagar: {brl(expectedSignal)}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Saldo na chegada: {brl(Math.max(0, (Number(o.total_price) * qty) - expectedSignal))}
                              </p>
                            </>
                          ) : isSinalPago ? (
                            <>
                              <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                                Sinal pago: {brl(Number(o.down_payment) * qty)}
                              </p>
                              <p className="text-sm font-bold text-primary">
                                Saldo a pagar: {brl(Number(o.remaining_balance) * qty)}
                              </p>
                            </>
                          ) : isQuitado ? (
                            <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                              Totalmente Quitado
                            </p>
                          ) : isPronta ? (
                            <>
                              <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                                Pronta Entrega
                              </p>
                              <p className="text-sm font-bold text-foreground">
                                Total a pagar: {brl(Number(o.total_price) * qty)}
                              </p>
                            </>
                          ) : isSemSinal ? (
                            <>
                              <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                                Sem sinal
                              </p>
                              <p className="text-sm font-bold text-foreground">
                                Pagar na chegada: {brl(Number(o.total_price) * qty)}
                              </p>
                            </>
                          ) : (
                            <p className="text-muted-foreground">Cancelado</p>
                          )}
                        </div>
                      );
                    })()}

                    {o.stores?.whatsapp_number && o.payment_status !== "cancelado" && (() => {
                      const isAguardando = o.payment_status === "aguardando_sinal";
                      const signalInfo = getProductSignalAmount(o.products, qty);
                      const expectedSignal = signalInfo.amount;
                      const isPronta = isOrderProntaEntrega(o);
                      const msg = isPronta
                        ? `Olá, gostaria de combinar o pagamento/envio da minha compra a pronta entrega de ${qty}x ${o.products?.brand} ${o.products?.model}.`
                        : o.payment_status === "sem_sinal" || o.payment_status === "pagar_na_chegada"
                          ? `Olá, gostaria de acompanhar minha reserva de ${qty}x ${o.products?.brand} ${o.products?.model}.`
                          : isAguardando
                            ? `Olá, segue o comprovante do sinal de ${brl(expectedSignal)} da reserva de ${qty}x ${o.products?.brand} ${o.products?.model}.`
                            : `Olá, segue o comprovante da reserva de ${qty}x ${o.products?.brand} ${o.products?.model}.`;

                      return (
                        <Button asChild variant="secondary" size="sm" className="w-full lg:w-auto">
                          <a
                            href={whatsappLink(o.stores.whatsapp_number, msg)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <MessageCircle className="size-4" />
                            {isPronta ? "Falar com a loja" : o.payment_status === "sem_sinal" || o.payment_status === "pagar_na_chegada" ? "Falar com a loja" : "Comprovante"}
                          </a>
                        </Button>
                      );
                    })()}
                  </div>

                  {/* PAGAMENTO ONLINE E CHAVE PIX MANUAL DA LOJA */}
                  {o.payment_status !== "quitado" && o.payment_status !== "cancelado" && (() => {
                    const isGuestPayload = (key?: string | null) =>
                      !key || key.startsWith("GUEST:") || key.startsWith("{");
                    const rawOrderPix = !isGuestPayload(o.pix_key) ? o.pix_key : null;
                    const pixKey = rawOrderPix || o.stores?.pix_key;
                    const isAguardando = payInfo.type === "sinal";
                    const pixAmount = payInfo.amount;

                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-primary/5 p-3.5 text-xs border border-primary/10">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <Wallet className="size-4 text-primary shrink-0" />
                          {pixKey ? (
                            <>
                              <span className="font-semibold text-foreground">PIX manual da loja:</span>
                              <code className="bg-background/80 px-2.5 py-1 rounded-lg font-mono text-primary font-bold border border-border/30 select-all">
                                {pixKey}
                              </code>
                            </>
                          ) : (
                            <span className="font-semibold text-foreground">Pague online pela forma habilitada pela loja.</span>
                          )}
                          {pixAmount > 0 && (
                            <span className="text-xs font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-md border border-primary/20">
                              {isAguardando ? `Sinal pendente: ${brl(pixAmount)}` : `Saldo pendente: ${brl(pixAmount)}`}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="default"
                            size="sm"
                            className="h-8 px-3 text-[11px] font-semibold gap-1.5"
                            onClick={() => {
                              const storeSlug = o.stores?.slug;
                              if (storeSlug) {
                                navigate({
                                  to: "/loja/$slug/pagar",
                                  params: { slug: storeSlug },
                                  search: { pedidos: o.id },
                                });
                                return;
                              }
                              setCheckoutModalData({
                                open: true,
                                storeId: o.store_id || (o.stores as any)?.id || "",
                                storeName: o.stores?.name || "Loja",
                                orderIds: [o.id],
                                amount: pixAmount,
                                maxInstallments: Number(o.installment_count || (o.products as any)?.max_installments || 1),
                              });
                            }}
                          >
                            <CreditCard className="size-3.5" /> Escolher forma de pagamento
                          </Button>
                          {pixKey && (
                            <Button
                              variant="secondary"
                              size="sm"
                              className="h-8 px-2.5 text-[11px] font-semibold gap-1"
                              onClick={() => {
                                navigator.clipboard.writeText(pixKey);
                                toast.success("Chave PIX copiada para a área de transferência!");
                              }}
                            >
                              <Copy className="size-3" /> Copiar PIX
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  <BuyerOrderNFeCard doc={nfeByOrderId.get(o.id)} />

                  {/* BLOCO DO CÓDIGO DE RASTREIO DOS CORREIOS */}
                  {o.tracking_code && (
                    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-muted/20 p-3.5 text-xs border border-border/20">
                      <div className="flex items-center gap-2 min-w-0">
                        <Truck className="size-4 text-primary shrink-0" />
                        <span className="font-semibold text-foreground">Rastreio:</span>
                        <code className="bg-background/80 px-2.5 py-1 rounded-lg font-mono text-primary font-bold border border-border/30 select-all">
                          {o.tracking_code}
                        </code>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-[11px] gap-1 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            navigator.clipboard.writeText(o.tracking_code!);
                            toast.success("Código de rastreio copiado!");
                          }}
                        >
                          <Copy className="size-3" /> Copiar
                        </Button>
                      </div>
                      <a
                        href={`https://rastreamento.correios.com.br/app/index.php?codigo=${encodeURIComponent(o.tracking_code)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                      >
                        Rastrear nos Correios <ExternalLink className="size-3" />
                      </a>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
            {!ordersLoading && !ordersQuery.isError && groupedPendingOrders.length === 0 && (
              <InterfaceState
                compact
                icon={Package}
                title="Nenhuma reserva em andamento"
                description="Suas próximas reservas aparecerão aqui com valores, prazos e atualizações de entrega."
              />
            )}
            {groupedPendingOrders.length > 0 && filteredPendingOrders.length === 0 && (
              <InterfaceState
                compact
                icon={Search}
                title="Nenhuma reserva encontrada com esses filtros"
                description="Ajuste a busca, loja ou situação para ver suas outras reservas."
                action={
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setOrdersSearchQuery("");
                      setOrdersStoreFilter("all");
                      setOrdersStatusFilter("all");
                    }}
                  >
                    Limpar filtros
                  </Button>
                }
              />
            )}

            {ordersQuery.isError && (
              <InterfaceState
                compact
                variant="error"
                title="Não foi possível carregar as reservas"
                description="Verifique sua conexão e tente novamente."
                action={
                  <Button size="sm" variant="outline" onClick={() => ordersQuery.refetch()}>
                    Tentar novamente
                  </Button>
                }
              />
            )}
            {ordersQuery.hasNextPage && (
              <div className="flex justify-center pt-4">
                <Button variant="outline" size="sm" disabled={ordersQuery.isFetchingNextPage} onClick={() => ordersQuery.fetchNextPage()}>
                  Carregar mais reservas
                </Button>
              </div>
            )}
          </TabsContent>

          {/* ABA GARAGEM (COLEÇÃO ENTREGUE) */}
          <TabsContent value="garagem" className="mt-5 space-y-4">
            {deliveredOrders.length > 0 && (
              <div className="relative mb-5">
                <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar na garagem por modelo, marca, loja ou #id..."
                  value={garageSearchQuery}
                  onChange={(e) => setGarageSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-sm w-full md:max-w-md bg-muted/20 border-border/30"
                />
              </div>
            )}
            
            {groupedDeliveredOrders.length === 0 ? (
              <InterfaceState
                className="mt-4"
                icon={Car}
                title={deliveredOrders.length > 0 ? "Nenhuma miniatura encontrada" : "Sua garagem está vazia"}
                description={
                  deliveredOrders.length > 0
                    ? "Tente buscar por outro modelo, marca, loja ou número do pedido."
                    : "Quando suas reservas forem quitadas ou entregues, elas aparecerão automaticamente na sua garagem."
                }
                action={
                  deliveredOrders.length > 0 ? (
                    <Button size="sm" variant="outline" onClick={() => setGarageSearchQuery("")}>
                      Limpar busca
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {groupedDeliveredOrders.map((item) => {
                  const { order: o, quantity: qty, ids } = item;
                  return (
                    <Card key={ids[0]} className="border-emerald-500/20 bg-emerald-500/5 overflow-hidden">
                      <div className="aspect-video w-full overflow-hidden bg-muted relative">
                        {(o.variant_image_url || o.products?.image_url || (o as any).product_image_url) ? (
                          <ProductThumbnail
                            src={o.variant_image_url || o.products?.image_url || (o as any).product_image_url}
                            alt={o.products?.model || (o as any).product_model}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-muted-foreground">
                            <Package className="size-10" />
                          </div>
                        )}
                        <div className="absolute top-2.5 right-2.5">
                          <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold text-[10px] gap-1 border border-emerald-500/20 shadow-none">
                            <CheckCircle2 className="size-3" /> Na Garagem
                          </Badge>
                        </div>
                      </div>
                      <CardContent className="p-4 space-y-2">
                        <div className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400 tracking-wider flex items-center gap-1.5">
                          <span>{o.products?.brand || (o as any).product_brand} · {o.stores?.name}</span>
                          {qty > 1 && (
                            <span className="font-bold text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 bg-emerald-500/10 rounded-full">
                              {qty}x
                            </span>
                          )}
                        </div>
                        <h4 className="font-bold text-base text-foreground leading-snug">{o.products?.model || (o as any).product_model}{o.variant_name ? ` — ${o.variant_name}` : ""}</h4>
                        <div className="flex items-center justify-between text-xs text-muted-foreground pt-2.5 border-t border-border/20">
                          <span>Valor pago: <strong className="text-foreground font-semibold">{brl(Number(o.total_price) * qty)}</strong></span>
                          <span className="font-mono text-[10px] text-muted-foreground">#{ids[0].slice(0, 6)}</span>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="lojas" className="mt-5">
            <div className="flex flex-wrap gap-2.5">
              {(feed?.links ?? []).map((l) => (
                <Link key={l.store_id} to="/loja/$slug" params={{ slug: l.stores?.slug ?? "" }}>
                  <Badge variant="secondary" className="gap-1.5 px-3 py-1.5 bg-muted/30 border-border/30 hover:bg-muted/50 transition-colors">
                    <StoreIcon className="size-3.5" /> {l.stores?.name}
                  </Badge>
                </Link>
              ))}
              {feed && feed.links.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Você ainda não segue nenhuma loja. Use o link de convite de uma loja.
                </p>
              )}
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(feed?.products ?? []).map((p: any) => (
                <Link key={p.id} to="/loja/$slug/$itemSlug" params={{ slug: p.stores?.slug ?? "loja", itemSlug: p.slug || p.id }} className="group">
                  <Card className="flex h-full flex-col overflow-hidden border-border/30 bg-card/60 transition-transform group-hover:-translate-y-1">
                    <div className="relative aspect-video w-full overflow-hidden bg-muted">
                      {p.image_url ? (
                        <img
                          src={p.image_url}
                          alt={`${p.brand} ${p.model}`}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform group-hover:scale-105 duration-300"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-muted-foreground">
                          <Package className="size-8" />
                        </div>
                      )}
                      <div
                        className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-white shadow-lg backdrop-blur-md transition-transform group-hover:scale-105"
                        style={{ backgroundColor: p.stores?.primary_color || "#e11d48" }}
                      >
                        <BookmarkCheck className="size-3.5" />
                        <span>Reservar</span>
                      </div>
                    </div>

                    <CardContent className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-muted-foreground">
                          {p.brand} · {p.stores?.name}
                        </p>
                        <h3 className="mt-1 font-semibold">{p.model}</h3>
                      </div>

                      <div className="mt-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span
                            className="font-display text-lg font-bold"
                            style={{ color: p.stores?.primary_color || "#e11d48" }}
                          >
                            {brl(Number(p.price))}
                          </span>
                          <Badge variant="outline" className="border-border/40 text-xs">
                            {formatStockRemaining(p)}
                          </Badge>
                        </div>

                        <Button
                          size="sm"
                          className="w-full font-semibold gap-1.5"
                          style={{ backgroundColor: p.stores?.primary_color || "#e11d48", color: "#fff" }}
                        >
                          <BookmarkCheck className="size-4 shrink-0" />
                          Reservar unidade
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="fila" className="mt-5 space-y-3">
            {(waitlist ?? []).map((w) => (
              <Card key={w.id} className="border-border/30 bg-card/60">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <h3 className="font-semibold">
                      {w.products?.brand} {w.products?.model}
                    </h3>
                    <p className="text-xs text-muted-foreground">{w.stores?.name}</p>
                  </div>
                  <Badge variant="outline" className="border-border/40 text-muted-foreground">Na fila</Badge>
                </CardContent>
              </Card>
            ))}
            {!waitlistQuery.isLoading && !waitlistQuery.isError && waitlist.length === 0 && (
              <InterfaceState
                compact
                icon={BookmarkCheck}
                title="Você não está em nenhuma fila"
                description="Quando você entrar na fila de uma miniatura esgotada, poderá acompanhar sua posição aqui."
              />
            )}
            {waitlistQuery.isError && (
              <InterfaceState
                compact
                variant="error"
                title="Não foi possível carregar a fila"
                description="Verifique sua conexão e tente novamente."
                action={
                  <Button size="sm" variant="outline" onClick={() => waitlistQuery.refetch()}>
                    Tentar novamente
                  </Button>
                }
              />
            )}
            {waitlistQuery.hasNextPage && (
              <div className="flex justify-center pt-4">
                <Button variant="outline" size="sm" disabled={waitlistQuery.isFetchingNextPage} onClick={() => waitlistQuery.fetchNextPage()}>
                  Carregar mais
                </Button>
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* Ação fixa de pagamento consolidado */}
        {selectedOrdersData && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-[95%] max-w-2xl p-4 bg-background/95 backdrop-blur-md border border-primary/30 rounded-2xl shadow-2xl flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-5 duration-200">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0">
                <Wallet className="size-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider truncate max-w-[200px]">
                    {selectedOrdersData.storeName}
                  </span>
                  <Badge variant="secondary" className="text-[11px] font-bold">
                    {selectedOrdersData.count} {selectedOrdersData.count === 1 ? "reserva" : "reservas"}
                  </Badge>
                </div>
                <p className="text-sm font-bold text-foreground">
                  Total a pagar: <span className="text-primary font-extrabold text-base">{brl(selectedOrdersData.totalAmount)}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedOrderIds([])}
                className="text-xs text-muted-foreground hover:text-foreground h-8"
              >
                Limpar
              </Button>
              <Button
                size="sm"
                className="font-semibold gap-1.5 shadow-md h-8 px-4 text-xs"
                onClick={handlePaySelectedOrders}
              >
                <CreditCard className="size-4" /> Continuar para pagamento
              </Button>
            </div>
          </div>
        )}
      </main>

      {pixModalData && (
        <Suspense fallback={null}>
        <PixPaymentDialog
          open={pixModalData.open}
          onOpenChange={(open) => {
            if (!open) setPixModalData(null);
          }}
          pixKey={pixModalData.pixKey}
          amount={pixModalData.amount}
          storeName={pixModalData.storeName}
          storePhone={pixModalData.storePhone}
          orderId={pixModalData.orderId}
          title={pixModalData.title}
          description={pixModalData.description}
          items={pixModalData.items}
        />
        </Suspense>
      )}

      {checkoutModalData && (
        <Suspense fallback={null}>
        <CheckoutPaymentDialog
          open={checkoutModalData.open}
          onOpenChange={(open) => {
            if (!open) setCheckoutModalData(null);
          }}
          storeId={checkoutModalData.storeId}
          storeName={checkoutModalData.storeName}
          orderIds={checkoutModalData.orderIds}
          amount={checkoutModalData.amount}
          maxInstallments={checkoutModalData.maxInstallments}
          customerEmail={user?.email || ""}
          customerName={profile?.name || ""}
          onPaymentSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ["my-orders"] });
          }}
        />
        </Suspense>
      )}

      <AppFooter />
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <Card className="border-border/30 bg-muted/15">
      <CardHeader className="pb-2 pt-5">
        <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className={`font-display text-2xl font-bold tracking-tight ${accent ? "text-success" : "text-foreground"}`}>{value}</p>
      </CardContent>
    </Card>
  );
}

function EditProfileDialog({
  user,
  profile,
  open,
  onOpenChange,
}: {
  user: any;
  profile: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setName(profile.name ?? "");
      setPhone(profile.phone ?? "");
    } else if (user) {
      setName(user.user_metadata?.name ?? "");
      setPhone(user.user_metadata?.phone ?? "");
    }
  }, [profile, user]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast.error("Por favor, informe seu nome.");
    setSaving(true);

    const cleanPhone = phone.trim();

    const { error } = await supabase.from("profiles").upsert({
      id: user.id,
      name: name.trim(),
      email: user.email,
      phone: cleanPhone || null,
    });

    if (error) {
      setSaving(false);
      return toast.error("Não foi possível salvar o perfil.");
    }

    if (cleanPhone) {
      try {
        await supabase.rpc("migrate_reservations_by_phone", {
          p_new_user_id: user.id,
          p_phone: cleanPhone,
        });
      } catch (err) {
        console.warn("Aviso ao migrar reservas:", err);
      }
    }

    setSaving(false);
    queryClient.invalidateQueries();
    toast.success("Perfil atualizado com sucesso!");
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md panel border-border/60">
        <DialogHeader>
          <DialogTitle className="text-xl">Editar Perfil Pessoal</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="prof-email">E-mail</Label>
            <Input id="prof-email" value={user?.email || ""} disabled className="bg-muted/50 font-mono text-sm" />
            <p className="text-xs text-muted-foreground">O e-mail da sua conta não pode ser alterado.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="prof-name">Nome completo</Label>
            <Input
              id="prof-name"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="prof-phone">WhatsApp</Label>
            <PhoneInput id="prof-phone" value={phone} onChange={setPhone} />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Salvar Perfil
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SyncPhoneModal({
  user,
  profile,
  open,
  onOpenChange,
}: {
  user: any;
  profile: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSync(e: React.FormEvent) {
    e.preventDefault();
    const cleanPhone = phone.trim();
    if (!cleanPhone || cleanPhone.replace(/\D/g, "").length < 8) {
      return toast.error("Por favor, informe um número de WhatsApp com DDD válido.");
    }

    setSaving(true);
    try {
      // Salva telefone no perfil do cliente
      const customerName = profile?.name || user?.user_metadata?.name || user?.user_metadata?.full_name || "Cliente";
      const { error: profError } = await supabase.from("profiles").upsert({
        id: user.id,
        name: customerName,
        email: user.email,
        phone: cleanPhone,
      });

      if (profError) throw profError;

      // Migrar reservas GUEST associadas a este WhatsApp
      try {
        await supabase.rpc("migrate_reservations_by_phone", {
          p_new_user_id: user.id,
          p_phone: cleanPhone,
        });
      } catch (err) {
        console.warn("Aviso ao rodar RPC de sincronização:", err);
      }

      // Atualiza os dados na tela em tempo real
      await queryClient.invalidateQueries();
      toast.success("WhatsApp salvo com sucesso! Suas reservas foram sincronizadas.");
      onOpenChange(false);
    } catch (err: any) {
      toast.error(`Erro ao salvar: ${err?.message || "Tente novamente"}`);
    } finally {
      setSaving(false);
    }
  }

  const handleDismiss = () => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("dismissed_phone_prompt", "true");
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md panel border-border/60">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
              <Sparkles className="size-6 text-primary" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold">Vincular Reservas com WhatsApp</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Conecte seu WhatsApp para sincronizar automaticamente pedidos e reservas feitas com lojistas.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSync} className="space-y-4 pt-2">
          <div className="p-3 rounded-lg bg-muted/40 border border-border/40 text-xs text-muted-foreground leading-relaxed">
            Identificamos que você fez login com a sua conta Google. Para encontrarmos suas reservas de miniaturas feitas diretamente com os lojistas e adicioná-las ao seu painel e garagem, informe o número de WhatsApp usado nos seus pedidos.
          </div>

          <div className="space-y-2">
            <Label htmlFor="sync-phone" className="text-xs font-semibold">
              Seu WhatsApp com DDD
            </Label>
            <PhoneInput id="sync-phone" value={phone} onChange={setPhone} required />
          </div>

          <div className="flex items-center justify-between pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleDismiss}
              disabled={saving}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Lembrar mais tarde
            </Button>
            <Button type="submit" size="sm" disabled={saving} className="gap-2">
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Sincronizando...
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-4" /> Salvar e Sincronizar
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
