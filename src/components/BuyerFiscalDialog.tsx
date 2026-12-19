import React, { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  UF_LIST,
  fetchAddressByCep,
  formatCep,
  formatCpfCnpj,
  onlyDigits,
  validateBuyerFiscalProfile,
  type BuyerFiscalProfile,
} from "@/lib/nfe/fiscalValidation";
import { fetchBuyerFiscalProfile, saveBuyerFiscalProfile } from "@/lib/nfe/buyerFiscal";

interface BuyerFiscalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: { id: string; email?: string | null; user_metadata?: { name?: string; phone?: string } } | null;
  onConfirm?: (profile: BuyerFiscalProfile) => void;
  confirmLabel?: string;
}

export function BuyerFiscalDialog({
  open,
  onOpenChange,
  user,
  onConfirm,
  confirmLabel = "Salvar e continuar",
}: BuyerFiscalDialogProps) {
  const [saving, setSaving] = useState(false);
  const [lookingUpCep, setLookingUpCep] = useState(false);
  const [form, setForm] = useState<BuyerFiscalProfile>({
    document_type: "CPF",
    document_number: "",
    legal_name: "",
    ie: "",
    email: "",
    phone: "",
    cep: "",
    logradouro: "",
    numero: "",
    complemento: "",
    bairro: "",
    municipio: "",
    codigo_municipio_ibge: "",
    uf: "",
  });

  useEffect(() => {
    if (!open || !user?.id) return;
    let active = true;
    void fetchBuyerFiscalProfile(user.id).then((saved) => {
      if (!active) return;
      if (saved) {
        setForm({
          ...saved,
          document_number: formatCpfCnpj(saved.document_number),
          cep: formatCep(saved.cep),
          ie: saved.ie ?? "",
          complemento: saved.complemento ?? "",
          email: saved.email || user.email || "",
          phone: saved.phone || user.user_metadata?.phone || "",
        });
      } else {
        setForm((prev) => ({
          ...prev,
          legal_name: prev.legal_name || user.user_metadata?.name || "",
          email: user.email || prev.email || "",
          phone: user.user_metadata?.phone || prev.phone || "",
        }));
      }
    });
    return () => {
      active = false;
    };
  }, [open, user]);

  async function handleCepLookup() {
    const digits = onlyDigits(form.cep);
    if (digits.length !== 8) {
      toast.error("Informe um CEP com 8 dígitos.");
      return;
    }
    setLookingUpCep(true);
    try {
      const addr = await fetchAddressByCep(digits);
      setForm((prev) => ({
        ...prev,
        cep: formatCep(digits),
        logradouro: addr.logradouro || prev.logradouro,
        bairro: addr.bairro || prev.bairro,
        municipio: addr.municipio || prev.municipio,
        uf: addr.uf || prev.uf,
        codigo_municipio_ibge: addr.codigo_municipio_ibge || prev.codigo_municipio_ibge,
      }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "CEP não encontrado.");
    } finally {
      setLookingUpCep(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user?.id) return;
    let nextForm = form;
    if (onlyDigits(nextForm.codigo_municipio_ibge).length !== 7 && onlyDigits(nextForm.cep).length === 8) {
      try {
        const addr = await fetchAddressByCep(nextForm.cep);
        nextForm = {
          ...nextForm,
          logradouro: nextForm.logradouro || addr.logradouro,
          bairro: nextForm.bairro || addr.bairro,
          municipio: nextForm.municipio || addr.municipio,
          uf: nextForm.uf || addr.uf,
          codigo_municipio_ibge: addr.codigo_municipio_ibge,
        };
        setForm(nextForm);
      } catch {
        // handled by validation below
      }
    }
    const validation = validateBuyerFiscalProfile(nextForm);
    if (!validation.valid) {
      toast.error(validation.errors[0]);
      return;
    }

    setSaving(true);
    try {
      const saved = await saveBuyerFiscalProfile(user.id, nextForm);
      toast.success("Dados fiscais salvos!");
      onOpenChange(false);
      onConfirm?.(saved);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar seus dados fiscais.");
    } finally {
      setSaving(false);
    }
  }

  const isCnpj = onlyDigits(form.document_number).length > 11;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg panel border-border/60 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Dados fiscais para emissão da NF-e</DialogTitle>
          <DialogDescription>
            Esta loja emite Nota Fiscal Eletrônica. Seus dados ficam salvos para não precisar preencher novamente nas próximas compras.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="buyer-doc">CPF ou CNPJ *</Label>
              <Input
                id="buyer-doc"
                placeholder="000.000.000-00"
                value={form.document_number}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    document_number: formatCpfCnpj(e.target.value),
                    document_type: onlyDigits(e.target.value).length > 11 ? "CNPJ" : "CPF",
                  }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="buyer-name">{isCnpj ? "Razão Social *" : "Nome completo *"}</Label>
              <Input
                id="buyer-name"
                value={form.legal_name}
                onChange={(e) => setForm((prev) => ({ ...prev, legal_name: e.target.value }))}
              />
            </div>
          </div>

          {isCnpj && (
            <div className="space-y-1.5">
              <Label htmlFor="buyer-ie">Inscrição Estadual (opcional / ISENTO)</Label>
              <Input
                id="buyer-ie"
                value={form.ie ?? ""}
                onChange={(e) => setForm((prev) => ({ ...prev, ie: e.target.value }))}
              />
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-6">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="buyer-cep">CEP *</Label>
              <div className="flex gap-1.5">
                <Input
                  id="buyer-cep"
                  placeholder="00000-000"
                  value={form.cep}
                  onChange={(e) => setForm((prev) => ({ ...prev, cep: formatCep(e.target.value) }))}
                  onBlur={() => {
                    if (onlyDigits(form.cep).length === 8 && !form.codigo_municipio_ibge) {
                      void handleCepLookup();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Buscar CEP"
                  disabled={lookingUpCep}
                  onClick={handleCepLookup}
                >
                  {lookingUpCep ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                </Button>
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="buyer-logradouro">Logradouro *</Label>
              <Input
                id="buyer-logradouro"
                value={form.logradouro}
                onChange={(e) => setForm((prev) => ({ ...prev, logradouro: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-1">
              <Label htmlFor="buyer-numero">Nº *</Label>
              <Input
                id="buyer-numero"
                value={form.numero}
                onChange={(e) => setForm((prev) => ({ ...prev, numero: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="buyer-complemento">Complemento</Label>
              <Input
                id="buyer-complemento"
                value={form.complemento ?? ""}
                onChange={(e) => setForm((prev) => ({ ...prev, complemento: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="buyer-bairro">Bairro *</Label>
              <Input
                id="buyer-bairro"
                value={form.bairro}
                onChange={(e) => setForm((prev) => ({ ...prev, bairro: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-4">
              <Label htmlFor="buyer-municipio">Município *</Label>
              <Input
                id="buyer-municipio"
                value={form.municipio}
                onChange={(e) => setForm((prev) => ({ ...prev, municipio: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="buyer-uf">UF *</Label>
              <Select value={form.uf} onValueChange={(v) => setForm((prev) => ({ ...prev, uf: v }))}>
                <SelectTrigger id="buyer-uf">
                  <SelectValue placeholder="UF" />
                </SelectTrigger>
                <SelectContent>
                  {UF_LIST.map((uf) => (
                    <SelectItem key={uf.code} value={uf.code}>
                      {uf.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
              {confirmLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
