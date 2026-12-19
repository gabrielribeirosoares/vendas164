import { ProductVariantsInput } from "./ProductVariantsInput";
import { getColorVariants, variantsToJson, validateVariants, type ColorVariant } from "@/lib/productVariants";
import { ManualReservationDialog } from "./ManualReservationDialog";
import { BookmarkCheck, CopyPlus, Zap, Sparkles, Clock } from "lucide-react";
import { formatDeadlineHours, getProductInstallmentInfo, hasNoSignalRequirement, isProntaEntrega } from "@/lib/format";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageCircle, Pencil, Plus, Search, Share2, Trash2, X, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { toast } from "sonner";
import { buildProductWhatsAppAnnouncement } from "@/lib/productAnnouncement";
import { syncBlingManualStockServer } from "@/lib/bling";
import { getProductBadge, saveProductBadge, saveProductCategory, PRESET_BADGES, getReadableTextColor } from "@/lib/storeCustomizations";
import { BlingIntegrationDialog } from "@/components/vendedor/BlingIntegrationDialog";
import { InterfaceState } from "@/components/InterfaceState";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { brl, slugify } from "@/lib/format";
import { getStoreFullUrl } from "@/lib/subdomain";
import { getStoreBrands, saveStoreBrands } from "@/lib/brands";
import { getProductTotalStock } from "@/lib/stock";
import { ProductPhotosInput } from "./ProductPhotosInput";
import {
  EMPTY_PRODUCT_FISCAL_FIELDS,
  ProductFiscalFieldsSection,
  stripFiscalColumns,
  validateAndBuildProductFiscalPayload,
} from "./ProductFiscalFieldsSection";
import { getProductImageUrls } from "@/lib/imageUrls";
import type { Tables } from "@/integrations/supabase/types";

type Store = Tables<"stores">;
type Product = Tables<"products">;

const emptyProduct = {
  brand: "",
  model: "",
  sku: "",
  observation: "",
  scale: "1:64",
  price: "",
  cost_price: "",
  max_installments: "1",
  has_surcharge: "false",
  installment_price: "",
  down_payment_amount: "",
  release_date: "",
  stock: "1",
  payment_deadline_date: "",
  payment_deadline_hours: "24",
  image_url: "",
  bulk_discount_threshold: "",
  bulk_discount_price: "",
  bulk_has_installment_surcharge: "false",
  bulk_installment_price: "",
  category: "pre_venda",
  badge: "",
  ...EMPTY_PRODUCT_FISCAL_FIELDS,
};

export function ProductsTab({
  store,
  products,
  userId,
  mode = "pre_venda",
  onSelectTab,
  onlyOutOfStock = false,
  onClearStockFilter,
  waitlistCounts,
}: {
  store: Store;
  products: Product[];
  userId: string;
  mode?: "pre_venda" | "pronta_entrega" | "rodinhas" | "all";
  onSelectTab?: (tab: string) => void;
  onlyOutOfStock?: boolean;
  onClearStockFilter?: () => void;
  waitlistCounts?: Record<string, number>;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ ...emptyProduct, category: (mode === "pronta_entrega" || mode === "rodinhas") ? "pronta_entrega" : "pre_venda" });
  const [variants, setVariants] = useState<ColorVariant[]>([]);
  const [saving, setSaving] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [manualDialogOpen, setManualDialogOpen] = useState(false);
  const [manualReservationProduct, setManualReservationProduct] = useState<Product | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrand, setSelectedBrand] = useState<string>("all");
  const [isCustomBrand, setIsCustomBrand] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [blingOpen, setBlingOpen] = useState(false);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [bulkWorking, setBulkWorking] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  useEffect(() => {
    setSelectedProductIds(new Set());
  }, [mode, store.id]);

  const isBlingEligible = mode !== "rodinhas";

  const activeColor = store.primary_color || "#e11d48";
  const activeTextColor = getReadableTextColor(activeColor);

  const displayedProducts = useMemo(() => {
    const ordinaryProducts = products.filter(p => p.product_kind !== "rodinhas");
    let list = mode === "rodinhas" ? products.filter(p => p.product_kind === "rodinhas" && (!onlyOutOfStock || p.stock === 0)) : ordinaryProducts;
    if (mode === "pronta_entrega") {
      list = ordinaryProducts.filter((p) => isProntaEntrega(p) && (!onlyOutOfStock || p.stock === 0));
    } else if (mode === "pre_venda") {
      list = ordinaryProducts.filter((p) => !isProntaEntrega(p) && (!onlyOutOfStock || p.stock === 0));
    } else if (onlyOutOfStock) {
      list = list.filter((p) => p.stock === 0);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((p) => {
        const modelMatch = (p.model || "").toLowerCase().includes(q);
        const brandMatch = (p.brand || "").toLowerCase().includes(q);
        const skuMatch = ((p as any).sku || "").toLowerCase().includes(q);
        const obsMatch = ((p as any).observation || "").toLowerCase().includes(q);
        return modelMatch || brandMatch || skuMatch || obsMatch;
      });
    }

    // Ordenação alfabética obrigatória (Marca A-Z -> Modelo A-Z)
    return [...list].sort((a, b) => {
      const brandA = (a.brand || "Outros").trim();
      const brandB = (b.brand || "Outros").trim();
      const brandComp = brandA.localeCompare(brandB, "pt-BR", { numeric: true, sensitivity: "base" });
      if (brandComp !== 0) return brandComp;

      const modelA = (a.model || "").trim();
      const modelB = (b.model || "").trim();
      const modelComp = modelA.localeCompare(modelB, "pt-BR", { numeric: true, sensitivity: "base" });
      if (modelComp !== 0) return modelComp;

      const skuA = ((a as any).sku || "").trim();
      const skuB = ((b as any).sku || "").trim();
      if (skuA || skuB) {
        const skuComp = skuA.localeCompare(skuB, "pt-BR", { numeric: true, sensitivity: "base" });
        if (skuComp !== 0) return skuComp;
      }

      return (a.created_at || "").localeCompare(b.created_at || "");
    });
  }, [products, mode, searchQuery, onlyOutOfStock]);

  const configuredBrands = useMemo(() => getStoreBrands(store.id), [store.id]);
  const availableBrandOptions = useMemo(() => {
    const set = new Set([...configuredBrands]);
    displayedProducts.forEach((p) => p.brand && set.add(p.brand.trim()));
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" }));
  }, [configuredBrands, displayedProducts]);

  const brandsMap: Record<string, Product[]> = {};
  for (const p of displayedProducts) {
    const brandName = (p.brand || "Outros").trim();
    if (!brandsMap[brandName]) brandsMap[brandName] = [];
    brandsMap[brandName].push(p);
  }
  const brandList = Object.keys(brandsMap).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" }));

  const DEFAULT_PAGE_SIZE = 25;
  const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 0]; // 0 = Todos
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    setPage(0);
  }, [searchQuery, selectedBrand, mode, onlyOutOfStock, pageSize]);

  const brandFilteredProducts = useMemo(() => {
    if (selectedBrand === "all") return displayedProducts;
    return displayedProducts.filter((p) => (p.brand || "Outros").trim() === selectedBrand);
  }, [displayedProducts, selectedBrand]);

  const totalProducts = brandFilteredProducts.length;
  const isAllPages = pageSize === 0;
  const pages = isAllPages ? 1 : Math.max(1, Math.ceil(totalProducts / pageSize));
  const safePage = Math.min(page, Math.max(0, pages - 1));
  const startRow = totalProducts > 0 ? (isAllPages ? 1 : safePage * pageSize + 1) : 0;
  const endRow = isAllPages ? totalProducts : Math.min(totalProducts, (safePage + 1) * pageSize);
  const paginatedProducts = isAllPages
    ? brandFilteredProducts
    : brandFilteredProducts.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const paginatedBrandsMap: Record<string, Product[]> = {};
  for (const p of paginatedProducts) {
    const brandName = (p.brand || "Outros").trim();
    if (!paginatedBrandsMap[brandName]) paginatedBrandsMap[brandName] = [];
    paginatedBrandsMap[brandName].push(p);
  }
  const paginatedBrandList = Object.keys(paginatedBrandsMap).sort((a, b) =>
    a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" })
  );

  const pageProductIds = useMemo(() => paginatedProducts.map((p) => p.id), [paginatedProducts]);
  const allFilteredIds = useMemo(() => brandFilteredProducts.map((p) => p.id), [brandFilteredProducts]);
  const selectedIdsArray = useMemo(
    () => Array.from(selectedProductIds).filter((id) => products.some((p) => p.id === id)),
    [selectedProductIds, products],
  );
  const allPageSelected = pageProductIds.length > 0 && pageProductIds.every((id) => selectedProductIds.has(id));

  function toggleSelectProduct(id: string) {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectPage() {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const id of pageProductIds) next.delete(id);
      } else {
        for (const id of pageProductIds) next.add(id);
      }
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedProductIds(new Set(allFilteredIds));
  }

  async function handleBulkToggleOpen(open: boolean) {
    if (selectedIdsArray.length === 0 || bulkWorking) return;
    setBulkWorking(true);
    try {
      const { error } = await supabase
        .from("products")
        .update({ is_open: open })
        .eq("store_id", store.id)
        .in("id", selectedIdsArray);
      if (error) throw error;
      setSelectedProductIds(new Set());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["store-products"] }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["catalog-page"] }),
      ]);
      toast.success(
        `${selectedIdsArray.length} ${selectedIdsArray.length === 1 ? "miniatura atualizada" : "miniaturas atualizadas"} (${open ? "abertas" : "fechadas"}).`,
      );
    } catch {
      toast.error("Não foi possível atualizar o status em lote.");
    } finally {
      setBulkWorking(false);
    }
  }

  async function handleBulkMoveMode(target: "pronta_entrega" | "pre_venda") {
    if (selectedIdsArray.length === 0 || bulkWorking) return;
    setBulkWorking(true);
    try {
      const patch: {
        release_date: string | null;
        payment_deadline_hours: number;
        payment_deadline_date?: string | null;
        down_payment_amount?: number | null;
      } = target === "pronta_entrega"
        ? {
            release_date: null,
            payment_deadline_hours: 0,
            payment_deadline_date: null,
            down_payment_amount: null,
          }
        : {
            payment_deadline_hours: 24,
            release_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
          };

      let { error } = await supabase
        .from("products")
        .update(patch as any)
        .eq("store_id", store.id)
        .in("id", selectedIdsArray);

      if (error && (error.code === "PGRST204" || (error as any).status === 400)) {
        delete patch.payment_deadline_date;
        delete patch.down_payment_amount;
        const retry = await supabase
          .from("products")
          .update(patch as any)
          .eq("store_id", store.id)
          .in("id", selectedIdsArray);
        error = retry.error;
      }
      if (error) throw error;

      for (const id of selectedIdsArray) {
        saveProductCategory(id, target);
        if (target === "pre_venda" && getProductBadge(id) === "Pronta Entrega") {
          saveProductBadge(id, "");
        }
      }

      setSelectedProductIds(new Set());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["store-products"] }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["catalog-page"] }),
      ]);
      toast.success(
        `${selectedIdsArray.length} ${selectedIdsArray.length === 1 ? "miniatura movida" : "miniaturas movidas"} para ${target === "pronta_entrega" ? "Pronta Entrega" : "Pré-venda"}.`,
      );
    } catch {
      toast.error("Não foi possível mover as miniaturas selecionadas.");
    } finally {
      setBulkWorking(false);
    }
  }

  async function handleBulkDelete() {
    if (selectedIdsArray.length === 0 || bulkWorking) return;
    setBulkWorking(true);
    try {
      const { data: linkedOrders, error: ordersError } = await supabase
        .from("orders")
        .select("product_id")
        .eq("store_id", store.id)
        .in("product_id", selectedIdsArray);
      if (ordersError) throw ordersError;

      const blockedSet = new Set((linkedOrders ?? []).map((row) => row.product_id));
      const deletableIds = selectedIdsArray.filter((id) => !blockedSet.has(id));

      if (deletableIds.length > 0) {
        await supabase.from("waitlist").delete().in("product_id", deletableIds);
        const { error: deleteError } = await supabase
          .from("products")
          .delete()
          .eq("store_id", store.id)
          .in("id", deletableIds);
        if (deleteError) throw deleteError;
      }

      setBulkDeleteOpen(false);
      setSelectedProductIds(new Set());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["store-products"] }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["catalog-page"] }),
      ]);

      if (deletableIds.length > 0 && blockedSet.size > 0) {
        toast.warning(
          `${deletableIds.length} removida(s). ${blockedSet.size} mantida(s) porque possuem reservas vinculadas.`,
        );
      } else if (deletableIds.length > 0) {
        toast.success(`${deletableIds.length} ${deletableIds.length === 1 ? "miniatura removida" : "miniaturas removidas"}.`);
      } else {
        toast.error("Nenhuma miniatura removida: todas possuem reservas vinculadas.");
      }
    } catch {
      toast.error("Não foi possível excluir as miniaturas selecionadas.");
    } finally {
      setBulkWorking(false);
    }
  }

  function handleReserveUnidade(p: Product) {
    if (!p.is_open) return toast.error("Este item está fechado para reservas.");
    if (p.stock <= 0) return toast.error("Não há unidades disponíveis para esta miniatura.");

    setManualReservationProduct(p);
    setManualDialogOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.brand.trim()) {
      return toast.error("Por favor, selecione ou informe a marca da miniatura.");
    }

    const variantsError = validateVariants(variants);
    if (variantsError) return toast.error(variantsError);
    const fiscalResult = validateAndBuildProductFiscalPayload(form);
    if (fiscalResult.error) return toast.error(fiscalResult.error);
    setSaving(true);
    const isPronta = (form as any).category === "pronta_entrega" || mode === "pronta_entrega" || mode === "rodinhas";
    const isSemSinal = isPronta || (form as any).signal_rule === "sem_sinal";
    let computedHours = isSemSinal ? 0 : 24;
    if (!isSemSinal && form.payment_deadline_date) {
      const targetDate = new Date(form.payment_deadline_date + "T23:59:59");
      computedHours = Math.max(0, Math.round((targetDate.getTime() - Date.now()) / (1000 * 60 * 60)));
    } else if (!isSemSinal && (form.down_payment_amount === "" || Number(form.down_payment_amount || 0) === 0)) {
      computedHours = 0;
    }

    const maxInst = Number(form.max_installments || 1);
    const hasSurcharge = maxInst > 1 && form.has_surcharge === "true";
    const instPrice = maxInst > 1 ? (hasSurcharge && form.installment_price ? Number(form.installment_price) : Number(form.price || 0)) : null;

    const effectiveBadgeForDb = (form as any).badge || (isPronta ? "Pronta Entrega" : "");
    const payload: any = {
      store_id: store.id,
      product_kind: mode === "rodinhas" ? "rodinhas" : "miniatura",
      ...(variants.length ? { color_variants: variantsToJson(variants) } : {}),
      brand: form.brand.trim(),
      model: form.model.trim(),
      sku: form.sku?.trim() || null,
      observation: form.observation?.trim() || null,
      custom_badge: effectiveBadgeForDb || null,
      scale: form.scale,
      price: Number(form.price || 0),
      cost_price: form.cost_price ? Number(form.cost_price) : null,
      max_installments: maxInst,
      has_installment_surcharge: hasSurcharge,
      installment_price: instPrice,
      price_2x: maxInst === 2 ? instPrice : null,
      release_date: isPronta ? null : (form.release_date ? (form.release_date.length === 7 ? form.release_date + "-01" : form.release_date) : null),
      payment_deadline_date: isSemSinal ? null : (form.payment_deadline_date || null),
      payment_deadline_hours: isSemSinal ? 0 : computedHours,
      down_payment_amount: isSemSinal || form.down_payment_amount === "" ? null : Number(form.down_payment_amount || 0),
      stock: variants.length ? variants.reduce((sum, v) => sum + v.stock, 0) : Number(form.stock || 0),
      initial_stock: variants.length ? variants.reduce((sum, v) => sum + v.stock, 0) : Number(form.stock || 0),
      image_url: form.image_url || variants.find(v => v.image_url)?.image_url || null,
      slug: slugify(`${form.brand.trim()}-${form.model.trim()}`),
      bulk_discount_threshold: (form as any).bulk_discount_threshold ? Number((form as any).bulk_discount_threshold) : null,
      bulk_discount_price: (form as any).bulk_discount_price ? Number((form as any).bulk_discount_price) : null,
      bulk_has_installment_surcharge: (form as any).bulk_has_installment_surcharge === "true",
      bulk_installment_price: (form as any).bulk_has_installment_surcharge === "true" && (form as any).bulk_installment_price ? Number((form as any).bulk_installment_price) : null,
      ...fiscalResult.payload,
    };

    let { error } = await supabase.from("products").insert(payload);

    if (error && (error.code === "PGRST204" || error.message?.includes("fiscal_") || (error as any).status === 400)) {
      stripFiscalColumns(payload);
      const retry = await supabase.from("products").insert(payload);
      error = retry.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("custom_badge") || (error as any).status === 400)) {
      delete payload.custom_badge;
      const retry = await supabase.from("products").insert(payload);
      error = retry.error;
    }

    // Fallbacks progressivos para lidar com colunas opcionais ausentes no banco
    if (error && (error.code === "PGRST204" || error.message?.includes("sku") || error.message?.includes("observation") || (error as any).status === 400)) {
      delete payload.sku;
      delete payload.observation;
      const retry = await supabase.from("products").insert(payload);
      error = retry.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("initial_stock") || (error as any).status === 400)) {
      delete (payload as any).initial_stock;
      const retry = await supabase.from("products").insert(payload);
      error = retry.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("bulk_discount") || error.message?.includes("bulk_has_installment_surcharge") || error.message?.includes("bulk_installment_price") || (error as any).status === 400)) {
      delete payload.bulk_discount_threshold;
      delete payload.bulk_discount_price;
      delete payload.bulk_has_installment_surcharge;
      delete payload.bulk_installment_price;
      const retry = await supabase.from("products").insert(payload);
      error = retry.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("cost_price") || (error as any).status === 400)) {
      delete payload.cost_price;
      const retry = await supabase.from("products").insert(payload);
      error = retry.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("max_installments") || error.message?.includes("has_installment_surcharge") || (error as any).status === 400)) {
      delete payload.max_installments;
      delete payload.price_2x;
      delete payload.installment_price;
      delete payload.has_installment_surcharge;
      const retry = await supabase.from("products").insert(payload);
      error = retry.error;
    }

    if (error) {
      delete payload.payment_deadline_date;
      const retry1 = await supabase.from("products").insert(payload);
      error = retry1.error;

      if (error) {
        delete payload.down_payment_amount;
        const retry2 = await supabase.from("products").insert(payload);
        error = retry2.error;
      }
    }

    setSaving(false);
    if (error) return toast.error("Não foi possível salvar a miniatura.");

    // Se adicionou uma marca customizada, salvar na lista da loja
    if (form.brand.trim() && !configuredBrands.includes(form.brand.trim())) {
      saveStoreBrands(store.id, [...configuredBrands, form.brand.trim()]);
    }

    const effectiveBadge = (form as any).badge || (isPronta ? "Pronta Entrega" : "");
    if (isPronta || effectiveBadge) {
      const { data: latest } = await supabase.from("products").select("id").eq("store_id", store.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (latest) {
        if (isPronta) {
          saveProductCategory(latest.id, "pronta_entrega");
        }
        if (effectiveBadge) {
          saveProductBadge(latest.id, effectiveBadge);
        }
      }
    }

    setVariants([]);
    setForm({ ...emptyProduct, category: (mode === "pronta_entrega" || mode === "rodinhas") ? "pronta_entrega" : "pre_venda" });
    setSheetOpen(false);
    setIsCustomBrand(false);
    queryClient.invalidateQueries({ queryKey: ["store-products"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
    queryClient.invalidateQueries({ queryKey: ["store-orders"] });
    toast.success(isPronta ? "Item a pronta entrega cadastrado!" : "Pré-venda cadastrada!");
  }

  async function toggleOpen(product: Product) {
    await supabase.from("products").update({ is_open: !product.is_open }).eq("id", product.id);
    queryClient.invalidateQueries();
  }

  async function handleQuickStock(product: Product, delta: number) {
    if (getColorVariants(product).length) { setEditingProduct(product); return toast.info("Ajuste o estoque de cada combinação na edição do produto."); }
    const currentStock = product.stock ?? 0;
    const newStock = Math.max(0, currentStock + delta);
    // initial_stock acompanha o delta: se lojista adiciona/remove unidades, o total original muda junto
    const currentInitial = (product as any).initial_stock ?? currentStock;
    const newInitial = Math.max(newStock, currentInitial + delta);

    let { error } = await supabase.from("products").update({
      stock: newStock,
      initial_stock: newInitial,
      is_open: product.is_open,
    }).eq("id", product.id);

    // Se a coluna initial_stock ainda não existir no banco, tenta sem ela
    if (error && ((error as any).status === 400 || error.message?.includes("initial_stock"))) {
      const retry = await supabase.from("products").update({
        stock: newStock,
        is_open: product.is_open,
      }).eq("id", product.id);
      error = retry.error;
    }

    if (error) return toast.error("Erro ao alterar estoque.");
    const actualDelta = newStock - currentStock;
    if (actualDelta !== 0) {
      void syncBlingManualStockServer({
        data: { storeId: store.id, productId: product.id, newStock, delta: actualDelta },
      })
        .then((res) => {
          if (res && "error" in res && res.error) {
            toast.warning(`Estoque salvo na loja, mas houve erro ao enviar ao Bling: ${res.error}`);
          }
        })
        .catch(() => {});
    }
    queryClient.invalidateQueries();
    toast.success(`Estoque de "${product.model}": ${newStock} un.`);
  }

  function handleDuplicateProduct(p: Product) {
    setVariants(getColorVariants(p).map(v => ({ ...v, id: crypto.randomUUID(), stock: 0 })));
    setForm({
      brand: p.brand || "",
      model: `${p.model} (Nova Edição)`,
      sku: (p as any).sku ? `${(p as any).sku}-DUP` : "",
      observation: (p as any).observation || "",
      scale: p.scale || "1:64",
      price: String(p.price || ""),
      cost_price: (p as any).cost_price ? String((p as any).cost_price) : "",
      max_installments: String((p as any).max_installments || "1"),
      has_surcharge: (p as any).has_installment_surcharge ? "true" : "false",
      installment_price: (p as any).installment_price ? String((p as any).installment_price) : "",
      down_payment_amount: (p as any).down_payment_amount ? String((p as any).down_payment_amount) : "",
      release_date: p.release_date ? p.release_date.slice(0, 7) : "",
      stock: "1",
      payment_deadline_date: (p as any).payment_deadline_date || "",
      payment_deadline_hours: String((p as any).payment_deadline_hours || "24"),
      image_url: p.image_url || "",
      bulk_discount_threshold: (p as any).bulk_discount_threshold ? String((p as any).bulk_discount_threshold) : "",
      bulk_discount_price: (p as any).bulk_discount_price ? String((p as any).bulk_discount_price) : "",
      bulk_has_installment_surcharge: (p as any).bulk_has_installment_surcharge ? "true" : "false",
      bulk_installment_price: (p as any).bulk_installment_price ? String((p as any).bulk_installment_price) : "",
    } as any);

    if (p.brand && !availableBrandOptions.includes(p.brand)) {
      setIsCustomBrand(true);
    } else {
      setIsCustomBrand(false);
    }

    toast.info(`Dados de "${p.model}" carregados no formulário de cadastro!`);
    setSheetOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function remove(product: Product) {
    try {
      // Primeiro remove da waitlist (pode ter FK sem cascade)
      await supabase.from("waitlist").delete().eq("product_id", product.id);

      const { error } = await supabase.from("products").delete().eq("id", product.id);

      if (error) {
        // FK ainda ativa por orders vinculadas — orienta o lojista
        if ((error as any).status === 400 || (error as any).code === "23503") {
          toast.error(
            "Não é possível excluir: há reservas vinculadas a esta pré-venda. Cancele ou exclua as reservas antes de remover o produto."
          );
          return;
        }
        toast.error("Erro ao remover a miniatura.");
        return;
      }

      queryClient.invalidateQueries();
      toast.success("Miniatura removida.");
    } catch {
      toast.error("Erro ao remover a miniatura.");
    }
  }

  return (
    <>
      {/* Sheet lateral com o formulário */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto">
          <SheetHeader className="mb-4">
            <SheetTitle className="text-lg font-semibold flex items-center gap-2">
              {mode === "pronta_entrega" ? (
                <>
                  <Zap className="size-5 text-emerald-500" />
                  <span>Cadastrar miniatura a pronta entrega</span>
                </>
              ) : (
                <span>{mode === "rodinhas" ? "Cadastrar rodinhas" : "Nova pré-venda"}</span>
              )}
            </SheetTitle>
          </SheetHeader>
            <form onSubmit={submit} onInvalidCapture={(event) => { if (event.target instanceof HTMLElement) { const section = event.target.closest("details"); if (section) section.open = true; } }} className="space-y-4">
              <div className="space-y-1.5">
                {mode === "rodinhas" && <ProductVariantsInput value={variants} onChange={setVariants} userId={userId} disabled={saving} />}
                <ProductPhotosInput
                  images={getProductImageUrls(form.image_url)}
                  onChange={(next) => {
                    setForm((f) => ({
                      ...f,
                      image_url: next.length > 1 ? JSON.stringify(next) : (next[0] || ""),
                    }));
                  }}
                  userId={userId}
                  disabled={saving}
                />
              </div>
              <div className="grid grid-cols-1 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="brand" className="text-xs font-medium text-muted-foreground">Marca</Label>
                  <Select
                    value={
                      isCustomBrand || (form.brand && !availableBrandOptions.includes(form.brand))
                        ? "__custom"
                        : form.brand
                    }
                    onValueChange={(val) => {
                      if (val === "__custom") {
                        setIsCustomBrand(true);
                        setForm((f) => ({ ...f, brand: "" }));
                      } else {
                        setIsCustomBrand(false);
                        setForm((f) => ({ ...f, brand: val }));
                      }
                    }}
                  >
                    <SelectTrigger id="brand" className="bg-muted/20 border-border/30">
                      <SelectValue placeholder="Selecione a marca" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableBrandOptions.map((b) => (
                        <SelectItem key={b} value={b}>
                          {b}
                        </SelectItem>
                      ))}
                      <SelectItem value="__custom" className="font-semibold text-primary">+ Outra marca...</SelectItem>
                    </SelectContent>
                  </Select>
                  {(isCustomBrand || (form.brand && !availableBrandOptions.includes(form.brand))) && (
                    <Input
                      placeholder="Digite a nova marca..."
                      maxLength={40}
                      required
                      value={form.brand}
                      onChange={(e) => setForm({ ...form, brand: e.target.value })}
                      className="text-xs sm:text-sm bg-muted/20 border-border/30"
                    />
                  )}
                </div>

              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <Label htmlFor="model" className="text-xs font-medium text-muted-foreground">Modelo</Label>
                  <Input
                    id="model"
                    required
                    maxLength={80}
                    value={form.model}
                    onChange={(e) => setForm({ ...form, model: e.target.value })}
                    className="bg-muted/20 border-border/30"
                  />
                </div>


              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

                <div className="space-y-1.5">
                  <Label htmlFor="price" className="text-xs font-medium text-muted-foreground">Venda À vista (R$)</Label>
                  <Input
                    id="price"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    placeholder="240"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    className="bg-muted/20 border-border/30"
                  />
                </div>
                {mode !== "pronta_entrega" && mode !== "rodinhas" && (
                  <div className="space-y-1.5 flex flex-col justify-end">
                    <Label htmlFor="signal_rule" className="text-xs font-medium text-muted-foreground whitespace-nowrap">Exigência Sinal</Label>
                    <Select 
                      value={(form as any).signal_rule || "aguardando_sinal"} 
                      onValueChange={(val) => {
                        if (val === 'sem_sinal') {
                          setForm({ ...form, signal_rule: 'sem_sinal', down_payment_amount: '', payment_deadline_date: '', payment_deadline_hours: '0' } as any);
                        } else {
                          setForm({ ...form, signal_rule: 'aguardando_sinal', payment_deadline_hours: '24' } as any);
                        }
                      }}
                    >
                      <SelectTrigger id="signal_rule" className="h-9 text-xs bg-muted/20 border-border/30 w-full text-foreground">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="aguardando_sinal">Obrigatório</SelectItem>
                        <SelectItem value="sem_sinal">Não obrigatório (Na chegada)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {mode !== "pronta_entrega" && mode !== "rodinhas" && ((form as any).signal_rule !== 'sem_sinal') && (
                  <div className="space-y-1.5 flex flex-col justify-end">
                    <Label htmlFor="down_payment" className="text-xs font-medium text-muted-foreground">Sinal (R$)</Label>
                    <Input
                      id="down_payment"
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Ex: 50 (Padrão 20%)"
                      value={form.down_payment_amount}
                      onChange={(e) => setForm({ ...form, down_payment_amount: e.target.value })}
                      className="bg-muted/20 border-border/30 h-9"
                    />
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="stock" className="text-xs font-medium text-muted-foreground">Unidades</Label>
                  <Input
                    id="stock"
                    type="number"
                    min="0"
                    required
                    value={variants.length ? variants.reduce((sum, v) => sum + v.stock, 0) : form.stock}
                    disabled={variants.length > 0}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="bg-muted/20 border-border/30"
                  />
                </div>
              </div>

              <details className="space-y-3 rounded-lg border border-border/30 bg-muted/15 p-4">
                <summary className="min-h-11 cursor-pointer text-sm font-semibold leading-6">Desconto por quantidade<span className="block text-xs font-normal text-muted-foreground">{Number((form as any).bulk_discount_threshold) > 0 ? `A partir de ${(form as any).bulk_discount_threshold} unidades` : "Opcional · configurar atacado"}</span></summary>
                <div className="space-y-3 pt-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="bulk_threshold" className="text-xs font-medium text-muted-foreground">A partir de (unidades)</Label>
                    <Input
                      id="bulk_threshold"
                      type="number"
                      min="2"
                      placeholder="Ex: 3"
                      value={(form as any).bulk_discount_threshold}
                      onChange={(e) => setForm({ ...form, bulk_discount_threshold: e.target.value } as any)}
                      className="bg-muted/20 border-border/30"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="bulk_price" className="text-xs font-medium text-muted-foreground">Novo Valor Unitário (R$)</Label>
                    <Input
                      id="bulk_price"
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Ex: 180"
                      value={(form as any).bulk_discount_price}
                      onChange={(e) => setForm({ ...form, bulk_discount_price: e.target.value } as any)}
                      className="bg-muted/20 border-border/30"
                    />
                  </div>
                </div>

                {Number(form.max_installments) > 1 && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-medium text-muted-foreground">Condição de parcelamento (Atacado)</Label>
                        <Select
                          value={(form as any).bulk_has_installment_surcharge}
                          onValueChange={(val) => setForm({ ...form, bulk_has_installment_surcharge: val } as any)}
                        >
                          <SelectTrigger className="bg-muted/20 border-border/30">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="false">Sem acréscimo (Mesmo valor)</SelectItem>
                            <SelectItem value="true">Com acréscimo (Valor customizado)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    {(form as any).bulk_has_installment_surcharge === "true" && (
                      <div className="space-y-1.5 pt-1 mt-3">
                        <Label htmlFor="bulk_inst_price" className="text-xs font-medium text-muted-foreground">Valor Total Parcelado no Atacado (R$)</Label>
                        <Input
                          id="bulk_inst_price"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="Ex: 200"
                          value={(form as any).bulk_installment_price}
                          onChange={(e) => setForm({ ...form, bulk_installment_price: e.target.value } as any)}
                          className="bg-muted/20 border-border/30"
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
              </details>

              <details className="space-y-3 rounded-lg border border-border/30 bg-muted/15 p-4"><summary className="min-h-11 cursor-pointer text-sm font-semibold leading-6">Parcelamento<span className="block text-xs font-normal text-muted-foreground">{Number(form.max_installments) > 1 ? `Até ${form.max_installments}x · ${(form as any).has_surcharge === "true" ? "com acréscimo" : "sem acréscimo"}` : "Somente à vista"}</span></summary>
                <div className="space-y-3 pt-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">Máximo de parcelas</Label>
                    <Select
                      value={form.max_installments}
                      onValueChange={(val) => setForm({ ...form, max_installments: val })}
                    >
                      <SelectTrigger className="bg-muted/20 border-border/30">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">1x (Apenas à vista)</SelectItem>
                        <SelectItem value="2">Até 2x</SelectItem>
                        <SelectItem value="3">Até 3x</SelectItem>
                        <SelectItem value="4">Até 4x</SelectItem>
                        <SelectItem value="5">Até 5x</SelectItem>
                        <SelectItem value="6">Até 6x</SelectItem>
                        <SelectItem value="10">Até 10x</SelectItem>
                        <SelectItem value="12">Até 12x</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {Number(form.max_installments) > 1 && (
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">Condição de parcelamento</Label>
                      <Select
                        value={form.has_surcharge}
                        onValueChange={(val) => setForm({ ...form, has_surcharge: val })}
                      >
                        <SelectTrigger className="bg-muted/20 border-border/30">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="false">Sem acréscimo (Mesmo valor)</SelectItem>
                          <SelectItem value="true">Com acréscimo (Valor customizado)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                {Number(form.max_installments) > 1 && (
                  <div>
                    {form.has_surcharge === "true" ? (
                      <div className="space-y-1.5 pt-1">
                        <Label htmlFor="inst_price" className="text-xs font-medium text-muted-foreground">Valor Total Parcelado (R$)</Label>
                        <Input
                          id="inst_price"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="Ex: 260"
                          value={form.installment_price}
                          onChange={(e) => setForm({ ...form, installment_price: e.target.value })}
                          className="bg-muted/20 border-border/30"
                        />
                        {Number(form.installment_price) > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            Fica <strong className="text-foreground">{form.max_installments}x de {brl(Number(form.installment_price) / Number(form.max_installments))}</strong> (com acréscimo)
                          </p>
                        )}
                      </div>
                    ) : (
                      Number(form.price) > 0 && (
                        <p className="text-[11px] text-muted-foreground pt-1">
                          Fica <strong className="text-foreground">{form.max_installments}x de {brl(Number(form.price) / Number(form.max_installments))}</strong> sem acréscimo.
                        </p>
                      )
                    )}
                  </div>
                )}
              </div>
              </details>
              {mode !== "pronta_entrega" && mode !== "rodinhas" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="release" className="text-xs font-medium text-muted-foreground">Data estimada</Label>
                    <Input
                      id="release"
                      type="month"
                      value={form.release_date}
                      onChange={(e) => setForm({ ...form, release_date: e.target.value })}
                      className="bg-muted/20 border-border/30"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="signal-deadline" className="text-xs font-medium text-muted-foreground">Data limite para o sinal</Label>
                    <Input
                      id="signal-deadline"
                      type="date"
                      value={form.payment_deadline_date}
                      onChange={(e) => setForm({ ...form, payment_deadline_date: e.target.value })}
                      className="bg-muted/20 border-border/30"
                    />
                  </div>
                </div>
              )}

              <details className="rounded-lg border border-border/30 bg-muted/15 p-4"><summary className="min-h-11 cursor-pointer text-sm font-semibold leading-6">Mais opções<span className="block text-xs font-normal text-muted-foreground">Escala, código SKU, selo, custo e observações</span></summary><div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2"><div className="space-y-1.5">
                  <Label htmlFor="scale" className="text-xs font-medium text-muted-foreground">Escala</Label>
                  <Input
                    id="scale"
                    maxLength={12}
                    value={form.scale}
                    onChange={(e) => setForm({ ...form, scale: e.target.value })}
                    className="bg-muted/20 border-border/30"
                  />
                </div><div className="space-y-1.5">
                  <Label htmlFor="sku" className="text-xs font-medium text-muted-foreground">
                    SKU <span className="text-[10px] font-normal opacity-70">(Código)</span>
                  </Label>
                  <Input
                    id="sku"
                    placeholder="Ex: HW-001"
                    maxLength={40}
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    className="bg-muted/20 border-border/30 font-mono text-xs"
                  />
                </div><div className="space-y-1.5">
                  <Label htmlFor="badge" className="text-xs font-medium text-muted-foreground">Selo (Badge)</Label>
                  <Select
                    value={(form as any).badge || "__none"}
                    onValueChange={(val) => setForm({ ...form, badge: val === "__none" ? "" : val } as any)}
                  >
                    <SelectTrigger id="badge" className="bg-muted/20 border-border/30">
                      <SelectValue placeholder="Selo..." />
                    </SelectTrigger>
                    <SelectContent>
                      {PRESET_BADGES.map((b) => (
                        <SelectItem key={b.value || "__none"} value={b.value || "__none"}>
                          {b.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div><div className="space-y-1.5">
                  <Label htmlFor="cost_price" className="text-xs font-medium text-muted-foreground">Custo (R$) <span className="text-[10px] font-normal opacity-70">(Opcional)</span></Label>
                  <Input
                    id="cost_price"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="150"
                    value={form.cost_price}
                    onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
                    className="bg-muted/20 border-border/30"
                  />
                </div><div className="space-y-1.5">
                <Label htmlFor="observation" className="text-xs font-medium text-muted-foreground">
                  Observações / Detalhes <span className="text-[10px] font-normal opacity-70">(Aparece na vitrine)</span>
                </Label>
                <Textarea
                  id="observation"
                  placeholder="Ex: Cartela longa, selo Hot Wheels, miniatura nova e lacrada..."
                  rows={2}
                  maxLength={500}
                  value={form.observation}
                  onChange={(e) => setForm({ ...form, observation: e.target.value })}
                  className="bg-muted/20 border-border/30 text-xs resize-none"
                />
              </div></div>
              </details>

              <ProductFiscalFieldsSection
                values={{
                  fiscal_ncm: form.fiscal_ncm,
                  fiscal_cfop: form.fiscal_cfop,
                  fiscal_origem: form.fiscal_origem,
                  fiscal_unidade: form.fiscal_unidade,
                  fiscal_csosn: form.fiscal_csosn,
                  fiscal_ibs_cbs_cst: form.fiscal_ibs_cbs_cst,
                  fiscal_ibs_cbs_cclasstrib: form.fiscal_ibs_cbs_cclasstrib,
                }}
                onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
              />

              <Button type="submit" className="w-full text-white font-semibold hover:opacity-90" style={{ backgroundColor: activeColor, color: activeTextColor }} disabled={saving}>
                {saving && <Loader2 className="size-4 animate-spin" />} {mode === "rodinhas" ? "Publicar rodinhas" : mode === "pronta_entrega" ? "Publicar a pronta entrega" : "Publicar pré-venda"}
              </Button>
            </form>
          </SheetContent>
        </Sheet>

      {/* Catálogo em tela cheia */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-bold text-lg tracking-tight flex items-center gap-2">
            {mode === "pronta_entrega" ? (
              <>
                <Zap className="size-5 text-emerald-500" />
                <span>Pronta Entrega ({displayedProducts.length})</span>
              </>
            ) : mode === "rodinhas" ? (<span>Rodinhas ({displayedProducts.length})</span>) : mode === "pre_venda" ? (
              <span>Estoque e Pré-vendas ({displayedProducts.length})</span>
            ) : (
              <span>Catálogo da Loja ({displayedProducts.length})</span>
            )}
          </h3>

          <div className="flex items-center gap-2 flex-wrap">
            {isBlingEligible && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setBlingOpen(true)}
                className="gap-1.5 font-semibold transition-colors hover:opacity-90"
                style={{
                  borderColor: `${activeColor}66`,
                  color: activeColor,
                  backgroundColor: `${activeColor}12`,
                }}
                title="Sincronizar e importar catálogo do Bling ERP"
              >
                <Sparkles className="size-3.5 fill-current" />
                <span>Bling ERP</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => { setVariants([]); setForm({ ...emptyProduct, category: (mode === "pronta_entrega" || mode === "rodinhas") ? "pronta_entrega" : "pre_venda", badge: mode === "pronta_entrega" ? "Pronta Entrega" : "" }); setIsCustomBrand(false); setSheetOpen(true); }}
              className="gap-1.5 text-white font-semibold shadow-xs transition-opacity hover:opacity-90"
              style={{ backgroundColor: activeColor, color: activeTextColor }}
            >
              <Plus className="size-4" /> {mode === "rodinhas" ? "Novas rodinhas" : mode === "pronta_entrega" ? "Nova pronta entrega" : "Nova pré-venda"}
            </Button>
          </div>
        </div>

        {/* Barra de Busca de Miniaturas (Modelo, Marca, SKU ou Observação) */}
        <div className="space-y-3 pt-1">
          {onlyOutOfStock && (
            <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-600 dark:text-amber-400">
              <span>Exibindo apenas miniaturas com estoque esgotado.</span>
              {onClearStockFilter && (
                <Button variant="ghost" size="sm" className="h-6 text-xs hover:bg-amber-500/20" onClick={onClearStockFilter}>
                  Limpar filtro
                </Button>
              )}
            </div>
          )}
          <div className="relative w-full sm:max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por modelo, marca, SKU ou observação..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 pr-9 h-10 text-sm bg-muted/20 border-border/40 w-full rounded-xl"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted/40 transition-colors"
                title="Limpar busca"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          {/* Filtro por Marca */}
          {brandList.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <Button
                type="button"
                size="sm"
                variant={selectedBrand === "all" ? "default" : "outline"}
                onClick={() => setSelectedBrand("all")}
                className="h-7 px-3 text-xs rounded-full font-medium transition-colors"
                style={
                  selectedBrand === "all"
                    ? { backgroundColor: activeColor, borderColor: activeColor, color: activeTextColor }
                    : undefined
                }
              >
                Todas ({displayedProducts.length})
              </Button>
              {brandList.map((b) => {
                const isSelected = selectedBrand === b;
                return (
                  <Button
                    key={b}
                    type="button"
                    size="sm"
                    variant={isSelected ? "default" : "outline"}
                    onClick={() => setSelectedBrand(b)}
                    className="h-7 px-3 text-xs rounded-full font-medium transition-colors"
                    style={
                      isSelected
                        ? { backgroundColor: activeColor, borderColor: activeColor, color: activeTextColor }
                        : undefined
                    }
                  >
                    {b} ({brandsMap[b].length})
                  </Button>
                );
              })}
            </div>
          )}

          {/* Resumo de resultados no topo */}
          {totalProducts > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-muted-foreground pt-1 border-t border-border/40">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Exibindo <strong>{startRow}</strong> a <strong>{endRow}</strong> de <strong>{totalProducts}</strong> {totalProducts === 1 ? "miniatura" : "miniaturas"}
                  {!isAllPages && pages > 1 && ` (Página ${safePage + 1} de ${pages})`}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[11px]"
                    disabled={bulkWorking}
                    onClick={toggleSelectPage}
                  >
                    {allPageSelected ? "Desmarcar página" : "Selecionar página"}
                  </Button>
                  {allFilteredIds.length > pageProductIds.length && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px]"
                      disabled={bulkWorking}
                      onClick={selectAllFiltered}
                    >
                      Selecionar todos ({allFilteredIds.length})
                    </Button>
                  )}
                </div>
              </div>
              {totalProducts > 10 && (
                <div className="flex items-center gap-1.5">
                  <span>Exibir por página:</span>
                  <div className="flex items-center gap-1">
                    {PAGE_SIZE_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setPageSize(opt);
                          setPage(0);
                        }}
                        className={`px-2 py-0.5 rounded text-xs font-semibold transition-all ${
                          pageSize === opt
                            ? "shadow-xs"
                            : "bg-muted/40 hover:bg-muted text-muted-foreground"
                        }`}
                        style={pageSize === opt ? { backgroundColor: activeColor, color: activeTextColor } : undefined}
                      >
                        {opt === 0 ? "Todos" : opt}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {selectedIdsArray.length > 0 && (
            <div
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border p-3 text-xs"
              style={{ borderColor: `${activeColor}55`, backgroundColor: `${activeColor}10` }}
            >
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground">
                  {selectedIdsArray.length} {selectedIdsArray.length === 1 ? "selecionada" : "selecionadas"}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  disabled={bulkWorking}
                  onClick={() => setSelectedProductIds(new Set())}
                >
                  Limpar
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {mode !== "pronta_entrega" && mode !== "rodinhas" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2.5 text-xs"
                    disabled={bulkWorking}
                    onClick={() => void handleBulkMoveMode("pronta_entrega")}
                  >
                    <Zap className="size-3.5 text-emerald-500" /> Mover p/ Pronta Entrega
                  </Button>
                )}
                {mode !== "pre_venda" && mode !== "rodinhas" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2.5 text-xs"
                    disabled={bulkWorking}
                    onClick={() => void handleBulkMoveMode("pre_venda")}
                  >
                    Mover p/ Pré-venda
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-xs"
                  disabled={bulkWorking}
                  onClick={() => void handleBulkToggleOpen(true)}
                >
                  Abrir vendas
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-xs"
                  disabled={bulkWorking}
                  onClick={() => void handleBulkToggleOpen(false)}
                >
                  Fechar vendas
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className="h-7 gap-1 px-2.5 text-xs"
                  disabled={bulkWorking}
                  onClick={() => setBulkDeleteOpen(true)}
                >
                  <Trash2 className="size-3.5" /> Excluir
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-5">
          {paginatedBrandList.map((brand) => {
              const brandProducts = paginatedBrandsMap[brand];
              return (
                <div key={brand} className="space-y-3">
                  <div className="flex items-center gap-2 border-b border-border/20 pb-2">
                    <h4 className="font-bold text-base">{brand}</h4>
                    <span className="text-xs text-muted-foreground font-medium">{brandProducts.length} {brandProducts.length === 1 ? "miniatura" : "miniaturas"}</span>
                  </div>

                  <div className="space-y-2.5">
                    {brandProducts.map((p) => {
                      const isSelected = selectedProductIds.has(p.id);
                      return (
                      <Card
                        key={p.id}
                        className={`border-border/30 bg-card/50 transition-colors ${isSelected ? "ring-1 ring-primary/50 bg-primary/5" : ""}`}
                      >
                        <CardContent className="flex flex-wrap items-center gap-4 p-4">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelectProduct(p.id)}
                            aria-label={`Selecionar ${p.model}`}
                            disabled={bulkWorking}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap text-xs text-muted-foreground">
                              <span>{p.brand} · {p.scale}</span>
                              {(p as any).sku && (
                                <span className="font-mono text-[10px] bg-muted/70 text-muted-foreground px-1.5 py-0.2 rounded border border-border/30">
                                  SKU: {(p as any).sku}
                                </span>
                              )}
                              {isProntaEntrega(p) ? (
                                <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                  <Zap className="size-2.5" /> Pronta Entrega
                                </span>
                              ) : (
                                <span>· {
                                  (p as any).payment_deadline_date
                                    ? `sinal até ${new Date((p as any).payment_deadline_date + "T00:00:00").toLocaleDateString("pt-BR")}`
                                    : Number(p.payment_deadline_hours) > 0
                                      ? `sinal em ${formatDeadlineHours(p.payment_deadline_hours)}`
                                      : "sem sinal"
                                }</span>
                              )}
                            </div>
                            <h3 className="font-semibold mt-0.5 whitespace-normal break-words leading-snug">{p.model}</h3>
                            {(p as any).observation && (
                              <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words italic mt-0.5">
                                Obs: {(p as any).observation}
                              </p>
                            )}
                            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                              <span className="text-xs font-semibold text-foreground bg-muted/40 px-2 py-0.5 rounded-md">À vista: {brl(Number(p.price))}</span>
                              {(() => {
                                const inst = getProductInstallmentInfo(p);
                                if (!inst) return null;
                                return (
                                  <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                                    {inst.maxInstallments}x de {brl(inst.installmentValue)} {inst.hasSurcharge ? `(Total ${brl(inst.totalPrice)})` : "sem acréscimo"}
                                  </span>
                                );
                              })()}
                              {Number((p as any).down_payment_amount) > 0 && (
                                <span className="text-xs font-medium text-primary">
                                  Sinal: {brl(Number((p as any).down_payment_amount))}
                                </span>
                              )}
                              {Number((p as any).cost_price) > 0 && (
                                <span className="text-xs font-medium text-success">
                                  Lucro: {brl(Number(p.price) - Number((p as any).cost_price))}
                                </span>
                              )}
                              {/* Ajuste Rápido de Estoque (+/-) */}
                              <div className="flex items-center gap-1 rounded-lg border border-border/40 bg-muted/20 px-1 py-0.5" title="Ajuste rápido de estoque">
                                <button
                                  type="button"
                                  disabled={p.stock <= 0}
                                  onClick={() => handleQuickStock(p, -1)}
                                  className="size-5 flex items-center justify-center rounded hover:bg-muted font-bold text-xs disabled:opacity-30 transition-colors"
                                  title="Diminuir 1 unidade"
                                >
                                  -
                                </button>
                                <span className="text-xs font-semibold px-2 min-w-[36px] text-center font-mono" title={`Estoque total: ${getProductTotalStock(p)} unidades no total`}>
                                  {p.stock} de {getProductTotalStock(p)} un
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleQuickStock(p, 1)}
                                  className="size-5 flex items-center justify-center rounded hover:bg-muted font-bold text-xs transition-colors"
                                  title="Aumentar 1 unidade"
                                >
                                  +
                                </button>
                              </div>

                              {p.stock === 0 ? (
                                <span className="text-xs font-medium text-destructive">Esgotado</span>
                              ) : p.stock <= 2 ? (
                                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">Últimas unidades!</span>
                              ) : null}

                              {Boolean(waitlistCounts?.[p.id]) && (
                                <Badge
                                  variant="outline"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectTab?.("fila_espera");
                                  }}
                                  className="gap-1 text-[11px] cursor-pointer font-semibold transition-colors"
                                  style={{
                                    borderColor: `${activeColor}66`,
                                    backgroundColor: `${activeColor}15`,
                                    color: activeColor,
                                  }}
                                  title="Clique para ver os clientes na fila de espera desta miniatura"
                                >
                                  <Clock className="size-3" style={{ color: activeColor }} />
                                  <span>{waitlistCounts![p.id]} {waitlistCounts![p.id] === 1 ? "na fila" : "na fila"}</span>
                                </Badge>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {Boolean(waitlistCounts?.[p.id]) && onSelectTab && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => onSelectTab("fila_espera")}
                                className="gap-1.5 text-xs font-semibold transition-colors"
                                style={{
                                  borderColor: `${activeColor}66`,
                                  color: activeColor,
                                  backgroundColor: `${activeColor}10`,
                                }}
                                title="Ver clientes na fila de espera desta miniatura"
                              >
                                <Clock className="size-3.5" style={{ color: activeColor }} />
                                <span>Fila ({waitlistCounts![p.id]})</span>
                              </Button>
                            )}
                            <Button
                              variant="default"
                              size="sm"
                              disabled={!p.is_open || p.stock <= 0}
                              onClick={() => handleReserveUnidade(p)}
                              className="gap-1 text-white hover:opacity-90 text-xs font-semibold transition-opacity"
                              style={p.is_open && p.stock > 0 ? { backgroundColor: activeColor, color: activeTextColor } : undefined}
                              title="Fazer reserva para cliente nesta unidade"
                            >
                              <BookmarkCheck className="size-3.5" />
                              <span>Reservar para cliente</span>
                            </Button>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground ml-1">
                              <Switch
                                checked={p.is_open}
                                onCheckedChange={() => toggleOpen(p)}
                                style={p.is_open ? { backgroundColor: activeColor, color: activeTextColor } : undefined}
                              />
                              {p.is_open ? "Aberta" : "Fechada"}
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              title={isProntaEntrega(p) ? "Editar item a pronta entrega" : "Editar pré-venda"}
                              onClick={() => setEditingProduct(p)}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Duplicar miniatura"
                              onClick={() => handleDuplicateProduct(p)}
                            >
                              <CopyPlus className="size-4" style={{ color: activeColor }} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Copiar anúncio p/ WhatsApp"
                              aria-label="Copiar anúncio para WhatsApp"
                              onClick={() => {
                                const text = buildProductWhatsAppAnnouncement(p, store.slug, store.name);
                                navigator.clipboard.writeText(text);
                                toast.success("Anúncio para WhatsApp copiado!");
                              }}
                            >
                              <MessageCircle className="size-4 text-emerald-500" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Copiar link"
                              onClick={() => {
                                const fullUrl = `${getStoreFullUrl(store.slug).replace(/\/$/, '')}/${p.slug || p.id}`;
                                navigator.clipboard.writeText(fullUrl);
                                toast.success("Link do produto copiado!");
                              }}
                            >
                              <Share2 className="size-4" />
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => remove(p)}>
                              <Trash2 className="size-4 text-destructive" />
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {displayedProducts.length === 0 && (
              <InterfaceState
                icon={mode === "pronta_entrega" ? Zap : BookmarkCheck}
                title={
                  searchQuery || selectedBrand !== "all" || onlyOutOfStock
                    ? "Nenhuma miniatura corresponde aos filtros"
                    : mode === "rodinhas"
                      ? "Nenhuma rodinha cadastrada"
                      : mode === "pronta_entrega"
                      ? "Nenhuma miniatura a pronta entrega"
                      : mode === "pre_venda"
                        ? "Nenhuma pré-venda cadastrada"
                        : "Catálogo ainda vazio"
                }
                description={
                  searchQuery || selectedBrand !== "all" || onlyOutOfStock
                    ? "Limpe os filtros ou tente uma busca diferente para visualizar outros itens."
                    : mode === "rodinhas" ? "Cadastre um modelo de rodinhas e suas combinações de cor, medida e freio." : "Cadastre a primeira miniatura para começar a organizar e compartilhar seu catálogo."
                }
                action={
                  searchQuery || selectedBrand !== "all" || onlyOutOfStock ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSearchQuery("");
                        setSelectedBrand("all");
                        onClearStockFilter?.();
                      }}
                    >
                      Limpar filtros
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => {
                        setForm({
                          ...emptyProduct,
                          category: (mode === "pronta_entrega" || mode === "rodinhas") ? "pronta_entrega" : "pre_venda",
                          badge: mode === "pronta_entrega" ? "Pronta Entrega" : "",
                        });
                        setIsCustomBrand(false);
                        setSheetOpen(true);
                      }}
                      className="text-white hover:opacity-90 font-semibold"
                      style={{ backgroundColor: activeColor, color: activeTextColor }}
                    >
                      <Plus className="size-4" />
                      {mode === "rodinhas" ? "Cadastrar rodinhas" : mode === "pronta_entrega" ? "Cadastrar pronta entrega" : "Cadastrar pré-venda"}
                    </Button>
                  )
                }
              />
            )}
          </div>

          {/* BARRA DE PAGINAÇÃO COMPLETA & SELEÇÃO DE ITENS POR PÁGINA */}
          {totalProducts > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border border-border/60 p-4 text-xs sm:text-sm bg-muted/10 rounded-2xl">
              <div className="flex items-center gap-3 text-muted-foreground flex-wrap">
                <span>
                  Mostrando <strong className="text-foreground">{startRow}</strong> a{" "}
                  <strong className="text-foreground">{endRow}</strong> de{" "}
                  <strong className="text-foreground">{totalProducts}</strong> {totalProducts === 1 ? "miniatura" : "miniaturas"}
                  {!isAllPages && pages > 1 && ` (Página ${safePage + 1} de ${pages})`}
                </span>
                <div className="flex items-center gap-1.5 pl-2 border-l border-border/60">
                  <span className="text-xs">Exibir por página:</span>
                  <div className="flex items-center gap-1">
                    {PAGE_SIZE_OPTIONS.map((opt) => (
                      <Button
                        key={opt}
                        size="sm"
                        variant={pageSize === opt ? "default" : "outline"}
                        className={`h-7 px-2 text-xs font-semibold ${
                          pageSize === opt ? "shadow-xs text-white" : "bg-background/80"
                        }`}
                        style={pageSize === opt ? { backgroundColor: activeColor, borderColor: activeColor, color: activeTextColor } : undefined}
                        onClick={() => {
                          setPageSize(opt);
                          setPage(0);
                        }}
                      >
                        {opt === 0 ? "Todos" : opt}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>

              {!isAllPages && pages > 1 && (
                <div className="flex items-center gap-1 flex-wrap justify-center">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 w-8 p-0"
                    disabled={safePage === 0}
                    onClick={() => {
                      setPage(0);
                      window.scrollTo({ top: 300, behavior: "smooth" });
                    }}
                    title="Primeira página"
                  >
                    <ChevronsLeft className="size-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 px-2.5 text-xs gap-1"
                    disabled={safePage === 0}
                    onClick={() => {
                      setPage((p) => Math.max(0, p - 1));
                      window.scrollTo({ top: 300, behavior: "smooth" });
                    }}
                  >
                    <ChevronLeft className="size-3.5" />
                    <span className="hidden sm:inline">Anterior</span>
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
                          className={`h-8 w-8 p-0 text-xs font-semibold ${
                            isCurrent ? "shadow-xs scale-105 text-white" : "bg-background/80"
                          }`}
                          style={isCurrent ? { backgroundColor: activeColor, borderColor: activeColor, color: activeTextColor } : undefined}
                          onClick={() => {
                            setPage(i);
                            window.scrollTo({ top: 300, behavior: "smooth" });
                          }}
                        >
                          {pageNum}
                        </Button>
                      );
                    }
                    if (pageNum === safePage - 1 || pageNum === safePage + 3) {
                      return (
                        <span key={pageNum} className="text-muted-foreground px-1 text-xs">
                          ...
                        </span>
                      );
                    }
                    return null;
                  })}

                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 px-2.5 text-xs gap-1"
                    disabled={safePage >= pages - 1}
                    onClick={() => {
                      setPage((p) => Math.min(pages - 1, p + 1));
                      window.scrollTo({ top: 300, behavior: "smooth" });
                    }}
                  >
                    <span className="hidden sm:inline">Próxima</span>
                    <ChevronRight className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 w-8 p-0"
                    disabled={safePage >= pages - 1}
                    onClick={() => {
                      setPage(pages - 1);
                      window.scrollTo({ top: 300, behavior: "smooth" });
                    }}
                    title="Última página"
                  >
                    <ChevronsRight className="size-4" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

      <EditProductDialog
        product={editingProduct}
        storeId={store.id}
        wheelsEnabled={!!store.wheels_enabled}
        userId={userId}
        onClose={() => setEditingProduct(null)}
      />

      <ManualReservationDialog
        storeId={store.id}
        storeColor={store.primary_color}
        storePixKey={(store as any).pix_key}
        products={products}
        open={manualDialogOpen}
        preSelectedProduct={manualReservationProduct}
        onClose={() => {
          setManualDialogOpen(false);
          setManualReservationProduct(null);
        }}
        onSuccess={() => {
          setManualDialogOpen(false);
          setManualReservationProduct(null);
          onSelectTab?.("reservas");
        }}
      />

      {isBlingEligible && (
        <BlingIntegrationDialog
          storeId={store.id}
          storeName={store.name}
          open={blingOpen}
          onOpenChange={setBlingOpen}
          defaultImportMode={mode === "pre_venda" ? "pre_venda" : "pronta_entrega"}
        />
      )}

      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {selectedIdsArray.length} {selectedIdsArray.length === 1 ? "miniatura" : "miniaturas"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Miniaturas sem reservas vinculadas serão excluídas permanentemente do catálogo. Itens que já possuem pedidos serão preservados automaticamente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkWorking}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={bulkWorking}
              onClick={(event) => {
                event.preventDefault();
                void handleBulkDelete();
              }}
            >
              {bulkWorking ? "Excluindo..." : "Confirmar exclusão"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function EditProductDialog({
  wheelsEnabled,
  product,
  storeId,
  userId,
  onClose,
}: {
  product: Product | null;
  wheelsEnabled: boolean;
  storeId?: string;
  userId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    brand: "",
    model: "",
    sku: "",
    observation: "",
    scale: "1:64",
    price: "",
    cost_price: "",
    max_installments: "1",
    has_surcharge: "false",
    installment_price: "",
    down_payment_amount: "",
    release_date: "",
    stock: "1",
    payment_deadline_date: "",
    payment_deadline_hours: "24",
    is_open: true,
    image_url: "",
    bulk_discount_threshold: "",
    bulk_discount_price: "",
    bulk_has_installment_surcharge: "false",
    bulk_installment_price: "",
    ...EMPTY_PRODUCT_FISCAL_FIELDS,
  });
  const [variants, setVariants] = useState<ColorVariant[]>([]);
  const [saving, setSaving] = useState(false);
  const [isCustomBrand, setIsCustomBrand] = useState(false);

  const configuredBrands = useMemo(() => getStoreBrands(product?.store_id || storeId || ""), [product?.store_id, storeId]);
  const availableBrandOptions = useMemo(() => {
    const set = new Set([...configuredBrands]);
    if (product?.brand) set.add(product.brand.trim());
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [configuredBrands, product?.brand]);

  useEffect(() => {
    if (product) {
      setVariants(getColorVariants(product));
      const rawVal = (product as any).down_payment_amount;
      const rawMaxInst = (product as any).max_installments;
      const rawPrice2x = (product as any).price_2x;
      const rawInstPrice = (product as any).installment_price ?? rawPrice2x;
      const rawHasSurcharge = (product as any).has_installment_surcharge ?? (rawInstPrice != null && Number(rawInstPrice) > Number(product.price));
      const rawDeadlineDate = (product as any).payment_deadline_date;
      const isPronta = isProntaEntrega(product);
      const noSignal = hasNoSignalRequirement(product);
      setForm({
        brand: product.brand ?? "",
        model: product.model ?? "",
        sku: (product as any).sku ?? "",
        observation: (product as any).observation ?? "",
        scale: product.scale ?? "1:64",
        price: product.price != null ? String(product.price) : "",
        cost_price: (product as any).cost_price != null ? String((product as any).cost_price) : "",
        max_installments: rawMaxInst != null ? String(rawMaxInst) : "1",
        has_surcharge: rawHasSurcharge ? "true" : "false",
        installment_price: rawInstPrice != null ? String(rawInstPrice) : "",
        down_payment_amount: rawVal != null && Number(rawVal) > 0 ? String(rawVal) : "",
        signal_rule: noSignal ? "sem_sinal" : "aguardando_sinal",
        release_date: product.release_date ? product.release_date.substring(0, 7) : "",
        stock: product.stock != null ? String(product.stock) : "1",
        payment_deadline_date: rawDeadlineDate ?? "",
        payment_deadline_hours: product.payment_deadline_hours != null ? String(product.payment_deadline_hours) : "24",
        is_open: product.is_open ?? true,
        image_url: product.image_url ?? "",
        product_kind: product.product_kind || "miniatura",
        category: isPronta ? "pronta_entrega" : ((product as any).category || "pre_venda"),
        bulk_discount_threshold: (product as any).bulk_discount_threshold != null ? String((product as any).bulk_discount_threshold) : "",
        bulk_discount_price: (product as any).bulk_discount_price != null ? String((product as any).bulk_discount_price) : "",
        bulk_has_installment_surcharge: (product as any).bulk_has_installment_surcharge ? "true" : "false",
        bulk_installment_price: (product as any).bulk_installment_price != null ? String((product as any).bulk_installment_price) : "",
        badge: getProductBadge(product.id, (product as any).custom_badge),
        fiscal_ncm: (product as any).fiscal_ncm ?? "",
        fiscal_cfop: (product as any).fiscal_cfop ?? "",
        fiscal_origem: (product as any).fiscal_origem != null ? String((product as any).fiscal_origem) : "",
        fiscal_unidade: (product as any).fiscal_unidade ?? "",
        fiscal_csosn: (product as any).fiscal_csosn ?? "",
        fiscal_ibs_cbs_cst: (product as any).fiscal_ibs_cbs_cst ?? "",
        fiscal_ibs_cbs_cclasstrib: (product as any).fiscal_ibs_cbs_cclasstrib ?? "",
      } as any);
      setIsCustomBrand(false);
    }
  }, [product]);

  if (!product) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!product) return;
    if (!form.brand.trim()) {
      return toast.error("Por favor, informe a marca da miniatura.");
    }

    const variantsError = validateVariants(variants);
    if (variantsError) return toast.error(variantsError);
    const fiscalResult = validateAndBuildProductFiscalPayload(form);
    if (fiscalResult.error) return toast.error(fiscalResult.error);
    setSaving(true);
    const isPronta = (form as any).category === "pronta_entrega";
    const isSemSinal = isPronta || (form as any).signal_rule === "sem_sinal";
    let computedHours = 24;
    if (isSemSinal) {
      computedHours = 0;
    } else if (form.payment_deadline_date) {
      const targetDate = new Date(form.payment_deadline_date + "T23:59:59");
      computedHours = Math.max(0, Math.round((targetDate.getTime() - Date.now()) / (1000 * 60 * 60)));
    } else if (form.down_payment_amount === "" || Number(form.down_payment_amount || 0) === 0) {
      computedHours = 0;
    }

    const maxInst = Number(form.max_installments || 1);
    const hasSurcharge = maxInst > 1 && form.has_surcharge === "true";
    const instPrice = maxInst > 1 ? (hasSurcharge && form.installment_price ? Number(form.installment_price) : Number(form.price || 0)) : null;

    const newStock = variants.length ? variants.reduce((sum, v) => sum + v.stock, 0) : Number(form.stock || 0);
    const currentStock = product.stock ?? 0;
    const currentInitial = (product as any).initial_stock ?? currentStock;
    const stockDelta = newStock - currentStock;
    const newInitial = Math.max(newStock, currentInitial + stockDelta);

    const explicitBadgeForDb = (form as any).badge;
    const effectiveBadgeForDb = explicitBadgeForDb !== undefined ? explicitBadgeForDb : (isPronta ? "Pronta Entrega" : "");
    const payload: any = {
      product_kind: (form as any).product_kind || "miniatura",
      ...(variants.length || getColorVariants(product).length ? { color_variants: variantsToJson(variants) } : {}),
      brand: form.brand.trim(),
      model: form.model.trim(),
      sku: form.sku?.trim() || null,
      observation: form.observation?.trim() || null,
      custom_badge: effectiveBadgeForDb || null,
      scale: form.scale,
      price: Number(form.price || 0),
      cost_price: form.cost_price ? Number(form.cost_price) : null,
      max_installments: maxInst,
      has_installment_surcharge: hasSurcharge,
      installment_price: instPrice,
      price_2x: maxInst === 2 ? instPrice : null,
      release_date: isPronta ? null : (form.release_date ? (form.release_date.length === 7 ? form.release_date + "-01" : form.release_date) : null),
      payment_deadline_date: isSemSinal ? null : (form.payment_deadline_date || null),
      payment_deadline_hours: isSemSinal ? 0 : computedHours,
      down_payment_amount: isSemSinal || form.down_payment_amount === "" ? null : Number(form.down_payment_amount || 0),
      stock: newStock,
      initial_stock: newInitial,
      is_open: form.is_open,
      image_url: form.image_url || variants.find(v => v.image_url)?.image_url || null,
      slug: slugify(`${form.brand.trim()}-${form.model.trim()}`),
      bulk_discount_threshold: (form as any).bulk_discount_threshold ? Number((form as any).bulk_discount_threshold) : null,
      bulk_discount_price: (form as any).bulk_discount_price ? Number((form as any).bulk_discount_price) : null,
      bulk_has_installment_surcharge: (form as any).bulk_has_installment_surcharge === "true",
      bulk_installment_price: (form as any).bulk_has_installment_surcharge === "true" && (form as any).bulk_installment_price ? Number((form as any).bulk_installment_price) : null,
      ...fiscalResult.payload,
    };

    let update = supabase.from("products").update(payload).eq("id", product.id);
    if (payload.color_variants) update = update.eq("color_variants", JSON.stringify(product.color_variants || []));
    let result = await update.select("id").maybeSingle();
    let error = result.error;
    if (error && (error.code === "PGRST204" || error.message?.includes("fiscal_"))) {
      stripFiscalColumns(payload);
      let retryUpdate = supabase.from("products").update(payload).eq("id", product.id);
      if (payload.color_variants) retryUpdate = retryUpdate.eq("color_variants", JSON.stringify(product.color_variants || []));
      result = await retryUpdate.select("id").maybeSingle();
      error = result.error;
    }
    if (error && (error.code === "PGRST204" || error.message?.includes("custom_badge"))) {
      delete payload.custom_badge;
      let retryUpdate = supabase.from("products").update(payload).eq("id", product.id);
      if (payload.color_variants) retryUpdate = retryUpdate.eq("color_variants", JSON.stringify(product.color_variants || []));
      result = await retryUpdate.select("id").maybeSingle();
      error = result.error;
    }
    if (!error && !result.data) {
      setSaving(false);
      await queryClient.invalidateQueries();
      return toast.error("O estoque mudou enquanto você editava. Reabra o produto para atualizar os valores.");
    }
    if (error && payload.color_variants) {
      setSaving(false);
      return toast.error(error.message.includes("variant_has_orders")
        ? "Esta combinação já possui pedidos. Mantenha a combinação e ajuste seu estoque para zero."
        : "Não foi possível salvar as combinações. Confira os dados e se a migração de variações foi aplicada.");
    }

    // Fallbacks progressivos para lidar com colunas ausentes no banco
    if (error && (error.code === "PGRST204" || error.message?.includes("sku") || error.message?.includes("observation") || (error as any).status === 400)) {
      delete payload.sku;
      delete payload.observation;
      const retry = await supabase.from("products").update(payload).eq("id", product.id);
      error = retry.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("initial_stock") || (error as any).status === 400)) {
      delete (payload as any).initial_stock;
      const retry = await supabase.from("products").update(payload).eq("id", product.id);
      error = retry.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("bulk_discount") || error.message?.includes("bulk_has_installment_surcharge") || error.message?.includes("bulk_installment_price") || (error as any).status === 400)) {
      delete payload.bulk_discount_threshold;
      delete payload.bulk_discount_price;
      delete payload.bulk_has_installment_surcharge;
      delete payload.bulk_installment_price;
      const retry = await supabase.from("products").update(payload).eq("id", product.id);
      error = retry.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("cost_price") || (error as any).status === 400)) {
      delete payload.cost_price;
      const retry = await supabase.from("products").update(payload).eq("id", product.id);
      error = retry.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("max_installments") || error.message?.includes("has_installment_surcharge") || (error as any).status === 400)) {
      delete payload.max_installments;
      delete payload.price_2x;
      delete payload.installment_price;
      delete payload.has_installment_surcharge;
      const retry1 = await supabase.from("products").update(payload).eq("id", product.id);
      error = retry1.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("payment_deadline_date") || (error as any).status === 400)) {
      delete payload.payment_deadline_date;
      const retry2 = await supabase.from("products").update(payload).eq("id", product.id);
      error = retry2.error;
    }

    if (error && (error.code === "PGRST204" || error.message?.includes("down_payment_amount") || (error as any).status === 400)) {
      delete payload.down_payment_amount;
      const retry3 = await supabase.from("products").update(payload).eq("id", product.id);
      error = retry3.error;
    }

    setSaving(false);
    if (error) {
      console.error("Erro ao editar miniatura:", error);
      return toast.error(`Não foi possível salvar as alterações: ${error.message || "Erro de permissão"}`);
    }

    if (stockDelta !== 0) {
      void syncBlingManualStockServer({
        data: {
          storeId: product.store_id,
          productId: product.id,
          newStock: Math.max(0, Math.floor(newStock)),
        },
      }).catch(() => {});
    }

    saveProductCategory(product.id, isPronta ? "pronta_entrega" : "pre_venda");
    const explicitBadge = (form as any).badge;
    const effectiveBadge = explicitBadge !== undefined ? explicitBadge : (isPronta ? "Pronta Entrega" : "");
    saveProductBadge(product.id, effectiveBadge);

    queryClient.invalidateQueries({ queryKey: ["store-products"] });
    queryClient.invalidateQueries({ queryKey: ["products"] });
    queryClient.invalidateQueries({ queryKey: ["store-orders"] });
    toast.success(isPronta ? "Item a pronta entrega atualizado!" : "Miniatura atualizada com sucesso!");
    onClose();
  }

  const isProntaMode = (form as any).category === "pronta_entrega";

  return (
    <Dialog open={!!product} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md border-border/30 bg-card/90 max-h-[85vh] overflow-y-auto pr-3">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold flex items-center gap-2">
            {(form as any).product_kind === "rodinhas" ? (<span>Editar rodinhas</span>) : isProntaMode ? (
              <>
                <Zap className="size-5 text-emerald-500" />
                <span>Editar pronta entrega</span>
              </>
            ) : (
              <span>Editar pré-venda</span>
            )}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} onInvalidCapture={(event) => { if (event.target instanceof HTMLElement) { const section = event.target.closest("details"); if (section) section.open = true; } }} className="space-y-3 pt-2">
          {wheelsEnabled && <div className="space-y-1.5">
            <Label htmlFor="product-section">Seção da loja</Label>
            <Select value={(form as any).product_kind || "miniatura"} onValueChange={value => setForm({...form,product_kind:value} as any)}>
              <SelectTrigger id="product-section"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="miniatura">Miniaturas</SelectItem><SelectItem value="rodinhas">Rodinhas</SelectItem></SelectContent>
            </Select>
          </div>}

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">Tipo de Anúncio</Label>
            <Select
              value={(form as any).category || "pre_venda"}
              onValueChange={(val) => {
                const isP = val === "pronta_entrega";
                const currentBadge = (form as any).badge;
                let nextBadge = currentBadge;
                if (isP) {
                  if (!currentBadge || currentBadge === "__none") {
                    nextBadge = "Pronta Entrega";
                  }
                } else {
                  if (currentBadge === "Pronta Entrega") {
                    nextBadge = "";
                  }
                }
                setForm({
                  ...form,
                  category: val,
                  signal_rule: isP ? "sem_sinal" : ((form as any).signal_rule || "aguardando_sinal"),
                  down_payment_amount: isP ? "" : form.down_payment_amount,
                  badge: nextBadge,
                } as any);
              }}
            >
              <SelectTrigger className="bg-muted/20 border-border/30">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pre_venda">📦 Pré-venda (Lançamento / Chegada Futura)</SelectItem>
                <SelectItem value="pronta_entrega">⚡ Pronta Entrega (Envio Imediato)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <ProductPhotosInput
            images={getProductImageUrls(form.image_url)}
            onChange={(next) => {
              setForm((f) => ({
                ...f,
                image_url: next.length > 1 ? JSON.stringify(next) : (next[0] || ""),
              }));
            }}
            userId={userId}
            disabled={saving}
          />
          <div className="grid grid-cols-1 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-brand" className="text-xs font-medium text-muted-foreground">Marca</Label>
              <Select
                value={
                  isCustomBrand || (form.brand && !availableBrandOptions.includes(form.brand))
                    ? "__custom"
                    : form.brand
                }
                onValueChange={(val) => {
                  if (val === "__custom") {
                    setIsCustomBrand(true);
                    setForm((f) => ({ ...f, brand: "" }));
                  } else {
                    setIsCustomBrand(false);
                    setForm((f) => ({ ...f, brand: val }));
                  }
                }}
              >
                <SelectTrigger id="edit-brand" className="bg-muted/20 border-border/30">
                  <SelectValue placeholder="Selecione a marca" />
                </SelectTrigger>
                <SelectContent>
                  {availableBrandOptions.map((b) => (
                    <SelectItem key={b} value={b}>
                      {b}
                    </SelectItem>
                  ))}
                  <SelectItem value="__custom" className="font-semibold text-primary">+ Outra marca...</SelectItem>
                </SelectContent>
              </Select>
              {(isCustomBrand || (form.brand && !availableBrandOptions.includes(form.brand))) && (
                <Input
                  placeholder="Digite a nova marca..."
                  maxLength={40}
                  required
                  value={form.brand}
                  onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  className="mt-1.5 text-xs sm:text-sm bg-muted/20 border-border/30"
                />
              )}
            </div>

          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="edit-model" className="text-xs font-medium text-muted-foreground">Modelo</Label>
              <Input
                id="edit-model"
                required
                maxLength={80}
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                className="bg-muted/20 border-border/30"
              />
            </div>


          </div>

          <div className="grid grid-cols-2 sm:grid-cols-2 gap-2">

            <div className="space-y-1.5">
              <Label htmlFor="edit-price" className="text-xs font-medium text-muted-foreground">Venda (R$)</Label>
              <Input
                id="edit-price"
                type="number"
                min="0"
                step="0.01"
                required
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="bg-muted/20 border-border/30"
              />
            </div>
            {!isProntaMode && (
              <div className="space-y-1.5 flex flex-col justify-end">
                <Label htmlFor="edit-signal-rule" className="text-xs font-medium text-muted-foreground whitespace-nowrap">Exigência Sinal</Label>
                <Select 
                  value={(form as any).signal_rule || "aguardando_sinal"} 
                  onValueChange={(val) => {
                    if (val === 'sem_sinal') {
                      setForm({ ...form, signal_rule: 'sem_sinal', down_payment_amount: '', payment_deadline_date: '', payment_deadline_hours: '0' } as any);
                    } else {
                      setForm({ ...form, signal_rule: 'aguardando_sinal', payment_deadline_hours: '24' } as any);
                    }
                  }}
                >
                  <SelectTrigger id="edit-signal-rule" className="h-9 text-xs bg-muted/20 border-border/30 w-full text-foreground">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="aguardando_sinal">Obrigatório</SelectItem>
                    <SelectItem value="sem_sinal">Não obrigatório (Na chegada)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            {!isProntaMode && ((form as any).signal_rule !== 'sem_sinal') && (
              <div className="space-y-1.5 flex flex-col justify-end">
                <Label htmlFor="edit-down-payment" className="text-xs font-medium text-muted-foreground">Sinal (R$)</Label>
                <Input
                  id="edit-down-payment"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Ex: 50 (Padrão 20%)"
                  value={form.down_payment_amount}
                  onChange={(e) => setForm({ ...form, down_payment_amount: e.target.value })}
                  className="bg-muted/20 border-border/30 h-9"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="edit-stock" className="text-xs font-medium text-muted-foreground">Unidades</Label>
              <Input
                id="edit-stock"
                type="number"
                min="0"
                required
                value={variants.length ? variants.reduce((sum, v) => sum + v.stock, 0) : form.stock}
                    disabled={variants.length > 0}
                onChange={(e) => setForm({ ...form, stock: e.target.value })}
                className="bg-muted/20 border-border/30"
              />
            </div>
          </div>

          <details className="space-y-3 rounded-lg border border-border/30 bg-muted/15 p-4">
            <summary className="min-h-11 cursor-pointer text-sm font-semibold leading-6">Desconto por quantidade<span className="block text-xs font-normal text-muted-foreground">{Number((form as any).bulk_discount_threshold) > 0 ? `A partir de ${(form as any).bulk_discount_threshold} unidades` : "Opcional · configurar atacado"}</span></summary>
                <div className="space-y-3 pt-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit_bulk_threshold" className="text-xs font-medium text-muted-foreground">A partir de (unidades)</Label>
                <Input
                  id="edit_bulk_threshold"
                  type="number"
                  min="2"
                  placeholder="Ex: 3"
                  value={(form as any).bulk_discount_threshold}
                  onChange={(e) => setForm({ ...form, bulk_discount_threshold: e.target.value } as any)}
                  className="bg-muted/20 border-border/30"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit_bulk_price" className="text-xs font-medium text-muted-foreground">Novo Valor Unitário (R$)</Label>
                <Input
                  id="edit_bulk_price"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Ex: 180"
                  value={(form as any).bulk_discount_price}
                  onChange={(e) => setForm({ ...form, bulk_discount_price: e.target.value } as any)}
                  className="bg-muted/20 border-border/30"
                />
              </div>
            </div>

            {Number(form.max_installments) > 1 && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-muted-foreground">Condição de parcelamento (Atacado)</Label>
                    <Select
                      value={(form as any).bulk_has_installment_surcharge}
                      onValueChange={(val) => setForm({ ...form, bulk_has_installment_surcharge: val } as any)}
                    >
                      <SelectTrigger className="bg-muted/20 border-border/30">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="false">Sem acréscimo (Mesmo valor)</SelectItem>
                        <SelectItem value="true">Com acréscimo (Valor customizado)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {(form as any).bulk_has_installment_surcharge === "true" && (
                  <div className="space-y-1.5 pt-1 mt-3">
                    <Label htmlFor="edit_bulk_inst_price" className="text-xs font-medium text-muted-foreground">Valor Total Parcelado no Atacado (R$)</Label>
                    <Input
                      id="edit_bulk_inst_price"
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Ex: 200"
                      value={(form as any).bulk_installment_price}
                      onChange={(e) => setForm({ ...form, bulk_installment_price: e.target.value } as any)}
                      className="bg-muted/20 border-border/30"
                    />
                  </div>
                )}
              </>
            )}
          </div>
              </details>

          <details className="space-y-3 rounded-lg border border-border/30 bg-muted/15 p-4"><summary className="min-h-11 cursor-pointer text-sm font-semibold leading-6">Parcelamento<span className="block text-xs font-normal text-muted-foreground">{Number(form.max_installments) > 1 ? `Até ${form.max_installments}x · ${(form as any).has_surcharge === "true" ? "com acréscimo" : "sem acréscimo"}` : "Somente à vista"}</span></summary>
                <div className="space-y-3 pt-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">Máximo de parcelas</Label>
                <Select
                  value={form.max_installments}
                  onValueChange={(val) => setForm({ ...form, max_installments: val })}
                >
                  <SelectTrigger className="bg-muted/20 border-border/30">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1x (Apenas à vista)</SelectItem>
                    <SelectItem value="2">Até 2x</SelectItem>
                    <SelectItem value="3">Até 3x</SelectItem>
                    <SelectItem value="4">Até 4x</SelectItem>
                    <SelectItem value="5">Até 5x</SelectItem>
                    <SelectItem value="6">Até 6x</SelectItem>
                    <SelectItem value="10">Até 10x</SelectItem>
                    <SelectItem value="12">Até 12x</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {Number(form.max_installments) > 1 && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">Condição de parcelamento</Label>
                  <Select
                    value={form.has_surcharge}
                    onValueChange={(val) => setForm({ ...form, has_surcharge: val })}
                  >
                    <SelectTrigger className="bg-muted/20 border-border/30">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="false">Sem acréscimo (Mesmo valor)</SelectItem>
                      <SelectItem value="true">Com acréscimo (Valor customizado)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {Number(form.max_installments) > 1 && (
              <div>
                {form.has_surcharge === "true" ? (
                  <div className="space-y-1.5 pt-1">
                    <Label htmlFor="edit-inst-price" className="text-xs font-medium text-muted-foreground">Valor Total Parcelado (R$)</Label>
                    <Input
                      id="edit-inst-price"
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Ex: 260"
                      value={form.installment_price}
                      onChange={(e) => setForm({ ...form, installment_price: e.target.value })}
                      className="bg-muted/20 border-border/30"
                    />
                    {Number(form.installment_price) > 0 && (
                      <p className="text-[11px] text-muted-foreground">
                        Fica <strong className="text-foreground">{form.max_installments}x de {brl(Number(form.installment_price) / Number(form.max_installments))}</strong> (com acréscimo)
                      </p>
                    )}
                  </div>
                ) : (
                  Number(form.price) > 0 && (
                    <p className="text-[11px] text-muted-foreground pt-1">
                      Fica <strong className="text-foreground">{form.max_installments}x de {brl(Number(form.price) / Number(form.max_installments))}</strong> sem acréscimo.
                    </p>
                  )
                )}
              </div>
            )}
          </div>
              </details>

          {!isProntaMode && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-release" className="text-xs font-medium text-muted-foreground">Data estimada</Label>
                <Input
                  id="edit-release"
                  type="month"
                  value={form.release_date}
                  onChange={(e) => setForm({ ...form, release_date: e.target.value })}
                  className="bg-muted/20 border-border/30"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-signal-deadline" className="text-xs font-medium text-muted-foreground">Data limite para o sinal</Label>
                <Input
                  id="edit-signal-deadline"
                  type="date"
                  value={form.payment_deadline_date}
                  onChange={(e) => setForm({ ...form, payment_deadline_date: e.target.value })}
                  className="bg-muted/20 border-border/30"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between py-1">
            <Label htmlFor="edit-open" className="text-xs font-medium text-muted-foreground">Status da pré-venda</Label>
            <div className="flex items-center gap-2 text-xs">
              <Switch
                id="edit-open"
                checked={form.is_open}
                onCheckedChange={(checked) => setForm({ ...form, is_open: checked })}
              />
              <span className="text-muted-foreground">{form.is_open ? "Aberta" : "Fechada"}</span>
            </div>
          </div>



          {((form as any).product_kind === "rodinhas" || getColorVariants(product).length > 0) && <ProductVariantsInput value={variants} onChange={setVariants} userId={userId} disabled={saving} />}
              <details className="rounded-lg border border-border/30 bg-muted/15 p-4"><summary className="min-h-11 cursor-pointer text-sm font-semibold leading-6">Mais opções<span className="block text-xs font-normal text-muted-foreground">Escala, código SKU, selo, custo e observações</span></summary><div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2"><div className="space-y-1.5">
              <Label htmlFor="edit-scale" className="text-xs font-medium text-muted-foreground">Escala</Label>
              <Input
                id="edit-scale"
                maxLength={12}
                value={form.scale}
                onChange={(e) => setForm({ ...form, scale: e.target.value })}
                className="bg-muted/20 border-border/30"
              />
            </div><div className="space-y-1.5">
              <Label htmlFor="edit-sku" className="text-xs font-medium text-muted-foreground">
                SKU <span className="text-[10px] font-normal opacity-70">(Código)</span>
              </Label>
              <Input
                id="edit-sku"
                placeholder="Ex: HW-001"
                maxLength={40}
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="bg-muted/20 border-border/30 font-mono text-xs"
              />
            </div><div className="space-y-1.5">
              <Label htmlFor="edit-badge" className="text-xs font-medium text-muted-foreground">Selo (Badge)</Label>
              <Select
                value={(form as any).badge || "__none"}
                onValueChange={(val) => setForm({ ...form, badge: val === "__none" ? "" : val } as any)}
              >
                <SelectTrigger id="edit-badge" className="bg-muted/20 border-border/30">
                  <SelectValue placeholder="Selo..." />
                </SelectTrigger>
                <SelectContent>
                  {PRESET_BADGES.map((b) => (
                    <SelectItem key={b.value || "__none"} value={b.value || "__none"}>
                      {b.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div><div className="space-y-1.5">
              <Label htmlFor="edit-cost-price" className="text-xs font-medium text-muted-foreground">Custo (R$)</Label>
              <Input
                id="edit-cost-price"
                type="number"
                min="0"
                step="0.01"
                placeholder="Ex: 150"
                value={form.cost_price}
                onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
                className="bg-muted/20 border-border/30"
              />
            </div><div className="space-y-1.5">
            <Label htmlFor="edit-observation" className="text-xs font-medium text-muted-foreground">
              Observações / Detalhes <span className="text-[10px] font-normal opacity-70">(Aparece na vitrine)</span>
            </Label>
            <Textarea
              id="edit-observation"
              placeholder="Ex: Cartela longa, selo Hot Wheels, miniatura nova e lacrada..."
              rows={2}
              maxLength={500}
              value={form.observation}
              onChange={(e) => setForm({ ...form, observation: e.target.value })}
              className="bg-muted/20 border-border/30 text-xs resize-none"
            />
          </div></div>
              </details>

          <ProductFiscalFieldsSection
            values={{
              fiscal_ncm: form.fiscal_ncm,
              fiscal_cfop: form.fiscal_cfop,
              fiscal_origem: form.fiscal_origem,
              fiscal_unidade: form.fiscal_unidade,
              fiscal_csosn: form.fiscal_csosn,
              fiscal_ibs_cbs_cst: form.fiscal_ibs_cbs_cst,
              fiscal_ibs_cbs_cclasstrib: form.fiscal_ibs_cbs_cclasstrib,
            }}
            onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Salvar alterações
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
