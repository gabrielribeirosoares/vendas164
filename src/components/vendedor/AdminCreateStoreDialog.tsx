import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  Search,
  Sparkles,
  Store,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PhoneInput } from "@/components/PhoneInput";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  normalizeAdminStoreSlug,
  type AdminInitialPlan,
  type AdminOwnerMode,
} from "@/lib/adminStoreHelpers";
import { adminCreateStore, type AdminStoreActionResponse } from "@/lib/adminStores";
import { whatsappLink } from "@/lib/format";
import { getStoreFullUrl } from "@/lib/subdomain";

export function AdminCreateStoreDialog({
  open,
  onOpenChange,
  onManageStore,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onManageStore: (storeId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [ownerMode, setOwnerMode] = useState<AdminOwnerMode>("new");
  const [existingSearch, setExistingSearch] = useState("");
  const [existingUserId, setExistingUserId] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");

  const [storeName, setStoreName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [description, setDescription] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#e11d48");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [initialPlan, setInitialPlan] = useState<AdminInitialPlan>("trial_14");
  const [customTrialDays, setCustomTrialDays] = useState(14);
  const [wheelsEnabled, setWheelsEnabled] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<AdminStoreActionResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    setCreated(null);
    setOwnerMode("new");
    setExistingSearch("");
    setExistingUserId("");
    setOwnerName("");
    setOwnerEmail("");
    setOwnerPhone("");
    setOwnerPassword("");
    setStoreName("");
    setSlug("");
    setSlugEdited(false);
    setDescription("");
    setPrimaryColor("#e11d48");
    setWhatsappNumber("");
    setInitialPlan("trial_14");
    setCustomTrialDays(14);
    setWheelsEnabled(false);
  }, [open]);

  const { data: profilesData, isLoading: loadingProfiles } = useQuery({
    queryKey: ["admin-profiles-for-store-create"],
    enabled: open && ownerMode === "existing",
    queryFn: async () => {
      const [{ data: profiles }, { data: stores }] = await Promise.all([
        supabase.from("profiles").select("id, name, email, phone").order("name", { ascending: true }).limit(500),
        supabase.from("stores").select("owner_id, name"),
      ]);
      const storeByOwner = new Map<string, string>();
      for (const s of stores ?? []) storeByOwner.set(s.owner_id, s.name);
      return (profiles ?? []).map((p) => ({
        ...p,
        ownedStoreName: storeByOwner.get(p.id) ?? null,
      }));
    },
  });

  const filteredProfiles = useMemo(() => {
    const list = profilesData ?? [];
    const q = existingSearch.trim().toLowerCase();
    if (!q) return list.slice(0, 30);
    return list
      .filter(
        (p) =>
          (p.name || "").toLowerCase().includes(q) ||
          (p.email || "").toLowerCase().includes(q) ||
          (p.phone || "").toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [profilesData, existingSearch]);

  function handleStoreNameChange(val: string) {
    setStoreName(val);
    if (!slugEdited) {
      setSlug(normalizeAdminStoreSlug(val));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = storeName.trim();
    const cleanSlug = normalizeAdminStoreSlug(slug || cleanName);
    if (cleanName.length < 2) return toast.error("Informe o nome da loja.");
    if (cleanSlug.length < 2) return toast.error("Informe um slug válido para a loja.");

    if (ownerMode === "existing" && !existingUserId) {
      return toast.error("Selecione o usuário dono da loja.");
    }
    if (ownerMode === "new") {
      if (ownerName.trim().length < 2) return toast.error("Informe o nome do novo usuário.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim())) {
        return toast.error("Informe um e-mail válido para o novo usuário.");
      }
    }

    setSubmitting(true);
    try {
      const result = await adminCreateStore({
        ownerMode,
        existingUserId: ownerMode === "existing" ? existingUserId : undefined,
        ownerName: ownerMode !== "existing" ? ownerName.trim() : undefined,
        ownerEmail: ownerMode === "new" ? ownerEmail.trim() : undefined,
        ownerPhone: ownerMode === "new" ? ownerPhone.trim() : undefined,
        ownerPassword: ownerMode === "new" ? ownerPassword.trim() : undefined,
        storeName: cleanName,
        slug: cleanSlug,
        description: description.trim() || undefined,
        primaryColor,
        whatsappNumber: whatsappNumber.trim() || undefined,
        initialPlan,
        customTrialDays: initialPlan === "trial_custom" ? customTrialDays : undefined,
        wheelsEnabled,
      });

      setCreated(result);
      await queryClient.invalidateQueries({ queryKey: ["admin-all-stores"] });
      toast.success(`Loja "${result.store.name}" criada com sucesso!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar loja.");
    } finally {
      setSubmitting(false);
    }
  }

  function copyText(label: string, value: string) {
    void navigator.clipboard.writeText(value);
    toast.success(`${label} copiado!`);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!submitting ? onOpenChange(next) : undefined)}>
      <DialogContent className="max-w-2xl panel border-border/60 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Store className="h-5 w-5 text-primary" />
            Criar nova loja (Admin)
          </DialogTitle>
          <DialogDescription>
            Crie lojas para clientes já cadastrados, para novos usuários (que ainda não criaram conta) ou lojas modelo/demonstração para transferir depois.
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2 text-sm">
              <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5" />
                Loja "{created.store.name}" criada com sucesso!
              </div>
              <p className="text-xs text-muted-foreground">
                Vitrine:{" "}
                <a
                  href={getStoreFullUrl(created.store.slug)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-primary hover:underline inline-flex items-center gap-1"
                >
                  {getStoreFullUrl(created.store.slug)}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </p>
              <p className="text-xs">
                Responsável: <strong>{created.owner.name}</strong> ({created.owner.email})
                {created.owner.isDemo && (
                  <Badge variant="outline" className="ml-2 text-[10px] border-amber-500/40 text-amber-600">
                    Conta Demo
                  </Badge>
                )}
              </p>
            </div>

            {created.credentials && (
              <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-2.5 text-xs">
                <p className="font-semibold text-sm">Credenciais de acesso geradas</p>
                <div className="flex items-center justify-between gap-2 rounded bg-background/80 p-2 border border-border/40">
                  <span className="truncate">
                    <strong>E-mail:</strong> {created.credentials.email}
                  </span>
                  <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => copyText("E-mail", created.credentials!.email)}>
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {created.credentials.tempPassword && (
                  <div className="flex items-center justify-between gap-2 rounded bg-background/80 p-2 border border-border/40">
                    <span className="truncate font-mono">
                      <strong>Senha:</strong> {created.credentials.tempPassword}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2"
                      onClick={() => copyText("Senha", created.credentials!.tempPassword!)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
                {created.credentials.setupLink && (
                  <div className="flex items-center justify-between gap-2 rounded bg-background/80 p-2 border border-border/40">
                    <span className="truncate">
                      <strong>Link para definir senha:</strong> {created.credentials.setupLink}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 shrink-0"
                      onClick={() => copyText("Link", created.credentials!.setupLink!)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
                {created.owner.phone && !created.owner.isDemo && (
                  <Button asChild size="sm" variant="secondary" className="w-full">
                    <a
                      href={whatsappLink(
                        created.owner.phone,
                        `Olá ${created.owner.name}! Sua loja *${created.store.name}* já está criada no Vendas 1:64.\n\nVitrine: ${getStoreFullUrl(created.store.slug)}\nPainel: https://vendas164.com.br/vendedor\nE-mail: ${created.credentials.email}${created.credentials.tempPassword ? `\nSenha temporária: ${created.credentials.tempPassword}` : ""}${created.credentials.setupLink ? `\n\nOu defina sua senha direto aqui: ${created.credentials.setupLink}` : ""}`,
                      )}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <MessageCircle className="mr-2 h-4 w-4" />
                      Enviar acesso por WhatsApp
                    </a>
                  </Button>
                )}
              </div>
            )}

            <DialogFooter className="flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Fechar
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const id = created.store.id;
                  onOpenChange(false);
                  onManageStore(id);
                }}
              >
                Abrir painel desta loja
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Owner Mode */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                1. Dono da loja
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Button
                  type="button"
                  variant={ownerMode === "new" ? "default" : "outline"}
                  className="h-auto py-2.5 px-3 justify-start gap-2 text-left"
                  onClick={() => setOwnerMode("new")}
                >
                  <UserPlus className="h-4 w-4 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold">Novo usuário</p>
                    <p className="text-[10px] opacity-80">Ainda não cadastrado</p>
                  </div>
                </Button>
                <Button
                  type="button"
                  variant={ownerMode === "existing" ? "default" : "outline"}
                  className="h-auto py-2.5 px-3 justify-start gap-2 text-left"
                  onClick={() => setOwnerMode("existing")}
                >
                  <Users className="h-4 w-4 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold">Já cadastrado</p>
                    <p className="text-[10px] opacity-80">Vincular conta existente</p>
                  </div>
                </Button>
                <Button
                  type="button"
                  variant={ownerMode === "demo" ? "default" : "outline"}
                  className="h-auto py-2.5 px-3 justify-start gap-2 text-left"
                  onClick={() => setOwnerMode("demo")}
                >
                  <Sparkles className="h-4 w-4 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold">Loja demo</p>
                    <p className="text-[10px] opacity-80">Exemplo para transferir depois</p>
                  </div>
                </Button>
              </div>

              {ownerMode === "existing" && (
                <div className="rounded-lg border border-border/50 bg-muted/20 p-3 space-y-2.5">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                    <Input
                      className="pl-8 h-8 text-xs"
                      placeholder="Buscar usuário por nome, e-mail ou telefone..."
                      value={existingSearch}
                      onChange={(e) => setExistingSearch(e.target.value)}
                    />
                  </div>
                  {loadingProfiles ? (
                    <div className="text-xs text-muted-foreground flex items-center gap-2 py-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando usuários...
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto space-y-1">
                      {filteredProfiles.map((p) => {
                        const hasStore = Boolean(p.ownedStoreName);
                        const selected = existingUserId === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={hasStore}
                            onClick={() => setExistingUserId(p.id)}
                            className={`w-full text-left rounded-md px-2.5 py-2 text-xs border transition-colors ${
                              selected
                                ? "border-primary bg-primary/10"
                                : hasStore
                                  ? "border-border/30 bg-muted/40 opacity-60 cursor-not-allowed"
                                  : "border-border/40 bg-background/60 hover:bg-muted/50"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold">{p.name || "Sem nome"}</span>
                              {hasStore && (
                                <Badge variant="secondary" className="text-[10px]">
                                  Já tem loja: {p.ownedStoreName}
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground">{p.email || "Sem e-mail"}</p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {ownerMode === "new" && (
                <div className="rounded-lg border border-border/50 bg-muted/20 p-3 grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="admin-new-name" className="text-xs">Nome do lojista *</Label>
                    <Input id="admin-new-name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="admin-new-email" className="text-xs">E-mail *</Label>
                    <Input
                      id="admin-new-email"
                      type="email"
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="admin-new-phone" className="text-xs">WhatsApp do lojista</Label>
                    <PhoneInput id="admin-new-phone" value={ownerPhone} onChange={setOwnerPhone} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="admin-new-pass" className="text-xs">Senha temporária (opcional)</Label>
                    <Input
                      id="admin-new-pass"
                      placeholder="Vazio = gerar automaticamente"
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {ownerMode === "demo" && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-muted-foreground">
                  Será criada automaticamente uma conta interna demonstrativa (<code className="text-[11px]">@demo.vendas164.local</code>) para você montar a vitrine de exemplo (logo, cores e produtos) usando o modo <strong>Abrir painel</strong>. Quando fechar com o cliente, clique em <strong>Transferir dono</strong>.
                </div>
              )}
            </div>

            {/* Store Details */}
            <div className="space-y-3">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                2. Dados da loja
              </Label>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="admin-store-name" className="text-xs">Nome da loja *</Label>
                  <Input
                    id="admin-store-name"
                    placeholder="Ex: Garage 1:64 Brasil"
                    value={storeName}
                    onChange={(e) => handleStoreNameChange(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="admin-store-slug" className="text-xs">Link da loja (slug) *</Label>
                  <Input
                    id="admin-store-slug"
                    placeholder="garage-1-64-brasil"
                    value={slug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setSlug(normalizeAdminStoreSlug(e.target.value));
                    }}
                  />
                  <p className="text-[10px] text-muted-foreground font-mono">
                    vendas164.com.br/loja/{slug || "sua-loja"}
                  </p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="admin-store-color" className="text-xs">Cor principal</Label>
                  <div className="flex gap-2">
                    <Input
                      id="admin-store-color"
                      type="color"
                      className="w-12 p-1 h-9"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                    />
                    <Input value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="font-mono text-xs" />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="admin-store-wa" className="text-xs">WhatsApp da loja</Label>
                  <PhoneInput id="admin-store-wa" value={whatsappNumber} onChange={setWhatsappNumber} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="admin-store-plan" className="text-xs">Plano inicial</Label>
                  <Select value={initialPlan} onValueChange={(v) => setInitialPlan(v as AdminInitialPlan)}>
                    <SelectTrigger id="admin-store-plan">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="trial_14">Período de teste (14 dias)</SelectItem>
                      <SelectItem value="trial_30">Período de teste (30 dias)</SelectItem>
                      <SelectItem value="trial_custom">Teste personalizado</SelectItem>
                      <SelectItem value="active">Assinante Ativo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {initialPlan === "trial_custom" && (
                  <div className="space-y-1">
                    <Label htmlFor="admin-trial-days" className="text-xs">Dias de teste</Label>
                    <Input
                      id="admin-trial-days"
                      type="number"
                      min={1}
                      max={365}
                      value={customTrialDays}
                      onChange={(e) => setCustomTrialDays(Number(e.target.value) || 14)}
                    />
                  </div>
                )}
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="admin-store-desc" className="text-xs">Descrição curta</Label>
                  <Textarea
                    id="admin-store-desc"
                    rows={2}
                    placeholder="Pré-vendas e pronta entrega de miniaturas 1:64."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2 flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div>
                    <Label htmlFor="admin-wheels-switch" className="text-xs font-medium cursor-pointer">
                      Habilitar aba Rodinhas
                    </Label>
                    <p className="text-[11px] text-muted-foreground">Libera o catálogo separado de conjuntos de rodinhas.</p>
                  </div>
                  <Switch id="admin-wheels-switch" checked={wheelsEnabled} onCheckedChange={setWheelsEnabled} />
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Criar loja
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
