import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  CheckSquare,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  MessageCircle,
  Package,
  ShoppingBag,
  Truck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Countdown } from "@/components/Countdown";
import { InterfaceState } from "@/components/InterfaceState";
import { ProductThumbnail } from "@/components/ProductThumbnail";
import { DeliveryBadge, PaymentBadge } from "@/components/StatusBadge";
import { BuyerOrderNFeCard, type BuyerAuthorizedNFe } from "@/components/store/BuyerOrderNFeCard";
import { OrderInstallmentsDialog } from "@/components/vendedor/OrderInstallmentsDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { brl, getProductSignalAmount, isOrderProntaEntrega, whatsappLink } from "@/lib/format";
import { getOrderPaymentInfo, isGuestOrderForOwner } from "@/lib/orderPayment";
import { summarizeReservation } from "@/lib/reservationSummary";
import { useSession } from "@/lib/session";
import { getReadableTextColor } from "@/lib/storeCustomizations";

interface StoreOrdersTabProps {
  store: {
    id: string;
    name: string;
    slug: string;
    primary_color?: string | null;
    whatsapp_number?: string | null;
    pix_key?: string | null;
    owner_id?: string | null;
  };
  onOpenCatalog?: () => void;
}

export function StoreOrdersTab({ store, onOpenCatalog }: StoreOrdersTabProps) {
  const { user } = useSession();
  const navigate = useNavigate();
  const [filterView, setFilterView] = useState<"active" | "delivered">("active");
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);

  const themeColor = store.primary_color || "#e11d48";
  const themeTextColor = getReadableTextColor(themeColor);

  const { data: profile } = useQuery({
    queryKey: ["my-profile", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("name, phone").eq("id", user!.id).maybeSingle();
      return data;
    },
  });

  const ordersQuery = useQuery({
    queryKey: ["store-orders", user?.id, store.id, profile?.phone],
    enabled: !!user && !!store.id,
    retry: 2,
    queryFn: async () => {
      let userPhone = profile?.phone;
      if (!userPhone && user?.id) {
        const { data: p } = await supabase.from("profiles").select("phone").eq("id", user.id).maybeSingle();
        userPhone = p?.phone;
      }
      if (userPhone) {
        try {
          await supabase.rpc("migrate_reservations_by_phone", {
            p_new_user_id: user!.id,
            p_phone: userPhone,
          });
        } catch {
          // Não bloqueia listagem de pedidos
        }
      }

      const { data, error } = await supabase
        .from("orders")
        .select("*, products(*), stores(id, name, slug, whatsapp_number, pix_key, owner_id), order_installments(*)")
        .eq("user_id", user!.id)
        .eq("store_id", store.id)
        .neq("payment_status", "cancelado")
        .neq("delivery_status", "cancelado")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });

      if (error) throw error;
      return (data ?? []).filter((o: any) => !isGuestOrderForOwner(o, user!.id));
    },
  });

  const allOrders = ordersQuery.data ?? [];
  const allOrderIds = useMemo(() => allOrders.map((o: any) => o.id as string), [allOrders]);

  const { data: authorizedNfeDocs = [] } = useQuery({
    queryKey: ["buyer-store-nfe-docs", user?.id, store.id, allOrderIds],
    enabled: !!user && allOrderIds.length > 0,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<BuyerAuthorizedNFe[]> => {
      try {
        const { data, error } = await supabase
          .from("nfe_documents")
          .select("id, order_id, number, series, access_key, protocol_number, xml_authorized, authorized_at")
          .in("order_id", allOrderIds)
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
    for (const doc of authorizedNfeDocs) {
      map.set(doc.order_id, doc);
    }
    return map;
  }, [authorizedNfeDocs]);
  const inProgressOrders = useMemo(
    () => allOrders.filter((o: any) => o.delivery_status !== "entregue"),
    [allOrders],
  );
  const deliveredOrders = useMemo(
    () => allOrders.filter((o: any) => o.delivery_status === "entregue"),
    [allOrders],
  );

  const financial = useMemo(() => summarizeReservation(inProgressOrders), [inProgressOrders]);

  const payableOrders = useMemo(
    () => inProgressOrders.filter((o: any) => getOrderPaymentInfo(o, 1).isPayable),
    [inProgressOrders],
  );

  const selectedOrdersData = useMemo(() => {
    const selectedList = inProgressOrders.filter((o: any) => selectedOrderIds.includes(o.id));
    if (selectedList.length === 0) return null;
    const totalAmount = Math.round(
      selectedList.reduce((sum: number, o: any) => sum + getOrderPaymentInfo(o, 1).amount, 0) * 100,
    ) / 100;
    return {
      ids: selectedList.map((o: any) => o.id as string),
      count: selectedList.length,
      totalAmount,
    };
  }, [inProgressOrders, selectedOrderIds]);

  function toggleSelection(orderId: string) {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId],
    );
  }

  function selectAllPayable() {
    if (payableOrders.length === 0) return;
    setSelectedOrderIds(payableOrders.map((o: any) => o.id));
  }

  function goToCheckout(orderIds: string[]) {
    navigate({
      to: "/loja/$slug/pagar",
      params: { slug: store.slug },
      search: { pedidos: orderIds.join(",") },
    });
  }

  if (ordersQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-12 text-sm text-muted-foreground gap-2">
        <Loader2 className="size-4 animate-spin text-primary" />
        <span>Carregando seus pedidos na {store.name}...</span>
      </div>
    );
  }

  if (ordersQuery.isError) {
    return (
      <InterfaceState
        compact
        variant="error"
        title="Não foi possível carregar seus pedidos"
        description="Verifique sua conexão e tente novamente."
        action={<Button size="sm" variant="outline" onClick={() => void ordersQuery.refetch()}>Tentar novamente</Button>}
      />
    );
  }

  if (allOrders.length === 0) {
    return (
      <div className="space-y-4">
        <InterfaceState
          compact
          icon={ShoppingBag}
          title={`Você ainda não tem pedidos na ${store.name}`}
          description="Explore o catálogo da loja para reservar miniaturas em pré-venda ou pronta entrega."
          action={
            onOpenCatalog ? (
              <Button size="sm" style={{ backgroundColor: themeColor, color: themeTextColor }} onClick={onOpenCatalog}>
                Ver catálogo da loja
              </Button>
            ) : undefined
          }
        />
        <p className="text-center text-xs text-muted-foreground">
          <Link to="/painel" className="underline hover:text-foreground">Ver pedidos de todas as lojas</Link>
        </p>
      </div>
    );
  }

  const displayedOrders = filterView === "active" ? inProgressOrders : deliveredOrders;

  return (
    <div className="space-y-5">
      {/* Resumo financeiro da loja */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="border-border/30 bg-card/60">
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Total reservado</p>
            <p className="mt-1 font-display text-xl font-bold">{brl(financial.total)}</p>
          </CardContent>
        </Card>
        <Card className="border-border/30 bg-card/60">
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Valor pago</p>
            <p className="mt-1 font-display text-xl font-bold text-emerald-500">{brl(financial.received)}</p>
          </CardContent>
        </Card>
        <Card className="border-border/30 bg-card/60">
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Saldo a pagar</p>
            <p className="mt-1 font-display text-xl font-bold text-primary">{brl(financial.balance)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Filtros e seleção em lote */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-full border border-border/30 bg-card/40 p-1">
          <button
            type="button"
            onClick={() => setFilterView("active")}
            className="rounded-full px-4 py-1.5 text-xs font-semibold transition-all"
            style={filterView === "active" ? { backgroundColor: themeColor, color: themeTextColor } : undefined}
          >
            Em andamento ({inProgressOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterView("delivered")}
            className="rounded-full px-4 py-1.5 text-xs font-semibold transition-all"
            style={filterView === "delivered" ? { backgroundColor: themeColor, color: themeTextColor } : undefined}
          >
            Entregues ({deliveredOrders.length})
          </button>
        </div>

        {filterView === "active" && payableOrders.length >= 2 && (
          <div className="flex items-center gap-2">
            {selectedOrderIds.length === payableOrders.length ? (
              <Button variant="ghost" size="sm" className="text-xs" onClick={() => setSelectedOrderIds([])}>
                Limpar seleção
              </Button>
            ) : (
              <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={selectAllPayable}>
                <CheckSquare className="size-3.5 text-primary" />
                Selecionar todos pendentes ({payableOrders.length})
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Barra de pagamento conjunto */}
      {filterView === "active" && selectedOrdersData && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4">
          <div className="flex items-center gap-3">
            <div
              className="flex size-10 items-center justify-center rounded-xl shrink-0"
              style={{ backgroundColor: themeColor, color: themeTextColor }}
            >
              <Wallet className="size-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-muted-foreground">
                {selectedOrdersData.count} {selectedOrdersData.count === 1 ? "pedido selecionado" : "pedidos selecionados"}
              </p>
              <p className="text-sm font-bold text-foreground">
                Total a pagar: <span className="text-primary">{brl(selectedOrdersData.totalAmount)}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="text-xs" onClick={() => setSelectedOrderIds([])}>
              Limpar
            </Button>
            <Button
              size="sm"
              className="gap-1.5 text-xs font-semibold shadow-sm"
              style={{ backgroundColor: themeColor, color: themeTextColor }}
              onClick={() => goToCheckout(selectedOrdersData.ids)}
            >
              <CreditCard className="size-4" /> Pagar selecionados
            </Button>
          </div>
        </div>
      )}

      {/* Lista de pedidos */}
      {displayedOrders.length === 0 ? (
        <InterfaceState
          compact
          icon={Package}
          title={filterView === "active" ? "Nenhum pedido em andamento" : "Nenhum pedido entregue ainda"}
          description={
            filterView === "active"
              ? "Seus pedidos entregues aparecem na aba Entregues."
              : "Quando suas miniaturas forem entregues, elas aparecerão aqui."
          }
        />
      ) : (
        <div className="space-y-3">
          {displayedOrders.map((o: any) => {
            const payInfo = getOrderPaymentInfo(o, 1);
            const isSelected = selectedOrderIds.includes(o.id);
            const isPronta = isOrderProntaEntrega(o);
            const signalInfo = getProductSignalAmount(o.products, 1);
            const isAguardando = o.payment_status === "aguardando_sinal";
            const isSinalPago = o.payment_status === "sinal_pago";
            const isQuitado = o.payment_status === "quitado";

            const whatsappMsg = isPronta
              ? `Olá, gostaria de combinar o pagamento/envio da minha compra de ${o.products?.brand} ${o.products?.model}.`
              : isAguardando
                ? `Olá, segue o comprovante do sinal de ${brl(payInfo.amount)} da reserva de ${o.products?.brand} ${o.products?.model}.`
                : `Olá, gostaria de falar sobre meu pedido de ${o.products?.brand} ${o.products?.model}.`;

            return (
              <Card
                key={o.id}
                className={`border-border/30 bg-card/60 transition-all ${
                  isSelected ? "border-primary/50 ring-2 ring-primary/25 bg-primary/5" : ""
                }`}
              >
                <CardContent className="space-y-4 p-4 sm:p-5">
                  {filterView === "active" && payInfo.isPayable && (
                    <div className="flex items-center justify-between border-b border-border/20 pb-2.5">
                      <label
                        htmlFor={`store-order-${o.id}`}
                        className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer select-none"
                      >
                        <Checkbox
                          id={`store-order-${o.id}`}
                          checked={isSelected}
                          onCheckedChange={() => toggleSelection(o.id)}
                        />
                        <span className={isSelected ? "font-semibold text-primary" : ""}>
                          {isSelected ? "Selecionado para pagar junto" : "Selecionar para pagar junto"}
                        </span>
                      </label>
                      <Badge variant="outline" className="text-[11px] font-semibold">
                        {payInfo.type === "sinal" ? "Sinal: " : "A pagar: "}
                        {brl(payInfo.amount)}
                      </Badge>
                    </div>
                  )}

                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="size-14 shrink-0 overflow-hidden rounded-xl bg-muted border border-border/20">
                      {o.variant_image_url || o.products?.image_url ? (
                        <ProductThumbnail
                          src={o.variant_image_url || o.products?.image_url || ""}
                          alt={o.products?.model || "Miniatura"}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-muted-foreground">
                          <Package className="size-5" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">
                        {o.products?.brand}
                      </p>
                      <h3 className="font-semibold text-base text-foreground">
                        {o.products?.model}
                        {o.variant_name ? ` — ${o.variant_name}` : ""}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <PaymentBadge status={o.payment_status} />
                        <DeliveryBadge status={o.delivery_status} />
                        {o.payment_status === "aguardando_sinal" && o.reservation_expires_at && (
                          <Countdown expiresAt={o.reservation_expires_at} />
                        )}
                      </div>
                    </div>

                    <div className="sm:text-right space-y-1 shrink-0">
                      <p className="text-xs text-muted-foreground">
                        Total: <strong className="text-foreground">{brl(Number(o.total_price))}</strong>
                      </p>
                      {isAguardando ? (
                        <p className="text-sm font-bold text-primary">
                          Sinal a pagar: {brl(payInfo.amount || signalInfo.amount)}
                        </p>
                      ) : isSinalPago ? (
                        <>
                          <p className="text-xs text-emerald-500 font-medium">
                            Sinal pago: {brl(Number(o.down_payment))}
                          </p>
                          <p className="text-sm font-bold text-primary">
                            Saldo a pagar: {brl(payInfo.amount)}
                          </p>
                        </>
                      ) : isQuitado ? (
                        <p className="text-sm font-semibold text-emerald-500">Totalmente Quitado</p>
                      ) : (
                        <p className="text-sm font-bold text-primary">
                          A pagar: {brl(payInfo.amount)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Ações do pedido */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/20 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {Array.isArray(o.order_installments) && o.order_installments.length > 0 && (
                        <OrderInstallmentsDialog
                          orderId={o.id}
                          quantity={1}
                          downPayment={Number(o.down_payment)}
                          totalPrice={Number(o.total_price)}
                          installmentCount={o.installment_count}
                          customerName={profile?.name || "Você"}
                          productName={`${o.products?.brand || ""} ${o.products?.model || ""}`}
                          isCustomer={true}
                        />
                      )}
                      {store.whatsapp_number && (
                        <Button asChild variant="secondary" size="sm" className="h-8 text-xs gap-1.5">
                          <a href={whatsappLink(store.whatsapp_number, whatsappMsg)} target="_blank" rel="noreferrer">
                            <MessageCircle className="size-3.5" />
                            {isPronta ? "Falar com a loja" : isAguardando ? "Comprovante" : "Falar com a loja"}
                          </a>
                        </Button>
                      )}
                    </div>

                    {payInfo.isPayable && (
                      <Button
                        size="sm"
                        className="h-8 px-4 text-xs font-semibold gap-1.5"
                        style={{ backgroundColor: themeColor, color: themeTextColor }}
                        onClick={() => goToCheckout([o.id])}
                      >
                        <CreditCard className="size-3.5" /> Pagar agora
                      </Button>
                    )}
                  </div>

                  <BuyerOrderNFeCard doc={nfeByOrderId.get(o.id)} />

                  {o.tracking_code && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/20 bg-muted/20 p-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Truck className="size-4 text-primary shrink-0" />
                        <span className="font-semibold">Rastreio:</span>
                        <code className="rounded bg-background/80 px-2 py-0.5 font-mono font-bold text-primary select-all">
                          {o.tracking_code}
                        </code>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-[11px] gap-1"
                          onClick={() => {
                            navigator.clipboard.writeText(o.tracking_code);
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
        </div>
      )}

      <p className="pt-2 text-center text-xs text-muted-foreground">
        Comprou em outras lojas?{" "}
        <Link to="/painel" className="font-semibold text-primary hover:underline">
          Ver painel geral de todas as lojas
        </Link>
      </p>
    </div>
  );
}
