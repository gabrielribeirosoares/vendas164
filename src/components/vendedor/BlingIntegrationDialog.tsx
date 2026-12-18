import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Package, RefreshCw, Download, Search, Sparkles, Key, ExternalLink, Settings, Unplug, Upload, CheckCircle2, ImageOff, ArrowLeftRight } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { brl, slugify } from "@/lib/format";
import { saveProductCategory } from "@/lib/storeCustomizations";
import { uploadImage } from "@/lib/upload";
import { getImageUploadErrorMessage } from "@/lib/imageOptimization";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  fetchBlingProductsServer,
  fetchBlingProductImageServer,
  disconnectBlingServer,
  type BlingProductItem,
  blingStatusServer,
  beginBlingConnectionServer,
  listBlingDepositsServer,
  saveBlingSyncSettingsServer,
  syncBlingStoreStockServer,
} from "@/lib/bling";

interface BlingProduct extends BlingProductItem {}

type ImageQualityIssue = {
  productId: string;
  blingProductId: number;
  name: string;
  thumbnailUrl: string | null;
  replacementUrl: string;
  resolved: boolean;
};

type BlingResolvedImage = Awaited<ReturnType<typeof fetchBlingProductImageServer>>;

function imageFileExtension(contentType: string) {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "jpg";
}

function base64ToImageFile(base64: string, contentType: string, productId: number) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new File([bytes], `bling-${productId}.${imageFileExtension(contentType)}`, { type: contentType });
}

export function BlingIntegrationDialog({
  storeId,
  storeName,
  open,
  onOpenChange,
  defaultImportMode = "pronta_entrega",
}: {
  storeId: string;
  storeName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultImportMode?: "pronta_entrega" | "pre_venda";
}) {
  const queryClient = useQueryClient();
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [blingProducts, setBlingProducts] = useState<BlingProduct[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [importMode, setImportMode] = useState<"pronta_entrega" | "pre_venda">(defaultImportMode);
  const [importing, setImporting] = useState(false);
  const [searchFilter, setSearchFilter] = useState("");
  const [hideAlreadyImported, setHideAlreadyImported] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [authenticating, setAuthenticating] = useState(false);
  const [imageQualityIssues, setImageQualityIssues] = useState<ImageQualityIssue[]>([]);
  const [fixingImageId, setFixingImageId] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [syncingStock, setSyncingStock] = useState(false);
  const [savingSyncSettings, setSavingSyncSettings] = useState(false);
  const connection = useQuery({
    queryKey: ["bling-connection", storeId],
    enabled: open,
    queryFn: () => blingStatusServer({ data: { storeId } }),
  });
  const isConnected = connection.data?.connected === true;
  const depositsQuery = useQuery({
    queryKey: ["bling-deposits", storeId],
    enabled: open && isConnected,
    staleTime: 5 * 60 * 1000,
    queryFn: () => listBlingDepositsServer({ data: { storeId } }),
  });

  const existingProductsQuery = useQuery({
    queryKey: ["bling-existing-products", storeId],
    enabled: open && isConnected,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const full = await (supabase.from("products") as any)
        .select("id, sku, bling_product_id")
        .eq("store_id", storeId);

      if (!full.error) {
        return (full.data ?? []) as Array<{ id: string; sku: string | null; bling_product_id: number | null }>;
      }
      if (full.error.code === "PGRST204" || full.error.code === "42703") {
        const basic = await supabase
          .from("products")
          .select("id, sku")
          .eq("store_id", storeId);
        if (basic.error) throw basic.error;
        return (basic.data ?? []).map((p) => ({
          id: p.id,
          sku: p.sku,
          bling_product_id: null as number | null,
        }));
      }
      throw full.error;
    },
  });

  const { existingByBlingId, existingBySku } = useMemo(() => {
    const byBlingId = new Map<number, string>();
    const bySku = new Map<string, string>();
    for (const row of existingProductsQuery.data ?? []) {
      if (row.bling_product_id) {
        byBlingId.set(Number(row.bling_product_id), row.id);
      }
      if (row.sku?.trim()) {
        bySku.set(row.sku.trim().toLowerCase(), row.id);
      }
    }
    return { existingByBlingId: byBlingId, existingBySku: bySku };
  }, [existingProductsQuery.data]);

  function findExistingProductId(item: BlingProduct): string | null {
    const byId = existingByBlingId.get(item.id);
    if (byId) return byId;
    const normalizedSku = item.codigo?.trim().toLowerCase();
    if (normalizedSku) {
      return existingBySku.get(normalizedSku) ?? null;
    }
    return null;
  }

  useEffect(() => {
    // Remove legacy credentials from this browser; never upload or reuse them.
    try {
      localStorage.removeItem(`bling_tokens_${storeId}`);
    } catch {
      /* storage disabled */
    }
    setBlingProducts([]);
    setSelectedProductIds([]);
    setPage(1);
    setHasMore(false);
    setImageQualityIssues([]);
  }, [storeId]);

  function handleDialogOpenChange(nextOpen: boolean) {
    if (!nextOpen) setImageQualityIssues([]);
    onOpenChange(nextOpen);
  }

  useEffect(() => {
    if (open) setImportMode(defaultImportMode);
  }, [open, defaultImportMode]);

  async function persistResolvedBlingImage(image: BlingResolvedImage, productId: number) {
    if (!image.imageData || !image.contentType) return image.imageUrl;

    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw error || new Error("Sessão expirada.");
    const file = base64ToImageFile(image.imageData, image.contentType, productId);
    return uploadImage(data.user.id, file, "product");
  }

  async function beginAuthorization() {
    setAuthenticating(true);
    try {
      const result = await beginBlingConnectionServer({ data: { storeId } });
      window.location.assign(result.url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível iniciar a conexão.");
    } finally {
      setAuthenticating(false);
    }
  }

  async function handleDisconnect() {
    setAuthenticating(true);
    try {
      await disconnectBlingServer({ data: { storeId } });
      await connection.refetch();
      setShowConfig(false);
      setBlingProducts([]);
      setSelectedProductIds([]);
      toast.success(`Bling desconectado da loja ${storeName}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível desconectar o Bling.");
    } finally {
      setAuthenticating(false);
    }
  }

  async function fetchBlingProducts(nextPage = 1) {
    setLoadingProducts(true);
    try {
      const result = await fetchBlingProductsServer({ data: { storeId, page: nextPage } });
      setBlingProducts((previous) =>
        nextPage === 1
          ? result.products
          : [...new Map([...previous, ...result.products].map((p) => [p.id, p])).values()]
      );
      setPage(nextPage);
      setHasMore(result.hasMore);
      if (nextPage === 1) setSelectedProductIds([]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível consultar o Bling.");
    } finally {
      setLoadingProducts(false);
    }
  }

  function getBlingBrandDescription(brand?: BlingProductItem["marca"]): string | null {
    const description = typeof brand === "string" ? brand : brand?.descricao;
    return description?.trim() || null;
  }

  // Prioriza a marca oficial do Bling e usa o nome do produto como fallback.
  function detectBrand(name: string, officialBrand?: string | null): string {
    const lower = `${officialBrand || ""} ${name}`.toLowerCase();
    if (lower.includes("kaido")) return "Kaido House";
    if (lower.includes("mini gt") || lower.includes("minigt")) return "Mini GT";
    if (lower.includes("hot wheels") || lower.includes("hotwheels") || lower.includes("rlc")) return "Hot Wheels";
    if (lower.includes("pop race") || lower.includes("poprace")) return "Pop Race";
    if (lower.includes("tarmac")) return "Tarmac Works";
    if (lower.includes("inno64") || lower.includes("inno 64")) return "Inno64";
    if (lower.includes("matchbox")) return "Matchbox";
    if (lower.includes("greenlight")) return "Greenlight";
    if (lower.includes("spark")) return "Sparky";
    if (lower.includes("para64")) return "Para64";
    if (lower.includes("time micro") || lower.includes("timemicro")) return "Time Micro";
    return officialBrand?.trim() || "Colecionáveis";
  }

  const isImported = (p: BlingProduct) => Boolean(findExistingProductId(p));

  const searchMatchedProducts = blingProducts.filter((p) => {
    if (!searchFilter.trim()) return true;
    const q = searchFilter.toLowerCase().trim();
    return p.nome.toLowerCase().includes(q) || (p.codigo && p.codigo.toLowerCase().includes(q));
  });

  const filteredBlingProducts = hideAlreadyImported
    ? searchMatchedProducts.filter((p) => !isImported(p))
    : searchMatchedProducts;

  const alreadyImportedCount = searchMatchedProducts.filter(isImported).length;
  const importableFilteredProducts = filteredBlingProducts.filter((p) => !isImported(p));

  // Itens a serem importados (respeita o filtro ativo e ignora já importados)
  const itemsToImport = (searchFilter.trim() ? filteredBlingProducts : blingProducts).filter(
    (p) => selectedProductIds.includes(p.id) && !isImported(p),
  );

  const isAllFilteredSelected =
    importableFilteredProducts.length > 0 &&
    importableFilteredProducts.every((p) => selectedProductIds.includes(p.id));

  function toggleSelectAllFiltered() {
    const importableIds = new Set(importableFilteredProducts.map((p) => p.id));
    if (isAllFilteredSelected) {
      setSelectedProductIds((prev) => prev.filter((id) => !importableIds.has(id)));
    } else {
      setSelectedProductIds((prev) => Array.from(new Set([...prev, ...importableIds])));
    }
  }

  // Importar os produtos selecionados para o banco de dados da loja
  async function handleImportProducts() {
    if (itemsToImport.length === 0) {
      toast.error("Selecione pelo menos um produto novo para importar.");
      return;
    }

    setImporting(true);
    try {
      let successCount = 0;
      let skippedCount = 0;
      let thumbnailCount = 0;
      const qualityIssues: ImageQualityIssue[] = [];
      const seenBlingIds = new Set<number>(existingByBlingId.keys());
      const seenSkus = new Set<string>(existingBySku.keys());

      for (const item of itemsToImport) {
        const normalizedSku = item.codigo?.trim().toLowerCase() || "";
        if (seenBlingIds.has(item.id) || (normalizedSku && seenSkus.has(normalizedSku))) {
          skippedCount++;
          continue;
        }

        let liveExistingId = findExistingProductId(item);
        if (!liveExistingId) {
          const byBling = await (supabase.from("products") as any)
            .select("id")
            .eq("store_id", storeId)
            .eq("bling_product_id", item.id)
            .maybeSingle();
          if (!byBling.error && byBling.data?.id) {
            liveExistingId = byBling.data.id;
          } else if (item.codigo?.trim()) {
            const bySkuRes = await supabase
              .from("products")
              .select("id")
              .eq("store_id", storeId)
              .ilike("sku", item.codigo.trim())
              .maybeSingle();
            if (bySkuRes.data?.id) {
              liveExistingId = bySkuRes.data.id;
              await (supabase.from("products") as any)
                .update({ bling_product_id: item.id })
                .eq("id", liveExistingId)
                .eq("store_id", storeId);
            }
          }
        }

        if (liveExistingId) {
          skippedCount++;
          seenBlingIds.add(item.id);
          if (normalizedSku) seenSkus.add(normalizedSku);
          continue;
        }

        const stockQty = Number(item.estoque?.saldoVirtualTotal ?? 1);
        const isPreVenda = importMode === "pre_venda";
        let officialBrand = getBlingBrandDescription(item.marca);

        let imageUrl = item.imagemURL || null;
        let imageQuality: "original" | "thumbnail" | "missing" = imageUrl ? "thumbnail" : "missing";
        try {
          const image = await fetchBlingProductImageServer({
            data: { storeId, productId: item.id, fallbackUrl: item.imagemURL },
          });
          imageUrl = await persistResolvedBlingImage(image, item.id);
          imageQuality = image.imageQuality;
          officialBrand = image.brandName || officialBrand;
          if (imageQuality !== "original") thumbnailCount++;
        } catch (imageError) {
          console.warn("Não foi possível consultar a imagem original no Bling:", item.id, imageError);
          if (imageUrl) thumbnailCount++;
        }

        const brand = detectBrand(item.nome, officialBrand);
        const escapedBrand = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const model = item.nome.replace(new RegExp(`^${escapedBrand}\\s*`, "i"), "").trim() || item.nome;
        const slug = slugify(`${brand}-${model}`);

        const payload: any = {
          store_id: storeId,
          brand: brand,
          model: model,
          sku: item.codigo?.trim() || null,
          bling_product_id: item.id,
          price: Number(item.preco || 0),
          stock: stockQty > 0 ? stockQty : 1,
          initial_stock: stockQty > 0 ? stockQty : 1,
          image_url: imageUrl,
          scale: "1:64",
          is_open: true,
          slug: slug,
          payment_deadline_hours: isPreVenda ? 24 : 0,
          payment_deadline_date: null,
          down_payment_amount: null,
          release_date: isPreVenda
            ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
            : null,
        };

        let { data: insertedProduct, error } = await supabase
          .from("products")
          .insert(payload)
          .select("id")
          .single();

        if (error && (error.code === "PGRST204" || (error as any).status === 400)) {
          delete payload.initial_stock;
          delete payload.payment_deadline_date;
          delete payload.down_payment_amount;
          delete payload.bling_product_id;
          const retry = await supabase
            .from("products")
            .insert(payload)
            .select("id")
            .single();
          insertedProduct = retry.data;
          error = retry.error;
        }

        if (error) {
          console.error("Erro ao importar item:", item.nome, error);
        } else {
          successCount++;
          seenBlingIds.add(item.id);
          if (normalizedSku) seenSkus.add(normalizedSku);
          if (!isPreVenda && insertedProduct?.id) {
            saveProductCategory(insertedProduct.id, "pronta_entrega");
          }
          if (imageQuality !== "original" && insertedProduct?.id) {
            qualityIssues.push({
              productId: insertedProduct.id,
              blingProductId: item.id,
              name: item.nome,
              thumbnailUrl: imageUrl,
              replacementUrl: "",
              resolved: false,
            });
          }
        }
      }

      setSelectedProductIds([]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["bling-existing-products", storeId] }),
        queryClient.invalidateQueries({ queryKey: ["bling-connection", storeId] }),
        queryClient.invalidateQueries({ queryKey: ["store-products", storeId] }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["catalog-page"] }),
      ]);
      if (successCount > 0) {
        toast.success(
          skippedCount > 0
            ? `${successCount} produto(s) importado(s) para ${storeName} (${skippedCount} já importado(s) ignorado(s)).`
            : `${successCount} produto(s) importado(s) com sucesso para ${storeName}!`,
        );
      } else if (skippedCount > 0) {
        toast.info("Todos os itens selecionados já estavam importados na loja.");
      }
      if (thumbnailCount > 0) {
        toast.warning(`${thumbnailCount} produto(s) precisam de uma foto melhor. Você pode corrigi-los agora.`, {
          duration: 9000,
        });
        setImageQualityIssues(qualityIssues);
      } else {
        handleDialogOpenChange(false);
      }
    } catch (err: any) {
      toast.error("Erro ao importar: " + (err.message || "Tente novamente"));
    } finally {
      setImporting(false);
    }
  }

  async function saveReplacementUrl(issue: ImageQualityIssue) {
    let parsed: URL;
    try {
      parsed = new URL(issue.replacementUrl.trim());
      if (parsed.protocol !== "https:") throw new Error();
    } catch {
      toast.error("Informe uma URL pública iniciada por https://.");
      return;
    }

    setFixingImageId(issue.productId);
    try {
      const { error } = await supabase
        .from("products")
        .update({ image_url: parsed.toString() })
        .eq("id", issue.productId)
        .eq("store_id", storeId);
      if (error) throw error;
      markImageResolved(issue.productId);
      toast.success("Imagem atualizada.");
    } catch {
      toast.error("Não foi possível atualizar a imagem.");
    } finally {
      setFixingImageId(null);
    }
  }

  async function uploadReplacement(issue: ImageQualityIssue, file: File) {
    setFixingImageId(issue.productId);
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw authError || new Error("Sessão expirada.");
      const imageUrl = await uploadImage(authData.user.id, file, "product");
      const { error } = await supabase
        .from("products")
        .update({ image_url: imageUrl })
        .eq("id", issue.productId)
        .eq("store_id", storeId);
      if (error) throw error;
      markImageResolved(issue.productId);
      toast.success("Foto otimizada e atualizada.");
    } catch (error) {
      toast.error(getImageUploadErrorMessage(error));
    } finally {
      setFixingImageId(null);
    }
  }

  async function retryBlingImage(issue: ImageQualityIssue) {
    setFixingImageId(issue.productId);
    try {
      const image = await fetchBlingProductImageServer({
        data: {
          storeId,
          productId: issue.blingProductId,
          fallbackUrl: issue.thumbnailUrl || undefined,
        },
      });
      if (image.imageQuality !== "original") {
        toast.info("O Bling ainda está fornecendo somente a miniatura deste produto.");
        return;
      }
      const permanentImageUrl = await persistResolvedBlingImage(image, issue.blingProductId);
      if (!permanentImageUrl) throw new Error("O Bling não retornou a imagem original.");
      const { error } = await supabase
        .from("products")
        .update({ image_url: permanentImageUrl })
        .eq("id", issue.productId)
        .eq("store_id", storeId);
      if (error) throw error;
      markImageResolved(issue.productId);
      toast.success("Imagem original encontrada no Bling.");
    } catch {
      toast.error("Não foi possível buscar a imagem novamente.");
    } finally {
      setFixingImageId(null);
    }
  }

  function markImageResolved(productId: string) {
    setImageQualityIssues((issues) =>
      issues.map((issue) => issue.productId === productId ? { ...issue, resolved: true } : issue)
    );
    queryClient.invalidateQueries({ queryKey: ["store-products", storeId] });
  }

  async function handleSyncStockNow() {
    setSyncingStock(true);
    try {
      const res = await syncBlingStoreStockServer({ data: { storeId } });
      await Promise.all([
        connection.refetch(),
        queryClient.invalidateQueries({ queryKey: ["bling-existing-products", storeId] }),
        queryClient.invalidateQueries({ queryKey: ["store-products", storeId] }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["catalog-page"] }),
      ]);
      toast.success(
        `Estoque sincronizado! ${res.linkedCount} vinculado(s) por SKU e ${res.updatedCount} atualizado(s).`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível sincronizar o estoque.");
    } finally {
      setSyncingStock(false);
    }
  }

  async function handleToggleStockSync(nextEnabled: boolean) {
    setSavingSyncSettings(true);
    try {
      await saveBlingSyncSettingsServer({ data: { storeId, stockSyncEnabled: nextEnabled } });
      await connection.refetch();
      toast.success(nextEnabled ? "Sincronização automática ativada." : "Sincronização automática pausada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar a configuração.");
    } finally {
      setSavingSyncSettings(false);
    }
  }

  async function handleChangeDeposit(depositIdStr: string) {
    const depositId = Number(depositIdStr);
    const chosen = depositsQuery.data?.find((d) => d.id === depositId);
    if (!chosen) return;
    setSavingSyncSettings(true);
    try {
      await saveBlingSyncSettingsServer({
        data: { storeId, defaultDepositId: chosen.id, defaultDepositName: chosen.descricao },
      });
      await connection.refetch();
      toast.success(`Depósito "${chosen.descricao}" selecionado.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o depósito.");
    } finally {
      setSavingSyncSettings(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="w-[96vw] max-w-2xl max-h-[90vh] flex flex-col p-4 sm:p-6 gap-4 overflow-hidden">
        <DialogHeader className="shrink-0 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Sparkles className="size-5 text-amber-500 fill-amber-500" />
              Integração Bling ERP &bull; {storeName}
            </DialogTitle>
            <div className="flex items-center gap-1.5">
              <Badge
                variant="outline"
                className={
                  isConnected
                    ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30 text-xs"
                    : "bg-amber-500/10 text-amber-600 border-amber-500/30 text-xs"
                }
              >
                {isConnected ? "🟢 Conectado" : "🟡 Desconectado"}
              </Badge>
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                onClick={() => setShowConfig(!showConfig)}
                title="Configurações e Reconexão"
              >
                <Settings className="size-4 text-muted-foreground" />
              </Button>
            </div>
          </div>
          <DialogDescription className="text-xs">
            Importe itens cadastrados no seu Bling ERP direto para a sua loja com fotos, preços e estoque sincronizados.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 overflow-y-auto flex-1 min-h-0 pr-0.5">
          {imageQualityIssues.length > 0 ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                <p className="text-sm font-semibold">Corrigir imagens importadas</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  O Bling forneceu somente miniaturas. Envie a foto original, cole uma URL pública ou tente buscar novamente após corrigir a imagem no Bling.
                </p>
              </div>
              {imageQualityIssues.map((issue) => (
                <div key={issue.productId} className="rounded-xl border border-border/50 bg-card p-3">
                  <div className="flex items-start gap-3">
                    <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
                      {issue.thumbnailUrl ? (
                        <img src={issue.thumbnailUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                      ) : (
                        <ImageOff className="size-5 text-muted-foreground" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold">{issue.name}</p>
                        {issue.resolved && <Badge className="gap-1 bg-emerald-600 text-white"><CheckCircle2 className="size-3" /> Corrigida</Badge>}
                      </div>
                      {!issue.resolved && (
                        <div className="mt-2 space-y-2">
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <Input
                              value={issue.replacementUrl}
                              onChange={(event) => setImageQualityIssues((issues) => issues.map((current) => current.productId === issue.productId ? { ...current, replacementUrl: event.target.value } : current))}
                              placeholder="https://.../foto.jpg"
                              className="h-8 text-xs"
                            />
                            <Button size="sm" variant="outline" className="h-8" disabled={fixingImageId === issue.productId} onClick={() => saveReplacementUrl(issue)}>
                              Usar URL
                            </Button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button asChild size="sm" className="h-8 gap-1.5">
                              <label className="cursor-pointer">
                                <Upload className="size-3.5" /> Enviar foto
                                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={fixingImageId === issue.productId} onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  if (file) uploadReplacement(issue, file);
                                  event.currentTarget.value = "";
                                }} />
                              </label>
                            </Button>
                            <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={fixingImageId === issue.productId} onClick={() => retryBlingImage(issue)}>
                              <RefreshCw className={`size-3.5 ${fixingImageId === issue.productId ? "animate-spin" : ""}`} /> Buscar novamente
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : <>
          {/* Card de Autorização quando não conectado ou clicou em configurações */}
          {connection.isError && (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível consultar a integração.{" "}
              <Button variant="link" onClick={() => connection.refetch()}>
                Tentar novamente
              </Button>
            </p>
          )}
          {connection.data && !connection.data.configured && (
            <p className="text-sm text-muted-foreground">
              A integração está aguardando configuração pelo administrador.
            </p>
          )}
          {(!isConnected || showConfig) && (
            <div className="bg-muted/40 p-3.5 rounded-xl border border-amber-500/30 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs flex items-center gap-1.5 text-foreground">
                  <Key className="size-3.5 text-amber-500" />
                  Conectar Conta do Bling
                </span>
                {isConnected && (
                  <Button variant="ghost" size="sm" className="h-6 text-[11px]" onClick={() => setShowConfig(false)}>
                    Fechar Config
                  </Button>
                )}
              </div>

              {/* A autorização retorna automaticamente pelo callback do Bling. */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-background p-2.5 rounded-lg border border-border/40">
                  <div className="text-xs">
                    <span className="font-semibold block">Autorizar acesso no Bling</span>
                    <span className="text-muted-foreground text-[11px]">Você voltará automaticamente ao painel após autorizar.</span>
                  </div>
                  <Button
                    size="sm"
                    className="h-8 text-xs gap-1.5 shrink-0 font-semibold"
                    disabled={authenticating || !connection.data?.configured}
                    onClick={beginAuthorization}
                  >
                    <ExternalLink className="size-3.5" />
                    {authenticating ? "Abrindo Bling..." : isConnected ? "Reconectar Bling" : "Conectar Bling"}
                  </Button>
                </div>
                {isConnected && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/5"
                    onClick={handleDisconnect}
                    disabled={authenticating}
                  >
                    <Unplug className="size-3.5" /> Desconectar conta
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Sincronização Bidirecional de Estoque */}
          {isConnected && (
            <div className="bg-muted/30 p-3 rounded-xl border border-border/40 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs space-y-0.5">
                  <span className="font-semibold text-foreground flex items-center gap-1.5">
                    <ArrowLeftRight className="size-3.5 text-primary" />
                    Sincronização de Estoque (Bling ↔ Vendas 1:64)
                  </span>
                  <span className="text-muted-foreground text-[11px] block">
                    Baixa ao confirmar reserva, devolve em cancelamentos e recebe atualizações do Bling.
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5 shrink-0 font-semibold"
                  onClick={handleSyncStockNow}
                  disabled={syncingStock}
                >
                  <RefreshCw className={`size-3.5 ${syncingStock ? "animate-spin" : ""}`} />
                  {syncingStock ? "Sincronizando..." : "Sincronizar estoque agora"}
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-border/30">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <Checkbox
                    checked={connection.data?.stockSyncEnabled !== false}
                    disabled={savingSyncSettings}
                    onCheckedChange={(checked) => void handleToggleStockSync(checked === true)}
                  />
                  <span>Sincronização automática ativada</span>
                </label>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Depósito no Bling</Label>
                  <Select
                    value={connection.data?.defaultDepositId ? String(connection.data.defaultDepositId) : ""}
                    onValueChange={(val) => void handleChangeDeposit(val)}
                    disabled={savingSyncSettings || depositsQuery.isLoading || !depositsQuery.data?.length}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue
                        placeholder={
                          connection.data?.defaultDepositName ||
                          (depositsQuery.isLoading ? "Carregando depósitos..." : "Usar depósito padrão")
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {(depositsQuery.data ?? []).map((dep) => (
                        <SelectItem key={dep.id} value={String(dep.id)}>
                          {dep.descricao}{dep.padrao ? " (Padrão)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  Produtos vinculados: <strong className="text-foreground">{connection.data?.linkedProductsCount ?? 0}</strong>
                  {connection.data?.lastStockSyncAt && (
                    <> · Última sync: {new Date(connection.data.lastStockSyncAt).toLocaleString("pt-BR")}</>
                  )}
                </span>
              </div>

              {connection.data?.lastStockSyncError && (
                <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
                  Último erro de sincronização: {connection.data.lastStockSyncError}
                </p>
              )}
            </div>
          )}

          {/* Painel de Produtos quando conectado */}
          {isConnected && (
            <div className="bg-muted/30 p-3 rounded-xl border border-border/40 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs">
                  <span className="font-semibold text-foreground block">Catálogo Oficial do Bling</span>
                  <span className="text-muted-foreground text-[11px]">Importação do catálogo da sua conta</span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5 shrink-0 border-primary/40 text-primary hover:bg-primary/5 font-semibold"
                  onClick={() => fetchBlingProducts()}
                  disabled={loadingProducts}
                >
                  <RefreshCw className={`size-3.5 ${loadingProducts ? "animate-spin" : ""}`} />
                  {blingProducts.length > 0 ? "Atualizar Lista do Bling" : "Buscar Produtos no Bling"}
                </Button>
              </div>

              {hasMore && (
                <Button variant="outline" disabled={loadingProducts} onClick={() => fetchBlingProducts(page + 1)}>
                  Carregar mais produtos
                </Button>
              )}

              {/* Configuração do Tipo de Importação */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-border/30">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Importar catálogo como:</Label>
                  <Select value={importMode} onValueChange={(val: any) => setImportMode(val)}>
                    <SelectTrigger className="text-xs h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pronta_entrega">⚡ Pronta Entrega (Em estoque)</SelectItem>
                      <SelectItem value="pre_venda">⏳ Pré-venda (Aguardando lote)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Filtrar produtos:</Label>
                  <div className="relative">
                    <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Filtrar por nome ou SKU..."
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      className="pl-7 text-xs h-8"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Lista de Produtos do Bling */}
          {blingProducts.length > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
                <span className="font-semibold text-muted-foreground">
                  {importableFilteredProducts.length} novo(s) de {searchMatchedProducts.length} no Bling
                  {alreadyImportedCount > 0 && ` (${alreadyImportedCount} já importado(s))`}
                </span>
                <div className="flex items-center gap-3">
                  {alreadyImportedCount > 0 && (
                    <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground cursor-pointer">
                      <Checkbox
                        checked={hideAlreadyImported}
                        onCheckedChange={(checked) => setHideAlreadyImported(checked === true)}
                      />
                      <span>Ocultar já importados</span>
                    </label>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[11px] text-primary"
                    disabled={importableFilteredProducts.length === 0}
                    onClick={toggleSelectAllFiltered}
                  >
                    {isAllFilteredSelected ? "Desmarcar Novos" : "Marcar Novos"}
                  </Button>
                </div>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {filteredBlingProducts.map((item) => {
                  const alreadyImported = isImported(item);
                  const isSelected = !alreadyImported && selectedProductIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (alreadyImported) return;
                        setSelectedProductIds((prev) =>
                          prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                        );
                      }}
                      className={`border rounded-xl p-2.5 flex items-center justify-between gap-3 transition-colors ${
                        alreadyImported
                          ? "border-border/40 bg-muted/20 opacity-70 cursor-not-allowed"
                          : isSelected
                            ? "border-primary/50 bg-primary/5 shadow-sm cursor-pointer"
                            : "border-border/60 bg-card hover:border-border cursor-pointer"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <Checkbox checked={isSelected} disabled={alreadyImported} onCheckedChange={() => {}} />

                        {item.imagemURL ? (
                          <img
                            src={item.imagemURL}
                            alt={item.nome}
                            className="size-11 rounded-lg object-cover border border-border/40 shrink-0"
                          />
                        ) : (
                          <div className="size-11 bg-muted rounded-lg flex items-center justify-center text-muted-foreground shrink-0">
                            <Package className="size-5" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="font-semibold text-xs text-foreground truncate">{item.nome}</p>
                            {alreadyImported && (
                              <Badge variant="outline" className="shrink-0 bg-emerald-500/10 text-emerald-600 border-emerald-500/30 text-[10px] py-0">
                                Já importado
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                            {item.codigo && <span>SKU: {item.codigo}</span>}
                            <span>• Estoque: {item.estoque?.saldoVirtualTotal ?? 1} un</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="font-bold text-xs text-foreground block">{brl(item.preco)}</span>
                        <Badge variant="outline" className="text-[10px] py-0">
                          {getBlingBrandDescription(item.marca)
                            ? detectBrand(item.nome, getBlingBrandDescription(item.marca))
                            : "Marca do Bling"}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            isConnected && (
              <div className="text-center py-8 border border-dashed rounded-xl space-y-2 bg-muted/10">
                <Package className="size-8 mx-auto text-muted-foreground opacity-50" />
                <p className="text-xs text-muted-foreground">
                  Clique no botão <strong>"Buscar Produtos no Bling"</strong> para carregar o catálogo da sua conta.
                </p>
              </div>
            )
          )}
          </>}
        </div>

        {/* Rodapé de Ações */}
        <div className="flex items-center justify-between pt-3 border-t border-border/40 shrink-0">
          <span className="text-xs text-muted-foreground">
            {imageQualityIssues.length > 0
              ? `${imageQualityIssues.filter((issue) => issue.resolved).length} de ${imageQualityIssues.length} imagens corrigidas`
              : `${itemsToImport.length} de ${filteredBlingProducts.length} selecionados`}
          </span>

          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="text-xs" onClick={() => handleDialogOpenChange(false)}>
              {imageQualityIssues.length > 0 ? "Concluir depois" : "Fechar"}
            </Button>
            {imageQualityIssues.length === 0 && <Button
              size="sm"
              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5"
              onClick={handleImportProducts}
              disabled={importing || itemsToImport.length === 0}
            >
              <Download className="size-3.5" />
              {importing ? "Importando..." : `Importar (${itemsToImport.length}) para ${storeName}`}
            </Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
