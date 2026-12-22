import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Loader2,
  MessageCircle,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PhoneInput } from "@/components/PhoneInput";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { adminTransferStore, type AdminStoreActionResponse } from "@/lib/adminStores";
import { whatsappLink } from "@/lib/format";
import { getStoreFullUrl } from "@/lib/subdomain";

export function AdminTransferStoreDialog({
  store,
  onClose,
}: {
  store: { id: string; name: string; slug: string; owner_id: string } | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [ownerMode, setOwnerMode] = useState<"existing" | "new">("new");
  const [existingSearch, setExistingSearch] = useState("");
  const [existingUserId, setExistingUserId] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [updateStoreContacts, setUpdateStoreContacts] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<AdminStoreActionResponse | null>(null);

  useEffect(() => {
    if (!store) return;
    setResult(null);
    setOwnerMode("new");
    setExistingSearch("");
    setExistingUserId("");
    setOwnerName("");
    setOwnerEmail("");
    setOwnerPhone("");
    setOwnerPassword("");
    setUpdateStoreContacts(true);
  }, [store]);

  const { data: profilesData, isLoading: loadingProfiles } = useQuery({
    queryKey: ["admin-profiles-for-transfer", store?.id],
    enabled: Boolean(store) && ownerMode === "existing",
    queryFn: async () => {
      const [{ data: profiles }, { data: stores }] = await Promise.all([
        supabase.from("profiles").select("id, name, email, phone").order("name", { ascending: true }).limit(500),
        supabase.from("stores").select("id, owner_id, name"),
      ]);
      const storeByOwner = new Map<string, { id: string; name: string }>();
      for (const s of stores ?? []) storeByOwner.set(s.owner_id, { id: s.id, name: s.name });
      return (profiles ?? []).map((p) => {
        const owned = storeByOwner.get(p.id);
        return {
          ...p,
          ownedStoreName: owned && owned.id !== store?.id ? owned.name : null,
        };
      });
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

  if (!store) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!store) return;
    if (ownerMode === "existing" && !existingUserId) {
      return toast.error("Selecione o novo usuário dono da loja.");
    }
    if (ownerMode === "new") {
      if (ownerName.trim().length < 2) return toast.error("Informe o nome do novo responsável.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim())) {
        return toast.error("Informe um e-mail válido.");
      }
    }

    setSubmitting(true);
    try {
      const res = await adminTransferStore({
        storeId: store.id,
        ownerMode,
        existingUserId: ownerMode === "existing" ? existingUserId : undefined,
        ownerName: ownerMode === "new" ? ownerName.trim() : undefined,
        ownerEmail: ownerMode === "new" ? ownerEmail.trim() : undefined,
        ownerPhone: ownerMode === "new" ? ownerPhone.trim() : undefined,
        ownerPassword: ownerMode === "new" ? ownerPassword.trim() : undefined,
        updateStoreContacts,
      });
      setResult(res);
      await queryClient.invalidateQueries({ queryKey: ["admin-all-stores"] });
      toast.success(`Loja "${store.name}" transferida para ${res.owner.name}!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao transferir loja.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={Boolean(store)} onOpenChange={(next) => (!submitting && !next ? onClose() : undefined)}>
      <DialogContent className="max-w-lg panel border-border/60 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowRightLeft className="h-5 w-5 text-primary" />
            Transferir dono — {store.name}
          </DialogTitle>
          <DialogDescription>
            Ideal para passar uma loja demo ou criada antecipadamente para a conta definitiva do cliente.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-1.5 text-xs">
              <p className="font-semibold text-sm flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                Propriedade transferida com sucesso!
              </p>
              <p>
                Novo dono: <strong>{result.owner.name}</strong> ({result.owner.email})
              </p>
            </div>

            {result.credentials && (
              <div className="rounded-lg border border-border/50 bg-muted/20 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span>
                    <strong>E-mail:</strong> {result.credentials.email}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2"
                    onClick={() => {
                      void navigator.clipboard.writeText(result.credentials!.email);
                      toast.success("E-mail copiado!");
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {result.credentials.tempPassword && (
                  <div className="flex items-center justify-between gap-2 font-mono">
                    <span>
                      <strong>Senha:</strong> {result.credentials.tempPassword}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2"
                      onClick={() => {
                        void navigator.clipboard.writeText(result.credentials!.tempPassword!);
                        toast.success("Senha copiada!");
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
                {result.owner.phone && (
                  <Button asChild size="sm" variant="secondary" className="w-full">
                    <a
                      href={whatsappLink(
                        result.owner.phone,
                        `Olá ${result.owner.name}! Transferimos a loja *${store.name}* para a sua conta no Vendas 1:64.\n\nVitrine: ${getStoreFullUrl(store.slug)}\nPainel: https://vendas164.com.br/vendedor\nE-mail: ${result.credentials.email}${result.credentials.tempPassword ? `\nSenha temporária: ${result.credentials.tempPassword}` : ""}${result.credentials.setupLink ? `\n\nOu defina sua senha aqui: ${result.credentials.setupLink}` : ""}`,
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

            <DialogFooter>
              <Button type="button" onClick={onClose}>
                Concluir
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant={ownerMode === "new" ? "default" : "outline"} onClick={() => setOwnerMode("new")}>
                <UserPlus className="mr-2 h-4 w-4" /> Novo usuário
              </Button>
              <Button type="button" variant={ownerMode === "existing" ? "default" : "outline"} onClick={() => setOwnerMode("existing")}>
                <Users className="mr-2 h-4 w-4" /> Já cadastrado
              </Button>
            </div>

            {ownerMode === "existing" ? (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                  <Input
                    className="pl-8 h-8 text-xs"
                    placeholder="Buscar usuário..."
                    value={existingSearch}
                    onChange={(e) => setExistingSearch(e.target.value)}
                  />
                </div>
                {loadingProfiles ? (
                  <p className="text-xs text-muted-foreground">Carregando usuários...</p>
                ) : (
                  <div className="max-h-44 overflow-y-auto space-y-1">
                    {filteredProfiles.map((p) => {
                      const hasOtherStore = Boolean(p.ownedStoreName);
                      const selected = existingUserId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={hasOtherStore}
                          onClick={() => setExistingUserId(p.id)}
                          className={`w-full text-left rounded-md px-2.5 py-2 text-xs border ${
                            selected
                              ? "border-primary bg-primary/10"
                              : hasOtherStore
                                ? "border-border/30 bg-muted/40 opacity-60 cursor-not-allowed"
                                : "border-border/40 bg-background/60 hover:bg-muted/50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{p.name || "Sem nome"}</span>
                            {hasOtherStore && (
                              <Badge variant="secondary" className="text-[10px]">
                                Já tem: {p.ownedStoreName}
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
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Nome *</Label>
                  <Input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">E-mail *</Label>
                  <Input type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">WhatsApp</Label>
                  <PhoneInput value={ownerPhone} onChange={setOwnerPhone} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Senha temporária (opcional)</Label>
                  <Input placeholder="Vazio = automática" value={ownerPassword} onChange={(e) => setOwnerPassword(e.target.value)} />
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
              <Checkbox checked={updateStoreContacts} onCheckedChange={(c) => setUpdateStoreContacts(c === true)} />
              Atualizar e-mail/WhatsApp de contato da loja com os dados do novo dono
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Transferir propriedade
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
