import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import { CertificateA1SessionCard } from "@/components/vendedor/CertificateA1SessionCard";
import { NFeDocumentsPanel } from "@/components/vendedor/NFeDocumentsPanel";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  CRT_OPTIONS,
  CSOSN_OPTIONS,
  ORIGEM_OPTIONS,
  UF_LIST,
  fetchAddressByCep,
  formatCep,
  formatCpfCnpj,
  getUfInfo,
  isValidCfop,
  isValidCnpj,
  isValidIbgeCode,
  isValidIe,
  isValidNcm,
  onlyDigits,
  validateStoreFiscalReadiness,
  type StoreFiscalSettings,
} from "@/lib/nfe/fiscalValidation";

type Store = Tables<"stores">;

function createDefaultForm(store: Store): StoreFiscalSettings {
  return {
    store_id: store.id,
    enabled: false,
    cnpj: "",
    razao_social: store.name || "",
    nome_fantasia: store.name || "",
    inscricao_estadual: "",
    inscricao_municipal: "",
    cnae: "",
    crt: 1,
    cep: "",
    logradouro: "",
    numero: "",
    complemento: "",
    bairro: "",
    municipio: "",
    codigo_municipio_ibge: "",
    uf: "SC",
    telefone: store.whatsapp_number || "",
    environment: "homologacao",
    homologacao_tested_at: null,
    production_confirmed_at: null,
    nfe_series: 1,
    default_ncm: "95030099",
    default_cfop_intra: "5102",
    default_cfop_inter: "6102",
    default_origem: 0,
    default_unidade: "UN",
    default_csosn: "102",
    default_ibs_cbs_cst: "",
    default_ibs_cbs_cclasstrib: "",
    default_ibs_aliq: null,
    default_ibs_mun_aliq: null,
    default_cbs_aliq: null,
    nat_op: "VENDA DE MERCADORIA",
    info_complementar: "Documento emitido por ME ou EPP optante pelo Simples Nacional.",
  };
}

export function FiscalSettingsTab({ store }: { store: Store }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<StoreFiscalSettings>(() => createDefaultForm(store));
  const [ibsAliqInput, setIbsAliqInput] = useState("");
  const [ibsMunAliqInput, setIbsMunAliqInput] = useState("");
  const [cbsAliqInput, setCbsAliqInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [lookingUpCep, setLookingUpCep] = useState(false);
  const [prodConfirmOpen, setProdConfirmOpen] = useState(false);

  const { data: loadedSettings, isLoading, error: loadError } = useQuery({
    queryKey: ["store-fiscal-settings", store.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("store_fiscal_settings")
        .select("*")
        .eq("store_id", store.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!loadedSettings) {
      setForm(createDefaultForm(store));
      setIbsAliqInput("");
      setIbsMunAliqInput("");
      setCbsAliqInput("");
      return;
    }
    setForm({
      ...createDefaultForm(store),
      ...loadedSettings,
      environment: loadedSettings.environment === "producao" ? "producao" : "homologacao",
      cnpj: formatCpfCnpj(loadedSettings.cnpj),
      cep: formatCep(loadedSettings.cep),
    });
    setIbsAliqInput(
      loadedSettings.default_ibs_aliq !== null && loadedSettings.default_ibs_aliq !== undefined
        ? String(loadedSettings.default_ibs_aliq)
        : "",
    );
    setIbsMunAliqInput(
      loadedSettings.default_ibs_mun_aliq !== null && loadedSettings.default_ibs_mun_aliq !== undefined
        ? String(loadedSettings.default_ibs_mun_aliq)
        : "",
    );
    setCbsAliqInput(
      loadedSettings.default_cbs_aliq !== null && loadedSettings.default_cbs_aliq !== undefined
        ? String(loadedSettings.default_cbs_aliq)
        : "",
    );
  }, [loadedSettings, store.id, store.name, store.whatsapp_number]);

  const readiness = useMemo(() => validateStoreFiscalReadiness(form), [form]);
  const ufInfo = useMemo(() => getUfInfo(form.uf), [form.uf]);
  const hasHomologTest = Boolean(form.homologacao_tested_at);

  async function handleLookupCep() {
    const digits = onlyDigits(form.cep);
    if (digits.length !== 8) {
      toast.error("Informe um CEP com 8 dígitos para buscar o endereço.");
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
      toast.success("Endereço e código IBGE preenchidos pelo CEP.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao consultar CEP.");
    } finally {
      setLookingUpCep(false);
    }
  }

  function handleEnvironmentChange(nextEnv: "homologacao" | "producao") {
    if (nextEnv === "producao") {
      if (!hasHomologTest) {
        toast.error("Emita e autorize ao menos 1 NF-e de teste em homologação antes de ativar produção.");
        return;
      }
      setProdConfirmOpen(true);
      return;
    }
    setForm((prev) => ({ ...prev, environment: "homologacao" }));
  }

  function confirmProductionActivation() {
    setForm((prev) => ({
      ...prev,
      environment: "producao",
      production_confirmed_at: prev.production_confirmed_at || new Date().toISOString(),
    }));
    setProdConfirmOpen(false);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();

    const cleanCnpj = onlyDigits(form.cnpj);
    if (form.enabled && !isValidCnpj(cleanCnpj)) {
      return toast.error("Informe um CNPJ válido com 14 dígitos para ativar a emissão de NF-e.");
    }
    if (cleanCnpj && !isValidCnpj(cleanCnpj)) {
      return toast.error("O CNPJ informado é inválido. Confira os dígitos.");
    }
    if (form.enabled && !readiness.readyForHomologacao) {
      return toast.error(`Preencha os campos obrigatórios antes de ativar: ${readiness.missingFields[0]}.`);
    }
    if (form.inscricao_estadual.trim() && !isValidIe(form.inscricao_estadual)) {
      return toast.error("Inscrição Estadual inválida (informe os números ou ISENTO).");
    }
    if (form.codigo_municipio_ibge.trim() && !isValidIbgeCode(form.codigo_municipio_ibge)) {
      return toast.error("Código IBGE do município deve ter 7 dígitos.");
    }
    if (!isValidNcm(form.default_ncm)) {
      return toast.error("NCM padrão deve conter exatamente 8 dígitos (ex: 95030099).");
    }
    if (!isValidCfop(form.default_cfop_intra) || !isValidCfop(form.default_cfop_inter)) {
      return toast.error("CFOP padrão interno e interestadual devem conter 4 dígitos válidos (ex: 5102 e 6102).");
    }

    const parsedIbs = ibsAliqInput.trim() ? Number(ibsAliqInput.replace(",", ".")) : null;
    const parsedIbsMun = ibsMunAliqInput.trim() ? Number(ibsMunAliqInput.replace(",", ".")) : null;
    const parsedCbs = cbsAliqInput.trim() ? Number(cbsAliqInput.replace(",", ".")) : null;
    if (
      (parsedIbs !== null && Number.isNaN(parsedIbs)) ||
      (parsedIbsMun !== null && Number.isNaN(parsedIbsMun)) ||
      (parsedCbs !== null && Number.isNaN(parsedCbs))
    ) {
      return toast.error("As alíquotas IBS/CBS devem ser numéricas.");
    }

    setSaving(true);
    try {
      const payload = {
        store_id: store.id,
        enabled: form.enabled,
        cnpj: cleanCnpj,
        razao_social: form.razao_social.trim(),
        nome_fantasia: form.nome_fantasia?.trim() || null,
        inscricao_estadual: form.inscricao_estadual.trim().toUpperCase(),
        inscricao_municipal: form.inscricao_municipal?.trim() || null,
        cnae: onlyDigits(form.cnae) || null,
        crt: Number(form.crt) || 1,
        cep: onlyDigits(form.cep),
        logradouro: form.logradouro.trim(),
        numero: form.numero.trim(),
        complemento: form.complemento?.trim() || null,
        bairro: form.bairro.trim(),
        municipio: form.municipio.trim(),
        codigo_municipio_ibge: onlyDigits(form.codigo_municipio_ibge),
        uf: form.uf.toUpperCase(),
        telefone: onlyDigits(form.telefone) || null,
        environment: form.environment,
        homologacao_tested_at: form.homologacao_tested_at || null,
        production_confirmed_at:
          form.environment === "producao"
            ? form.production_confirmed_at || new Date().toISOString()
            : form.production_confirmed_at || null,
        nfe_series: Math.min(999, Math.max(1, Number(form.nfe_series) || 1)),
        default_ncm: onlyDigits(form.default_ncm),
        default_cfop_intra: onlyDigits(form.default_cfop_intra),
        default_cfop_inter: onlyDigits(form.default_cfop_inter),
        default_origem: Number(form.default_origem) || 0,
        default_unidade: form.default_unidade.trim().toUpperCase() || "UN",
        default_csosn: form.default_csosn.trim() || "102",
        default_ibs_cbs_cst: form.default_ibs_cbs_cst?.trim() || null,
        default_ibs_cbs_cclasstrib: form.default_ibs_cbs_cclasstrib?.trim() || null,
        default_ibs_aliq: parsedIbs,
        default_ibs_mun_aliq: parsedIbsMun,
        default_cbs_aliq: parsedCbs,
        nat_op: form.nat_op.trim().toUpperCase() || "VENDA DE MERCADORIA",
        info_complementar: form.info_complementar?.trim() || null,
        updated_at: new Date().toISOString(),
      };

      let { error } = await supabase
        .from("store_fiscal_settings")
        .upsert(payload, { onConflict: "store_id" });

      if (error && (error.code === "PGRST204" || error.message?.includes("default_ibs_mun_aliq"))) {
        const retryPayload = { ...payload };
        delete (retryPayload as { default_ibs_mun_aliq?: number | null }).default_ibs_mun_aliq;
        const retry = await supabase
          .from("store_fiscal_settings")
          .upsert(retryPayload, { onConflict: "store_id" });
        error = retry.error;
      }

      if (error) throw error;

      await queryClient.invalidateQueries({ queryKey: ["store-fiscal-settings", store.id] });
      toast.success("Configuração fiscal salva com sucesso.");
    } catch (err: any) {
      console.error("Erro ao salvar configuração fiscal:", err);
      toast.error(err?.message || "Não foi possível salvar a configuração fiscal.");
    } finally {
      setSaving(false);
    }
  }

  if (isLoading) {
    return (
      <Card className="panel border-border/60">
        <CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando configuração fiscal da loja...
        </CardContent>
      </Card>
    );
  }

  if (loadError) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription>
          Não foi possível carregar as configurações fiscais ({(loadError as Error).message}). Verifique se a migration fiscal já foi aplicada no Supabase.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <NFeDocumentsPanel storeId={store.id} settings={form} />
      <form onSubmit={handleSave} className="space-y-6">
      <Card className="panel border-border/60">
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-5 w-5 text-sky-500" />
              <CardTitle className="text-lg">Emissor próprio de NF-e (SEFAZ)</CardTitle>
              <Badge variant={readiness.readyForHomologacao ? "default" : "secondary"}>
                {readiness.readyForHomologacao ? "Pronta para homologação" : "Cadastro incompleto"}
              </Badge>
              <Badge variant="outline">
                {form.environment === "producao" ? "Produção (validação fiscal)" : "Homologação (testes)"}
              </Badge>
            </div>
            <CardDescription>
              Cada lojista emite notas diretamente no próprio CNPJ usando seu certificado digital A1, sem intermediário pago.
            </CardDescription>
          </div>
          <div className="flex items-center gap-3 rounded-lg border border-border/60 bg-background/50 px-3.5 py-2.5">
            <div className="space-y-0.5">
              <Label htmlFor="nfe-enabled-switch" className="text-sm font-medium cursor-pointer">
                Ativar emissão de NF-e
              </Label>
              <p className="text-[11px] text-muted-foreground">
                Solicita CPF/CNPJ e endereço no checkout
              </p>
            </div>
            <Switch
              id="nfe-enabled-switch"
              checked={form.enabled}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, enabled: checked }))}
            />
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {!readiness.readyForHomologacao && (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription className="text-xs">
                <strong>Pendências para homologação:</strong> {readiness.missingFields.join(", ")}.
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="fiscal-env">Ambiente SEFAZ</Label>
              <Select
                value={form.environment}
                onValueChange={(value) => handleEnvironmentChange(value as "homologacao" | "producao")}
              >
                <SelectTrigger id="fiscal-env">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="homologacao">Homologação (ambiente de testes)</SelectItem>
                  <SelectItem value="producao" disabled={!hasHomologTest}>
                    Produção (validade jurídica){!hasHomologTest ? " — teste em homologação primeiro" : ""}
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                {hasHomologTest
                  ? "Homologação validada. Produção só é ativada após confirmação explícita."
                  : "Por segurança fiscal, o ambiente de produção só libera após autorizar ao menos 1 nota em homologação."}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="fiscal-series">Série da NF-e</Label>
              <Input
                id="fiscal-series"
                type="number"
                min={1}
                max={999}
                value={form.nfe_series}
                onChange={(e) => setForm((prev) => ({ ...prev, nfe_series: Number(e.target.value) || 1 }))}
              />
              <p className="text-[11px] text-muted-foreground">
                Numeração sequencial exclusiva por loja, série e ambiente (inicia em 1 ou na próxima após migração).
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="panel border-border/60">
        <CardHeader>
          <CardTitle className="text-base">1. Dados da Empresa Emitente</CardTitle>
          <CardDescription>Informações que identificam sua loja no XML da NF-e e no DANFE.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="fiscal-cnpj">CNPJ do emitente *</Label>
            <Input
              id="fiscal-cnpj"
              placeholder="00.000.000/0001-00"
              value={form.cnpj}
              onChange={(e) => setForm((prev) => ({ ...prev, cnpj: formatCpfCnpj(e.target.value) }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="fiscal-ie">Inscrição Estadual (IE) *</Label>
            <div className="flex gap-2">
              <Input
                id="fiscal-ie"
                placeholder="Somente números ou ISENTO"
                value={form.inscricao_estadual}
                onChange={(e) => setForm((prev) => ({ ...prev, inscricao_estadual: e.target.value }))}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => setForm((prev) => ({ ...prev, inscricao_estadual: "ISENTO" }))}
              >
                Isento
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="fiscal-razao">Razão Social *</Label>
            <Input
              id="fiscal-razao"
              placeholder="Razão social exatamente como consta no CNPJ"
              value={form.razao_social}
              onChange={(e) => setForm((prev) => ({ ...prev, razao_social: e.target.value }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="fiscal-fantasia">Nome Fantasia</Label>
            <Input
              id="fiscal-fantasia"
              placeholder="Opcional"
              value={form.nome_fantasia ?? ""}
              onChange={(e) => setForm((prev) => ({ ...prev, nome_fantasia: e.target.value }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="fiscal-crt">Regime Tributário (CRT) *</Label>
            <Select
              value={String(form.crt)}
              onValueChange={(value) => setForm((prev) => ({ ...prev, crt: Number(value) }))}
            >
              <SelectTrigger id="fiscal-crt">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CRT_OPTIONS.map((item) => (
                  <SelectItem key={item.code} value={String(item.code)} disabled={!item.supported}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="fiscal-natop">Natureza da Operação padrão *</Label>
            <Input
              id="fiscal-natop"
              placeholder="VENDA DE MERCADORIA"
              value={form.nat_op}
              onChange={(e) => setForm((prev) => ({ ...prev, nat_op: e.target.value }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="fiscal-cnae">CNAE principal</Label>
            <Input
              id="fiscal-cnae"
              placeholder="Ex: 4789001"
              value={form.cnae ?? ""}
              onChange={(e) => setForm((prev) => ({ ...prev, cnae: e.target.value }))}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="fiscal-im">Inscrição Municipal</Label>
            <Input
              id="fiscal-im"
              placeholder="Opcional"
              value={form.inscricao_municipal ?? ""}
              onChange={(e) => setForm((prev) => ({ ...prev, inscricao_municipal: e.target.value }))}
            />
          </div>
        </CardContent>
      </Card>

      <Card className="panel border-border/60">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">2. Endereço do Emitente</CardTitle>
              <CardDescription>Obrigatório pela SEFAZ (cMun IBGE de 7 dígitos e UF do autorizador).</CardDescription>
            </div>
            {ufInfo && (
              <Badge variant="outline">
                {ufInfo.code} — Autorizador {ufInfo.authorizer} (cUF {ufInfo.cUF})
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-6">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="fiscal-cep">CEP *</Label>
            <div className="flex gap-2">
              <Input
                id="fiscal-cep"
                placeholder="00000-000"
                value={form.cep}
                onChange={(e) => setForm((prev) => ({ ...prev, cep: formatCep(e.target.value) }))}
                onBlur={() => {
                  if (onlyDigits(form.cep).length === 8 && !form.codigo_municipio_ibge) {
                    void handleLookupCep();
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Buscar CEP"
                disabled={lookingUpCep}
                onClick={handleLookupCep}
              >
                {lookingUpCep ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          <div className="space-y-2 sm:col-span-3">
            <Label htmlFor="fiscal-logradouro">Logradouro *</Label>
            <Input
              id="fiscal-logradouro"
              value={form.logradouro}
              onChange={(e) => setForm((prev) => ({ ...prev, logradouro: e.target.value }))}
            />
          </div>

          <div className="space-y-2 sm:col-span-1">
            <Label htmlFor="fiscal-numero">Número *</Label>
            <Input
              id="fiscal-numero"
              value={form.numero}
              onChange={(e) => setForm((prev) => ({ ...prev, numero: e.target.value }))}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="fiscal-complemento">Complemento</Label>
            <Input
              id="fiscal-complemento"
              value={form.complemento ?? ""}
              onChange={(e) => setForm((prev) => ({ ...prev, complemento: e.target.value }))}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="fiscal-bairro">Bairro *</Label>
            <Input
              id="fiscal-bairro"
              value={form.bairro}
              onChange={(e) => setForm((prev) => ({ ...prev, bairro: e.target.value }))}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="fiscal-fone">Telefone comercial</Label>
            <Input
              id="fiscal-fone"
              placeholder="(48) 99999-9999"
              value={form.telefone ?? ""}
              onChange={(e) => setForm((prev) => ({ ...prev, telefone: e.target.value }))}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="fiscal-municipio">Município *</Label>
            <Input
              id="fiscal-municipio"
              value={form.municipio}
              onChange={(e) => setForm((prev) => ({ ...prev, municipio: e.target.value }))}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="fiscal-ibge">Código IBGE (7 dígitos) *</Label>
            <Input
              id="fiscal-ibge"
              placeholder="Ex: 4205407"
              value={form.codigo_municipio_ibge}
              onChange={(e) => setForm((prev) => ({ ...prev, codigo_municipio_ibge: onlyDigits(e.target.value).slice(0, 7) }))}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="fiscal-uf">UF *</Label>
            <Select value={form.uf} onValueChange={(value) => setForm((prev) => ({ ...prev, uf: value }))}>
              <SelectTrigger id="fiscal-uf">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {UF_LIST.map((uf) => (
                  <SelectItem key={uf.code} value={uf.code}>
                    {uf.code} — {uf.name} ({uf.authorizer})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card className="panel border-border/60">
        <CardHeader>
          <CardTitle className="text-base">3. Padrões Tributários (Simples Nacional + IBS/CBS)</CardTitle>
          <CardDescription>
            Valores padrão aplicados nos produtos que não tiverem preenchimento individual. A classificação tributária deve ser confirmada com seu contador.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="fiscal-ncm">NCM padrão (8 dígitos) *</Label>
              <Input
                id="fiscal-ncm"
                placeholder="95030099"
                value={form.default_ncm}
                onChange={(e) => setForm((prev) => ({ ...prev, default_ncm: onlyDigits(e.target.value).slice(0, 8) }))}
              />
              <p className="text-[11px] text-muted-foreground">Ex: 95030099 (miniaturas/brinquedos).</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="fiscal-cfop-intra">CFOP mesmo estado *</Label>
              <Input
                id="fiscal-cfop-intra"
                placeholder="5102"
                value={form.default_cfop_intra}
                onChange={(e) => setForm((prev) => ({ ...prev, default_cfop_intra: onlyDigits(e.target.value).slice(0, 4) }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="fiscal-cfop-inter">CFOP interestadual *</Label>
              <Input
                id="fiscal-cfop-inter"
                placeholder="6102"
                value={form.default_cfop_inter}
                onChange={(e) => setForm((prev) => ({ ...prev, default_cfop_inter: onlyDigits(e.target.value).slice(0, 4) }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="fiscal-origem">Origem padrão *</Label>
              <Select
                value={String(form.default_origem)}
                onValueChange={(value) => setForm((prev) => ({ ...prev, default_origem: Number(value) }))}
              >
                <SelectTrigger id="fiscal-origem">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ORIGEM_OPTIONS.map((orig) => (
                    <SelectItem key={orig.code} value={String(orig.code)}>
                      {orig.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="fiscal-csosn">CSOSN padrão (Simples) *</Label>
              <Select
                value={form.default_csosn}
                onValueChange={(value) => setForm((prev) => ({ ...prev, default_csosn: value }))}
              >
                <SelectTrigger id="fiscal-csosn">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CSOSN_OPTIONS.map((csosn) => (
                    <SelectItem key={csosn.code} value={csosn.code}>
                      {csosn.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="fiscal-unidade">Unidade comercial padrão *</Label>
              <Input
                id="fiscal-unidade"
                placeholder="UN"
                maxLength={6}
                value={form.default_unidade}
                onChange={(e) => setForm((prev) => ({ ...prev, default_unidade: e.target.value.toUpperCase() }))}
              />
            </div>
          </div>

          <div className="rounded-lg border border-border/60 bg-background/40 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Sparkles className="h-4 w-4 text-sky-500" />
              Reforma Tributária — Campos IBS / CBS (NT 2025.002)
            </div>
            <p className="text-xs text-muted-foreground">
              Preencha apenas conforme orientação do seu contador (opcional enquanto a regra estiver facultativa para Simples Nacional). A plataforma apenas aplica os códigos configurados sem arbitrar tributação.
            </p>
            <div className="grid gap-4 sm:grid-cols-5">
              <div className="space-y-2">
                <Label htmlFor="fiscal-ibscbs-cst">CST IBS/CBS</Label>
                <Input
                  id="fiscal-ibscbs-cst"
                  placeholder="Ex: 000"
                  maxLength={6}
                  value={form.default_ibs_cbs_cst ?? ""}
                  onChange={(e) => setForm((prev) => ({ ...prev, default_ibs_cbs_cst: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fiscal-cclasstrib">cClassTrib</Label>
                <Input
                  id="fiscal-cclasstrib"
                  placeholder="Ex: 000001"
                  maxLength={10}
                  value={form.default_ibs_cbs_cclasstrib ?? ""}
                  onChange={(e) => setForm((prev) => ({ ...prev, default_ibs_cbs_cclasstrib: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fiscal-ibs-aliq">Alíquota IBS UF (%)</Label>
                <Input
                  id="fiscal-ibs-aliq"
                  placeholder="Ex: 0.05"
                  value={ibsAliqInput}
                  onChange={(e) => setIbsAliqInput(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fiscal-ibs-mun-aliq">Alíquota IBS Mun (%)</Label>
                <Input
                  id="fiscal-ibs-mun-aliq"
                  placeholder="Ex: 0.05"
                  value={ibsMunAliqInput}
                  onChange={(e) => setIbsMunAliqInput(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fiscal-cbs-aliq">Alíquota CBS (%)</Label>
                <Input
                  id="fiscal-cbs-aliq"
                  placeholder="Ex: 10.40"
                  value={cbsAliqInput}
                  onChange={(e) => setCbsAliqInput(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="fiscal-infcpl">Informações complementares padrão (infCpl)</Label>
            <Textarea
              id="fiscal-infcpl"
              rows={2}
              value={form.info_complementar ?? ""}
              onChange={(e) => setForm((prev) => ({ ...prev, info_complementar: e.target.value }))}
            />
          </div>
        </CardContent>
      </Card>

      <CertificateA1SessionCard settings={form} />

      <div className="flex justify-end">
        <Button type="submit" disabled={saving} className="min-w-44">
          {saving ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Salvando...
            </>
          ) : (
            <>
              <CheckCircle2 className="mr-2 h-4 w-4" />
              Salvar configuração fiscal
            </>
          )}
        </Button>
      </div>

      <AlertDialog open={prodConfirmOpen} onOpenChange={setProdConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ativar ambiente de Produção da NF-e?</AlertDialogTitle>
            <AlertDialogDescription>
              As notas emitidas em Produção têm validade jurídica junto à SEFAZ e consomem numeração fiscal oficial da loja. Confirma que os dados fiscais e os testes em homologação foram validados?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Manter homologação</AlertDialogCancel>
            <AlertDialogAction onClick={confirmProductionActivation}>
              Sim, confirmar Produção
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
    </div>
  );
}
