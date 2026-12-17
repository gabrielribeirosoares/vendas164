import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  MessageCircle,
  Package,
  ShieldCheck,
  ShoppingBag,
  Store as StoreIcon,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { AppHeader } from "@/components/AppHeader";
import { AppFooter } from "@/components/AppFooter";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { InterfaceState } from "@/components/InterfaceState";
import { ProductThumbnail } from "@/components/ProductThumbnail";
import { PaymentBadge } from "@/components/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { brl, whatsappLink } from "@/lib/format";
import { updateAppFavicon } from "@/lib/favicon";
import { getStoreBrandImageUrl } from "@/lib/imageUrls";
import { fetchStorePaymentConfig, getOrderPaymentInfo, isGuestOrderForOwner, parseOrderIdsParam, UUID_REGEX } from "@/lib/orderPayment";
import { useSession } from "@/lib/session";
import { getReadableTextColor } from "@/lib/storeCustomizations";

type StorePaymentSearch = {
  pedidos?: string;
  infinitepay?: string;
  status?: string;
  collection_status?: string;
  payment_attempt_id?: string;
};

type CheckoutStoreData = {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  favicon_url: string | null;
  description: string | null;
  primary_color: string | null;
  whatsapp_number: string | null;
  pix_key: string | null;
  owner_id: string;
  contact_email: string | null;
  contact_instagram: string | null;
};

const fetchStoreCheckoutMeta = createServerFn({ method: "GET" })
  .validator((d: { slug: string }) => d)
  .handler(async ({ data }) => {
    const { data: store } = await supabase
      .from("stores")
      .select("id, name, slug, logo_url, favicon_url, description, primary_color")
      .eq("slug", data.slug)
      .maybeSingle();
    return store;
  });

export const Route = createFileRoute("/loja/$slug/pagar")({
  validateSearch: (search: Record<string, unknown>): StorePaymentSearch => ({
    pedidos: typeof search.pedidos === "string" ? search.pedidos : undefined,
    infinitepay: typeof search.infinitepay === "string" ? search.infinitepay : undefined,
    status: typeof search.status === "string" ? search.status : undefined,
    collection_status: typeof search.collection_status === "string" ? search.collection_status : undefined,
    payment_attempt_id: typeof search.payment_attempt_id === "string" ? search.payment_attempt_id : undefined,
  }),
  loader: async ({ params }) => {
    if (typeof window !== "undefined") {
      return { store: null };
    }
    const store = await fetchStoreCheckoutMeta({ data: { slug: params.slug } });
    return { store };
  },
  head: ({ loaderData, params }) => {
    const store = loaderData?.store;
    const title = store?.name ? `Pagamento — ${store.name}` : `Pagamento — ${params.slug}`;
    const desc = store?.name
      ? `Conclua o pagamento da sua reserva diretamente na loja ${store.name}.`
      : "Finalize o pagamento da sua reserva com segurança.";
    const favicon = store?.favicon_url || store?.logo_url || undefined;
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
      ],
      links: favicon ? [{ rel: "icon", href: favicon }] : [],
    };
  },
  component: StoreCheckoutPage,
});

function StoreCheckoutPage() {
  return (
    <ErrorBoundary>
      <StoreCheckoutContent />
    </ErrorBoundary>
  );
}

function StoreCheckoutContent() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const loaderData = Route.useLoaderData();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, loading: sessionLoading } = useSession();

  const requestedOrderIds = useMemo(() => parseOrderIdsParam(search.pedidos), [search.pedidos]);
  const [redirectingToMp, setRedirectingToMp] = useState(false);
  const [redirectingToInfinitePay, setRedirectingToInfinitePay] = useState(false);
  const [gatewayError, setGatewayError] = useState("");
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [infinitePayPending, setInfinitePayPending] = useState(false);
  const [mpReturnAttemptId, setMpReturnAttemptId] = useState<string | null>(null);
  const [mpReturnState, setMpReturnState] = useState<"checking" | "pending" | "approved" | "failed" | null>(null);
  const [mpReturnAmount, setMpReturnAmount] = useState<number | null>(null);
  const [statusCheckNonce, setStatusCheckNonce] = useState(0);
  const paymentRequestRef = useRef(false);
  const paymentBusy = redirectingToMp || redirectingToInfinitePay;

  const cachedStorePreview = useMemo<CheckoutStoreData | undefined>(() => {
    const storeCache = queryClient.getQueryData<{ store?: Partial<CheckoutStoreData> }>(["store", slug])?.store;
    const previewCache = queryClient.getQueryData<Partial<CheckoutStoreData>>(["store-checkout-preview", slug]);
    const source: Partial<CheckoutStoreData> | undefined =
      loaderData?.store ?? storeCache ?? previewCache;
    if (!source?.id || !source?.name || !source?.slug) return undefined;
    return {
      id: source.id,
      name: source.name,
      slug: source.slug,
      logo_url: source.logo_url ?? null,
      favicon_url: source.favicon_url ?? null,
      description: source.description ?? null,
      primary_color: source.primary_color ?? null,
      whatsapp_number: source.whatsapp_number ?? null,
      pix_key: source.pix_key ?? null,
      owner_id: source.owner_id ?? "",
      contact_email: source.contact_email ?? null,
      contact_instagram: source.contact_instagram ?? null,
    };
  }, [loaderData?.store, queryClient, slug]);

  const {
    data: store,
    isLoading: storeLoading,
    isError: storeError,
    refetch: refetchStore,
  } = useQuery<CheckoutStoreData | null>({
    queryKey: ["store-checkout-store", slug],
    staleTime: 5 * 60 * 1000,
    placeholderData: cachedStorePreview,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stores")
        .select("id, name, slug, logo_url, favicon_url, description, primary_color, whatsapp_number, pix_key, owner_id, contact_email, contact_instagram")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: profile } = useQuery({
    queryKey: ["my-profile", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("name, phone").eq("id", user!.id).maybeSingle();
      return data;
    },
  });

  const ordersQuery = useQuery({
    queryKey: ["store-checkout-orders", user?.id, slug, requestedOrderIds.join(",")],
    enabled: !!user && (!!store?.id || requestedOrderIds.length > 0),
    queryFn: async () => {
      const selectClause = store?.id
        ? "*, products(*), stores(id, name, slug, whatsapp_number, pix_key, owner_id, primary_color, logo_url), order_installments(*)"
        : "*, products(*), stores!inner(id, name, slug, whatsapp_number, pix_key, owner_id, primary_color, logo_url), order_installments(*)";

      let query = supabase
        .from("orders")
        .select(selectClause)
        .eq("user_id", user!.id);

      if (store?.id) {
        query = query.eq("store_id", store.id);
      } else {
        query = query.eq("stores.slug", slug);
      }

      if (requestedOrderIds.length > 0) {
        query = query.in("id", requestedOrderIds);
      } else {
        query = query
          .neq("payment_status", "cancelado")
          .neq("delivery_status", "cancelado")
          .neq("payment_status", "quitado");
      }

      const { data, error } = await query.order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).filter((o: any) => !isGuestOrderForOwner(o, user!.id));
    },
  });

  useEffect(() => {
    if (store?.name) {
      document.title = `Pagamento — ${store.name}`;
    }
  }, [store?.name]);

  useEffect(() => {
    const iconUrl = store?.favicon_url || store?.logo_url;
    if (iconUrl) {
      updateAppFavicon(getStoreBrandImageUrl(iconUrl, 64));
    }
  }, [store?.favicon_url, store?.logo_url]);

  const paymentConfigQuery = useQuery({
    queryKey: ["store-payment-config", store?.id],
    enabled: !!store?.id,
    staleTime: 30 * 1000,
    queryFn: () => fetchStorePaymentConfig(store!.id),
  });
  const paymentConfig = paymentConfigQuery.data ?? null;

  // Captura retorno da InfinitePay e do Mercado Pago na própria página da loja
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    let dirty = false;

    const ipStatus = url.searchParams.get("infinitepay");
    if (ipStatus === "confirmed") {
      setPaymentConfirmed(true);
      setInfinitePayPending(false);
      void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["store-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["store-checkout-orders"] });
      toast.success("Pagamento confirmado pela InfinitePay!");
      url.searchParams.delete("infinitepay");
      dirty = true;
    } else if (ipStatus === "pending") {
      setInfinitePayPending(true);
      toast.info("Pagamento em verificação pela InfinitePay. Assim que compensar, seu pedido será atualizado.");
      url.searchParams.delete("infinitepay");
      dirty = true;
    }

    const mpStatus = url.searchParams.get("status") || url.searchParams.get("collection_status");
    const attemptId = url.searchParams.get("payment_attempt_id");
    if (mpStatus) {
      if (attemptId && UUID_REGEX.test(attemptId)) {
        setMpReturnAttemptId(attemptId);
        setMpReturnState("checking");
        toast.info("Voltando do Mercado Pago. Verificando confirmação do pagamento...");
      } else if (mpStatus === "approved") {
        toast.info("O Mercado Pago informou a aprovação. Conferindo o status do pedido...");
        void queryClient.invalidateQueries({ queryKey: ["store-checkout-orders"] });
      } else if (mpStatus === "pending" || mpStatus === "in_process") {
        toast.info("Pagamento em processamento pelo Mercado Pago.");
      } else if (mpStatus === "failure" || mpStatus === "rejected") {
        toast.error("O Mercado Pago não concluiu o pagamento. Você pode tentar novamente.");
      }
      url.searchParams.delete("status");
      url.searchParams.delete("collection_status");
      url.searchParams.delete("payment_attempt_id");
      dirty = true;
    }

    if (dirty) {
      window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    }
  }, [queryClient, search.infinitepay, search.status, search.collection_status, search.payment_attempt_id]);

  // Consulta o status persistido pelo webhook do Mercado Pago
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
          setPaymentConfirmed(true);
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["my-orders"] }),
            queryClient.invalidateQueries({ queryKey: ["store-orders"] }),
            queryClient.invalidateQueries({ queryKey: ["store-checkout-orders"] }),
          ]);
          toast.success("Pagamento confirmado! O status da sua reserva foi atualizado.");
          if (timer) clearInterval(timer);
        } else if (result.status === "failed") {
          setMpReturnState("failed");
          await queryClient.invalidateQueries({ queryKey: ["store-checkout-orders"] });
          if (timer) clearInterval(timer);
        } else {
          setMpReturnState("pending");
        }
      } catch {
        // Falha transitória não altera o status financeiro.
      }
    };

    void checkStatus();
    timer = setInterval(() => {
      attempts += 1;
      if (attempts >= 30) {
        if (active) setMpReturnState((current) => (current === "approved" || current === "failed" ? current : "pending"));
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

  const orders = ordersQuery.data ?? [];
  const orderItems = useMemo(() => {
    return orders.map((order: any) => ({
      order,
      payInfo: getOrderPaymentInfo(order, 1),
    }));
  }, [orders]);

  const payableItems = useMemo(() => orderItems.filter((item) => item.payInfo.isPayable), [orderItems]);
  const payableOrderIds = useMemo(() => payableItems.map((item) => item.order.id as string), [payableItems]);
  const payableIdsKey = payableOrderIds.join(",");
  const totalAmount = useMemo(
    () => Math.round(payableItems.reduce((sum, item) => sum + item.payInfo.amount, 0) * 100) / 100,
    [payableItems],
  );
  const maxInstallments = useMemo(() => {
    if (payableItems.length === 0) return 1;
    return Math.max(
      1,
      Math.min(
        ...payableItems.map(({ order }) =>
          Number(order.installment_count || (order.products as any)?.max_installments || 1),
        ),
      ),
    );
  }, [payableItems]);

  const manualPixKey = useMemo(() => {
    const firstWithPix = payableItems.find((item) => item.payInfo.pixKey)?.payInfo.pixKey;
    return firstWithPix || store?.pix_key || "";
  }, [payableItems, store?.pix_key]);

  // Monitoramento em tempo real dos pedidos enquanto a tela de pagamento está aberta
  useEffect(() => {
    if (!user || payableOrderIds.length === 0 || paymentConfirmed) return;
    let isMounted = true;
    const initialStatuses = new Map<string, string>();
    for (const item of payableItems) {
      initialStatuses.set(item.order.id, item.order.payment_status);
    }

    const isOrderSuccessfullyUpdated = (orderId: string, currentStatus: string) => {
      const initial = initialStatuses.get(orderId);
      if (!initial || currentStatus === initial) return false;
      if (initial === "aguardando_sinal") return currentStatus === "sinal_pago" || currentStatus === "quitado";
      if (initial === "sinal_pago") return currentStatus === "quitado";
      return currentStatus === "quitado" || currentStatus === "sinal_pago";
    };

    const markConfirmed = () => {
      if (!isMounted) return;
      setPaymentConfirmed(true);
      void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["store-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["store-checkout-orders"] });
      toast.success("Pagamento confirmado com sucesso!");
    };

    const channel = supabase
      .channel(`store-checkout-${payableIdsKey}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "orders" },
        (payload) => {
          const updated = payload.new as { id?: string; payment_status?: string };
          if (
            updated.id &&
            updated.payment_status &&
            payableOrderIds.includes(updated.id) &&
            isOrderSuccessfullyUpdated(updated.id, updated.payment_status)
          ) {
            markConfirmed();
          }
        },
      )
      .subscribe();

    const timer = setInterval(async () => {
      try {
        const { data } = await supabase
          .from("orders")
          .select("id, payment_status")
          .in("id", payableOrderIds);
        if (data && data.length > 0 && data.every((row) => isOrderSuccessfullyUpdated(row.id, row.payment_status))) {
          markConfirmed();
        }
      } catch {
        // Silencioso
      }
    }, 3000);

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
      clearInterval(timer);
    };
  }, [payableIdsKey, paymentConfirmed, queryClient, user]);

  async function handlePayWithInfinitePay() {
    if (!store?.id || payableOrderIds.length === 0 || paymentRequestRef.current) return;
    paymentRequestRef.current = true;
    setRedirectingToInfinitePay(true);
    setGatewayError("");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userToken = sessionData?.session?.access_token;
      if (!userToken) throw new Error("Entre na sua conta para iniciar o pagamento.");
      const response = await fetch("/api/infinitepay/create-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
        body: JSON.stringify({
          storeId: store.id,
          orderIds: payableOrderIds,
          customerName: profile?.name || user?.user_metadata?.name || "",
          customerEmail: user?.email || "",
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Não foi possível criar a cobrança InfinitePay.");
      const checkoutUrl = String(result.checkoutUrl || "");
      if (!checkoutUrl) throw new Error("A InfinitePay não retornou o link de checkout.");
      window.location.assign(checkoutUrl);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível abrir a InfinitePay.";
      setGatewayError(message);
      toast.error(message);
      setRedirectingToInfinitePay(false);
      paymentRequestRef.current = false;
    }
  }

  async function handlePayWithMercadoPago() {
    if (!store?.id || payableOrderIds.length === 0 || paymentRequestRef.current) return;
    paymentRequestRef.current = true;
    setRedirectingToMp(true);
    setGatewayError("");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userToken = sessionData?.session?.access_token;
      if (!userToken) throw new Error("Entre na sua conta para iniciar o pagamento.");
      const response = await fetch("/api/mercadopago/create-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
        body: JSON.stringify({
          storeId: store.id,
          storeName: store.name,
          orderIds: payableOrderIds,
          amount: totalAmount,
          paymentMethodId: "checkout_pro",
          origin: typeof window !== "undefined" ? window.location.origin : undefined,
          payer: {
            name: profile?.name || user?.user_metadata?.name || "",
            email: user?.email || "",
          },
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Erro ao conectar com o Mercado Pago.");
      const checkoutUrl =
        paymentConfig?.isSandbox && result.sandboxInitPoint
          ? result.sandboxInitPoint
          : result.initPoint || result.sandboxInitPoint;
      if (!checkoutUrl) throw new Error("Link do checkout não retornado pelo Mercado Pago.");
      window.location.href = checkoutUrl;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erro ao abrir Mercado Pago.";
      setGatewayError(message);
      toast.error(message);
      setRedirectingToMp(false);
      paymentRequestRef.current = false;
    }
  }

  if (storeLoading && !store) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-5xl px-4 py-10 space-y-6">
          <Skeleton className="h-24 w-full rounded-3xl" />
          <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
            <Skeleton className="h-72 rounded-2xl" />
            <Skeleton className="h-72 rounded-2xl" />
          </div>
        </main>
      </div>
    );
  }

  if (storeError) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-2xl px-4 py-16">
          <InterfaceState
            variant="error"
            icon={StoreIcon}
            title="Não foi possível carregar a loja"
            description="Verifique sua conexão e tente novamente."
            action={<Button variant="outline" onClick={() => void refetchStore()}>Tentar novamente</Button>}
          />
        </main>
      </div>
    );
  }

  if (!store) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-2xl px-4 py-16">
          <InterfaceState
            variant="error"
            icon={StoreIcon}
            title="Loja não encontrada"
            description="O endereço pode estar incorreto ou esta loja não está disponível."
            action={<Button asChild variant="outline"><Link to="/">Voltar ao início</Link></Button>}
          />
        </main>
      </div>
    );
  }

  const themeColor = store.primary_color || "#e11d48";
  const themeTextColor = getReadableTextColor(themeColor);
  const storeThemeStyle = {
    "--primary": themeColor,
    "--primary-foreground": themeTextColor,
  } as CSSProperties;

  const allRequestedAlreadyPaid =
    requestedOrderIds.length > 0 && orders.length > 0 && payableItems.length === 0;
  const showConfirmed = paymentConfirmed || allRequestedAlreadyPaid;
  const ordersUrl = `/loja/${slug}#meus-pedidos`;

  const whatsappSummary = payableItems.length > 0
    ? `Olá! Segue o comprovante do pagamento de ${brl(totalAmount)} referente a ${payableItems.length} ${payableItems.length === 1 ? "reserva" : "reservas"} (${payableItems.map((i) => i.payInfo.productName).join(", ")}) na loja ${store.name}.`
    : `Olá! Gostaria de falar sobre meu pagamento na loja ${store.name}.`;

  return (
    <div className="min-h-screen pb-16" style={storeThemeStyle}>
      <AppHeader store={store} />

      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-10 space-y-6">
        {/* Cabeçalho com a identidade da loja */}
        <div
          className="rounded-3xl border border-border/40 bg-card/70 p-5 sm:p-6 shadow-sm backdrop-blur-sm"
          style={{ borderTopColor: themeColor, borderTopWidth: 3 }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              {store.logo_url ? (
                <img
                  src={getStoreBrandImageUrl(store.logo_url, 128)}
                  alt={`Logo ${store.name}`}
                  className="size-14 rounded-2xl object-cover border border-border/40 shadow-sm shrink-0"
                />
              ) : (
                <span
                  className="flex size-14 items-center justify-center rounded-2xl font-bold text-lg shadow-sm shrink-0"
                  style={{ backgroundColor: themeColor, color: themeTextColor }}
                >
                  <StoreIcon className="size-6" />
                </span>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight truncate">{store.name}</h1>
                  <Badge variant="outline" className="text-xs border-primary/30 bg-primary/10 text-primary gap-1">
                    <ShieldCheck className="size-3.5" /> Pagamento seguro
                  </Badge>
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                  Checkout oficial direto para a conta da loja {store.name}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs">
                <Link to="/loja/$slug" params={{ slug }}>
                  <ArrowLeft className="size-3.5" /> Voltar para a loja
                </Link>
              </Button>
              <Button asChild variant="secondary" size="sm" className="gap-1.5 text-xs">
                <a href={ordersUrl}>
                  <ShoppingBag className="size-3.5" /> Meus Pedidos
                </a>
              </Button>
            </div>
          </div>
        </div>

        {/* Status de retorno do Mercado Pago */}
        {mpReturnState && (
          <div
            className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
              mpReturnState === "approved"
                ? "border-emerald-500/30 bg-emerald-500/10"
                : mpReturnState === "failed"
                  ? "border-destructive/30 bg-destructive/10"
                  : "border-primary/30 bg-primary/5"
            }`}
            role="status"
            aria-live="polite"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 shrink-0">
                {mpReturnState === "approved" ? (
                  <CheckCircle2 className="size-5 text-emerald-600" />
                ) : mpReturnState === "failed" ? (
                  <CreditCard className="size-5 text-destructive" />
                ) : (
                  <Loader2 className="size-5 animate-spin text-primary" />
                )}
              </div>
              <div>
                <p className="text-sm font-semibold">
                  {mpReturnState === "approved"
                    ? "Pagamento confirmado"
                    : mpReturnState === "failed"
                      ? "Pagamento não aprovado"
                      : "Verificando confirmação no Mercado Pago"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {mpReturnState === "approved"
                    ? `Recebemos a confirmação${mpReturnAmount ? ` de ${brl(mpReturnAmount)}` : ""}.`
                    : mpReturnState === "failed"
                      ? "A cobrança não foi concluída. Você pode iniciar uma nova tentativa abaixo."
                      : "Aguardando confirmação automática do servidor do Mercado Pago."}
                </p>
              </div>
            </div>
            {mpReturnState !== "approved" && (
              <Button size="sm" variant="outline" onClick={() => setStatusCheckNonce((n) => n + 1)}>
                Verificar novamente
              </Button>
            )}
          </div>
        )}

        {/* Status de retorno pendente da InfinitePay */}
        {infinitePayPending && !showConfirmed && (
          <div className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between" role="status">
            <div className="flex items-start gap-3">
              <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-primary" />
              <div>
                <p className="text-sm font-semibold">Pagamento em verificação na InfinitePay</p>
                <p className="text-xs text-muted-foreground">
                  Se você acabou de pagar, aguarde alguns instantes e clique em atualizar para conferir a baixa automática.
                </p>
              </div>
            </div>
            <Button size="sm" variant="outline" onClick={() => void ordersQuery.refetch()}>
              Atualizar status
            </Button>
          </div>
        )}

        {sessionLoading ? (
          <Card className="border-border/40 p-8 text-center">
            <Loader2 className="mx-auto size-6 animate-spin text-primary" />
            <p className="mt-2 text-xs text-muted-foreground">Carregando sua sessão...</p>
          </Card>
        ) : !user ? (
          <Card className="border-border/40 bg-card/70">
            <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
              <div
                className="flex size-14 items-center justify-center rounded-2xl"
                style={{ backgroundColor: themeColor, color: themeTextColor }}
              >
                <Lock className="size-6" />
              </div>
              <div className="space-y-1 max-w-md">
                <h2 className="text-lg font-bold">Entre na sua conta para pagar</h2>
                <p className="text-sm text-muted-foreground">
                  Acesse sua conta para visualizar suas reservas na <strong>{store.name}</strong> e concluir o pagamento com segurança.
                </p>
              </div>
              <Button
                style={{ backgroundColor: themeColor, color: themeTextColor }}
                onClick={() =>
                  navigate({
                    to: "/auth",
                    search: {
                      loja: store.id,
                      next: `/loja/${slug}/pagar${typeof window !== "undefined" ? window.location.search : ""}`,
                    },
                  })
                }
              >
                Entrar para pagar
              </Button>
            </CardContent>
          </Card>
        ) : ordersQuery.isLoading ? (
          <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
            <Skeleton className="h-72 rounded-2xl" />
            <Skeleton className="h-72 rounded-2xl" />
          </div>
        ) : ordersQuery.isError ? (
          <InterfaceState
            variant="error"
            icon={AlertCircle}
            title="Não foi possível carregar seus pedidos"
            description="Verifique sua conexão e tente novamente."
            action={<Button variant="outline" onClick={() => void ordersQuery.refetch()}>Tentar novamente</Button>}
          />
        ) : showConfirmed ? (
          <Card className="border-emerald-500/30 bg-card/80 shadow-md">
            <CardContent className="flex flex-col items-center justify-center gap-4 p-8 sm:p-10 text-center">
              <div className="flex size-16 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-600">
                <Check className="size-8 stroke-[3]" />
              </div>
              <div className="space-y-1 max-w-md">
                <h2 className="text-2xl font-bold text-foreground">Pagamento confirmado!</h2>
                <p className="text-sm text-muted-foreground">
                  Seu pagamento na loja <strong>{store.name}</strong> foi validado com sucesso e suas miniaturas estão garantidas.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Button asChild style={{ backgroundColor: themeColor, color: themeTextColor }}>
                  <a href={ordersUrl}>
                    <ShoppingBag className="size-4 mr-1.5" /> Ver meus pedidos na {store.name}
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/loja/$slug" params={{ slug }}>Voltar ao catálogo</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : payableItems.length === 0 ? (
          <InterfaceState
            icon={ShoppingBag}
            title="Nenhum pagamento pendente nesta loja"
            description="Todas as suas reservas selecionadas já foram quitadas ou ainda não há cobranças em aberto."
            action={
              <div className="flex flex-wrap gap-2 justify-center">
                <Button asChild style={{ backgroundColor: themeColor, color: themeTextColor }}>
                  <a href={ordersUrl}>Ver Meus Pedidos</a>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/loja/$slug" params={{ slug }}>Explorar catálogo</Link>
                </Button>
              </div>
            }
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr] items-start">
            {/* Resumo das reservas */}
            <Card className="border-border/40 bg-card/70 overflow-hidden">
              <CardHeader className="border-b border-border/30 bg-muted/20 p-5">
                <CardTitle className="text-base font-bold flex items-center justify-between gap-2">
                  <span>Resumo do pedido</span>
                  <Badge variant="secondary" className="text-xs font-semibold">
                    {payableItems.length} {payableItems.length === 1 ? "item" : "itens"}
                  </Badge>
                </CardTitle>
                <CardDescription className="text-xs">
                  Confira as miniaturas e os valores antes de pagar.
                </CardDescription>
              </CardHeader>
              <CardContent className="divide-y divide-border/30 p-0">
                {payableItems.map(({ order, payInfo }) => (
                  <div key={order.id} className="flex items-center gap-3.5 p-4 sm:p-5">
                    <div className="size-14 shrink-0 overflow-hidden rounded-xl border border-border/30 bg-muted">
                      {order.variant_image_url || order.products?.image_url ? (
                        <ProductThumbnail
                          src={order.variant_image_url || order.products?.image_url || ""}
                          alt={order.products?.model || "Miniatura"}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-muted-foreground">
                          <Package className="size-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        {order.products?.brand}
                      </p>
                      <p className="font-semibold text-sm text-foreground truncate">
                        {order.products?.model}
                        {order.variant_name ? ` — ${order.variant_name}` : ""}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <PaymentBadge status={order.payment_status} />
                        <span className="text-[11px] text-muted-foreground">
                          Total do item: {brl(Number(order.total_price))}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="block text-[10px] uppercase font-semibold text-muted-foreground">
                        {payInfo.type === "sinal" ? "Sinal" : "A pagar"}
                      </span>
                      <span className="text-sm sm:text-base font-bold text-primary tabular-nums">
                        {brl(payInfo.amount)}
                      </span>
                    </div>
                  </div>
                ))}

                <div className="flex items-center justify-between bg-muted/20 p-4 sm:p-5">
                  <span className="text-sm font-medium text-muted-foreground">Total a pagar agora</span>
                  <span className="font-display text-xl font-extrabold text-primary tabular-nums">
                    {brl(totalAmount)}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Formas de pagamento da loja */}
            <div className="space-y-4">
              <Card className="border-border/40 bg-card/70 overflow-hidden">
                <CardHeader className="border-b border-border/30 bg-muted/20 p-5">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <CreditCard className="size-4 text-primary" /> Pagamento online
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Confirmação automática diretamente na conta da {store.name}.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 p-5">
                  {gatewayError && (
                    <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                      <AlertCircle className="size-4 shrink-0 mt-0.5" />
                      <span>{gatewayError}</span>
                    </div>
                  )}

                  {paymentConfig === null ? (
                    <div className="space-y-3 py-2">
                      <Skeleton className="h-11 w-full rounded-xl" />
                      <Skeleton className="h-4 w-2/3 mx-auto" />
                    </div>
                  ) : paymentConfig.infinitePayEnabled ? (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-border/40 bg-muted/20 p-3.5 text-xs text-muted-foreground space-y-1">
                        <p className="font-semibold text-foreground">InfinitePay — PIX ou Cartão</p>
                        <p>Você será levado ao checkout seguro da loja e retornará automaticamente após concluir.</p>
                      </div>
                      <Button
                        type="button"
                        disabled={paymentBusy}
                        onClick={handlePayWithInfinitePay}
                        className="w-full h-12 gap-2 font-bold text-sm shadow-md"
                        style={{ backgroundColor: themeColor, color: themeTextColor }}
                      >
                        {redirectingToInfinitePay ? (
                          <>
                            <Loader2 className="size-4 animate-spin" /> Abrindo InfinitePay...
                          </>
                        ) : (
                          <>
                            <ExternalLink className="size-4" /> Pagar {brl(totalAmount)} com InfinitePay
                          </>
                        )}
                      </Button>
                    </div>
                  ) : paymentConfig.isConfigured ? (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-border/40 bg-muted/20 p-3.5 text-xs text-muted-foreground space-y-1">
                        <p className="font-semibold text-foreground">Mercado Pago — Checkout Oficial</p>
                        <p>
                          Cartão de crédito{maxInstallments > 1 ? ` (até ${maxInstallments}x)` : ""} e opções configuradas pela loja.
                        </p>
                      </div>
                      <Button
                        type="button"
                        disabled={paymentBusy}
                        onClick={handlePayWithMercadoPago}
                        className="w-full h-12 gap-2 font-bold text-sm shadow-md"
                        style={{ backgroundColor: themeColor, color: themeTextColor }}
                      >
                        {redirectingToMp ? (
                          <>
                            <Loader2 className="size-4 animate-spin" /> Conectando ao Mercado Pago...
                          </>
                        ) : (
                          <>
                            <ExternalLink className="size-4" /> Pagar {brl(totalAmount)} no Mercado Pago
                          </>
                        )}
                      </Button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs space-y-1.5">
                      <p className="font-semibold text-foreground">Pagamento automático indisponível</p>
                      <p className="text-muted-foreground">
                        Esta loja não está com pagamento online automático ativo no momento.
                        {manualPixKey ? " Utilize a chave PIX manual abaixo." : " Entre em contato pelo WhatsApp."}
                      </p>
                    </div>
                  )}

                  <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground text-center">
                    <Lock className="size-3.5 text-primary shrink-0" />
                    O pedido só é confirmado após validação no servidor.
                  </p>
                </CardContent>
              </Card>

              {/* PIX manual da loja (fallback / alternativa) */}
              {(manualPixKey || store.whatsapp_number) && (
                <Card className="border-border/40 bg-card/70">
                  <CardContent className="space-y-3 p-5">
                    {manualPixKey && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                          <Wallet className="size-4 text-primary" />
                          <span>PIX direto da loja</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 truncate rounded-lg border border-border/40 bg-background/80 px-3 py-2 font-mono text-xs font-bold text-primary select-all">
                            {manualPixKey}
                          </code>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="shrink-0 gap-1.5 text-xs"
                            onClick={() => {
                              navigator.clipboard.writeText(manualPixKey);
                              toast.success("Chave PIX copiada!");
                            }}
                          >
                            <Copy className="size-3.5" /> Copiar
                          </Button>
                        </div>
                      </div>
                    )}

                    {store.whatsapp_number && (
                      <Button asChild variant="outline" size="sm" className="w-full gap-2 text-xs">
                        <a href={whatsappLink(store.whatsapp_number, whatsappSummary)} target="_blank" rel="noreferrer">
                          <MessageCircle className="size-4" />
                          {manualPixKey ? "Enviar comprovante no WhatsApp" : `Falar com ${store.name} no WhatsApp`}
                        </a>
                      </Button>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )}
      </main>

      <AppFooter storeInfo={store || undefined} />
    </div>
  );
}
