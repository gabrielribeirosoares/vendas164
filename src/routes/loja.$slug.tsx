import { getColorVariants } from "@/lib/productVariants";
import { lazy, Suspense, type CSSProperties, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate, Outlet, useMatchRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkCheck, Check, Coins, Copy, Package, Search, ShoppingBag, Sparkles, Store as StoreIcon, X, ShoppingCart, LayoutGrid, List, ListFilter, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createServerFn } from "@tanstack/react-start";
import { AppHeader } from "@/components/AppHeader";
import { updateAppFavicon } from "@/lib/favicon";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { InterfaceState } from "@/components/InterfaceState";
import { Badge } from "@/components/ui/badge";
import { AppFooter } from "@/components/AppFooter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { brl, getProductSignalAmount, hasNoSignalRequirement } from "@/lib/format";
import { formatStockRemaining } from "@/lib/stock";
import { useSession } from "@/lib/session";
import { useCartStore } from "@/lib/cart";
import { saveCustomerToCache } from "@/lib/customerCache";
import { getReadableTextColor, getStoreBanner, getProductBadge, getStoreShowOutOfStock } from "@/lib/storeCustomizations";
import { StoreReviewsSection } from "@/components/StoreReviewsSection";
import { StoreProductCard } from "@/components/store/StoreProductCard";
import { StoreLoyaltyBanner } from "@/components/store/StoreLoyaltyBanner";
import { CatalogPagination } from "@/components/store/CatalogPagination";
import { getProductCardImageUrl, getStoreBrandImageUrl } from "@/lib/imageUrls";
import { getSubdomain, getStoreFullUrl, getProductUrl, withStorePreviewVersion } from "@/lib/subdomain";

const LoyaltyClub = lazy(() => import("@/components/loyalty/LoyaltyClub").then(m => ({ default: m.LoyaltyClub })));
const StoreOrdersTab = lazy(() => import("@/components/store/StoreOrdersTab").then(m => ({ default: m.StoreOrdersTab })));

type CatalogPage = {
  products: Tables<"products">[];
  total: number;
  brands: string[];
};

const fetchStoreBySlug = createServerFn({ method: "GET" })
  .validator((d: { slug: string }) => d)
  .handler(async ({ data }) => {
    const { data: store } = await supabase
      .from("stores")
      .select("id, name, slug, logo_url, favicon_url, description, primary_color, whatsapp_number, contact_email, contact_instagram")
      .eq("slug", data.slug)
      .maybeSingle();
    return store;
  });

export const Route = createFileRoute("/loja/$slug")({
  loader: async ({ params }) => {
    const store = await fetchStoreBySlug({ data: { slug: params.slug } });
    return { store };
  },
  head: ({ loaderData, params }) => {
    const store = loaderData?.store;
    const title = store?.name ? `${store.name} — Pré-vendas de Miniaturas 1:64` : `Loja ${params.slug} — Vendas 1:64`;
    const desc = store?.description || `Veja as pré-vendas abertas e reserve suas miniaturas na loja ${store?.name || params.slug}.`;
    
    // Convert Supabase storage URLs to optimised public URLs for crawlers (WhatsApp, Facebook, etc.)
    // Signed URLs break crawlers; large images (>300KB) get ignored by WhatsApp.
    // We convert to /render/image/public/ which both makes it public AND applies resize/quality.
    const optimizeImageUrl = (url?: string | null) => {
      if (!url) return undefined;
      try {
        const urlObj = new URL(url);
        const isSupabaseStorage = urlObj.pathname.includes('/storage/v1/');
        if (!isSupabaseStorage) return url;

        // Extract the bucket path from either signed or public URLs
        const signMatch = urlObj.pathname.match(/\/storage\/v1\/object\/sign\/(.+)/);
        const publicMatch = urlObj.pathname.match(/\/storage\/v1\/object\/public\/(.+)/);
        const renderMatch = urlObj.pathname.match(/\/storage\/v1\/render\/image\/public\/(.+)/);
        const bucketPath = signMatch?.[1] || publicMatch?.[1] || renderMatch?.[1];
        if (!bucketPath) return url;

        // Use Supabase image transform endpoint for resized, compressed output
        urlObj.pathname = `/storage/v1/render/image/public/${bucketPath}`;
        urlObj.search = '?width=400&height=400&resize=contain&quality=75';
        return urlObj.toString();
      } catch {
        return url;
      }
    };

    const optimizedLogo = optimizeImageUrl(store?.logo_url);
    const optimizedFavicon = optimizeImageUrl(store?.favicon_url);
    const img = optimizedLogo || optimizedFavicon || "https://vendas164.com.br/og-image.png";
    const favicon = optimizedFavicon || optimizedLogo || undefined;

    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:image", content: img },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: desc },
        { name: "twitter:image", content: img },
      ],
      links: [
        ...(favicon ? [{ rel: "icon", href: favicon }] : []),
        { rel: "canonical", href: `https://vendas164.com.br/loja/${params.slug}` },
      ],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Store",
            "name": store?.name || params.slug,
            "url": `https://vendas164.com.br/loja/${params.slug}`,
            "description": desc,
            ...(img ? { "image": img } : {}),
          })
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
                "item": "https://vendas164.com.br/"
              },
              {
                "@type": "ListItem",
                "position": 2,
                "name": store?.name || params.slug,
                "item": `https://vendas164.com.br/loja/${params.slug}`
              }
            ]
          })
        }
      ],
    };
  },
  component: StorePage,
});

function StorePage() {
  const matchRoute = useMatchRoute();
  const isChildRoute = Boolean(
    matchRoute({ to: "/loja/$slug/pagar", fuzzy: true }) ||
    matchRoute({ to: "/loja/$slug/$itemSlug", fuzzy: true })
  );

  return (
    <ErrorBoundary>
      {isChildRoute ? <Outlet /> : <StoreView />}
    </ErrorBoundary>
  );
}

export function StoreView({ slug: slugProp }: { slug?: string } = {}) {
  let paramsFromRoute: { slug?: string } = {};
  try {
    paramsFromRoute = Route.useParams();
  } catch {}
  const slug = slugProp || paramsFromRoute?.slug || "";
  const { user } = useSession();
  const cart = useCartStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (typeof window === "undefined" || !slug) return;
    const currentSub = getSubdomain();
    if (currentSub && currentSub !== slug) {
      window.location.href = getStoreFullUrl(slug);
    } else if (currentSub && currentSub === slug && window.location.pathname.startsWith("/loja/")) {
      window.history.replaceState(null, "", "/" + window.location.search + window.location.hash);
    }
  }, [slug]);

  const coinsTriggerRef = useRef<HTMLButtonElement>(null);
  const [storeSection, setStoreSection] = useState("catalog");
  useEffect(() => {
    const syncFromHash = () => {
      if (window.location.hash === "#clube-de-coins") setStoreSection("coins");
      else if (window.location.hash === "#meus-pedidos") setStoreSection("orders");
      else setStoreSection("catalog");
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, [slug]);
  function changeStoreSection(section: string) {
    setStoreSection(section);
    const hash = section === "coins" ? "#clube-de-coins" : section === "orders" ? "#meus-pedidos" : "";
    window.history.replaceState(null, "", window.location.pathname + window.location.search + hash);
  }

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrand, setSelectedBrand] = useState<string>("all");
  const [selectedType, setSelectedType] = useState<"all" | "pre" | "pronta" | "rodinhas">("all");
  const [selectedScale, setSelectedScale] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"name" | "recent" | "price_asc" | "price_desc">("recent");
  const [onlyInStock, setOnlyInStock] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [showFilters, setShowFilters] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(12);

  const deferredSearchQuery = useDeferredValue(searchQuery.trim());

  const {
    data,
    isLoading: isStoreLoading,
    isError: isStoreError,
    refetch: refetchStore,
  } = useQuery({
    queryKey: ["store", slug],
    staleTime: 5 * 60 * 1000,
    retry: 2,
    queryFn: async () => {
      const { data: store, error } = await supabase
        .from("stores")
        .select("*")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      if (!store) return null;
      return { store };
    },
  });

  const store = data?.store;
  const storeShowsOutOfStock = store ? getStoreShowOutOfStock(store.id, store.show_out_of_stock) : true;

  const { data: pendingOrdersCount = 0 } = useQuery({
    queryKey: ["store-pending-orders-count", user?.id, store?.id],
    enabled: !!user && !!store?.id,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user!.id)
        .eq("store_id", store!.id)
        .neq("payment_status", "cancelado")
        .neq("delivery_status", "cancelado")
        .neq("delivery_status", "entregue");
      if (error) return 0;
      return count ?? 0;
    },
  });

  const {
    data: catalog,
    isLoading: isCatalogLoading,
    isError: isCatalogError,
    isFetching: isCatalogFetching,
    refetch: refetchCatalog,
  } = useQuery({
    queryKey: ["catalog-page", store?.id, deferredSearchQuery, selectedBrand, selectedScale, selectedType, onlyInStock, storeShowsOutOfStock, sortBy, currentPage, itemsPerPage],
    enabled: !!store?.id,
    placeholderData: (previous) => previous,
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<CatalogPage> => {
      const { data: page, error } = await supabase.rpc("catalog_page", {
        _store_id: store!.id,
        _search: deferredSearchQuery,
        _brand: selectedBrand,
        _scale: selectedScale,
        _type: selectedType,
        _in_stock: !storeShowsOutOfStock || onlyInStock,
        _sort: sortBy,
        _page: currentPage,
        _page_size: itemsPerPage,
      });
      if (error) throw error;

      const result = page as unknown as Partial<CatalogPage> | null;
      return {
        products: Array.isArray(result?.products) ? result.products : [],
        total: Number(result?.total ?? 0),
        brands: Array.isArray(result?.brands) ? result.brands.filter(Boolean) : [],
      };
    },
  });

  const { data: isFollowing } = useQuery({
    queryKey: ["is-following-store", user?.id, data?.store?.id],
    enabled: !!user && !!data?.store?.id,
    staleTime: 5 * 60 * 1000,
    retry: 2,
    queryFn: async () => {
      const { data: link } = await supabase
        .from("customer_store_link")
        .select("user_id")
        .eq("user_id", user!.id)
        .eq("store_id", data!.store.id)
        .maybeSingle();
      return !!link;
    },
  });

  useEffect(() => {
    const iconUrl = data?.store?.favicon_url || data?.store?.logo_url;
    if (iconUrl) {
      updateAppFavicon(getStoreBrandImageUrl(iconUrl, 64));
    }
  }, [data?.store]);

  // Vincular automaticamente o visitante logado à loja ao acessar a URL da loja
  useEffect(() => {
    async function autoLinkCustomerOnVisit() {
      if (!user || !data?.store?.id) return;
      if (data.store.owner_id === user.id) return; // Não vincular o próprio lojista à sua loja

      try {
        const { error } = await supabase.from("customer_store_link").upsert(
          { user_id: user.id, store_id: data.store.id },
          { onConflict: "user_id,store_id" }
        );

        if (!error) {
          queryClient.invalidateQueries({ queryKey: ["is-following-store", user.id, data.store.id] });
          queryClient.invalidateQueries({ queryKey: ["customer-store-links", data.store.id] });
        }
      } catch (e) {
        console.error("Erro ao vincular cliente à loja:", e);
      }
    }

    autoLinkCustomerOnVisit();
  }, [user?.id, data?.store?.id]);


  async function toggleFollow() {
    if (!data?.store) return;
    if (!user) {
      navigate({ to: "/auth", search: { loja: data.store.id, next: `/loja/${slug}` } });
      return;
    }
    if (data.store.owner_id === user.id) {
      toast.info("Esta é a sua própria loja.");
      return;
    }

    if (isFollowing) {
      await supabase
        .from("customer_store_link")
        .delete()
        .eq("user_id", user.id)
        .eq("store_id", data.store.id);
      queryClient.invalidateQueries();
      toast.success("Você deixou de seguir esta loja.");
    } else {
      await supabase
        .from("customer_store_link")
        .upsert(
          { user_id: user.id, store_id: data.store.id },
          { onConflict: "user_id,store_id" }
        );

      const { data: existingProf } = await supabase
        .from("profiles")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();

      if (!existingProf) {
        await supabase.from("profiles").upsert({
          id: user.id,
          name: user.user_metadata?.name || user.email?.split("@")[0] || "Cliente",
          email: user.email,
          phone: user.user_metadata?.phone || null,
        });
      }

      saveCustomerToCache({
        id: user.id,
        name: user.user_metadata?.name || user.email?.split("@")[0] || "Cliente",
        email: user.email,
        phone: user.user_metadata?.phone || null,
      });

      queryClient.invalidateQueries();
      toast.success("Você agora está seguindo esta loja!");
    }
  }

  function copyInvite() {
    if (!data?.store) return;
    const url = withStorePreviewVersion(
      getStoreFullUrl(slug),
      data.store.logo_url || data.store.favicon_url,
    );
    navigator.clipboard.writeText(url);
    toast.success("Link de convite copiado!");
  }

  function resetFilters() {
    setSearchQuery("");
    setSelectedBrand("all");
    setSelectedType("all");
    setSelectedScale("all");
    setSortBy("recent");
    setOnlyInStock(false);
  }

    const handleQuickAdd = (e: React.MouseEvent, p: any) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (getColorVariants(p).length) {
      window.location.href = getProductUrl(slug, p.slug || p.id);
      return;
    }
    if (p.stock <= 0) {
      toast.info("Esgotado! Entre no produto para fila de espera.");
      return;
    }
    
    const signal = getProductSignalAmount(p, 1).amount;
    const hasNoSignal = hasNoSignalRequirement(p);
    const downPaymentToPay = hasNoSignal ? 0 : signal;
    
    cart.addItem({
      productId: p.id,
      storeId: p.store_id,
      storeSlug: store?.slug || slug,
      storeName: store?.name,
      quantity: 1,
      selectedInstallment: 1,
      unitPriceForChosenOption: p.price,
      totalPrice: p.price,
      downPaymentToPay,
      remainingBalance: p.price - downPaymentToPay,
      hasNoSignal,
      productSnapshot: {
        model: p.model,
        brand: p.brand,
        image_url: p.image_url,
        scale: p.scale,
      }
    });
    toast.success("Adicionado ao carrinho!");
  };

  const products = catalog?.products ?? [];
  const catalogTotal = catalog?.total ?? 0;
  const isOwner = !!(user && store?.owner_id === user.id);
  const storeStatus = (store as any)?.status || "active";
  const themeColor = store?.primary_color || "#e11d48";
  const themeTextColor = getReadableTextColor(themeColor);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedBrand, selectedScale, selectedType, searchQuery, onlyInStock, sortBy, itemsPerPage]);

  const totalPages = Math.max(1, Math.ceil(catalogTotal / itemsPerPage));

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  // Agrupamento por marca da página atual
  const brandsMap = useMemo(() => {
    const map: Record<string, typeof products> = {};
    for (const p of products) {
      const brandName = (p.brand || "Outros").trim();
      if (!map[brandName]) map[brandName] = [];
      map[brandName].push(p);
    }
    return map;
  }, [products]);

  const allAvailableBrands = catalog?.brands ?? [];

  const brandList = useMemo(() => Object.keys(brandsMap).sort((a, b) => a.localeCompare(b)), [brandsMap]);
  const filteredBrands = useMemo(
    () => (selectedBrand === "all" ? brandList : brandList.filter((b) => b === selectedBrand)),
    [brandList, selectedBrand]
  );

  const hasActiveFilters = searchQuery.trim() !== "" || selectedBrand !== "all" || selectedScale !== "all" || selectedType !== "all" || onlyInStock || sortBy !== "recent";

  const isLoading = isStoreLoading || (!!store && isCatalogLoading);

  if (isLoading) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main role="status" aria-label="Carregando catálogo" className="mx-auto max-w-6xl px-4 py-10">
          <Skeleton className="h-32 w-full rounded-3xl" />
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Card key={i} className="border-border/60 panel">
                <CardContent className="p-4">
                  <Skeleton className="h-40 w-full rounded-xl" />
                  <Skeleton className="mt-3 h-4 w-3/4" />
                  <Skeleton className="mt-2 h-4 w-1/2" />
                </CardContent>
              </Card>
            ))}
          </div>
        </main>
      </div>
    );
  }

  if (isStoreError || isCatalogError) {
    return (
      <div className="min-h-screen">
        <AppHeader store={store} />
        <main className="mx-auto max-w-2xl px-4 py-16">
          <InterfaceState
            variant="error"
            icon={Package}
            title="Não foi possível carregar o catálogo"
            description="Confira sua conexão e tente novamente. Nenhuma reserva foi alterada."
            action={
              <Button variant="outline" onClick={() => void (isStoreError ? refetchStore() : refetchCatalog())}>
                Tentar novamente
              </Button>
            }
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
            description="O endereço pode estar incorreto ou esta loja não está disponível no momento."
            action={
              <Button asChild variant="outline">
                <Link to="/">Voltar ao início</Link>
              </Button>
            }
          />
        </main>
      </div>
    );
  }

  const isPubliclyAvailable = storeStatus === "active" || storeStatus === "subscriber" || storeStatus === "trial" || storeStatus.startsWith("trial:");

  if (!isPubliclyAvailable && !isOwner) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-md px-4 py-16 text-center space-y-4">
          <div className="rounded-2xl border border-border/60 panel p-8">
            <h1 className="text-xl font-bold text-foreground">Loja Indisponível</h1>
            <p className="text-sm text-muted-foreground mt-2">
              Esta loja está em processo de análise e autorização pelo administrador do site e ainda não possui catálogo público liberado.
            </p>
            <div className="pt-4">
              <Button asChild variant="outline">
                <Link to="/">Voltar ao início</Link>
              </Button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-16">
      <AppHeader store={store} />
      {getStoreBanner(store.id, (store as any).banner_text) && (
        <div 
          className="w-full text-white text-xs sm:text-sm font-semibold py-2.5 px-4 text-center flex items-center justify-center gap-2 shadow-sm"
          style={{ backgroundColor: themeColor, color: themeTextColor }}
        >
          <Sparkles className="size-4 shrink-0 animate-pulse text-amber-300" />
          <span>{getStoreBanner(store.id, (store as any).banner_text)}</span>
          <Sparkles className="size-4 shrink-0 animate-pulse text-amber-300" />
        </div>
      )}
      <main className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
        {/* Banner / Card da Loja */}
        <div
          className="rounded-3xl border border-border/30 p-6 sm:p-8 bg-card/60 shadow-sm backdrop-blur-sm"
          style={{ borderTopColor: store.primary_color, borderTopWidth: 3 }}
        >
          <div className="flex flex-wrap items-center gap-5">
            {store.logo_url ? (
              <img
                src={getStoreBrandImageUrl(store.logo_url, 128)}
                alt={`Logo ${store.name}`}
                width="64"
                height="64"
                decoding="async"
                className="size-16 rounded-2xl object-cover border border-border/30 shadow-sm"
              />
            ) : (
              <span
                className="flex size-16 items-center justify-center rounded-2xl text-white font-bold text-xl shadow-sm"
                style={{ backgroundColor: themeColor, color: themeTextColor }}
              >
                <StoreIcon className="size-7" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-bold tracking-tight">{store.name}</h1>
                <Badge variant="outline" className="text-xs border-border/50">
                  <Sparkles className="size-3 mr-1 text-amber-500" /> Loja Oficial
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground mt-0.5">
                {store.description ?? "Pré-vendas de miniaturas colecionáveis"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Button variant="secondary" onClick={copyInvite} className="border-border/30 text-xs sm:text-sm">
                <Copy className="size-4" /> Link de convite
              </Button>
              {!isOwner && (
                <Button
                  onClick={toggleFollow}
                  variant={isFollowing ? "outline" : "default"}
                  className={
                    isFollowing
                      ? "border-success/30 text-success hover:bg-success/10 font-semibold gap-1.5 text-xs sm:text-sm"
                      : "gap-1.5 text-xs sm:text-sm"
                  }
                  style={!isFollowing ? { backgroundColor: themeColor, color: themeTextColor } : undefined}
                >
                  {isFollowing ? (
                    <>
                      <Check className="size-4" />
                      <span>Seguindo</span>
                    </>
                  ) : (
                    <span>Seguir loja</span>
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>

        <Tabs value={storeSection} onValueChange={changeStoreSection} className="mt-6" style={{ "--primary": themeColor, "--primary-foreground": themeTextColor } as CSSProperties}>
          {storeSection === "catalog" && <StoreLoyaltyBanner storeId={store.id} userId={user?.id} onOpen={() => {
            changeStoreSection("coins");
            requestAnimationFrame(() => coinsTriggerRef.current?.focus({ preventScroll: true }));
          }} />}
          <TabsList aria-label="Navegação da loja" className="grid h-auto w-full grid-cols-3 gap-1 bg-muted/30 p-1">
            <TabsTrigger value="catalog" className="min-h-11 gap-2 px-3 py-3 text-sm"><Package className="size-4" />Produtos</TabsTrigger>
            <TabsTrigger value="orders" className="min-h-11 gap-2 px-3 py-3 text-sm font-semibold">
              <ShoppingBag className="size-4 text-primary" />
              <span>Meus Pedidos</span>
              {pendingOrdersCount > 0 && (
                <Badge variant="secondary" className="ml-0.5 h-5 min-w-5 px-1.5 text-[11px] font-bold">
                  {pendingOrdersCount}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger ref={coinsTriggerRef} value="coins" className="min-h-11 gap-2 px-3 py-3 text-sm font-semibold"><Coins className="size-4 text-primary" />Clube de Coins</TabsTrigger>
          </TabsList>
          <TabsContent value="orders" className="mt-5">
            {user ? (
              <Suspense fallback={<p role="status">Carregando seus pedidos...</p>}>
                <StoreOrdersTab key={store.id} store={store} onOpenCatalog={() => changeStoreSection("catalog")} />
              </Suspense>
            ) : (
              <Card><CardContent className="space-y-3 p-5">
                <h2 className="text-lg font-semibold">Meus Pedidos na {store.name}</h2>
                <p className="text-sm text-muted-foreground">Entre na sua conta para acompanhar sinais, saldos e pagamentos desta loja.</p>
                <Button onClick={() => navigate({ to: "/auth", search: { loja: store.id, next: `/loja/${slug}#meus-pedidos` } })}>Entrar para ver meus pedidos</Button>
              </CardContent></Card>
            )}
          </TabsContent>
          <TabsContent value="coins" className="mt-5">
            {user ? (
              <Suspense fallback={<p role="status">Carregando Clube de Coins...</p>}>
                <LoyaltyClub key={store.id} storeId={store.id} />
              </Suspense>
            ) : (
              <Card><CardContent className="space-y-3 p-5">
                <h2 className="text-lg font-semibold">Clube de Coins da {store.name}</h2>
                <Button onClick={() => navigate({ to: "/auth", search: { loja: store.id, next: `/loja/${slug}#clube-de-coins` } })}>Entrar para ver meus Coins</Button>
              </CardContent></Card>
            )}
          </TabsContent>
          <TabsContent value="catalog">
        {/* BARRA DE PESQUISA & FILTROS INTELIGENTES */}
        <div className="mt-8 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="flex items-center gap-2 flex-1">
              {/* Live Search Input */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar por produto ou SKU..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 pr-8 h-10 text-sm bg-card/60 rounded-lg"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                    title="Limpar busca"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
              
              {/* Mobile Filter Toggle */}
              <Button 
                variant="outline" 
                onClick={() => setShowFilters(!showFilters)}
                className="sm:hidden h-10 px-3 flex items-center gap-2 bg-card/60"
              >
                <ListFilter className="size-4" /> Filtros {showFilters ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
              </Button>
            </div>

            {/* Selects Row */}
            <div className={`sm:flex flex-wrap items-center gap-2 ${showFilters ? "grid grid-cols-2 mt-2 sm:mt-0" : "hidden"}`}>
              <Select value={selectedType} onValueChange={(v: any) => setSelectedType(v)}>
                <SelectTrigger className="h-10 text-xs sm:text-sm w-full sm:w-36 bg-card/60" style={selectedType !== "all" ? { borderColor: store.primary_color } : undefined}>
                  <SelectValue placeholder="Tipo">{selectedType === "all" ? "Tipo" : undefined}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  <SelectItem value="pre">Pré-venda</SelectItem>
                  <SelectItem value="pronta">Pronta entrega</SelectItem>
                  {store.wheels_enabled && <SelectItem value="rodinhas">Rodinhas</SelectItem>}
                </SelectContent>
              </Select>

              <Select value={selectedBrand} onValueChange={(v: any) => setSelectedBrand(v)}>
                <SelectTrigger className="h-10 text-xs sm:text-sm w-full sm:w-36 bg-card/60" style={selectedBrand !== "all" ? { borderColor: store.primary_color } : undefined}>
                  <SelectValue placeholder="Marca">{selectedBrand === "all" ? "Marca" : undefined}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas</SelectItem>
                  {allAvailableBrands.map(b => (
                    <SelectItem key={b} value={b}>{b}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={sortBy} onValueChange={(v: any) => setSortBy(v)}>
                <SelectTrigger className="h-10 text-xs sm:text-sm w-full sm:w-48 bg-card/60 col-span-2 sm:col-span-1">
                  <SelectValue placeholder="Ordenação" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="recent">Mais novo ao mais antigo</SelectItem>
                  <SelectItem value="name">Nome (A - Z)</SelectItem>
                  <SelectItem value="price_asc">Menor Preço</SelectItem>
                  <SelectItem value="price_desc">Maior Preço</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            {/* Pills Type selection */}
            <div className="flex flex-wrap items-center gap-1 border border-border/20 p-1 rounded-full bg-card/30 w-fit">
               <button
                  type="button"
                  onClick={() => setSelectedType("all")}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                    selectedType === "all"
                      ? "text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  style={selectedType === "all" ? { backgroundColor: themeColor, color: themeTextColor } : undefined}
                >
                  Todos
               </button>
               <button
                  type="button"
                  onClick={() => setSelectedType("pre")}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                    selectedType === "pre"
                      ? "text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  style={selectedType === "pre" ? { backgroundColor: themeColor } : undefined}
                >
                  Pré-venda
               </button>
               <button
                  type="button"
                  onClick={() => setSelectedType("pronta")}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                    selectedType === "pronta"
                      ? "text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  style={selectedType === "pronta" ? { backgroundColor: themeColor } : undefined}
                >
                  Pronta entrega
               </button>
              {store.wheels_enabled && <button type="button" onClick={() => setSelectedType("rodinhas")} aria-pressed={selectedType === "rodinhas"} className="rounded-full px-4 py-1.5 text-xs font-semibold" style={selectedType === "rodinhas" ? {backgroundColor:themeColor,color:themeTextColor} : undefined}>Rodinhas</button>}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {storeShowsOutOfStock && (
                <Button
                  variant={onlyInStock ? "default" : "outline"}
                  size="sm"
                  className="h-9 text-xs px-3 gap-1.5 rounded-full"
                  onClick={() => setOnlyInStock(!onlyInStock)}
                  style={onlyInStock ? { backgroundColor: themeColor, color: themeTextColor } : undefined}
                >
                  <span>Somente em estoque</span>
                </Button>
              )}

              <div className="flex items-center rounded-full border border-border/40 p-0.5 bg-card/60">
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className={`flex items-center justify-center p-1.5 rounded-full transition-all ${
                    viewMode === "grid"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  title="Visualização em Grade"
                >
                  <LayoutGrid className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  className={`flex items-center justify-center p-1.5 rounded-full transition-all ${
                    viewMode === "list"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  title="Visualização em Lista Compacta"
                >
                  <List className="size-3.5" />
                </button>
              </div>

              {hasActiveFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetFilters}
                  className="h-9 text-xs text-muted-foreground hover:text-foreground px-2"
                  title="Limpar todos os filtros"
                >
                  <X className="size-3 mr-1" /> Limpar
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Resumo de Resultados & Itens por Página */}
        <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {isCatalogFetching && <Loader2 className="mr-1.5 inline size-3 animate-spin" aria-hidden="true" />}
            Exibindo{" "}
            <strong>
              {catalogTotal > 0 ? (currentPage - 1) * itemsPerPage + 1 : 0}
            </strong>{" "}
            a{" "}
            <strong>
              {Math.min(currentPage * itemsPerPage, catalogTotal)}
            </strong>{" "}
            de <strong>{catalogTotal}</strong> {catalogTotal === 1 ? "miniatura" : "miniaturas"}
            {totalPages > 1 && ` (Página ${currentPage} de ${totalPages})`}
            {searchQuery && ` para "${searchQuery}"`}
          </span>

          {catalogTotal > 12 && (
            <div className="flex items-center gap-2">
              <span>Exibir por página:</span>
              <div className="flex items-center gap-1">
                {[12, 24, 48, 96].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setItemsPerPage(num)}
                    className={`px-2 py-0.5 rounded text-xs font-semibold transition-all ${
                      itemsPerPage === num
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "bg-muted/40 hover:bg-muted text-muted-foreground"
                    }`}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Mensagem de vazio quando não há miniaturas */}
        {catalogTotal === 0 ? (
          <InterfaceState
            className="mt-8"
            icon={Package}
            title="Nenhuma miniatura encontrada"
            description={
              searchQuery
                ? `Não encontramos nenhum modelo compatível com "${searchQuery}". Tente pesquisar por outros termos.`
                : "Não há miniaturas disponíveis com os filtros selecionados no momento."
            }
            action={
              hasActiveFilters ? (
                <Button size="sm" variant="outline" onClick={resetFilters}>
                  Limpar todos os filtros
                </Button>
              ) : undefined
            }
          />
        ) : (
          /* Seções por Marca */
          <div className="mt-6 space-y-10">
            {filteredBrands.map((brand) => {
              const brandProducts = brandsMap[brand];
              if (!brandProducts || brandProducts.length === 0) return null;

              return (
                <section key={brand} className="space-y-4">
                  <div className="flex items-center gap-2.5 border-b border-border/20 pb-2.5">
                    <h3 className="text-lg font-bold tracking-tight">{brand}</h3>
                    <span className="text-xs text-muted-foreground font-medium">
                      {brandProducts.length} {brandProducts.length === 1 ? "modelo" : "modelos"}
                    </span>
                  </div>

                  {viewMode === "list" ? (
                    <div className="space-y-2.5">
                      {brandProducts.map((p) => {
                        const signal = getProductSignalAmount(p);
                        const customBadge = getProductBadge(p.id, (p as any).custom_badge);
                        return (
                          <a
                            key={p.id}
                            href={getProductUrl(slug ?? "loja", p.slug || p.id)}
                            className="group block"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-border/30 bg-card/60 hover:bg-card hover:border-primary/40 transition-all shadow-sm">
                              {/* Foto + Informações da Miniatura */}
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="relative size-16 sm:size-20 shrink-0 rounded-lg overflow-hidden bg-muted border border-border/20">
                                  {p.image_url ? (
                                    <img
                                      src={getProductCardImageUrl(p.image_url)}
                                      alt={p.model}
                                      loading="lazy"
                                      decoding="async"
                                      className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                                    />
                                  ) : (
                                    <div className="flex h-full items-center justify-center text-muted-foreground">
                                      <Package className="size-6" />
                                    </div>
                                  )}
                                </div>

                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] uppercase font-bold text-muted-foreground">
                                      {p.brand} · {p.scale}
                                    </span>
                                    {(p as any).sku && (
                                      <span className="font-mono text-[9px] bg-muted/80 text-muted-foreground px-1.5 py-0.2 rounded border border-border/20">
                                        SKU: {(p as any).sku}
                                      </span>
                                    )}
                                    {customBadge && (
                                      <span className="rounded px-1.5 py-0.2 text-[9px] font-bold text-white bg-gradient-to-r from-amber-500 to-orange-600">
                                        {customBadge}
                                      </span>
                                    )}
                                    {p.stock > 0 && p.stock <= 2 && (
                                      <span className="rounded px-1.5 py-0.2 text-[9px] font-bold text-white bg-rose-600">
                                        Últimas {p.stock} un.
                                      </span>
                                    )}
                                  </div>

                                  <h4 className="font-semibold text-sm line-clamp-1 text-foreground group-hover:text-primary transition-colors">
                                    {p.model}
                                  </h4>

                                  {(p as any).observation && (
                                    <p className="text-xs text-muted-foreground line-clamp-1 italic">
                                      {(p as any).observation}
                                    </p>
                                  )}

                                  <div className="flex items-center gap-2 pt-0.5 flex-wrap text-xs">
                                    <Badge variant={p.is_open ? "secondary" : "outline"} className="text-[10px] px-1.5 py-0">
                                      {formatStockRemaining(p, store.id, (store as any).stock_display_threshold)}
                                    </Badge>

                                    {signal.isSemSinal ? (
                                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                        Sem sinal (Pagar na chegada)
                                      </span>
                                    ) : (
                                      <span className="text-[11px] text-muted-foreground">
                                        Sinal: <strong className="text-primary">{brl(signal.amount)}</strong>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Preço & Botões de Ação */}
                              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-border/20">
                                <div className="text-left sm:text-right">
                                  <span className="text-[10px] uppercase font-semibold text-muted-foreground block">
                                    À vista
                                  </span>
                                  <span className="font-display text-base sm:text-lg font-bold" style={{ color: store.primary_color }}>
                                    {brl(Number(p.price))}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <button
                                    onClick={(e) => handleQuickAdd(e, p)}
                                    className="p-2 rounded-lg text-white shadow-sm hover:scale-105 transition-transform"
                                    style={{ backgroundColor: themeColor, color: themeTextColor }}
                                    title="Adicionar ao carrinho"
                                  >
                                    <ShoppingCart className="size-4" />
                                  </button>
                                  <Button
                                    size="sm"
                                    className="font-semibold text-xs h-9 px-3 gap-1"
                                    style={p.is_open && p.stock > 0 ? { backgroundColor: themeColor, color: themeTextColor } : undefined}
                                    variant={p.is_open && p.stock > 0 ? "default" : "outline"}
                                  >
                                    <BookmarkCheck className="size-3.5" />
                                    <span>Reservar</span>
                                  </Button>
                                </div>
                              </div>
                            </div>
                          </a>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
                      {brandProducts.map((p) => (
                        <StoreProductCard
                          key={p.id}
                          product={p}
                          storeSlug={slug || "loja"}
                          primaryColor={store.primary_color}
                          customBadge={getProductBadge(p.id, (p as any).custom_badge)}
                          stockDisplayThreshold={(store as any).stock_display_threshold}
                          onAdd={handleQuickAdd}
                        />
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}

        <CatalogPagination
          currentPage={currentPage}
          totalPages={totalPages}
          primaryColor={themeColor}
          primaryTextColor={themeTextColor}
          onPageChange={setCurrentPage}
        />

          </TabsContent>
        </Tabs>
        {/* Seção de Avaliações dos Clientes */}
        <StoreReviewsSection storeId={store.id} storeName={store.name} primaryColor={store.primary_color} />
      </main>
      <AppFooter storeInfo={data?.store || undefined} />
    </div>
  );
}
