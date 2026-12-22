import { ProductVariantSelector } from "@/components/store/ProductVariantSelector";
import { getColorVariants, getVariantPricingProduct } from "@/lib/productVariants";
import { type CSSProperties, useEffect, useState, useMemo, useRef } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Clock, Package, Share2, ArrowLeft, Store as StoreIcon, CreditCard, ShoppingBag, Zap, Minus, Plus, Info, ChevronLeft, ChevronRight, ZoomIn, Loader2, Tag } from "lucide-react";
import { toast } from "sonner";
import { createServerFn } from "@tanstack/react-start";
import { AppHeader } from "@/components/AppHeader";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppFooter } from "@/components/AppFooter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { brl, formatDeadlineHours, getInstallmentOptions, getProductBulkDiscountInfo, getProductInstallmentInfo, getProductSignalAmount, hasNoSignalRequirement, isProntaEntrega } from "@/lib/format";
import { formatStockRemaining } from "@/lib/stock";
import { useSession } from "@/lib/session";
import { joinWaitlist, checkoutCart, reservationErrorMessage } from "@/lib/reservations";
import { notifySellerNewOrderServer } from "@/lib/push";
import { useCartStore } from "@/lib/cart";
import { getSubdomain, getStoreFullUrl } from "@/lib/subdomain";
import { getProductBadge, getReadableTextColor } from "@/lib/storeCustomizations";
import { BrandMiniaturesMarquee } from "@/components/store/BrandMiniaturesMarquee";
import { getProductImageUrls } from "@/lib/imageUrls";
import { fetchStorePaymentConfig } from "@/lib/orderPayment";

const fetchProductBySlugs = createServerFn({ method: "GET" })
  .validator((d: { slug: string; itemSlug: string }) => d)
  .handler(async ({ data }) => {
    let { data: product } = await supabase
      .from("products")
      .select("*, stores!inner(id, owner_id, name, slug, primary_color, whatsapp_number, contact_email, contact_instagram, logo_url, favicon_url)")
      .eq("slug", data.itemSlug)
      .eq("stores.slug", data.slug)
      .maybeSingle();

    if (!product) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.itemSlug);
      if (isUuid) {
        const { data: fallbackProduct } = await supabase
          .from("products")
          .select("*, stores(id, owner_id, name, slug, primary_color, whatsapp_number, contact_email, contact_instagram, logo_url, favicon_url)")
          .eq("id", data.itemSlug)
          .maybeSingle();
        product = fallbackProduct;
      }
    }
    return product;
  });

export const Route = createFileRoute("/loja/$slug/$itemSlug")({
  loader: async ({ params }) => {
    const product = await fetchProductBySlugs({ data: { slug: params.slug, itemSlug: params.itemSlug } });
    return { product };
  },
  head: ({ loaderData, params }) => {
    const product = loaderData?.product;
    const store = (product as any)?.stores;
    const title = product ? `${product.model} (${product.brand}) — ${store?.name || "Vendas 1:64"}` : "Pré-venda de miniatura — Vendas 1:64";
    const desc = product
      ? `Pré-venda de ${product.brand} ${product.model} por ${brl(product.price)}. Garanta sua unidade na loja ${store?.name || params.slug}!`
      : "Detalhes da pré-venda: preço, unidades disponíveis, prazo do sinal e reserva.";
    const img = product?.image_url || store?.logo_url || store?.favicon_url || "https://vendas164.com.br/og-image.jpg";
    const favicon = store?.favicon_url || store?.logo_url || undefined;
    const pageUrl = `https://vendas164.com.br/loja/${params.slug}/${params.itemSlug}`;

    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:image", content: img },
        { property: "og:type", content: "product" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: desc },
        { name: "twitter:image", content: img },
      ],
      links: [
        ...(favicon ? [{ rel: "icon", href: favicon }] : []),
        { rel: "canonical", href: pageUrl },
      ],
      scripts: [
        ...(product
          ? [
              {
                type: "application/ld+json",
                children: JSON.stringify({
                  "@context": "https://schema.org",
                  "@type": "Product",
                  "name": `${product.brand ? `${product.brand} ` : ""}${product.model}`,
                  "description": desc,
                  ...(img ? { "image": [img] } : {}),
                  ...(product.brand ? { "brand": { "@type": "Brand", "name": product.brand } } : {}),
                  ...((product as any).sku ? { "sku": (product as any).sku } : {}),
                  "offers": {
                    "@type": "Offer",
                    "url": pageUrl,
                    "priceCurrency": "BRL",
                    "price": Number(product.price).toFixed(2),
                    "availability": product.is_open && product.stock > 0
                      ? "https://schema.org/InStock"
                      : "https://schema.org/OutOfStock",
                    "seller": {
                      "@type": "Organization",
                      "name": store?.name || params.slug,
                    },
                  },
                }),
              },
              {
                type: "application/ld+json",
                children: JSON.stringify({
                  "@context": "https://schema.org",
                  "@type": "BreadcrumbList",
                  "itemListElement": [
                    {
                      "@type": "ListItem",
                      "position": 1,
                      "name": "Início",
                      "item": "https://vendas164.com.br/",
                    },
                    {
                      "@type": "ListItem",
                      "position": 2,
                      "name": store?.name || params.slug,
                      "item": `https://vendas164.com.br/loja/${params.slug}`,
                    },
                    {
                      "@type": "ListItem",
                      "position": 3,
                      "name": product.model,
                      "item": pageUrl,
                    },
                  ],
                }),
              },
            ]
          : []),
      ],
    };
  },
  component: ProductPage,
});

function ProductPage() {
  return (
    <ErrorBoundary>
      <ProductView />
    </ErrorBoundary>
  );
}

export function ProductView({ slug: slugProp, itemSlug: itemSlugProp }: { slug?: string; itemSlug?: string } = {}) {
  let paramsFromRoute: { slug?: string; itemSlug?: string; id?: string } = {};
  try {
    paramsFromRoute = Route.useParams();
  } catch {}

  const currentSubdomain = getSubdomain();
  const slug = slugProp || paramsFromRoute?.slug || currentSubdomain || "";
  const itemSlug = itemSlugProp || paramsFromRoute?.itemSlug || paramsFromRoute?.id || "";
  const { user } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [quantity, setQuantity] = useState<number>(1);
  const [selectedInstallment, setSelectedInstallment] = useState<number>(1);
  const [reserving, setReserving] = useState<boolean>(false);
  const [buyingNow, setBuyingNow] = useState<boolean>(false);
  const buyNowLockRef = useRef(false);
  const [selectedImageIndex, setSelectedImageIndex] = useState<number>(0);
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);
  const cart = useCartStore();

  const { data: product, isLoading } = useQuery({
    queryKey: ["product", slug, itemSlug],
    staleTime: 2 * 60 * 1000,
    retry: 2,
    queryFn: async () => {
      // Tenta buscar por slug primeiro.
      let query = supabase
        .from("products")
        .select("*, stores!inner(id, owner_id, name, slug, primary_color, logo_url, favicon_url, whatsapp_number, contact_email, contact_instagram)")
        .eq("slug", itemSlug);

      if (slug) {
        query = query.eq("stores.slug", slug);
      }

      let { data, error } = await query.maybeSingle();

      if (!data) {
         const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(itemSlug);
         if (isUuid) {
           const { data: fallbackData } = await supabase
            .from("products")
            .select("*, stores(id, owner_id, name, slug, primary_color, logo_url, favicon_url, whatsapp_number, contact_email, contact_instagram)")
            .eq("id", itemSlug)
            .maybeSingle();
           data = fallbackData;
         }
      }
      
      if (error && !data) throw error;
      return data;
    },
  });

  const { data: waitlistData } = useQuery({
    queryKey: ["waitlist", product?.id],
    staleTime: 30 * 1000,
    retry: 2,
    enabled: !!product?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("waitlist")
        .select("user_id")
        .eq("product_id", product!.id)
        .order("created_at", { ascending: true });
      return data || [];
    },
  });

  const variants = getColorVariants(product);
  const selectedVariant = variants.find(v => v.id === selectedVariantId);
  const pricingProduct = product ? getVariantPricingProduct(product, selectedVariant) : product;
  const availableStock = variants.length ? selectedVariant?.stock ?? 0 : product?.stock ?? 0;
  const needsColor = variants.length > 0 && !selectedVariant;

  const waitlistCount = waitlistData?.length || 0;
  const userWaitlistIndex = user && waitlistData ? waitlistData.findIndex(w => w.user_id === user.id) : -1;
  const isOnWaitlist = userWaitlistIndex !== -1;
  
  const isEligibleToBuyWaitlist = 
    (product && product.stock > waitlistCount) || 
    (isOnWaitlist && product && userWaitlistIndex < product.stock);

  const isPronta = isProntaEntrega(product);
  const hasNoSignal = hasNoSignalRequirement(pricingProduct);
  const signalInfo = getProductSignalAmount(pricingProduct, quantity);
  const themeColor = product?.stores?.primary_color || "#e11d48";
  const themeTextColor = getReadableTextColor(themeColor);
  const images = useMemo(() => getProductImageUrls(selectedVariant?.image_url || product?.image_url), [selectedVariant?.image_url, product?.image_url]);
  const activeImage = images[selectedImageIndex] || images[0] || product?.image_url;
  const customBadge = product ? getProductBadge(product.id, (product as any).custom_badge) : "";

  useEffect(() => {
    if (!lightboxOpen || images.length <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") setSelectedImageIndex((i) => Math.max(0, i - 1));
      if (event.key === "ArrowRight") setSelectedImageIndex((i) => Math.min(images.length - 1, i + 1));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, images.length]);

  // Cálculo de parcelamento e total com base no produto e quantidade selecionada
  const installmentOptions = getInstallmentOptions(pricingProduct, quantity);
  const chosenInstallmentObj = installmentOptions.find((o) => o.value === selectedInstallment) ?? installmentOptions[0];
  const totalPriceCalculated = chosenInstallmentObj.totalPrice;
  const unitPriceForChosenOption = totalPriceCalculated / Math.max(1, quantity);
  const downPaymentToPay = hasNoSignal ? 0 : Math.min(totalPriceCalculated, signalInfo.amount);
  const remainingBalanceCalculated = Math.max(0, totalPriceCalculated - downPaymentToPay);
  const installmentValCalculated = selectedInstallment > 1 ? totalPriceCalculated / selectedInstallment : totalPriceCalculated;
  const bulkDiscount = getProductBulkDiscountInfo(pricingProduct, quantity);
  const maxQuantity = Math.min(availableStock, 100);
  const regularTotalForChosenOption = bulkDiscount?.isApplied
    ? (getInstallmentOptions({
        ...pricingProduct,
        bulk_discount_threshold: null,
        bulk_discount_price: null,
        bulk_has_installment_surcharge: false,
        bulk_installment_price: null,
      }, quantity).find((o) => o.value === selectedInstallment)?.totalPrice ?? null)
    : null;
  const appliedBulkSavings =
    regularTotalForChosenOption != null && regularTotalForChosenOption > totalPriceCalculated
      ? Math.round((regularTotalForChosenOption - totalPriceCalculated) * 100) / 100
      : 0;

  async function handleReserve() {
    if (!product) return;
    if (needsColor && product.stock > 0) return toast.error("Escolha as opções antes de adicionar ao carrinho.");
    if (selectedVariant && product.stock > 0 && availableStock <= 0) return toast.error("Esta cor está esgotada. Escolha outra cor.");
    if (!user) {
      navigate({ to: "/auth", search: { produto: product?.id, loja: product.store_id } });
      return;
    }
    if (product.stores?.owner_id === user.id) {
      toast.info("Você é o dono desta loja e não pode comprar na sua própria loja.");
      return;
    }
    if (product.stock > 0) {
      try {
        cart.addItem({
          productId: product.id,
          variantId: selectedVariant?.id,
          variantName: selectedVariant?.name,
          pricingProduct: product,
          storeId: product.store_id,
          storeSlug: product.stores?.slug || slug,
          storeName: product.stores?.name,
          quantity: quantity,
          selectedInstallment,
          unitPriceForChosenOption,
          totalPrice: totalPriceCalculated,
          downPaymentToPay: downPaymentToPay,
          remainingBalance: remainingBalanceCalculated,
          hasNoSignal,
          isProntaEntrega: isProntaEntrega(product),
          productSnapshot: {
            model: product.model,
            brand: product.brand,
            image_url: selectedVariant?.image_url || product.image_url,
            scale: product.scale,
          }
        });
      } catch (error) { return toast.error(reservationErrorMessage(error)); }
      toast.success(quantity > 1 ? `${quantity} unidades adicionadas ao carrinho!` : "Unidade adicionada ao carrinho!", {
        action: {
          label: "Ver carrinho",
          onClick: () => window.dispatchEvent(new CustomEvent("vendas164:open-cart")),
        },
      });
    } else {
      setReserving(true);
      try {
        await joinWaitlist(user.id, product.id, product.store_id);
        toast.success("Você entrou na fila de espera.");
        await queryClient.invalidateQueries();
      } catch (err) {
        toast.error(reservationErrorMessage(err));
      } finally {
        setReserving(false);
      }
    }
  }

  async function handleBuyNow() {
    if (!product || buyingNow || buyNowLockRef.current) return;
    if (needsColor && product.stock > 0) return toast.error("Escolha as opções antes de continuar.");
    if (selectedVariant && product.stock > 0 && availableStock <= 0) return toast.error("Esta cor está esgotada. Escolha outra cor.");
    if (!user) {
      navigate({
        to: "/auth",
        search: {
          produto: product.id,
          loja: product.store_id,
          next: typeof window !== "undefined" ? window.location.pathname : undefined,
        },
      });
      return;
    }
    if (product.stores?.owner_id === user.id) {
      toast.info("Você é o dono desta loja e não pode comprar na sua própria loja.");
      return;
    }
    if (!product.is_open || product.stock <= 0) return;

    buyNowLockRef.current = true;
    setBuyingNow(true);
    const targetSlug = product.stores?.slug || slug;
    const targetStoreId = product.stores?.id || product.store_id;
    const hasPayableNow = downPaymentToPay > 0 || isPronta || (!hasNoSignal && totalPriceCalculated > 0);
    if (product.stores && targetSlug) {
      queryClient.setQueryData(["store-checkout-preview", targetSlug], product.stores);
    }
    if (targetStoreId && hasPayableNow) {
      void queryClient.prefetchQuery({
        queryKey: ["store-payment-config", targetStoreId],
        queryFn: () => fetchStorePaymentConfig(targetStoreId),
        staleTime: 30 * 1000,
      });
    }
    try {
      const orderIds = await checkoutCart(crypto.randomUUID(), [{
        product_id: product.id,
        variant_id: selectedVariant?.id,
        quantity,
        installments: selectedInstallment,
        expected_total: totalPriceCalculated,
        expected_signal: downPaymentToPay,
      }]);
      if (orderIds[0]) {
        notifySellerNewOrderServer({ data: { orderId: orderIds[0] } }).catch(console.error);
      }
      void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["store-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["store-pending-orders-count"] });
      void queryClient.invalidateQueries({ queryKey: ["product", slug, itemSlug] });
      if (targetSlug && orderIds.length > 0) {
        if (hasPayableNow) {
          toast.success("Reserva confirmada! Finalize o pagamento abaixo.");
          navigate({
            to: "/loja/$slug/pagar",
            params: { slug: targetSlug },
            search: { pedidos: orderIds.join(",") },
          });
        } else {
          toast.success("Reserva confirmada! Acompanhe em Meus Pedidos.");
          window.location.assign(`/loja/${encodeURIComponent(targetSlug)}#meus-pedidos`);
        }
        return;
      }
      navigate({ to: "/painel" });
    } catch (error) {
      toast.error(reservationErrorMessage(error));
    } finally {
      buyNowLockRef.current = false;
      setBuyingNow(false);
    }
  }

  function share() {
    navigator.clipboard.writeText(window.location.href);
    toast.success("Link do produto copiado!");
  }

  if (isLoading) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-5xl px-4 py-10">
          <Skeleton className="h-6 w-32" />
          <div className="mt-6 grid gap-8 md:grid-cols-2">
            <Skeleton className="aspect-square w-full rounded-2xl" />
            <div className="space-y-4">
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-5xl px-4 py-10 text-center">
          <h1 className="text-xl font-bold">Produto não encontrado</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            O item que você procura não está disponível ou o link está incorreto.
          </p>
          <Button asChild className="mt-4" variant="outline">
            <a href={getStoreFullUrl(slug)}>
              Ir para a página da loja
            </a>
          </Button>
        </main>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen"
      style={{ "--primary": themeColor, "--primary-foreground": themeTextColor } as CSSProperties}
    >
      <AppHeader store={product.stores} />
      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-10">
        <div className="mb-6">
          <Button variant="ghost" size="sm" asChild className="-ml-3 text-muted-foreground hover:text-foreground">
            <a href={getStoreFullUrl(product?.stores?.slug || slug)}>
              <ArrowLeft className="size-4 mr-1.5" />
              Voltar para {product?.stores?.name}
            </a>
          </Button>
        </div>
        <div className="grid gap-6 md:grid-cols-2 lg:gap-10">
          <div className="space-y-3">
            <div className="overflow-hidden rounded-2xl border border-border/50 bg-card shadow-sm sm:rounded-3xl">
              <div className="relative aspect-square w-full bg-gradient-to-br from-muted/80 to-muted/30">
                {activeImage ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      className="group relative block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label="Ampliar foto da miniatura"
                    >
                      <img
                        src={activeImage}
                        alt={`${product.brand} ${product.model}${images.length > 1 ? ` - Foto ${selectedImageIndex + 1} de ${images.length}` : ""}`}
                        className="h-full w-full object-contain p-3 sm:p-5 transition-transform duration-300 group-hover:scale-[1.02]"
                        loading="lazy"
                      />
                      <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full border border-border/40 bg-background/85 px-2.5 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur-sm">
                        <ZoomIn className="size-3.5" /> Ampliar
                      </span>
                    </button>
                  </>
                ) : (
                  <div className="flex h-full items-center justify-center text-muted-foreground">
                    <Package className="size-12" />
                  </div>
                )}

                {images.length > 1 && (
                  <>
                    <div className="absolute top-3 right-3 rounded-full bg-background/85 backdrop-blur-sm px-2.5 py-1 text-xs font-semibold text-foreground shadow-sm border border-border/40">
                      {selectedImageIndex + 1} / {images.length}
                    </div>
                    {selectedImageIndex > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedImageIndex((i) => Math.max(0, i - 1))}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 flex size-8 items-center justify-center rounded-full bg-background/85 backdrop-blur-sm text-foreground shadow-md hover:bg-background border border-border/40 transition-transform active:scale-95 cursor-pointer"
                        aria-label="Foto anterior"
                      >
                        <ChevronLeft className="size-4" />
                      </button>
                    )}
                    {selectedImageIndex < images.length - 1 && (
                      <button
                        type="button"
                        onClick={() => setSelectedImageIndex((i) => Math.min(images.length - 1, i + 1))}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 flex size-8 items-center justify-center rounded-full bg-background/85 backdrop-blur-sm text-foreground shadow-md hover:bg-background border border-border/40 transition-transform active:scale-95 cursor-pointer"
                        aria-label="Próxima foto"
                      >
                        <ChevronRight className="size-4" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {images.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 scrollbar-thin">
                {images.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedImageIndex(idx)}
                    className={`relative size-16 sm:size-20 shrink-0 overflow-hidden rounded-xl border-2 bg-muted/40 transition-all cursor-pointer ${
                      selectedImageIndex === idx
                        ? "border-primary shadow-sm ring-2 ring-primary/25 scale-105"
                        : "border-border/40 opacity-70 hover:opacity-100 hover:border-border"
                    }`}
                    aria-label={`Ver foto ${idx + 1}`}
                  >
                    <img
                      src={imgUrl}
                      alt={`Miniatura ${idx + 1}`}
                      className="size-full object-contain p-1"
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="min-w-0 md:sticky md:top-24 md:self-start">
            <Link
              to="/loja/$slug"
              params={{ slug: product?.stores?.slug ?? "" }}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              <StoreIcon className="size-4" /> {product?.stores?.name}
            </Link>
            <h1 className="mt-2 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{product.model}</h1>
            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              <span className="text-sm text-muted-foreground">
                {product.brand} · escala {product.scale}
              </span>
              {(product as any).sku && (
                <span className="font-mono text-xs bg-muted text-foreground px-2 py-0.5 rounded-md border border-border/40 font-semibold">
                  SKU: {(product as any).sku}
                </span>
              )}
            </div>

            {/* Badges de Status (Limpos e Sem Repetição) */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {isPronta ? (
                <Badge
                  variant="secondary"
                  className="border border-emerald-500/20 bg-emerald-600 text-white font-medium text-xs gap-1.5 py-1 px-2.5 shadow-xs"
                >
                  <Zap className="size-3.5 fill-current" /> Pronta Entrega — Envio Imediato
                </Badge>
              ) : (
                <Badge
                  variant="secondary"
                  className="border font-medium text-xs gap-1.5 py-1 px-2.5 shadow-xs"
                  style={{ backgroundColor: `${themeColor}18`, borderColor: `${themeColor}40`, color: themeColor }}
                >
                  <Package className="size-3.5" /> Pré-venda
                </Badge>
              )}

              {customBadge && (
                <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold text-xs py-1 px-2.5">
                  {customBadge}
                </Badge>
              )}

              {product.stock <= 0 ? (
                <Badge variant="destructive" className="font-medium text-xs py-1 px-2.5">
                  Esgotado
                </Badge>
              ) : product.stock === 1 ? (
                <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-medium text-xs py-1 px-2.5">
                  Última unidade restante
                </Badge>
              ) : formatStockRemaining(product, product.store_id, (product.stores as any)?.stock_display_threshold) === "Disponível" ? (
                <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium text-xs py-1 px-2.5">
                  Disponível
                </Badge>
              ) : (
                <Badge variant="outline" className="border-border/40 text-muted-foreground font-medium text-xs py-1 px-2.5">
                  {formatStockRemaining(product, product.store_id, (product.stores as any)?.stock_display_threshold)}
                </Badge>
              )}

              {!product.is_open && (
                <Badge variant="destructive" className="font-medium text-xs py-1 px-2.5">
                  Fechado
                </Badge>
              )}
            </div>

            {/* Preço e Parcelamento */}
            <div className="mt-5 space-y-2">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="font-display text-3xl sm:text-4xl font-extrabold text-primary">
                  {brl(unitPriceForChosenOption * quantity)}
                </span>
                {bulkDiscount?.isApplied && regularTotalForChosenOption != null && regularTotalForChosenOption > totalPriceCalculated && (
                  <span className="text-sm text-muted-foreground line-through tabular-nums">
                    {brl(regularTotalForChosenOption)}
                  </span>
                )}
                {quantity > 1 && (
                  <span className="text-xs text-muted-foreground">
                    ({quantity}x {brl(unitPriceForChosenOption)})
                  </span>
                )}
                {selectedInstallment === 1 && installmentOptions.length > 1 && (
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                    À vista
                  </span>
                )}
              </div>

              {(() => {
                const inst = getProductInstallmentInfo(pricingProduct, quantity);
                if (!inst) return null;
                return (
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    Ou em até <strong className="text-foreground font-medium">{inst.maxInstallments}x de {brl(inst.installmentValue * quantity)}</strong>{" "}
                    {inst.hasSurcharge ? (
                      <span className="text-muted-foreground/80">({brl(inst.totalPrice * quantity)} total parcelado)</span>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">(sem acréscimo)</span>
                    )}
                  </p>
                );
              })()}

              {bulkDiscount && (
                bulkDiscount.isApplied ? (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                    <div className="flex items-center gap-2">
                      <Tag className="size-3.5 shrink-0" />
                      <span>
                        <strong>Desconto por quantidade aplicado!</strong> {brl(unitPriceForChosenOption)}/un.
                      </span>
                    </div>
                    {appliedBulkSavings > 0 && (
                      <span>
                        Economia de <strong>{brl(appliedBulkSavings)}</strong>
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-foreground">
                      <Tag className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>
                        Desconto por quantidade: a partir de <strong>{bulkDiscount.threshold} unidades</strong> por{" "}
                        <strong className="text-emerald-600 dark:text-emerald-400">{brl(bulkDiscount.unitPrice)}</strong>/un.
                        {bulkDiscount.discountPercent > 0 && (
                          <span className="ml-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                            (-{bulkDiscount.discountPercent}%)
                          </span>
                        )}
                      </span>
                    </div>
                    {product.is_open && isEligibleToBuyWaitlist && availableStock >= bulkDiscount.threshold && !needsColor && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg border-emerald-500/35 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                        onClick={() => setQuantity(Math.min(maxQuantity, bulkDiscount.threshold))}
                      >
                        Levar {bulkDiscount.threshold} un.
                      </Button>
                    )}
                  </div>
                )
              )}

              {/* Destaque exclusivo para Pré-venda (Sinal, Saldo e Prazos) */}
              {!isPronta && (
                <div className="mt-3 pt-3 border-t border-border/20">
                  {!hasNoSignal ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
                        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">Sinal para garantir:</span>
                        <span className="text-base sm:text-lg font-bold text-primary mt-0.5 block">{brl(downPaymentToPay)}</span>
                        {(product as any).payment_deadline_date ? (
                          <span className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                            <Clock className="size-3 text-primary shrink-0" />
                            Até {new Date((product as any).payment_deadline_date + "T00:00:00").toLocaleDateString("pt-BR")}
                          </span>
                        ) : product.payment_deadline_hours ? (
                          <span className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                            <Clock className="size-3 text-primary shrink-0" />
                            Prazo: {formatDeadlineHours(product.payment_deadline_hours)}
                          </span>
                        ) : null}
                      </div>
                      <div className="rounded-xl border border-border/30 bg-muted/20 p-3">
                        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">Saldo na chegada:</span>
                        <span className="text-base sm:text-lg font-bold text-foreground mt-0.5 block">{brl(remainingBalanceCalculated)}</span>
                        {product.release_date && (
                          <span className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                            <CalendarDays className="size-3 text-primary shrink-0" />
                            Previsão: {new Date(product.release_date + "T00:00:00").toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" })}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                      <div className="flex items-center gap-2">
                        <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
                        <span>Sem sinal prévio · Pagamento integral na chegada da miniatura</span>
                      </div>
                      {product.release_date && (
                        <span className="text-xs text-muted-foreground">
                          Previsão: {new Date(product.release_date + "T00:00:00").toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" })}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {(product as any).description && (
              <section className="mt-5 rounded-2xl border border-border/40 bg-card/60 p-4">
                <h2 className="text-sm font-semibold text-foreground">Sobre a miniatura</h2>
                <p className="mt-2 whitespace-pre-line text-sm leading-6 text-muted-foreground">
                  {(product as any).description}
                </p>
              </section>
            )}

            {/* Observações da Miniatura */}
            {(product as any).observation && (
              <div className="mt-4 rounded-xl border border-border/40 bg-muted/20 px-3.5 py-2.5 flex items-start gap-2.5 text-xs sm:text-sm">
                <Info className="size-4 text-primary shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <span className="font-semibold text-foreground">Observações:</span>{" "}
                  <span className="text-muted-foreground whitespace-pre-line">{(product as any).observation}</span>
                </div>
              </div>
            )}

            {variants.length > 0 && <ProductVariantSelector key={product.id} variants={variants} onChange={(id) => { setSelectedVariantId(id); setQuantity(1); setSelectedImageIndex(0); }} />}
            {/* Ações de Compra e Quantidade */}
            {product.is_open && product.stock > 0 && isEligibleToBuyWaitlist ? (
              <div className="mt-6 space-y-4 pt-4 border-t border-border/30">
                {/* Controles inline de Quantidade e Forma de Pagamento */}
                <div className="flex flex-wrap items-center gap-3">
                  {/* Seletor de Quantidade compacto */}
                  {availableStock > 1 && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">Qtd:</span>
                      <div className="flex items-center border border-border/40 rounded-xl bg-muted/20 p-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 rounded-lg"
                          aria-label="Diminuir quantidade"
                          onClick={() => setQuantity(Math.max(1, quantity - 1))}
                          disabled={quantity <= 1}
                        >
                          <Minus className="size-3.5" />
                        </Button>
                        <span className="w-8 text-center font-bold text-xs sm:text-sm">{quantity}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 rounded-lg"
                          aria-label="Aumentar quantidade"
                          onClick={() => setQuantity(Math.min(maxQuantity, quantity + 1))}
                          disabled={quantity >= maxQuantity}
                        >
                          <Plus className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Opção de Parcelamento (se houver opções) */}
                  {installmentOptions.length > 1 && (
                    <div className="flex-1 min-w-[200px]">
                      <Select
                        value={String(selectedInstallment)}
                        onValueChange={(val) => setSelectedInstallment(Number(val))}
                      >
                        <SelectTrigger className="h-11 rounded-xl bg-muted/20 border-border/40 text-sm">
                          <CreditCard className="size-3.5 text-muted-foreground mr-1.5 shrink-0" />
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {installmentOptions.map((opt) => (
                            <SelectItem key={opt.value} value={String(opt.value)} className="text-xs">
                              {opt.value === 1
                                ? `À vista — ${brl(opt.totalPrice)}`
                                : `${opt.value}x de ${brl(opt.totalPrice / opt.value)} (Total: ${brl(opt.totalPrice)})`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                {/* Resumo do pedido sempre visível antes da ação principal */}
                <div className="rounded-xl border border-border/40 bg-muted/20 p-3.5 text-sm">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <span className="font-semibold text-foreground">Resumo do pedido</span>
                    <span className="text-xs text-muted-foreground">
                      {quantity} {quantity === 1 ? "unidade" : "unidades"}
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs text-muted-foreground">
                    <div className="flex items-center justify-between gap-3">
                      <span>Total</span>
                      <strong className="text-sm font-bold text-foreground">{brl(totalPriceCalculated)}</strong>
                    </div>
                    {bulkDiscount?.isApplied && appliedBulkSavings > 0 && (
                      <div className="flex items-center justify-between gap-3">
                        <span>Desconto ({bulkDiscount.threshold}+ un.)</span>
                        <strong className="font-semibold text-emerald-600 dark:text-emerald-400">
                          - {brl(appliedBulkSavings)}
                        </strong>
                      </div>
                    )}
                    {!isPronta && !hasNoSignal && (
                      <>
                        <div className="flex items-center justify-between gap-3">
                          <span>Sinal para reservar</span>
                          <strong className="font-semibold text-primary">{brl(downPaymentToPay)}</strong>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span>Saldo na chegada</span>
                          <strong className="font-semibold text-foreground">{brl(remainingBalanceCalculated)}</strong>
                        </div>
                      </>
                    )}
                    {selectedInstallment > 1 && (
                      <div className="flex items-center justify-between gap-3 border-t border-border/30 pt-1.5">
                        <span>Forma selecionada</span>
                        <strong className="text-right font-semibold text-foreground">
                          {selectedInstallment}x de {brl(installmentValCalculated)}
                        </strong>
                      </div>
                    )}
                  </div>
                </div>

                {/* Botões de Ação */}
                <div className="sticky bottom-2 z-20 -mx-1 flex flex-col gap-2 rounded-2xl border border-border/50 bg-background/95 p-2 shadow-lg backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:shadow-none">
                  <Button
                    size="lg"
                    className="min-h-12 w-full rounded-xl text-sm font-bold text-white shadow-md transition-all"
                    onClick={handleBuyNow}
                    style={{ backgroundColor: themeColor, color: themeTextColor }}
                    disabled={buyingNow || reserving || needsColor || (variants.length > 0 && availableStock === 0)}
                  >
                    {buyingNow ? (
                      <>
                        <Loader2 className="size-4 mr-2 animate-spin" /> Confirmando...
                      </>
                    ) : (
                      <>
                        <Zap className="size-4 mr-2" />
                        {isPronta
                          ? quantity > 1 ? `Comprar ${quantity} un. e pagar agora` : "Comprar e pagar agora"
                          : hasNoSignal
                            ? quantity > 1 ? `Reservar ${quantity} unidades agora` : "Reservar agora"
                            : quantity > 1 ? `Reservar ${quantity} un. e pagar agora` : "Reservar e pagar agora"}
                      </>
                    )}
                  </Button>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      size="lg"
                      variant="outline"
                      className="min-h-11 flex-1 rounded-xl border-border/50 text-sm font-semibold"
                      onClick={handleReserve}
                      disabled={buyingNow || reserving || needsColor || (variants.length > 0 && availableStock === 0)}
                    >
                      <ShoppingBag className="size-4 mr-2" /> Adicionar ao carrinho
                    </Button>
                    <Button
                      size="lg"
                      variant="outline"
                      onClick={share}
                      className="min-h-11 rounded-xl border-border/40 text-sm text-muted-foreground hover:text-foreground"
                    >
                      <Share2 className="size-4 mr-1.5" /> Compartilhar
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="sticky bottom-2 z-20 -mx-1 mt-6 flex flex-col gap-2.5 rounded-2xl border border-border/50 bg-background/95 p-2 pt-2 shadow-lg backdrop-blur sm:flex-row md:static md:mx-0 md:border-0 md:border-t md:border-border/30 md:bg-transparent md:p-0 md:pt-4 md:shadow-none">
                <Button
                  size="lg"
                  className="min-h-12 flex-1 rounded-xl text-sm font-bold text-white shadow-md transition-all"
                  onClick={handleReserve}
                  disabled={
                    !product.is_open ||
                    reserving ||
                    (product.stock > 0 && !isEligibleToBuyWaitlist) ||
                    (product.stock === 0 && isOnWaitlist)
                  }
                  style={product.is_open && product.stock > 0 ? { backgroundColor: themeColor, color: themeTextColor } : undefined}
                >
                  {!product.is_open
                    ? isPronta ? "Item indisponível" : "Pré-venda fechada"
                    : product.stock > 0
                      ? "Estoque reservado p/ fila"
                      : isOnWaitlist
                        ? `Você é o ${userWaitlistIndex + 1}º na fila`
                        : "Entrar na fila de espera"}
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  onClick={share}
                  className="min-h-12 rounded-xl border-border/40 text-sm text-muted-foreground hover:text-foreground"
                >
                  <Share2 className="size-4 mr-1.5" /> Compartilhar
                </Button>
              </div>
            )}
          </div>
        </div>

        {product?.stores?.id && (
          <BrandMiniaturesMarquee
            currentProductId={product.id}
            brand={product.brand}
            storeId={product.stores.id}
            storeSlug={product.stores.slug || slug}
            storeName={product.stores.name}
            primaryColor={product.stores.primary_color}
          />
        )}
      </main>
      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent className="max-w-4xl border-border/50 bg-background/95 p-3 sm:p-5 backdrop-blur-xl">
          <DialogTitle className="sr-only">
            {product.brand} {product.model}
          </DialogTitle>
          {activeImage && (
            <div className="relative flex items-center justify-center">
              <img
                src={activeImage}
                alt={`${product.brand} ${product.model}`}
                className="max-h-[82vh] w-full rounded-xl object-contain"
              />
              {images.length > 1 && (
                <>
                  <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-border/40 bg-background/85 px-3 py-1 text-xs font-semibold backdrop-blur-sm">
                    {selectedImageIndex + 1} / {images.length}
                  </span>
                  {selectedImageIndex > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedImageIndex((i) => Math.max(0, i - 1))}
                      className="absolute left-2 top-1/2 -translate-y-1/2 flex size-10 items-center justify-center rounded-full border border-border/40 bg-background/90 text-foreground shadow-md hover:bg-background"
                      aria-label="Foto anterior"
                    >
                      <ChevronLeft className="size-5" />
                    </button>
                  )}
                  {selectedImageIndex < images.length - 1 && (
                    <button
                      type="button"
                      onClick={() => setSelectedImageIndex((i) => Math.min(images.length - 1, i + 1))}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex size-10 items-center justify-center rounded-full border border-border/40 bg-background/90 text-foreground shadow-md hover:bg-background"
                      aria-label="Próxima foto"
                    >
                      <ChevronRight className="size-5" />
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AppFooter storeInfo={product?.stores || undefined} />
    </div>
  );
}
