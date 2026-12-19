import { ProductBuyersDialog } from "./ProductBuyersDialog";
import { useSession } from "@/lib/session";
import { reservationListKey, readReservationList, saveReservationList } from "@/lib/reservationListMemory";
import React, { useState, useRef, useMemo, useEffect, useDeferredValue } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { brl, isOrderProntaEntrega, whatsappLink } from '@/lib/format';
import { getStoreFullUrl } from '@/lib/subdomain';
import { trackOrder } from '@/lib/trackingService';
import { toast } from 'sonner';
import { useVirtualizer } from '@tanstack/react-virtual';
import { MessageCircle, Clock, FileText, Package, Truck, ChevronDown, CreditCard, Trash2, XCircle, Search, Filter, LayoutGrid, List, Download, Plus, ExternalLink, Zap, Loader2, RefreshCw, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { notifyCustomerOrderUpdateServer } from '@/lib/push';
import { syncBlingOrdersStockServer } from '@/lib/bling';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DeliveryBadge, PaymentBadge } from '@/components/StatusBadge';
import { isSignalDueSoon } from "@/lib/signalReminder";
import { Countdown } from '@/components/Countdown';
import { DateRangeFilter } from '@/components/DateRangeFilter';
import { prepararDadosExportacaoFinanceira } from '@/lib/exportFinanceiro';
import { getCustomerFromCache } from '@/lib/customerCache';
import { ManualReservationDialog } from './ManualReservationDialog';
import { OrderInstallmentsDialog } from '@/components/vendedor/OrderInstallmentsDialog';
import { PackingSlipDialog, type PackingSlipItem } from './PackingSlipDialog';
import { ProductThumbnail } from '@/components/ProductThumbnail';
import { SellerWorkflowSummary } from './SellerWorkflowSummary';
import { ReservationNextAction, type ReservationDetailSection } from './ReservationNextAction';
import { SellerOrderDetailsDialog } from './SellerOrderDetailsDialog';
import { EmitNFeDialog } from './EmitNFeDialog';
import { SellerOverview } from '@/components/vendedor/SellerOverview';
import { InterfaceState } from '@/components/InterfaceState';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { Tables } from '@/integrations/supabase/types';

export type Product = Tables<'products'>;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export type OrderRow = Tables<"orders"> & {
  products: Tables<"products"> | null;
  profiles: { name: string | null; email: string | null; phone: string | null } | null;
  order_installments?: any[];
};

type GroupedOrderRow = { order: OrderRow; quantity: number; ids: string[] };
type PendingStatusChange = {
  kind: 'payment' | 'delivery';
  newStatus: string;
  item?: GroupedOrderRow;
  orderIds: string[];
  selectedCount: number;
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pronta_entrega: 'Pronta entrega',
  sem_sinal: 'Sem sinal / pagar na chegada',
  aguardando_sinal: 'Aguardando sinal',
  sinal_pago: 'Sinal pago',
  quitado: 'Quitado',
  cancelado: 'Cancelado',
};

const DELIVERY_STATUS_LABELS: Record<string, string> = {
  pendente: 'Pendente',
  enviado: 'Enviado',
  em_transito: 'Em trânsito',
  entregue: 'Entregue',
  cancelado: 'Cancelado',
};

type SellerOrdersPage = {
  groups: GroupedOrderRow[];
  total: number;
  counts: { all: number; preorder: number; ready: number };
  overview: {
    projected: number;
    received: number;
    pending: number;
    activeCount: number;
    avgTicket: number;
    paidInFull: number;
  };
  brands: Array<{ name: string; count: number }>;
  legacyOrders?: OrderRow[];
};

function isMissingPaginationRpc(error: { code?: string; message?: string } | null) {
  return !!error && (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    (error as any).status === 404 ||
    (error as any).statusCode === 404 ||
    error.message?.includes("Could not find the function") ||
    error.message?.includes("seller_orders_page") ||
    error.message?.includes("404")
  );
}

function getOrderSummaryMessage(o: OrderRow, quantity: number, displayName: string, paymentUrl?: string) {
  const modelName = `${o.products?.brand || ''} ${o.products?.model || 'Miniatura'}${o.variant_name ? ` — ${o.variant_name}` : ''}`.trim();
  const total = Number(o.total_price) * quantity;
  const customSignal = Number((o.products as any)?.down_payment_amount || 0);
  const expectedSignal = (customSignal > 0 ? customSignal : Math.round(Number(o.total_price) * 0.2 * 100) / 100) * quantity;
  const isPronta = isOrderProntaEntrega(o);
  const isSemSinal = o.payment_status === "sem_sinal" || o.payment_status === "pagar_na_chegada" || isPronta;

  let msg = `Olá ${displayName},\n\nAqui é o resumo da sua reserva:\n- Miniatura: *${modelName}*\n`;
  if (quantity > 1) msg += `- Quantidade: ${quantity}x\n`;
  msg += `- Valor total: *${brl(total)}*\n`;

  if (o.payment_status === "aguardando_sinal") {
    msg += `- Sinal a pagar: *${brl(expectedSignal)}*\n`;
  } else if (o.payment_status === "sinal_pago") {
    const paidInsts = (o.order_installments || []).filter((i: any) => i.status === "paid");
    const totalPaidInsts = paidInsts.reduce((acc: number, curr: any) => acc + Number(curr.amount), 0);
    const dynamicBalance = Math.max(0, total - (Number(o.down_payment) * quantity) - totalPaidInsts);
    msg += `- Sinal pago: *${brl(Number(o.down_payment) * quantity)}*\n- Saldo a pagar: *${brl(dynamicBalance)}*\n`;
  } else if (o.payment_status === "quitado") {
    msg += `- Status: *Totalmente Quitado*\n`;
  } else if (isPronta && isSemSinal) {
    msg += `- Status: *Pronta Entrega (Envio Imediato)*\n`;
  } else if (isSemSinal) {
    msg += `- Pagamento na chegada do produto.\n`;
  }

  if (paymentUrl && o.payment_status !== "quitado" && o.payment_status !== "cancelado" && o.delivery_status !== "cancelado") {
    msg += `\n💳 *Pagar online com segurança:* ${paymentUrl}\n`;
  }

  msg += `\nAgradecemos a preferência!`;
  return msg;
}
function getWhatsAppTemplates(o: OrderRow, quantity: number, displayName: string, storePixKey?: string, paymentUrl?: string) {
  const modelName = `${o.products?.brand || ''} ${o.products?.model || 'Miniatura'}${o.variant_name ? ` — ${o.variant_name}` : ''}`.trim();
  const customSignal = Number((o.products as any)?.down_payment_amount || 0);
  const expectedSignal = (customSignal > 0 ? customSignal : Math.round(Number(o.total_price) * 0.2 * 100) / 100) * quantity;
  const signal = Number(o.down_payment) > 0 ? Number(o.down_payment) * quantity : expectedSignal;
  const paidInsts = (o.order_installments || []).filter((i: any) => i.status === "paid");
  const totalPaidInsts = paidInsts.reduce((acc: number, curr: any) => acc + Number(curr.amount), 0);
  const remaining = o.payment_status === "quitado" || o.payment_status === "cancelado" || o.delivery_status === "cancelado" ? 0 : Math.max(0, (Number(o.total_price) * quantity) - signal - totalPaidInsts);
  const tracking = o.tracking_code?.trim();
  const trackingLink = tracking ? `https://rastreamento.correios.com.br/app/index.php?codigo=${encodeURIComponent(tracking)}` : '';
  const pixInfo = storePixKey ? `\n\n🔑 *Chave PIX da loja:* ${storePixKey}` : '';
  const paymentLinkInfo = paymentUrl ? `\n\n💳 *Pagar online com segurança:* ${paymentUrl}` : '';

  const summary = getOrderSummaryMessage(o, quantity, displayName, paymentUrl);

  const signalReminder = `Olá ${displayName}!\n\nPassando para lembrar da sua reserva da miniatura *${modelName}*${quantity > 1 ? ` (${quantity}x)` : ''}.\n\n📌 *Valor do Sinal:* ${brl(signal)}${o.reservation_expires_at ? `\n⏳ *Prazo de Validade:* ${new Date(o.reservation_expires_at).toLocaleDateString("pt-BR")}` : ''}${pixInfo}${paymentLinkInfo}\n\nAssim que efetuar o pagamento do sinal, nos envie o comprovante para confirmarmos sua reserva! Muito obrigado!`;

  const arrived = `Olá ${displayName}, ótimas notícias! 📦🎉\n\nA sua miniatura *${modelName}*${quantity > 1 ? ` (${quantity}x)` : ''} acabou de chegar em nosso estoque!\n\n💰 *Saldo a pagar:* ${brl(remaining)}${pixInfo}${paymentLinkInfo}\n\nPor favor, nos envie o comprovante e confirme seu endereço de entrega para realizarmos o despacho!`;

  const shipped = `Olá ${displayName}! 🚚💨\n\nSeu pedido da miniatura *${modelName}* foi postado e já está a caminho!\n\n📦 *Código de Rastreio:* ${tracking || 'Em processamento'}${trackingLink ? `\n🔗 *Acompanhe pelo link:* ${trackingLink}` : ''}\n\nQualquer dúvida estamos à disposição!`;

  return {
    summary,
    signalReminder,
    arrived,
    shipped,
  };
}

interface OrderWhatsAppDropdownProps {
  order: OrderRow;
  orderIds?: string[];
  storeSlug?: string;
  quantity: number;
  displayName: string;
  phone?: string | null;
  pixKey?: string | null;
  variant?: "badge" | "button" | "icon";
}

function OrderWhatsAppDropdown({
  order,
  orderIds,
  storeSlug,
  quantity,
  displayName,
  phone,
  pixKey,
  variant = "badge",
}: OrderWhatsAppDropdownProps) {
  const canPayOnline =
    Boolean(storeSlug) &&
    order.payment_status !== "quitado" &&
    order.payment_status !== "cancelado" &&
    order.delivery_status !== "cancelado";
  const targetIds = (orderIds && orderIds.length > 0 ? orderIds : [order.id]).slice(0, 25);
  const paymentUrl = canPayOnline && storeSlug
    ? `${getStoreFullUrl(storeSlug)}/pagar?pedidos=${encodeURIComponent(targetIds.join(","))}`
    : undefined;

  if (!phone) {
    if (paymentUrl) {
      return (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 gap-1 px-2 text-[11px]"
          onClick={() => {
            navigator.clipboard.writeText(paymentUrl);
            toast.success("Link de pagamento copiado!");
          }}
        >
          <CreditCard className="size-3 text-primary" /> Copiar link
        </Button>
      );
    }
    return <span className="text-xs text-muted-foreground/60 italic">Sem WhatsApp</span>;
  }

  const templates = getWhatsAppTemplates(order, quantity, displayName, pixKey || undefined, paymentUrl);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === "badge" ? (
          <button
            type="button"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium font-mono border border-emerald-500/30 transition-all cursor-pointer shadow-sm hover:scale-105"
            title="Opções de mensagem do WhatsApp"
          >
            <MessageCircle className="size-3.5" />
            <span>WhatsApp</span>
            <ChevronDown className="size-3 opacity-60" />
          </button>
        ) : variant === "icon" ? (
          <Button size="icon" variant="ghost" className="size-7 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded-full" title="Opções WhatsApp">
            <MessageCircle className="size-4" />
          </Button>
        ) : (
          <Button size="sm" variant="outline" className="h-8 gap-1.5 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 text-xs">
            <MessageCircle className="size-3.5" />
            <span>WhatsApp</span>
            <ChevronDown className="size-3 opacity-60" />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {paymentUrl && (
          <>
            <DropdownMenuItem
              className="flex items-center gap-2 cursor-pointer text-xs py-2"
              onClick={() => {
                navigator.clipboard.writeText(paymentUrl);
                toast.success("Link de pagamento copiado!");
              }}
            >
              <CreditCard className="size-4 text-primary shrink-0" />
              <div className="flex flex-col">
                <span className="font-semibold">Copiar link de pagamento</span>
                <span className="text-[10px] text-muted-foreground">Abre a tela da loja já pronta para pagar</span>
              </div>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuLabel className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Templates Rápidos</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a
            href={whatsappLink(phone, templates.summary)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 cursor-pointer text-xs py-2"
          >
            <MessageCircle className="size-4 text-emerald-500 shrink-0" />
            <div className="flex flex-col">
              <span className="font-semibold">Resumo do Pedido</span>
              <span className="text-[10px] text-muted-foreground">Itens, valor total e sinal</span>
            </div>
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a
            href={whatsappLink(phone, templates.signalReminder)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 cursor-pointer text-xs py-2"
          >
            <Clock className="size-4 text-amber-500 shrink-0" />
            <div className="flex flex-col">
              <span className="font-semibold">Lembrete de Sinal</span>
              <span className="text-[10px] text-muted-foreground">Cobrança com PIX e prazo</span>
            </div>
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a
            href={whatsappLink(phone, templates.arrived)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 cursor-pointer text-xs py-2"
          >
            <Package className="size-4 text-purple-500 shrink-0" />
            <div className="flex flex-col">
              <span className="font-semibold">Miniatura Chegou!</span>
              <span className="text-[10px] text-muted-foreground">Aviso de saldo a quitar</span>
            </div>
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a
            href={whatsappLink(phone, templates.shipped)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 cursor-pointer text-xs py-2"
          >
            <Truck className="size-4 text-blue-500 shrink-0" />
            <div className="flex flex-col">
              <span className="font-semibold">Envio com Rastreio</span>
              <span className="text-[10px] text-muted-foreground">Link oficial dos Correios</span>
            </div>
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function OrdersTab(props: Omit<React.ComponentProps<typeof OrdersTabContent>, "persistenceKey">) {
  const { user } = useSession();
  const key = reservationListKey(user?.id || "anonymous", props.storeId || "legacy", props.focusFilter);
  return <OrdersTabContent {...props} persistenceKey={key} key={key} />;
}

function OrdersTabContent({
  persistenceKey,
  orders,
  storeId,
  storeSlug,
  storeColor,
  storeName,
  products = [],
  focusFilter,
  onClearFocus,
}: {
  persistenceKey: string;
  orders: OrderRow[];
  storeId?: string;
  storeSlug?: string;
  storeColor?: string;
  storeName?: string;
  products?: Product[];
  focusFilter?: "atrasado" | "envios" | "vencendo";
  onClearFocus?: () => void;
}) {
  const queryClient = useQueryClient();
  const [saved] = useState(() => readReservationList(persistenceKey));
  const [page, setPage] = useState(saved.page);
  const [pageSize, setPageSize] = useState<number>(saved.pageSize);
  const [searchQuery, setSearchQuery] = useState(saved.searchQuery);
  const [startDate, setStartDate] = useState(saved.startDate);
  const [endDate, setEndDate] = useState(saved.endDate);
  const [paymentFilter, setPaymentFilter] = useState<string>(saved.paymentFilter);
  const [deliveryFilter, setDeliveryFilter] = useState<string>(saved.deliveryFilter);
  const [categoryFilter, setCategoryFilter] = useState<"todos" | "pre_venda" | "pronta_entrega">(saved.categoryFilter);
  const [viewMode, setViewMode] = useState<"table" | "kanban">(saved.viewMode);
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set());
  const deferredSearchQuery = useDeferredValue(searchQuery.trim());

  const parentRef = useRef<HTMLDivElement>(null);
  const scrollPosition = useRef({ listScroll: saved.listScroll, windowScroll: saved.windowScroll });
  const previousFilters = useRef(JSON.stringify([pageSize, searchQuery, paymentFilter, deliveryFilter, categoryFilter, startDate, endDate]));
  const restoredScroll = useRef(false);
  const preferences = useRef(saved);
  useEffect(() => {
    const filters = JSON.stringify([pageSize, searchQuery, paymentFilter, deliveryFilter, categoryFilter, startDate, endDate]);
    if (filters !== previousFilters.current) {
      previousFilters.current = filters;
      setPage(0);
      scrollPosition.current.listScroll = 0;
      if (parentRef.current) parentRef.current.scrollTop = 0;
    }
  }, [pageSize, searchQuery, paymentFilter, deliveryFilter, categoryFilter, startDate, endDate]);
  useEffect(() => {
    preferences.current = { page, pageSize, searchQuery, startDate, endDate, paymentFilter, deliveryFilter, categoryFilter, viewMode, ...scrollPosition.current };
    saveReservationList(persistenceKey, preferences.current);
  }, [persistenceKey, page, pageSize, searchQuery, startDate, endDate, paymentFilter, deliveryFilter, categoryFilter, viewMode]);
  useEffect(() => {
    const saveScroll = (event: Event) => {
      if (!restoredScroll.current) return;
      if (event.target === parentRef.current) scrollPosition.current.listScroll = parentRef.current?.scrollTop || 0;
      if (event.target === document) scrollPosition.current.windowScroll = window.scrollY;
      saveReservationList(persistenceKey, { ...preferences.current, ...scrollPosition.current });
    };
    document.addEventListener("scroll", saveScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", saveScroll, true);
  }, [persistenceKey]);

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [trackingUpdating, setTrackingUpdating] = useState<Set<string>>(new Set());
  const [manualDialogOpen, setManualDialogOpen] = useState(false);
  const [productBuyersOpen,setProductBuyersOpen]=useState(false);
  const [packingSlipOpen, setPackingSlipOpen] = useState(false);
  const [detailsGroup, setDetailsGroup] = useState<GroupedOrderRow | null>(null);
  const [detailsSection, setDetailsSection] = useState<ReservationDetailSection | undefined>();
  const [emitNFeTarget, setEmitNFeTarget] = useState<GroupedOrderRow | null>(null);

  const { data: storeNfeEnabled = false } = useQuery({
    queryKey: ["store-nfe-enabled", storeId],
    enabled: !!storeId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("is_store_nfe_enabled", { _store_id: storeId! });
      if (error) return false;
      return Boolean(data);
    },
  });

  const { data: storeNfeDocs = [] } = useQuery({
    queryKey: ["store-nfe-docs", storeId],
    enabled: !!storeId && storeNfeEnabled,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("nfe_documents")
        .select("id, order_id, status, number, series")
        .eq("store_id", storeId!)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) return [];
      return data ?? [];
    },
  });

  const nfeDocByOrderId = useMemo(() => {
    const map = new Map<string, { id: string; status: string; number: number | null; series: number }>();
    for (const doc of storeNfeDocs) {
      if (!map.has(doc.order_id)) map.set(doc.order_id, doc);
    }
    return map;
  }, [storeNfeDocs]);
  const openReservationDetails = (item: GroupedOrderRow, section?: ReservationDetailSection) => {
    setDetailsSection(section);
    setDetailsGroup(item);
  };
  const [pendingStatusChange, setPendingStatusChange] = useState<PendingStatusChange | null>(null);

  const {
    data: orderPage,
    isFetching: isOrdersFetching,
    isPlaceholderData: isOrdersPlaceholder,
    isError: isOrdersError,
    refetch: refetchOrders,
  } = useQuery({
    queryKey: [
      "seller-orders-page",
      storeId,
      deferredSearchQuery,
      paymentFilter,
      deliveryFilter,
      categoryFilter,
      startDate,
      endDate,
      focusFilter,
      page,
      pageSize,
    ],
    enabled: !!storeId,
    refetchInterval: focusFilter === "vencendo" ? 60_000 : false,
    placeholderData: (previous) => previous,
    queryFn: async (): Promise<SellerOrdersPage> => {
      const { data, error } = await supabase.rpc("seller_orders_page", {
        _store_id: storeId!,
        _search: deferredSearchQuery,
        _payment: paymentFilter,
        _delivery: deliveryFilter,
        _category: categoryFilter,
        _start_date: startDate || undefined,
        _end_date: endDate || undefined,
        _focus: focusFilter || undefined,
        _page: page + 1,
        _page_size: pageSize,
      });

      if (!error) return data as unknown as SellerOrdersPage;
      if (!isMissingPaginationRpc(error)) throw error;

      const { data: legacyRows, error: legacyError } = await supabase
        .from("orders")
        .select("*, products(*), order_installments(*)")
        .eq("store_id", storeId!)
        .order("created_at", { ascending: false });
      if (legacyError) throw legacyError;

      const userIds = [...new Set((legacyRows ?? []).map((row) => row.user_id))];
      const { data: people } = userIds.length
        ? await supabase.from("profiles").select("id, name, email, phone").in("id", userIds)
        : { data: [] };
      const byId = new Map((people ?? []).map((person) => [person.id, person]));
      const hydrated = (legacyRows ?? []).map((row) => {
        const person = byId.get(row.user_id);
        const cached = getCustomerFromCache(row.user_id);
        return {
          ...row,
          profiles: person || cached
            ? {
                name: person?.name || cached?.name || null,
                email: person?.email || cached?.email || null,
                phone: person?.phone || cached?.phone || null,
              }
            : null,
        } as OrderRow;
      });

      return {
        groups: [],
        total: hydrated.length,
        counts: { all: 0, preorder: 0, ready: 0 },
        overview: { projected: 0, received: 0, pending: 0, activeCount: 0, avgTicket: 0, paidInFull: 0 },
        brands: [],
        legacyOrders: hydrated,
      };
    },
  });

  async function handleTrackingUpdate(orderId: string, code: string, currentStatus?: string) {
    if (!code?.trim()) return;
    if (!storeId) {
      toast.error("Não foi possível identificar a loja para consultar o rastreio.");
      return;
    }
    const normalizedCode = code.toUpperCase().trim();
    setTrackingUpdating((prev) => new Set([...prev, orderId]));
    try {
      const result = await trackOrder(normalizedCode, storeId);
      if (result && result.status !== "not_found") {
        if (result.status === "delivered") {
          const { error } = await supabase
            .from("orders")
            .update({ delivery_status: "entregue" })
            .eq("id", orderId);
          if (error) {
            toast.error("Erro ao atualizar status de envio.");
          } else {
            toast.success(`Status atualizado: Entregue`);
          }
        } else if (result.status === "in_transit") {
          if (currentStatus === "entregue") {
            toast.info("O pedido já está marcado como Entregue.");
          } else {
            const { error } = await supabase
              .from("orders")
              .update({ delivery_status: "em_transito" })
              .eq("id", orderId);
            if (error) {
              toast.error("Erro ao atualizar status de envio.");
            } else {
              toast.success(`Status atualizado: Em trânsito`);
            }
          }
        }
        await queryClient.invalidateQueries();
      } else {
        toast.info(`Rastreio ${normalizedCode}: sem eventos automáticos no momento.`, {
          action: {
            label: "Ver no Correios",
            onClick: () =>
              window.open(
                `https://rastreamento.correios.com.br/app/index.php?codigo=${encodeURIComponent(normalizedCode)}`,
                "_blank"
              ),
          },
        });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível consultar o rastreio.");
    } finally {
      setTrackingUpdating((prev) => {
        const next = new Set(prev);
        next.delete(orderId);
        return next;
      });
    }
  }

  const sourceOrders = orderPage?.legacyOrders ?? orders;
  const isServerPage = !!orderPage && !orderPage.legacyOrders;
  const activeOrders = useMemo(
    () => sourceOrders.filter((o) => o.payment_status !== "cancelado" && o.delivery_status !== "cancelado"),
    [sourceOrders]
  );
  const activeOrdersCount = isServerPage ? orderPage.counts.all : activeOrders.length;
  const prontaEntregaOrdersCount = useMemo(
    () => isServerPage ? orderPage.counts.ready : activeOrders.filter(isOrderProntaEntrega).length,
    [activeOrders, isServerPage, orderPage]
  );
  const preVendaOrdersCount = useMemo(
    () => isServerPage ? orderPage.counts.preorder : activeOrders.filter((o) => !isOrderProntaEntrega(o)).length,
    [activeOrders, isServerPage, orderPage]
  );

  const overviewTotals = useMemo(() => {
    if (isServerPage) return orderPage.overview;
    const projected = activeOrders.reduce((sum, order) => sum + Number(order.total_price), 0);
    const received = activeOrders.reduce((sum, order) => {
      const total = Number(order.total_price || 0);
      const signal = ["sinal_pago", "quitado"].includes(order.payment_status)
        ? Number(order.down_payment || 0)
        : 0;
      const installments = (order.order_installments || [])
        .filter((item: any) => item.status === "paid")
        .reduce((value: number, item: any) => value + Number(item.amount), 0);
      return sum + Math.min(total, signal + installments);
    }, 0);
    return {
      projected,
      received,
      pending: Math.max(0, projected - received),
      activeCount: activeOrders.length,
      avgTicket: activeOrders.length ? projected / activeOrders.length : 0,
      paidInFull: activeOrders.filter((order) => order.payment_status === "quitado").length,
    };
  }, [activeOrders, isServerPage, orderPage]);

  const overviewBrands = useMemo(() => {
    if (isServerPage) return orderPage.brands;
    const counts = new Map<string, number>();
    activeOrders.forEach((order) => {
      const brand = order.products?.brand || "Outros";
      counts.set(brand, (counts.get(brand) || 0) + 1);
    });
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [activeOrders, isServerPage, orderPage]);

  async function handleTrackingSave(ids: string[], code: string) {
    const { error } = await supabase
      .from("orders")
      .update({ tracking_code: code.trim() || null })
      .in("id", ids);

    if (error) {
      console.error("Erro ao salvar rastreio:", error);
      if (error.code === "PGRST204" || error.message?.includes("tracking_code") || error.details?.includes("tracking_code")) {
        return toast.error(
          "A coluna 'tracking_code' precisa ser criada no Supabase! Execute o comando SQL fornecido no Supabase Dashboard.",
          { duration: 7000 }
        );
      }
      return toast.error("Não foi possível salvar o código de rastreio. Verifique se executou a SQL no Supabase.");
    }
    queryClient.invalidateQueries();
    toast.success("Código de rastreio salvo!");
  }

  const filteredOrders = useMemo(() => {
    return sourceOrders.filter((o) => {
      if (focusFilter === "vencendo" && !isSignalDueSoon(o)) return false;
      if (focusFilter === "atrasado" && (o.payment_status !== "aguardando_sinal" || !o.reservation_expires_at || new Date(o.reservation_expires_at) >= new Date())) return false;
      if (focusFilter === "envios" && (o.payment_status !== "quitado" || ["enviado", "em_transito", "cancelado", "entregue"].includes(o.delivery_status))) return false;
      if (startDate) {
        const start = new Date(`${startDate}T00:00:00.000Z`);
        if (new Date(o.created_at) < start) return false;
      }
      if (endDate) {
        const end = new Date(`${endDate}T23:59:59.999Z`);
        if (new Date(o.created_at) > end) return false;
      }

      // Filtro por tipo de produto (Pré-venda vs Pronta Entrega)
      if (categoryFilter === "pronta_entrega") {
        if (!isOrderProntaEntrega(o)) return false;
      } else if (categoryFilter === "pre_venda") {
        if (isOrderProntaEntrega(o)) return false;
      }

      // Ocultar cancelados por padrão caso o usuário não tenha filtrado especificamente por 'cancelado'
      if (paymentFilter === "todos" && deliveryFilter === "todos") {
        if (o.payment_status === "cancelado" || o.delivery_status === "cancelado") {
          return false;
        }
      }

      if (paymentFilter === "atrasado") {
        if (o.payment_status !== "aguardando_sinal" || !o.reservation_expires_at || new Date(o.reservation_expires_at) >= new Date()) {
          return false;
        }
      } else if (paymentFilter !== "todos" && o.payment_status !== paymentFilter) {
        return false;
      }

      if (deliveryFilter !== "todos" && o.delivery_status !== deliveryFilter) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      const cleanQ = q.replace(/^#/, "");

      const clientName = (o.profiles?.name || "").toLowerCase();
      const clientEmail = (o.profiles?.email || "").toLowerCase();
      const clientPhone = (o.profiles?.phone || "").toLowerCase();
      const prodModel = (o.products?.model || "").toLowerCase();
      const prodBrand = (o.products?.brand || "").toLowerCase();
      const prodSku = ((o.products as any)?.sku || "").toLowerCase();
      const orderId = (o.id || "").toLowerCase();
      const trackingCode = (o.tracking_code || "").toLowerCase();

      return (
        clientName.includes(q) ||
        clientEmail.includes(q) ||
        clientPhone.includes(q) ||
        prodModel.includes(q) ||
        prodBrand.includes(q) ||
        prodSku.includes(q) ||
        orderId.includes(q) ||
        (cleanQ.length > 0 && orderId.includes(cleanQ)) ||
        trackingCode.includes(q)
      );
    });
  }, [sourceOrders, focusFilter, searchQuery, startDate, endDate, paymentFilter, deliveryFilter, categoryFilter]);

  const groupedOrders = useMemo(() => {
    if (isServerPage) return orderPage.groups;
    const map = new Map<string, GroupedOrderRow>();
    filteredOrders.forEach((o) => {
      // Agrupar pedidos do mesmo cliente, produto, status e criados na mesma leva
      const dateKey = o.created_at ? o.created_at.slice(0, 16) : "";
      const groupKey = `${o.user_id}_${o.product_id}_${o.variant_id || ""}_${o.payment_status}_${o.delivery_status}_${o.pix_key || ""}_${dateKey}`;

      const existing = map.get(groupKey);
      if (existing) {
        existing.quantity += 1;
        existing.ids.push(o.id);
      } else {
        map.set(groupKey, { order: o, quantity: 1, ids: [o.id] });
      }
    });
    const groups = Array.from(map.values());
    return focusFilter === "vencendo" ? groups.sort((a, b) => Date.parse(a.order.reservation_expires_at || "") - Date.parse(b.order.reservation_expires_at || "")) : groups;
  }, [filteredOrders, isServerPage, orderPage, focusFilter]);

  const packingSlipOrders: PackingSlipItem[] = useMemo(() => {
    return groupedOrders.map((item) => {
      const { order: o, quantity } = item;
      let guestMeta: { name?: string; phone?: string } | null = null;
      if (o.pix_key && typeof o.pix_key === "string") {
        if (o.pix_key.startsWith("GUEST:")) {
          try {
            guestMeta = JSON.parse(o.pix_key.replace(/^GUEST:/, ""));
          } catch {}
        } else if (o.pix_key.startsWith('{"manual_guest":true')) {
          try {
            guestMeta = JSON.parse(o.pix_key);
          } catch {}
        }
      }
      const cached = getCustomerFromCache(o.id) || getCustomerFromCache(o.user_id);
      const displayName =
        guestMeta?.name ||
        (o.profiles?.name && o.profiles.name !== "Cliente" && o.profiles.name !== "Cliente cadastrado"
          ? o.profiles.name
          : cached?.name) ||
        (o.profiles?.email ? o.profiles.email.split("@")[0] : null) ||
        (guestMeta?.phone || o.profiles?.phone || cached?.phone
          ? `Cliente (${guestMeta?.phone || o.profiles?.phone || cached?.phone})`
          : "Cliente sem nome");

      const customerPhone = guestMeta?.phone || o.profiles?.phone || cached?.phone || null;

      return {
        orderId: o.id,
        customerName: displayName,
        customerPhone,
        customerEmail: o.profiles?.email || null,
        productName: `${o.products?.model || "Miniatura"}${o.variant_name ? ` — ${o.variant_name}` : ""}`,
        productBrand: o.products?.brand || "",
        productScale: o.products?.scale || "1:64",
        quantity,
        paymentStatus: o.payment_status,
        deliveryStatus: o.delivery_status,
        remainingBalance: o.payment_status === "quitado" || o.payment_status === "cancelado" || o.delivery_status === "cancelado" ? 0 : (Number(o.remaining_balance) || 0) * quantity,
        trackingCode: o.tracking_code || null,
        createdAt: o.created_at,
      };
    });
  }, [groupedOrders]);

  const totalReservations = isServerPage ? orderPage.total : groupedOrders.length;
  const isAllPages = pageSize === 0;
  const pages = isAllPages ? 1 : Math.max(1, Math.ceil(totalReservations / pageSize));
  const safePage = Math.min(page, Math.max(0, pages - 1));
  const startRow = totalReservations > 0 ? (isAllPages ? 1 : safePage * pageSize + 1) : 0;
  const endRow = isAllPages ? totalReservations : Math.min(totalReservations, (safePage + 1) * pageSize);
  const rows = isServerPage ? groupedOrders : (isAllPages ? groupedOrders : groupedOrders.slice(safePage * pageSize, (safePage + 1) * pageSize));

  useEffect(() => {
    if (!isOrdersFetching && !isOrdersPlaceholder && !isOrdersError && (!storeId || orderPage) && page !== safePage) setPage(safePage);
  }, [page, safePage, isOrdersFetching, isOrdersPlaceholder, isOrdersError, storeId, orderPage]);

  async function loadOrdersForExport(): Promise<OrderRow[]> {
    if (!isServerPage || !storeId) return filteredOrders;

    const exportRows: OrderRow[] = [];
    const exportPageSize = 100;
    const exportPages = Math.max(1, Math.ceil(orderPage.total / exportPageSize));

    for (let exportPage = 1; exportPage <= exportPages; exportPage += 1) {
      const { data, error } = await supabase.rpc("seller_orders_page", {
        _store_id: storeId,
        _search: deferredSearchQuery,
        _payment: paymentFilter,
        _delivery: deliveryFilter,
        _category: categoryFilter,
        _start_date: startDate || undefined,
        _end_date: endDate || undefined,
        _focus: focusFilter || undefined,
        _page: exportPage,
        _page_size: exportPageSize,
      });
      if (error) throw error;

      const result = data as unknown as SellerOrdersPage;
      for (const group of result.groups) {
        group.ids.forEach((id) => exportRows.push({ ...group.order, id }));
      }
    }

    return exportRows;
  }

  async function handleFinancialExport() {
    try {
      const exportOrders = await loadOrdersForExport();
      const financeiro = prepararDadosExportacaoFinanceira(exportOrders as any);
      const csvRows = [
        ["ID Pedido", "Cliente", "E-mail", "Telefone", "Modelo", "Marca", "Competência", "Status Pagamento", "Status Entrega", "Valor Total (R$)", "Sinal Recebido (R$)", "Saldo Provisionado (R$)"].join(";"),
        ...financeiro.map((f) =>
          [f.idPedido, `"${f.clienteNome}"`, `"${f.clienteEmail}"`, `"${f.clienteTelefone}"`, `"${f.produtoModelo}"`, `"${f.produtoMarca}"`, f.competenciaReserva, f.statusPagamento, f.statusEntrega, f.valorTotal, f.valorSinalRecebido, f.saldoProvisionado].join(";")
        ),
      ];
      const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `relatorio-financeiro-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Relatório financeiro por competência exportado com sucesso!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível exportar o relatório.");
    }
  }

  async function updateGroup(
    ids: string[],
    patch: Partial<Pick<Tables<"orders">, "down_payment" | "payment_status" | "delivery_status" | "reservation_expires_at">>,
  ): Promise<boolean> {
    const {error} = await supabase.rpc("seller_mutate_orders", {_ids:ids,_patch:patch,_delete:false});
    if(error) {toast.error(error.message.includes("out_of_stock") ? "Estoque insuficiente para reativar a reserva." : "Não foi possível atualizar as reservas. Nenhuma alteração foi concluída."); return false;}
    if(patch.payment_status || patch.delivery_status) {
      void syncBlingOrdersStockServer({data:{orderIds:ids}}).catch(()=>{});
      const {data: orders} = await supabase.from("orders").select("id,user_id").in("id",ids);
      const notified = new Set<string>();
      for(const order of orders || []) if(!notified.has(order.user_id)) {
        notified.add(order.user_id);
        notifyCustomerOrderUpdateServer({data:{orderId:order.id,field:patch.payment_status ? "payment" : "delivery"}}).catch(console.error);
      }
    }
    await queryClient.invalidateQueries();
    return true;
  }

  async function deleteOrders(ids: string[]) {
    const {error} = await supabase.rpc("seller_mutate_orders", {_ids:ids,_patch:{},_delete:true});
    if(error) {toast.error("Não foi possível excluir as reservas. Nenhuma alteração foi concluída."); return false;}
    void syncBlingOrdersStockServer({data:{orderIds:ids}}).catch(()=>{});
    await queryClient.invalidateQueries();
    return true;
  }

  async function handleDeleteGroup(item: GroupedOrderRow) {
    if (!window.confirm(`Tem certeza que deseja excluir permanentemente esta reserva (${item.quantity} unidade(s))?`)) return;
    if(await deleteOrders(item.ids)) toast.success("Reserva excluída!");
  }

  function handlePaymentStatusChange(item: GroupedOrderRow, newStatus: string) {
    if (item.order.payment_status === newStatus) return;
    setPendingStatusChange({ kind: 'payment', newStatus, item, orderIds: item.ids, selectedCount: 1 });
  }

  async function applyPaymentStatusChange(item: GroupedOrderRow, newStatus: string) {
    const { order: o, ids } = item;
    const groupId = ids[0];
    let downPayment = Number(drafts[groupId] ?? o.down_payment);
    const totalPrice = Number(o.total_price);
    const customSignal = Number((o.products as any)?.down_payment_amount || 0);

    const wasCancelled = o.payment_status === "cancelado" || o.delivery_status === "cancelado";
    const isNowCancelled = newStatus === "cancelado";

    const patch: any = { payment_status: newStatus };

    if (newStatus === "sinal_pago") {
      if (customSignal > 0) {
        downPayment = customSignal;
      } else if (downPayment === 0 && totalPrice > 0) {
        downPayment = Math.round(totalPrice * 0.2 * 100) / 100;
      }
      patch.down_payment = downPayment;
      patch.reservation_expires_at = null;

    } else if (newStatus === "quitado") {
      patch.down_payment = downPayment;
      patch.reservation_expires_at = null;
    } else if (newStatus === "pronta_entrega" || newStatus === "sem_sinal") {
      downPayment = 0;
      patch.down_payment = 0;
      patch.reservation_expires_at = null;
    } else if (newStatus === "aguardando_sinal") {
      downPayment = 0;
      patch.down_payment = 0;
      if (!o.reservation_expires_at) {
        const prod = o.products as any;
        if (prod?.payment_deadline_date) {
          patch.reservation_expires_at = new Date(prod.payment_deadline_date + "T23:59:59").toISOString();
        } else if (prod?.payment_deadline_hours && Number(prod.payment_deadline_hours) > 0) {
          patch.reservation_expires_at = new Date(Date.now() + Number(prod.payment_deadline_hours) * 3600 * 1000).toISOString();
        } else {
          patch.reservation_expires_at = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
        }
      }
    } else {
      patch.down_payment = downPayment;
    }

    if(!await updateGroup(ids, patch)) return;
    setDrafts((prev) => ({ ...prev, [groupId]: String(downPayment) }));

    if (!wasCancelled && isNowCancelled) {
      toast.success("Reserva cancelada. Estoque atualizado automaticamente.");
    } else {
      toast.success("Reserva atualizada.");
    }
  }

  function handleDeliveryStatusChange(item: GroupedOrderRow, newStatus: string) {
    if (item.order.delivery_status === newStatus) return;
    setPendingStatusChange({ kind: 'delivery', newStatus, item, orderIds: item.ids, selectedCount: 1 });
  }

  async function applyDeliveryStatusChange(item: GroupedOrderRow, newStatus: string) {
    const { order: o, ids } = item;
    const wasCancelled = o.payment_status === "cancelado" || o.delivery_status === "cancelado";
    const isNowCancelled = newStatus === "cancelado";

    if(!await updateGroup(ids, { delivery_status: newStatus })) return;

    if (!wasCancelled && isNowCancelled) {
      toast.success("Envio cancelado. Estoque atualizado automaticamente.");
    } else {
      toast.success("Status de envio atualizado.");
    }
  }

  async function confirmStatusChange() {
    if (!pendingStatusChange) return;
    const pending = pendingStatusChange;
    setPendingStatusChange(null);

    if (pending.item) {
      if (pending.kind === 'payment') {
        await applyPaymentStatusChange(pending.item, pending.newStatus);
      } else {
        await applyDeliveryStatusChange(pending.item, pending.newStatus);
      }
      return;
    }

    await applyBulkStatus(pending.kind, pending.newStatus, pending.orderIds, pending.selectedCount);
  }

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 470,
    overscan: 5,
  });

  useEffect(() => {
    if (restoredScroll.current || isOrdersFetching || isOrdersPlaceholder || isOrdersError || page !== safePage || (storeId && !orderPage)) return;
    const frame = requestAnimationFrame(() => {
      if (parentRef.current) parentRef.current.scrollTop = scrollPosition.current.listScroll;
      if (scrollPosition.current.windowScroll > 0) window.scrollTo({ top: scrollPosition.current.windowScroll, behavior: "instant" });
      restoredScroll.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [isOrdersFetching, isOrdersPlaceholder, isOrdersError, orderPage, storeId, rows.length, page, safePage]);

  const handleDragStart = (e: React.DragEvent, item: GroupedOrderRow) => {
    e.dataTransfer.setData("application/json", JSON.stringify(item.ids));
  };

  const handleDrop = async (e: React.DragEvent, newStatus: string) => {
    e.preventDefault();
    try {
      const ids = JSON.parse(e.dataTransfer.getData("application/json"));
      if (ids && ids.length > 0) {
        // Find the item to get quantity and product ID for stock adjustments
        const item = groupedOrders.find(g => g.ids[0] === ids[0]);
        if (item) {
           await handlePaymentStatusChange(item, newStatus);
        }
      }
    } catch (err) {}
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const kanbanBoard = useMemo(() => {
    const cols = {
      aguardando_sinal: { title: "Aguardando Sinal", items: [] as GroupedOrderRow[] },
      pronta_entrega: { title: "Pronta Entrega", items: [] as GroupedOrderRow[] },
      sem_sinal: { title: "Sem Sinal / Chegada", items: [] as GroupedOrderRow[] },
      sinal_pago: { title: "Sinal Pago", items: [] as GroupedOrderRow[] },
      quitado: { title: "Quitado", items: [] as GroupedOrderRow[] },
      entregue: { title: "Entregue / Enviado", items: [] as GroupedOrderRow[] },
      cancelado: { title: "Cancelados", items: [] as GroupedOrderRow[] },
    };

    groupedOrders.forEach(item => {
      const { order: o } = item;

      if (o.payment_status === "cancelado" || o.delivery_status === "cancelado") {
        cols.cancelado.items.push(item);
      } else if (o.delivery_status === "entregue" || o.delivery_status === "enviado") {
        cols.entregue.items.push(item);
      } else if (o.payment_status === "quitado") {
        cols.quitado.items.push(item);
      } else if (o.payment_status === "sinal_pago") {
        cols.sinal_pago.items.push(item);
      } else if (isOrderProntaEntrega(o) && (o.payment_status === "sem_sinal" || o.payment_status === "pagar_na_chegada" || o.payment_status === "pronta_entrega")) {
        cols.pronta_entrega.items.push(item);
      } else if (o.payment_status === "sem_sinal" || o.payment_status === "pagar_na_chegada") {
        cols.sem_sinal.items.push(item);
      } else {
        cols.aguardando_sinal.items.push(item);
      }
    });
    return cols;
  }, [groupedOrders]);

  const toggleSelection = (groupId: string) => {
    const newSet = new Set(selectedOrders);
    if (newSet.has(groupId)) newSet.delete(groupId);
    else newSet.add(groupId);
    setSelectedOrders(newSet);
  };

  const toggleAllSelection = () => {
    if (selectedOrders.size === rows.length && rows.length > 0) {
      setSelectedOrders(new Set());
    } else {
      setSelectedOrders(new Set(rows.map(item => item.ids[0])));
    }
  };

  const handleBulkStatus = (statusType: "payment" | "delivery", newStatus: string) => {
    if (selectedOrders.size === 0) return;
    const allIds: string[] = [];
    selectedOrders.forEach(groupId => {
      const item = rows.find(r => r.ids[0] === groupId);
      if (item) allIds.push(...item.ids);
    });
    if (allIds.length === 0) return;

    setPendingStatusChange({
      kind: statusType,
      newStatus,
      orderIds: allIds,
      selectedCount: selectedOrders.size,
    });
  };

  const applyBulkStatus = async (statusType: "payment" | "delivery", newStatus: string, allIds: string[], selectedCount: number) => {
    const patch = statusType === "payment" ? {payment_status:newStatus} : {delivery_status:newStatus};
    if(!await updateGroup(allIds,patch)) return;
    toast.success(`${selectedCount} reserva(s) atualizada(s)!`);
    setSelectedOrders(new Set());
  };

  const handleBulkDelete = async () => {
    if(selectedOrders.size===0 || !window.confirm(`Excluir permanentemente ${selectedOrders.size} reservas selecionadas? Esta ação não pode ser desfeita.`)) return;
    const allIds = rows.filter(row=>selectedOrders.has(row.ids[0])).flatMap(row=>row.ids);
    if(!allIds.length || !await deleteOrders(allIds)) return;
    toast.success(`${selectedOrders.size} reserva(s) excluída(s)!`);
    setSelectedOrders(new Set());
  };

  const workflowView = paymentFilter === "aguardando_sinal"
    ? "cobrar-sinal"
    : paymentFilter === "sinal_pago"
      ? "saldo-pendente"
      : paymentFilter === "todos" && deliveryFilter === "em_transito"
        ? "em-transito"
      : paymentFilter === "quitado" && deliveryFilter === "pendente"
        ? "preparar-envio"
        : paymentFilter === "todos" && deliveryFilter === "todos"
          ? "todas"
          : "personalizado";

  const setWorkflowView = (view: "todas" | "cobrar-sinal" | "saldo-pendente" | "preparar-envio" | "em-transito") => {
    setPage(0);
    onClearFocus?.();
    if (view === "em-transito") {
      setPaymentFilter("todos");
      setDeliveryFilter("em_transito");
    } else if (view === "cobrar-sinal") {
      setPaymentFilter("aguardando_sinal");
      setDeliveryFilter("todos");
    } else if (view === "saldo-pendente") {
      setPaymentFilter("sinal_pago");
      setDeliveryFilter("todos");
    } else if (view === "preparar-envio") {
      setPaymentFilter("quitado");
      setDeliveryFilter("pendente");
    } else {
      setPaymentFilter("todos");
      setDeliveryFilter("todos");
    }
  };

  const activeFilterCount = Number(categoryFilter !== "todos") + Number(Boolean(startDate || endDate)) + Number(paymentFilter !== "todos") + Number(deliveryFilter !== "todos") + Number(Boolean(focusFilter));

  return (
    <div className="min-w-0 space-y-6">
      <details className="rounded-xl border border-border/60 p-3 md:hidden"><summary className="cursor-pointer text-sm font-medium">Resumo e indicadores</summary><div className="mt-3"><SellerOverview totals={overviewTotals} brandData={overviewBrands} /></div></details>
      <div className="hidden md:block"><SellerOverview totals={overviewTotals} brandData={overviewBrands} /></div>
      {isOrdersError && (
        <InterfaceState
          variant="error"
          icon={RefreshCw}
          title="Não foi possível carregar as reservas"
          description="Nenhuma alteração foi realizada. Verifique a conexão e tente novamente."
          action={<Button variant="outline" onClick={() => void refetchOrders()}>Tentar novamente</Button>}
        />
      )}
      {focusFilter && (
        <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-3 text-sm">
          <span>{focusFilter === "atrasado" ? "Sinais atrasados" : focusFilter === "vencendo" ? "Sinais próximos do vencimento (24h)" : "Envios pendentes"}</span>
          <Button variant="ghost" size="sm" onClick={onClearFocus}>Limpar filtro do alerta</Button>
        </div>
      )}
      <Card className="@container min-w-0 border-border/60 panel relative">
        <SellerWorkflowSummary workflowView={workflowView} onChange={setWorkflowView} />

        <div className="space-y-3 border-b border-border/60 p-3 sm:p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:flex-1 sm:min-w-[240px]">
              <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
              <Input
                placeholder="Buscar por cliente, Nº do pedido (#id), WhatsApp, miniatura ou SKU..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(0);
                }}
                className="pl-9 h-9 text-sm"
              />
            </div>
            {storeId && <Button className="h-10 shrink-0 gap-1.5" onClick={() => setManualDialogOpen(true)}><Plus className="size-4" />Nova Reserva</Button>}
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <details className="min-w-0 flex-1 group open:basis-full open:order-last">
              <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <Filter className="size-4" />Filtros{activeFilterCount > 0 && <Badge variant="secondary">{activeFilterCount}</Badge>}
                <ChevronDown className="ml-auto size-4 group-open:rotate-180" />
              </summary>
              <div className="mt-3 space-y-3 rounded-xl border p-3">
                <p className="text-xs font-medium text-muted-foreground">Modalidade</p>
        <div className="grid grid-cols-2 gap-2 px-3 pb-1 pt-3 sm:flex sm:flex-wrap sm:p-4 sm:pb-0">
          <Button
            type="button"
            size="sm"
            variant={categoryFilter === "todos" ? "default" : "outline"}
            onClick={() => { setCategoryFilter("todos"); setPage(0); }}
            className="h-8 w-full min-w-0 text-[11px] rounded-lg font-medium sm:w-auto sm:text-xs"
          >
            Todos ({activeOrdersCount})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={categoryFilter === "pre_venda" ? "default" : "outline"}
            onClick={() => { setCategoryFilter("pre_venda"); setPage(0); }}
            className="h-8 w-full min-w-0 gap-1.5 text-[11px] rounded-lg font-medium sm:w-auto sm:text-xs"
          >
            <Package className="size-3.5 text-amber-500" /> Pré-vendas ({preVendaOrdersCount})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={categoryFilter === "pronta_entrega" ? "default" : "outline"}
            onClick={() => { setCategoryFilter("pronta_entrega"); setPage(0); }}
            className={`h-8 w-full min-w-0 gap-1.5 text-[11px] rounded-lg font-medium sm:w-auto sm:text-xs ${
              categoryFilter === "pronta_entrega"
                ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                : "text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
            }`}
          >
            <Zap className="size-3.5 fill-current text-emerald-500" /> Pronta Entrega ({prontaEntregaOrdersCount})
          </Button>
        </div>

                <p className="text-xs font-medium text-muted-foreground">Período</p>
            <DateRangeFilter
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={(d) => { setStartDate(d); setPage(0); }}
              onEndDateChange={(d) => { setEndDate(d); setPage(0); }}
              onClearFilter={() => { setStartDate(""); setEndDate(""); setPage(0); }}
            />
                <div className="flex flex-wrap gap-2">
            <Select
              value={paymentFilter}
              onValueChange={(v) => {
                setPaymentFilter(v);
                setPage(0);
              }}
            >
              <SelectTrigger className="h-10 min-w-0 flex-1 text-xs sm:h-9 sm:w-[160px] sm:flex-none">
                <SelectValue placeholder="Pagamento" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Qualquer pagamento</SelectItem>
                <SelectItem value="pronta_entrega">Pronta Entrega</SelectItem>
                <SelectItem value="sem_sinal">Sem sinal</SelectItem>
                <SelectItem value="aguardando_sinal">Aguardando sinal</SelectItem>
                <SelectItem value="atrasado">Sinal Atrasado</SelectItem>
                <SelectItem value="sinal_pago">Sinal pago</SelectItem>
                <SelectItem value="quitado">Quitado</SelectItem>
                <SelectItem value="cancelado">Cancelados</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={deliveryFilter}
              onValueChange={(v) => {
                setDeliveryFilter(v);
                setPage(0);
              }}
            >
              <SelectTrigger className="h-10 min-w-0 flex-1 text-xs sm:h-9 sm:w-[130px] sm:flex-none">
                <SelectValue placeholder="Envio" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Qualquer envio</SelectItem>
                <SelectItem value="pendente">Pendente</SelectItem>
                <SelectItem value="enviado">Enviado</SelectItem>
                <SelectItem value="entregue">Entregue</SelectItem>
                <SelectItem value="cancelado">Cancelado</SelectItem>
              </SelectContent>
            </Select>
                </div>
                {activeFilterCount > 0 && <Button variant="ghost" size="sm" onClick={() => { setCategoryFilter("todos"); setStartDate(""); setEndDate(""); setWorkflowView("todas"); }}>Limpar filtros</Button>}
              </div>
            </details>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" className="h-10 gap-2">Mais ações<ChevronDown className="size-4" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => void handleFinancialExport()}><Download className="mr-2 size-4" />Exportar Relatório Financeiro</DropdownMenuItem>
                {storeId && <DropdownMenuItem onSelect={() => setProductBuyersOpen(true)}><Package className="mr-2 size-4" />Compradores por produto</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => setPackingSlipOpen(true)}><Truck className="mr-2 size-4" />Romaneio de Envio</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="hidden bg-muted/50 p-0.5 rounded-lg border border-border/60 sm:flex">
              <Button
                variant={viewMode === "table" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2"
                onClick={() => setViewMode("table")}
                title="Visualização em Tabela"
              >
                <List className="size-4" />
              </Button>
              <Button
                variant={viewMode === "kanban" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2"
                onClick={() => setViewMode("kanban")}
                title="Visualização em Kanban"
              >
                <LayoutGrid className="size-4" />
              </Button>
            </div>
          </div>
        </div>

        <CardContent className="p-0">
          {viewMode === "kanban" ? (
            <div className="grid grid-cols-1 @[640px]:grid-cols-2 @[1100px]:grid-cols-5 gap-4 min-h-[500px] p-4 bg-muted/5">
              {Object.entries(kanbanBoard).map(([statusKey, col]) => (
                <div
                  key={statusKey}
                  className="flex flex-col gap-3 w-full bg-muted/20 rounded-xl p-3 border border-border/50"
                  onDragOver={handleDragOver}
                  onDrop={(e) => handleDrop(e, statusKey === "entregue" ? "entregue" : statusKey)}
                >
                  <div className="flex items-center justify-between px-1">
                    <h3 className="font-semibold text-sm">{col.title}</h3>
                    <Badge variant="secondary" className="text-xs">{col.items.length}</Badge>
                  </div>
                  <div className="flex flex-col gap-3 flex-1 overflow-y-auto">
                    {col.items.map(item => {
                      const { order: o, quantity, ids } = item;
                      const groupId = ids[0];
                      let guestMeta: { name?: string; phone?: string } | null = null;
                      if (o.pix_key && typeof o.pix_key === "string") {
                        if (o.pix_key.startsWith("GUEST:")) {
                          try { guestMeta = JSON.parse(o.pix_key.replace(/^GUEST:/, "")); } catch {}
                        } else if (o.pix_key.startsWith('{"manual_guest":true')) {
                          try { guestMeta = JSON.parse(o.pix_key); } catch {}
                        }
                      }
                      const cached = getCustomerFromCache(o.id) || getCustomerFromCache(o.user_id);
                      const displayName =
                        guestMeta?.name ||
                        (o.profiles?.name && o.profiles.name !== "Cliente" && o.profiles.name !== "Cliente cadastrado"
                          ? o.profiles.name
                          : cached?.name) ||
                        (o.profiles?.email ? o.profiles.email.split("@")[0] : null) ||
                        (guestMeta?.phone || o.profiles?.phone || cached?.phone ? `Cliente (${guestMeta?.phone || o.profiles?.phone || cached?.phone})` : "Cliente sem nome");

                      const clientPhone = guestMeta?.phone || o.profiles?.phone || cached?.phone;

                      return (
                        <div
                          key={groupId}
                          draggable
                          onDragStart={(e) => handleDragStart(e, item)}
                          className={`bg-card rounded-lg p-3 border shadow-sm cursor-grab active:cursor-grabbing hover:border-primary/50 transition-colors ${selectedOrders.has(groupId) ? 'border-primary ring-1 ring-primary' : 'border-border'}`}
                        >
                          <div className="flex items-start gap-2 mb-2 relative">
                            <div className="absolute -top-1 -right-1 z-10">
                              <Checkbox checked={selectedOrders.has(groupId)} onCheckedChange={() => toggleSelection(groupId)} />
                            </div>
                            <div className="size-10 shrink-0 rounded bg-muted border border-border overflow-hidden">
                               {(o.variant_image_url || o.products?.image_url) ? (
                                  <ProductThumbnail src={o.variant_image_url || o.products?.image_url || ""} alt={o.products?.model || ""} className="w-full h-full object-cover" />
                               ) : <Package className="size-4 m-auto mt-3 text-muted-foreground" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 mb-0.5">
                                {isOrderProntaEntrega(o) ? (
                                  <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[9px] px-1 py-0 h-3.5 gap-0.5">
                                    <Zap className="size-2.5 fill-current text-emerald-500" /> Pronta Entrega
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-muted-foreground border-border/80 text-[9px] px-1 py-0 h-3.5 gap-0.5">
                                    <Package className="size-2.5" /> Pré-venda
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs font-semibold leading-snug whitespace-normal break-words">{o.products?.model || "Miniatura"}{o.variant_name ? ` — ${o.variant_name}` : ""}</p>
                              <p className="text-[10px] text-muted-foreground mt-0.5 whitespace-normal break-words leading-tight">{displayName}</p>
                              {(o.products as any)?.sku && (
                                <div className="mt-0.5">
                                  <span className="inline-block text-[9px] font-mono text-muted-foreground bg-muted/60 px-1 py-0.2 rounded border border-border/40">
                                    SKU: {(o.products as any).sku}
                                  </span>
                                </div>
                              )}
                              {(o.products as any)?.observation && (
                                <p className="text-[10px] text-muted-foreground/85 italic whitespace-pre-wrap break-words mt-0.5">
                                  Obs: {(o.products as any).observation}
                                </p>
                              )}
                            </div>
                          </div>
                          <ReservationNextAction paymentStatus={o.payment_status} deliveryStatus={o.delivery_status} releaseDate={o.products?.release_date} onOpenDetails={(section) => openReservationDetails(item, section)} />
                          <div className="flex justify-between items-center mt-2 border-t border-border/40 pt-2">
                            <span className="text-xs font-semibold">{brl(Number(o.total_price) * quantity)}</span>
                            <div className="flex items-center gap-1">
                              {quantity > 1 && <Badge variant="outline" className="text-[9px] px-1 h-4">{quantity}x</Badge>}
                              {(clientPhone || storeSlug) && (
                                <OrderWhatsAppDropdown
                                  order={o}
                                  orderIds={item.ids}
                                  storeSlug={storeSlug}
                                  quantity={quantity}
                                  displayName={displayName}
                                  phone={clientPhone}
                                  variant="icon"
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {col.items.length === 0 && (
                      <div className="h-full flex items-center justify-center border-2 border-dashed border-border/50 rounded-lg p-4">
                        <p className="text-xs text-muted-foreground text-center">Arraste para cá</p>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <>
              {/* CARDS QUANDO A ÁREA DAS RESERVAS NÃO COMPORTA A TABELA */}
              <div ref={parentRef} className="h-[70dvh] min-w-0 overflow-x-hidden overflow-y-auto bg-muted/20 px-3 @[960px]:hidden print:hidden">
                <div
                  style={{
                    height: `${rowVirtualizer.getTotalSize() + 32}px`,
                    width: '100%',
                position: 'relative',
                    marginTop: '16px'
                  }}
                >
                  {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                    const item = rows[virtualRow.index];
                    const { order: o, quantity, ids } = item;
                    const groupId = ids[0];
                    let guestMeta: { name?: string; phone?: string } | null = null;
                    if (o.pix_key && typeof o.pix_key === "string") {
                      if (o.pix_key.startsWith("GUEST:")) {
                        try { guestMeta = JSON.parse(o.pix_key.replace(/^GUEST:/, "")); } catch {}
                      } else if (o.pix_key.startsWith('{"manual_guest":true')) {
                        try { guestMeta = JSON.parse(o.pix_key); } catch {}
                      }
                    }
                    const cached = getCustomerFromCache(o.id) || getCustomerFromCache(o.user_id);
                    const displayName =
                      guestMeta?.name ||
                      (o.profiles?.name && o.profiles.name !== "Cliente" && o.profiles.name !== "Cliente cadastrado"
                        ? o.profiles.name
                        : cached?.name) ||
                      (o.profiles?.email ? o.profiles.email.split("@")[0] : null) ||
                      (guestMeta?.phone || o.profiles?.phone || cached?.phone ? `Cliente (${guestMeta?.phone || o.profiles?.phone || cached?.phone})` : "Cliente sem nome");

                    const clientPhone = guestMeta?.phone || o.profiles?.phone || cached?.phone;

                    return (
                      <div
                        key={virtualRow.key}
                        data-index={virtualRow.index}
                        ref={rowVirtualizer.measureElement}
                        className="pb-4"
                        style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${virtualRow.start}px)` }}
                      >
                        <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-3 shadow-sm">
                        {/* Cliente e WhatsApp */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <Checkbox checked={selectedOrders.has(groupId)} onCheckedChange={() => toggleSelection(groupId)} className="mt-1 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <button type="button" onClick={() => openReservationDetails(item)} className="text-left font-semibold text-base whitespace-normal break-words leading-snug underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Ver detalhes da reserva de ${displayName}`}>{displayName}</button>
                              {o.profiles?.email && !guestMeta && (
                                <p className="text-xs text-muted-foreground break-all">{o.profiles.email}</p>
                              )}
                              <p className="text-[10px] text-muted-foreground/50 font-mono mt-0.5">#{groupId.slice(0, 8)}</p>
                            </div>
                          </div>

                        </div>


                        {/* Produto / Miniatura */}
                        <div className="flex items-start gap-3 rounded-xl bg-muted/30 p-2.5 border border-border/40">
                          <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-muted border border-border/50 mt-0.5">
                            {(o.variant_image_url || o.products?.image_url) ? (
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
                          <div className="min-w-0 flex-1">
                            <div className="text-xs text-muted-foreground uppercase font-semibold tracking-wide flex items-center gap-1.5 flex-wrap">
                              <span>{o.products?.brand}</span>
                              {isOrderProntaEntrega(o) ? (
                                <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-xs px-1.5 py-0.5 gap-1">
                                  <Zap className="size-2.5 fill-current text-emerald-500" /> Pronta Entrega
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-muted-foreground border-border/80 text-xs px-1.5 py-0.5 gap-1">
                                  <Package className="size-2.5" /> Pré-venda
                                </Badge>
                              )}
                              {quantity > 1 && (
                                <Badge variant="secondary" className="bg-primary/10 text-primary font-bold text-[10px] px-1.5 py-0 border-primary/20">
                                  {quantity}x
                                </Badge>
                              )}
                            </div>
                            <p className="font-semibold text-sm whitespace-normal break-words leading-snug mt-0.5">
                              {o.products?.model || "Miniatura"}{o.variant_name ? ` — ${o.variant_name}` : ""}
                            </p>
                            {(o.products as any)?.sku && (
                              <div className="mt-1">
                                <span className="inline-block text-[10px] font-mono text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded border border-border/40">
                                  SKU: {(o.products as any).sku}
                                </span>
                              </div>
                            )}
                            {(o.products as any)?.observation && (
                              <p className="text-xs text-muted-foreground/90 whitespace-pre-wrap break-words mt-1 italic">
                                Obs: {(o.products as any).observation}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Resumo financeiro e edição do sinal */}
                        <div className="grid grid-cols-2 gap-2 rounded-xl border border-border/40 bg-muted/20 p-3">
                          <div className="min-w-0">
                            <p className="text-xs text-muted-foreground">
                              Total {o.installment_count && o.installment_count > 1 ? `(${o.installment_count}x)` : ""}
                            </p>
                            <p className="mt-0.5 break-words text-base font-bold tabular-nums">
                              {brl(Number(o.total_price) * quantity)}
                            </p>
                          </div>
                          <div className="min-w-0 text-right">
                            <p className="text-xs text-muted-foreground">Saldo a pagar</p>
                            <p className="mt-0.5 break-words text-base font-bold text-primary tabular-nums">
                              {(() => {
                                if(o.payment_status === "quitado" || o.payment_status === "cancelado" || o.delivery_status === "cancelado") return brl(0);
                                const total = Number(o.total_price) * quantity;
                                const sinal = Number(o.down_payment) * quantity;
                                const paidInsts = (o.order_installments || []).filter((i: any) => i.status === "paid");
                                const totalPaidInsts = paidInsts.reduce((acc: number, curr: any) => acc + Number(curr.amount), 0);
                                return brl(Math.max(0, total - sinal - totalPaidInsts));
                              })()}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2"><PaymentBadge status={o.payment_status} /><DeliveryBadge status={o.delivery_status} />{o.payment_status === "aguardando_sinal" && o.reservation_expires_at && <Countdown expiresAt={o.reservation_expires_at} />}</div>
                        <ReservationNextAction hideDetails paymentStatus={o.payment_status} deliveryStatus={o.delivery_status} releaseDate={o.products?.release_date} onOpenDetails={(section) => openReservationDetails(item, section)} />
                        <details className="rounded-xl border border-border/40 p-3 group">
                          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">Mais opções da reserva<ChevronDown className="size-4 group-open:rotate-180" /></summary>
                          <div className="mt-3 space-y-3">
                          <OrderWhatsAppDropdown
                            order={o}
                            orderIds={item.ids}
                            storeSlug={storeSlug}
                            quantity={quantity}
                            displayName={displayName}
                            phone={clientPhone}
                            variant="badge"
                          />
                          {storeNfeEnabled && o.payment_status !== "cancelado" && o.delivery_status !== "cancelado" && (() => {
                            const nfeDoc = nfeDocByOrderId.get(o.id);
                            return (
                              <Button
                                type="button"
                                size="sm"
                                variant={nfeDoc?.status === "authorized" ? "secondary" : nfeDoc?.status === "rejected" ? "destructive" : "outline"}
                                className="h-8 text-xs gap-1.5"
                                onClick={() => setEmitNFeTarget(item)}
                              >
                                <FileText className="size-3.5" />
                                {nfeDoc?.status === "authorized"
                                  ? `NF-e #${nfeDoc.number ?? ""}`
                                  : nfeDoc?.status === "rejected"
                                    ? "Reenviar NF-e"
                                    : "Emitir NF-e"}
                              </Button>
                            );
                          })()}
                          <div className="col-span-2 border-t border-border/40 pt-2.5">
                            <label htmlFor={`mobile-signal-${groupId}`} className="mb-1.5 block text-xs font-medium text-muted-foreground">
                              Sinal por unidade
                            </label>
                            <div className="flex gap-2">
                              <Input
                                id={`mobile-signal-${groupId}`}
                                className="h-10 min-w-0 flex-1 text-sm tabular-nums"
                                type="number"
                                min="0"
                                step="0.01"
                                inputMode="decimal"
                                value={drafts[groupId] ?? String(o.down_payment)}
                                onChange={(e) => setDrafts({ ...drafts, [groupId]: e.target.value })}
                              />
                              <Button
                                variant="secondary"
                                className="h-10 shrink-0 px-4 text-xs font-semibold"
                                onClick={() => updateGroup(ids, { down_payment: Number(drafts[groupId] ?? o.down_payment) })}
                              >
                                Salvar sinal
                              </Button>
                            </div>
                          </div>
                        {/* Situação financeira e andamento do envio */}
                        {(() => {
                          const currentPaymentStatus = o.payment_status;
                          return (
                            <div className="space-y-3 rounded-xl border border-border/40 p-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <PaymentBadge status={currentPaymentStatus} />
                                <DeliveryBadge status={o.delivery_status} />
                                {currentPaymentStatus === "aguardando_sinal" && o.reservation_expires_at ? (
                                  <Countdown expiresAt={o.reservation_expires_at} />
                                ) : (currentPaymentStatus === "sem_sinal" || currentPaymentStatus === "pagar_na_chegada") && (o.products as any)?.release_date ? (
                                  <div className="text-right text-xs">
                                    <span className="block text-[11px] font-semibold text-purple-600 dark:text-purple-400">Pagar na chegada</span>
                                    <span className="font-mono text-[10px] text-muted-foreground">
                                      {new Date((o.products as any).release_date + "T00:00:00").toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" })}
                                    </span>
                                  </div>
                                ) : null}
                              </div>

                              <div className="grid grid-cols-2 gap-2">
                                <label className="min-w-0 text-[11px] font-medium text-muted-foreground">
                                  Pagamento
                                  <Select value={currentPaymentStatus} onValueChange={(v) => handlePaymentStatusChange(item, v)}>
                                    <SelectTrigger className="mt-1 h-10 w-full text-xs text-foreground">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="pronta_entrega">Pronta Entrega</SelectItem>
                                      <SelectItem value="sem_sinal">Sem sinal / Pagar na chegada</SelectItem>
                                      <SelectItem value="aguardando_sinal">Aguardando sinal</SelectItem>
                                      <SelectItem value="sinal_pago">Sinal pago</SelectItem>
                                      <SelectItem value="quitado">Quitado</SelectItem>
                                      <SelectItem value="cancelado">Cancelado</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </label>

                                <label className="min-w-0 text-[11px] font-medium text-muted-foreground">
                                  Envio
                                  <Select value={o.delivery_status} onValueChange={(v) => handleDeliveryStatusChange(item, v)}>
                                    <SelectTrigger className="mt-1 h-10 w-full text-xs text-foreground">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="pendente">Pendente</SelectItem>
                                      <SelectItem value="enviado">Enviado</SelectItem>
                                      <SelectItem value="em_transito">Em trânsito</SelectItem>
                                      <SelectItem value="entregue">Entregue</SelectItem>
                                      <SelectItem value="cancelado">Cancelado</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </label>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2">
                                <OrderInstallmentsDialog
                                  orderId={o.id}
                                  orderIds={ids}
                                  quantity={quantity}
                                  downPayment={Number(o.down_payment)}
                                  totalPrice={Number(o.total_price) * quantity}
                                  installmentCount={o.installment_count}
                                  customerName={guestMeta?.name || o.profiles?.name || "Cliente"}
                                  productName={`${o.products?.brand || ''} ${o.products?.model || ''}`}
                                />
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-10 gap-2 px-3 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                  title="Excluir reserva permanentemente"
                                  onClick={() => handleDeleteGroup(item)}
                                >
                                  <Trash2 className="size-4" />
                                  Excluir reserva
                                </Button>
                              </div>
                            </div>
                          );
                        })()}

                        {/* Código de Rastreio dos Correios (Mobile) */}
                        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-3">
                  <Truck className="size-4 text-primary shrink-0" />
                  <Input
                    className="h-10 min-w-[180px] flex-1 basis-[180px] text-sm font-mono"
                    placeholder="Código de rastreio"
                    value={trackingDrafts[groupId] ?? o.tracking_code ?? ""}
                    onChange={(e) => setTrackingDrafts({ ...trackingDrafts, [groupId]: e.target.value })}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-10 flex-1 px-4 text-xs font-semibold sm:flex-none"
                    onClick={() => handleTrackingSave(ids, trackingDrafts[groupId] ?? o.tracking_code ?? "")}
                  >
                    Salvar
                  </Button>
                  {o.tracking_code && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="size-10 p-0 text-primary hover:bg-primary/10"
                        title="Atualizar rastreio automaticamente"
                        onClick={() => handleTrackingUpdate(o.id, o.tracking_code!, o.delivery_status)}
                        disabled={trackingUpdating.has(o.id)}
                      >
                        {trackingUpdating.has(o.id) ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="size-3.5" />
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="size-10 p-0 text-muted-foreground hover:text-primary hover:bg-primary/10"
                        title="Abrir no site oficial dos Correios"
                        asChild
                      >
                        <a
                          href={`https://rastreamento.correios.com.br/app/index.php?codigo=${encodeURIComponent(o.tracking_code)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                      </Button>
                    </>
                  )}
                </div>
                          </div>
                        </details>
              </div>
              </div>
            );
          })}
          </div>

          {rows.length === 0 && (
            <p className="p-8 text-center text-sm text-muted-foreground">Nenhuma reserva encontrada.</p>
          )}
        </div>

        {/* TABELA QUANDO A ÁREA DAS RESERVAS TEM AO MENOS 960 PX */}
        <div className="hidden @[960px]:block [&>div]:overflow-visible print:block print:overflow-visible">
          <Table className="w-full text-xs print:w-full">
            <TableHeader>
              <TableRow className="print:border-b-2">
                <TableHead className="w-8 px-2 text-center no-print">
                  <Checkbox
                    checked={rows.length > 0 && selectedOrders.size === rows.length}
                    onCheckedChange={toggleAllSelection}
                  />
                </TableHead>
                <TableHead className="w-[130px] min-w-[110px] max-w-[140px] px-2 whitespace-normal">Cliente</TableHead>
                <TableHead className="min-w-[170px] max-w-[250px] px-2 whitespace-normal">Miniatura</TableHead>
                <TableHead className="w-[75px] px-2 text-right whitespace-nowrap">Total</TableHead>
                <TableHead className="w-[95px] px-2 text-center whitespace-nowrap">Sinal (un.)</TableHead>
                <TableHead className="w-[85px] px-2 text-right whitespace-nowrap">Saldo</TableHead>
                <TableHead className="w-[165px] min-w-[155px] max-w-[175px] px-2 whitespace-normal">Status & Rastreio</TableHead>
                <TableHead className="w-[75px] px-2 text-center whitespace-nowrap">Prazo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((item) => {
                const { order: o, quantity, ids } = item;
                const groupId = ids[0];
                let guestMeta: { name?: string; phone?: string } | null = null;
                if (o.pix_key && typeof o.pix_key === "string") {
                  if (o.pix_key.startsWith("GUEST:")) {
                    try { guestMeta = JSON.parse(o.pix_key.replace(/^GUEST:/, "")); } catch {}
                  } else if (o.pix_key.startsWith('{"manual_guest":true')) {
                    try { guestMeta = JSON.parse(o.pix_key); } catch {}
                  }
                }
                const cached = getCustomerFromCache(o.id) || getCustomerFromCache(o.user_id);
                const displayName =
                  guestMeta?.name ||
                  (o.profiles?.name && o.profiles.name !== "Cliente" && o.profiles.name !== "Cliente cadastrado"
                    ? o.profiles.name
                    : cached?.name) ||
                  (o.profiles?.email ? o.profiles.email.split("@")[0] : null) ||
                  (guestMeta?.phone || o.profiles?.phone || cached?.phone ? `Cliente (${guestMeta?.phone || o.profiles?.phone || cached?.phone})` : "Cliente sem nome");

                const clientPhone = guestMeta?.phone || o.profiles?.phone || cached?.phone;
                const currentPaymentStatus = o.payment_status;

                return (
                  <TableRow key={groupId} data-state={selectedOrders.has(groupId) ? "selected" : undefined} className="print:break-inside-avoid">
                    <TableCell className="no-print align-top py-2.5 px-2 text-center">
                      <Checkbox
                        checked={selectedOrders.has(groupId)}
                        onCheckedChange={() => toggleSelection(groupId)}
                      />
                    </TableCell>
                    <TableCell className="w-[130px] min-w-[110px] max-w-[140px] align-top py-2.5 px-2">
                      <p className="font-semibold text-xs whitespace-normal break-words leading-tight">{displayName}</p>
                      {o.profiles?.email && !guestMeta && (
                        <p className="text-[10px] text-muted-foreground break-all leading-tight mt-0.5">{o.profiles.email}</p>
                      )}
                      <div className="mt-1 no-print">
                        <OrderWhatsAppDropdown
                          order={o}
                          orderIds={item.ids}
                          storeSlug={storeSlug}
                          quantity={quantity}
                          displayName={displayName}
                          phone={clientPhone}
                          variant="badge"
                        />
                      </div>
                      <ReservationNextAction paymentStatus={o.payment_status} deliveryStatus={o.delivery_status} releaseDate={o.products?.release_date} onOpenDetails={(section) => openReservationDetails(item, section)} />
                      {storeNfeEnabled && o.payment_status !== "cancelado" && o.delivery_status !== "cancelado" && (() => {
                        const nfeDoc = nfeDocByOrderId.get(o.id);
                        return (
                          <Button
                            type="button"
                            size="sm"
                            variant={nfeDoc?.status === "authorized" ? "secondary" : nfeDoc?.status === "rejected" ? "destructive" : "outline"}
                            className="mt-1 h-6 px-2 text-[10px] gap-1"
                            onClick={() => setEmitNFeTarget(item)}
                          >
                            <FileText className="size-3" />
                            {nfeDoc?.status === "authorized"
                              ? `NF-e #${nfeDoc.number ?? ""}`
                              : nfeDoc?.status === "rejected"
                                ? "Reenviar NF-e"
                                : "Emitir NF-e"}
                          </Button>
                        );
                      })()}
                      <p className="text-[9px] text-muted-foreground/50 font-mono mt-0.5">#{groupId.slice(0, 8)}</p>
                    </TableCell>
                    <TableCell className="min-w-[170px] max-w-[250px] align-top py-2.5 px-2">
                      <div className="flex items-start gap-2">
                        <div className="size-9 shrink-0 overflow-hidden rounded-md bg-muted border border-border/50 mt-0.5">
                          {(o.variant_image_url || o.products?.image_url) ? (
                            <ProductThumbnail
                              src={o.variant_image_url || o.products?.image_url || ""}
                              alt={o.products?.model || "Miniatura"}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-muted-foreground">
                              <Package className="size-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-xs whitespace-normal break-words leading-tight">
                            {o.products?.model || "Miniatura"}{o.variant_name ? ` — ${o.variant_name}` : ""}
                          </p>
                          <div className="text-[10px] text-muted-foreground uppercase tracking-wide flex items-center gap-1 flex-wrap mt-0.5">
                            <span>{o.products?.brand}</span>
                            {isOrderProntaEntrega(o) ? (
                              <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[8px] px-1 py-0 h-3.5 gap-0.5">
                                <Zap className="size-2 fill-current text-emerald-500" /> Pronta
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-muted-foreground border-border/80 text-[8px] px-1 py-0 h-3.5 gap-0.5">
                                <Package className="size-2" /> Pré-venda
                              </Badge>
                            )}
                            {quantity > 1 && (
                              <Badge variant="secondary" className="bg-primary/10 text-primary font-bold text-[9px] px-1 py-0 border-primary/20">
                                {quantity}x
                              </Badge>
                            )}
                          </div>
                          {(o.products as any)?.sku && (
                            <div className="mt-0.5">
                              <span className="inline-block text-[9px] font-mono text-muted-foreground bg-muted/60 px-1 py-0.2 rounded border border-border/40">
                                SKU: {(o.products as any).sku}
                              </span>
                            </div>
                          )}
                          {(o.products as any)?.observation && (
                            <p className="text-[10px] text-muted-foreground/85 whitespace-pre-wrap break-words italic mt-0.5">
                              Obs: {(o.products as any).observation}
                            </p>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="w-[75px] align-top py-2.5 px-2 text-right whitespace-nowrap">
                      <span className="font-semibold text-xs">{brl(Number(o.total_price) * quantity)}</span>
                      {quantity > 1 && <span className="block text-[9px] text-muted-foreground font-mono">({quantity}x {brl(Number(o.total_price))})</span>}
                    </TableCell>
                    <TableCell className="w-[95px] align-top py-2.5 px-2 text-center">
                      <div className="flex items-center justify-center gap-1 no-print">
                        <Input
                          className="h-7 w-14 text-xs font-mono px-1 text-center"
                          type="number"
                          min="0"
                          step="0.01"
                          value={drafts[groupId] ?? String(o.down_payment)}
                          onChange={(e) => setDrafts({ ...drafts, [groupId]: e.target.value })}
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 px-1.5 text-xs font-semibold"
                          onClick={() =>
                            updateGroup(ids, { down_payment: Number(drafts[groupId] ?? o.down_payment) })
                          }
                        >
                          OK
                        </Button>
                      </div>
                      <div className="hidden print:block text-xs font-medium">
                        {brl(Number(o.down_payment))} (un.)
                      </div>
                    </TableCell>
                    <TableCell className="w-[85px] align-top py-2.5 px-2 text-right">
                      <div className="flex flex-col gap-1 items-end">
                        <span className="font-bold text-xs text-primary whitespace-nowrap">
                          {(() => {
                            if(o.payment_status === "quitado" || o.payment_status === "cancelado" || o.delivery_status === "cancelado") return brl(0);
                            const total = Number(o.total_price) * quantity;
                            const sinal = Number(o.down_payment) * quantity;
                            const paidInsts = (o.order_installments || []).filter((i: any) => i.status === "paid");
                            const totalPaidInsts = paidInsts.reduce((acc: number, curr: any) => acc + Number(curr.amount), 0);
                            const saldo = Math.max(0, total - sinal - totalPaidInsts);
                            return brl(saldo);
                          })()}
                        </span>
                        <div className="no-print">
                          <OrderInstallmentsDialog
                            orderId={o.id}
                            orderIds={ids}
                            quantity={quantity}
                            downPayment={Number(o.down_payment)}
                            totalPrice={Number(o.total_price) * quantity}
                            installmentCount={o.installment_count}
                            customerName={guestMeta?.name || o.profiles?.name || "Cliente"}
                            productName={`${o.products?.brand || ''} ${o.products?.model || ''}`}
                          />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="w-[165px] min-w-[155px] max-w-[175px] align-top py-2.5 px-2">
                      <div className="flex flex-col gap-1.5 w-full">
                        <PaymentBadge status={currentPaymentStatus} />
                                <DeliveryBadge status={o.delivery_status} />
                        <div className="no-print flex flex-col gap-1">
                          <Select
                            value={currentPaymentStatus}
                            onValueChange={(v) => handlePaymentStatusChange(item, v)}
                          >
                            <SelectTrigger className="h-6 text-[11px] w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pronta_entrega">Pronta Entrega</SelectItem>
                              <SelectItem value="sem_sinal">Sem sinal / Pagar na chegada</SelectItem>
                              <SelectItem value="aguardando_sinal">Aguardando sinal</SelectItem>
                              <SelectItem value="sinal_pago">Sinal pago</SelectItem>
                              <SelectItem value="quitado">Quitado</SelectItem>
                              <SelectItem value="cancelado">Cancelado</SelectItem>
                            </SelectContent>
                          </Select>
                          <Select
                            value={o.delivery_status}
                            onValueChange={(v) => handleDeliveryStatusChange(item, v)}
                          >
                            <SelectTrigger className="h-6 text-[11px] w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pendente">Pendente</SelectItem>
                              <SelectItem value="enviado">Enviado</SelectItem>
                                      <SelectItem value="em_transito">Em trânsito</SelectItem>
                              <SelectItem value="entregue">Entregue</SelectItem>
                              <SelectItem value="cancelado">Cancelado</SelectItem>
                            </SelectContent>
                          </Select>
                          {/* Campo de Rastreio integrado */}
                          <div className="flex items-center gap-1 mt-0.5">
                            <Input
                              className="h-6 text-[10px] font-mono px-1.5 flex-1 min-w-0"
                              placeholder="Cód. Rastreio"
                              value={trackingDrafts[groupId] ?? o.tracking_code ?? ""}
                              onChange={(e) => setTrackingDrafts({ ...trackingDrafts, [groupId]: e.target.value })}
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              className="h-6 px-1.5 text-[10px] font-semibold shrink-0"
                              title="Salvar rastreio"
                              onClick={() => handleTrackingSave(ids, trackingDrafts[groupId] ?? o.tracking_code ?? "")}
                            >
                              OK
                            </Button>
                            {o.tracking_code && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 w-6 p-0 text-primary hover:bg-primary/10 shrink-0"
                                  title="Atualizar rastreio automaticamente"
                                  onClick={() => handleTrackingUpdate(o.id, o.tracking_code!, o.delivery_status)}
                                  disabled={trackingUpdating.has(o.id)}
                                >
                                  {trackingUpdating.has(o.id) ? (
                                    <Loader2 className="size-3 animate-spin" />
                                  ) : (
                                    <RefreshCw className="size-3" />
                                  )}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 w-6 p-0 text-muted-foreground hover:text-primary hover:bg-primary/10 shrink-0"
                                  title="Abrir no site oficial dos Correios"
                                  asChild
                                >
                                  <a
                                    href={`https://rastreamento.correios.com.br/app/index.php?codigo=${encodeURIComponent(o.tracking_code)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    <ExternalLink className="size-3" />
                                  </a>
                                </Button>
                              </>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                              title="Excluir reserva"
                              onClick={() => handleDeleteGroup(item)}
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        </div>
                        {o.tracking_code && (
                          <a
                            href={`https://rastreamento.correios.com.br/app/index.php?codigo=${encodeURIComponent(o.tracking_code)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline font-mono"
                            title="Rastrear nos Correios"
                          >
                            <span className="truncate max-w-[130px]">{o.tracking_code}</span>
                            <ExternalLink className="size-2.5 shrink-0" />
                          </a>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="w-[75px] align-top py-2.5 px-2 text-center">
                      {currentPaymentStatus === "aguardando_sinal" && o.reservation_expires_at ? (
                        <Countdown expiresAt={o.reservation_expires_at} />
                      ) : (currentPaymentStatus === "sem_sinal" || currentPaymentStatus === "pagar_na_chegada") && (o.products as any)?.release_date ? (
                        <div className="flex flex-col text-[11px]">
                          <span className="font-semibold text-purple-600 dark:text-purple-400">Na chegada</span>
                          <span className="text-muted-foreground font-mono text-[10px]">
                            {new Date((o.products as any).release_date + "T00:00:00").toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" })}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                    Nenhuma reserva ainda.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        </>
        )}
        {/* BARRA DE PAGINAÇÃO COMPLETA & SELEÇÃO DE ITENS POR PÁGINA */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border/60 px-4 py-3 text-xs bg-muted/10 no-print">
          <div className="flex items-center gap-2 text-muted-foreground flex-wrap justify-center sm:justify-start">
            <span>
              {isOrdersFetching && <Loader2 className="mr-1.5 inline size-3 animate-spin" aria-hidden="true" />}
              Mostrando <strong className="text-foreground">{startRow}</strong>–<strong className="text-foreground">{endRow}</strong> de{" "}
              <strong className="text-foreground">{totalReservations}</strong>
              {!isAllPages && pages > 1 && ` (Pág. ${safePage + 1}/${pages})`}
            </span>
            <span className="text-border/80">|</span>
            <div className="flex items-center gap-1">
              <span className="text-[11px]">Por pág:</span>
              {PAGE_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setPageSize(opt);
                    setPage(0);
                  }}
                  className={`min-h-8 min-w-8 rounded px-2 text-[11px] font-semibold transition-all ${
                    pageSize === opt
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "bg-muted/40 hover:bg-muted text-muted-foreground"
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {!isAllPages && pages > 1 && (
            <div className="flex w-full items-center gap-2 sm:w-auto sm:gap-1">
              <Button
                size="sm"
                variant="outline"
                className="hidden size-9 p-0 sm:inline-flex"
                disabled={safePage === 0}
                onClick={() => setPage(0)}
                title="Primeira página"
              >
                <ChevronsLeft className="size-3.5" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-10 flex-1 gap-1 px-4 text-xs sm:h-9 sm:flex-none"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="size-3" />
                <span>Anterior</span>
              </Button>

              {/* Botões numerados com elipses inteligentes */}
              {Array.from({ length: pages }).map((_, i) => {
                const pageNum = i + 1;
                const isCurrent = safePage === i;
                if (
                  pageNum === 1 ||
                  pageNum === pages ||
                  (pageNum >= safePage && pageNum <= safePage + 2)
                ) {
                  return (
                    <Button
                      key={pageNum}
                      size="sm"
                      variant={isCurrent ? "default" : "outline"}
                      className={`hidden size-9 p-0 text-xs font-semibold sm:inline-flex ${
                        isCurrent ? "shadow-xs scale-105" : "bg-background/80"
                      }`}
                      onClick={() => setPage(i)}
                    >
                      {pageNum}
                    </Button>
                  );
                }
                if (pageNum === safePage - 1 || pageNum === safePage + 3) {
                  return (
                    <span key={pageNum} className="hidden px-0.5 text-xs text-muted-foreground sm:inline">
                      ...
                    </span>
                  );
                }
                return null;
              })}

              <Button
                size="sm"
                variant="outline"
                className="h-10 flex-1 gap-1 px-4 text-xs sm:h-9 sm:flex-none"
                disabled={safePage >= pages - 1}
                onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
              >
                <span>Próxima</span>
                <ChevronRight className="size-3" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="hidden size-9 p-0 sm:inline-flex"
                disabled={safePage >= pages - 1}
                onClick={() => setPage(pages - 1)}
                title="Última página"
              >
                <ChevronsRight className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      </CardContent>

      {detailsGroup && (
        <SellerOrderDetailsDialog
          initialSection={detailsSection}
          group={detailsGroup}
          storeColor={storeColor}
          onClose={() => setDetailsGroup(null)}
          onPaymentChange={handlePaymentStatusChange}
          onDeliveryChange={handleDeliveryStatusChange}
          nfeDoc={nfeDocByOrderId.get(detailsGroup.order.id) ?? null}
          onEmitNFe={
            storeNfeEnabled && detailsGroup.order.payment_status !== "cancelado" && detailsGroup.order.delivery_status !== "cancelado"
              ? (grp) => {
                  setDetailsGroup(null);
                  setEmitNFeTarget(grp as GroupedOrderRow);
                }
              : undefined
          }
        />
      )}

      {storeId && (
        <EmitNFeDialog
          open={Boolean(emitNFeTarget)}
          onOpenChange={(open) => { if (!open) setEmitNFeTarget(null); }}
          storeId={storeId}
          order={emitNFeTarget ? emitNFeTarget.order : null}
          quantity={emitNFeTarget?.quantity ?? 1}
        />
      )}

      {storeId && (
        <ManualReservationDialog
          storeId={storeId}
          storeColor={storeColor}
          products={products}
          open={manualDialogOpen}
          onClose={() => setManualDialogOpen(false)}
        />
      )}

      {/* FLOATING ACTION BAR FOR BULK ACTIONS */}
      {selectedOrders.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 animate-in slide-in-from-bottom-5 fade-in duration-300">
          <div className="bg-foreground text-background px-4 py-3 rounded-full shadow-2xl border border-border/10 flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-background/20 text-xs font-bold text-background">
                {selectedOrders.size}
              </span>
              <span className="text-sm font-medium">selecionadas</span>
            </div>
            <div className="w-px h-6 bg-background/20" />
            <div className="flex items-center gap-2">
              <Select onValueChange={(v) => handleBulkStatus("payment", v)}>
                <SelectTrigger className="h-8 w-[140px] bg-background text-foreground border-transparent text-xs">
                  <SelectValue placeholder="Status Pag..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="sinal_pago">Sinal pago</SelectItem>
                  <SelectItem value="quitado">Quitado</SelectItem>
                  <SelectItem value="aguardando_sinal">Aguardando sinal</SelectItem>
                </SelectContent>
              </Select>
              <Select onValueChange={(v) => handleBulkStatus("delivery", v)}>
                <SelectTrigger className="h-8 w-[140px] bg-background text-foreground border-transparent text-xs">
                  <SelectValue placeholder="Status Envio..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="enviado">Enviado</SelectItem>
                                      <SelectItem value="em_transito">Em trânsito</SelectItem>
                  <SelectItem value="entregue">Entregue</SelectItem>
                </SelectContent>
              </Select>
              <Button
                variant="destructive"
                size="sm"
                className="h-8 gap-1.5 text-xs bg-red-600 hover:bg-red-700 text-white font-medium"
                onClick={handleBulkDelete}
              >
                <Trash2 className="size-3.5" />
                Excluir ({selectedOrders.size})
              </Button>
            </div>
            <Button variant="ghost" size="icon" className="h-8 w-8 text-background hover:bg-background/20 hover:text-background" onClick={() => setSelectedOrders(new Set())}>
              <XCircle className="size-5" />
            </Button>
          </div>
        </div>
      )}

      {storeId && <ProductBuyersDialog open={productBuyersOpen} onOpenChange={setProductBuyersOpen} storeId={storeId} />}
      <PackingSlipDialog
        open={packingSlipOpen}
        onOpenChange={setPackingSlipOpen}
        orders={packingSlipOrders}
        storeName={storeName || "Minha Loja"}
      />

    </Card>
      <AlertDialog
        open={Boolean(pendingStatusChange)}
        onOpenChange={(open) => { if (!open) setPendingStatusChange(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingStatusChange?.kind === 'payment' ? 'Confirmar situação financeira?' : 'Confirmar status do envio?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingStatusChange?.item && (
                <span className="mb-2 block font-medium text-foreground">
                  {pendingStatusChange.item.order.products?.brand} {pendingStatusChange.item.order.products?.model}
                  {' · '}{pendingStatusChange.item.quantity} {pendingStatusChange.item.quantity === 1 ? 'unidade' : 'unidades'}
                </span>
              )}
              {pendingStatusChange && !pendingStatusChange.item && (
                <span className="mb-2 block font-medium text-foreground">
                  {pendingStatusChange.selectedCount} reservas selecionadas
                </span>
              )}
              A alteração será aplicada para <strong>
                {pendingStatusChange?.kind === 'payment'
                  ? PAYMENT_STATUS_LABELS[pendingStatusChange.newStatus] || pendingStatusChange.newStatus
                  : DELIVERY_STATUS_LABELS[pendingStatusChange?.newStatus || ''] || pendingStatusChange?.newStatus}
              </strong>.
              {pendingStatusChange?.kind === 'payment' && pendingStatusChange.newStatus === 'quitado' && (
                <span className="mt-2 block">Isso registra o pagamento integral e marca parcelas pendentes como pagas. Confirme somente após verificar o recebimento.</span>
              )}
              {pendingStatusChange?.kind === 'payment' && pendingStatusChange.newStatus === 'sinal_pago' && (
                <span className="mt-2 block">Isso registra o recebimento do sinal. Confirme somente após verificar o pagamento.</span>
              )}
              {pendingStatusChange?.newStatus === 'cancelado' && (
                <span className="mt-2 block text-destructive">O cancelamento pode devolver unidades ao estoque e remover parcelas pendentes.</span>
              )}
              {pendingStatusChange?.kind === 'delivery' && pendingStatusChange.newStatus === 'entregue' && (
                <span className="mt-2 block">A reserva será marcada como entregue e poderá sair da lista de envios pendentes.</span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction
              className={pendingStatusChange?.newStatus === 'cancelado' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : ''}
              onClick={(event) => { event.preventDefault(); void confirmStatusChange(); }}
            >
              Confirmar alteração
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
