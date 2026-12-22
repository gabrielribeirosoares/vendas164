import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  KeyRound,
  Loader2,
  MessageCircle,
  Search,
  Send,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
import { formatAccessKey } from "@/lib/nfe/accessKey";
import { parsePfxCertificate, uint8ArrayToBase64 } from "@/lib/nfe/certificateA1";
import {
  getStoreCertificateSession,
  setStoreCertificateSession,
  subscribeCertificateSession,
} from "@/lib/nfe/certificateSession";
import {
  UF_LIST,
  fetchAddressByCep,
  formatCep,
  formatCpfCnpj,
  onlyDigits,
  validateBuyerFiscalProfile,
  validateStoreFiscalReadiness,
  type BuyerFiscalProfile,
  type StoreFiscalSettings,
} from "@/lib/nfe/fiscalValidation";
import { downloadXmlFile, transmitNFe, type SefazTransmitResponse } from "@/lib/nfe/nfeApi";
import { buildNFeXml } from "@/lib/nfe/xmlBuilder";
import { signNFeXml } from "@/lib/nfe/xmlSigner";
import { validateNFeXml } from "@/lib/nfe/xmlValidator";
import { brl, whatsappLink } from "@/lib/format";

export interface EmitNFeOrderLike {
  id: string;
  user_id: string;
  total_price: number;
  buyer_fiscal_snapshot?: unknown;
  profiles?: { name?: string | null; email?: string | null; phone?: string | null } | null;
  products?: {
    id?: string;
    brand?: string | null;
    model?: string | null;
    sku?: string | null;
    fiscal_ncm?: string | null;
    fiscal_cfop?: string | null;
    fiscal_origem?: number | null;
    fiscal_unidade?: string | null;
    fiscal_csosn?: string | null;
    fiscal_cest?: string | null;
    fiscal_ibs_cbs_cst?: string | null;
    fiscal_ibs_cbs_cclasstrib?: string | null;
  } | null;
}

const EMPTY_BUYER: BuyerFiscalProfile = {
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
  uf: "SC",
};

export function EmitNFeDialog({
  open,
  onOpenChange,
  storeId,
  order,
  quantity = 1,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  order: EmitNFeOrderLike | null;
  quantity?: number;
  onSuccess?: () => void;
}) {
  const queryClient = useQueryClient();
  const [certSession, setCertSession] = useState(() => getStoreCertificateSession(storeId));
  const [pfxFile, setPfxFile] = useState<File | null>(null);
  const [pfxPassword, setPfxPassword] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [emitting, setEmitting] = useState(false);
  const [lookingUpCep, setLookingUpCep] = useState(false);
  const [buyerForm, setBuyerForm] = useState<BuyerFiscalProfile>(EMPTY_BUYER);
  const [paymentMethod, setPaymentMethod] = useState<"pix" | "credit_card" | "debit_card" | "cash" | "other">("pix");
  const [result, setResult] = useState<SefazTransmitResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const sync = () => setCertSession(getStoreCertificateSession(storeId));
    sync();
    return subscribeCertificateSession(sync);
  }, [storeId]);

  const { data: settings, isLoading: loadingSettings } = useQuery({
    queryKey: ["store-fiscal-settings", storeId],
    enabled: open && !!storeId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("store_fiscal_settings")
        .select("*")
        .eq("store_id", storeId)
        .maybeSingle();
      if (error) throw error;
      return data as StoreFiscalSettings | null;
    },
  });

  useEffect(() => {
    if (!open || !order) return;
    setResult(null);
    setErrorMsg("");

    const snap = order.buyer_fiscal_snapshot as Partial<BuyerFiscalProfile> | null | undefined;
    if (snap && snap.document_number) {
      setBuyerForm({
        ...EMPTY_BUYER,
        ...snap,
        document_type: onlyDigits(snap.document_number).length === 14 ? "CNPJ" : "CPF",
        document_number: formatCpfCnpj(snap.document_number),
        cep: formatCep(snap.cep),
      });
      return;
    }

    // Fallback: try buyer_fiscal_profiles saved by the collector
    let active = true;
    void supabase
      .from("buyer_fiscal_profiles")
      .select("*")
      .eq("user_id", order.user_id)
      .maybeSingle()
      .then(({ data }) => {
        if (!active) return;
        if (data) {
          setBuyerForm({
            ...EMPTY_BUYER,
            document_type: data.document_type === "CNPJ" ? "CNPJ" : "CPF",
            document_number: formatCpfCnpj(data.document_number),
            legal_name: data.legal_name,
            ie: data.ie ?? "",
            email: data.email || order.profiles?.email || "",
            phone: data.phone || order.profiles?.phone || "",
            cep: formatCep(data.cep),
            logradouro: data.logradouro,
            numero: data.numero,
            complemento: data.complemento ?? "",
            bairro: data.bairro,
            municipio: data.municipio,
            codigo_municipio_ibge: data.codigo_municipio_ibge,
            uf: data.uf,
          });
        } else {
          setBuyerForm({
            ...EMPTY_BUYER,
            legal_name: order.profiles?.name || "",
            email: order.profiles?.email || "",
            phone: order.profiles?.phone || "",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [open, order]);

  async function handleUnlockCert() {
    setErrorMsg("");
    if (!pfxFile || !pfxPassword) {
      setErrorMsg("Selecione o arquivo .pfx/.p12 e informe a senha do certificado A1.");
      return;
    }
    setUnlocking(true);
    try {
      const bytes = new Uint8Array(await pfxFile.arrayBuffer());
      const parsed = parsePfxCertificate(bytes, pfxPassword, settings?.cnpj);
      setStoreCertificateSession(storeId, parsed, bytes, pfxPassword);
      setPfxPassword("");
      setPfxFile(null);
      toast.success("Certificado A1 desbloqueado na memória desta aba.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao validar certificado A1.");
    } finally {
      setUnlocking(false);
    }
  }

  async function handleLookupCep() {
    const digits = onlyDigits(buyerForm.cep);
    if (digits.length !== 8) {
      toast.error("Informe um CEP com 8 dígitos.");
      return;
    }
    setLookingUpCep(true);
    try {
      const addr = await fetchAddressByCep(digits);
      setBuyerForm((prev) => ({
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

  async function handleEmit() {
    if (!order || !settings) return;
    setErrorMsg("");
    setResult(null);

    const storeCheck = validateStoreFiscalReadiness(settings);
    if (!storeCheck.readyForHomologacao) {
      setErrorMsg(`Complete a aba Fiscal / NF-e primeiro: ${storeCheck.missingFields[0]}.`);
      return;
    }

    const session = getStoreCertificateSession(storeId);
    if (!session) {
      setErrorMsg("Desbloqueie o certificado A1 (.pfx) antes de assinar e enviar.");
      return;
    }

    let finalBuyer = buyerForm;
    if (onlyDigits(finalBuyer.codigo_municipio_ibge).length !== 7 && onlyDigits(finalBuyer.cep).length === 8) {
      try {
        const addr = await fetchAddressByCep(finalBuyer.cep);
        finalBuyer = { ...finalBuyer, codigo_municipio_ibge: addr.codigo_municipio_ibge };
        setBuyerForm(finalBuyer);
      } catch {
        // validation below reports cleanly
      }
    }

    const buyerCheck = validateBuyerFiscalProfile(finalBuyer);
    if (!buyerCheck.valid) {
      setErrorMsg(buyerCheck.errors[0]);
      return;
    }

    setEmitting(true);
    try {
      // 1. Atomic transactional number reservation / idempotent reuse
      const { data: reservedRaw, error: reserveErr } = await supabase.rpc("nfe_reserve_or_get_document", {
        _store_id: storeId,
        _order_id: order.id,
      });
      if (reserveErr) throw reserveErr;
      const reserved = reservedRaw as unknown as { id: string; number: number; series: number; environment: string };
      if (!reserved?.id || !reserved?.number) {
        throw new Error("Não foi possível reservar o número da NF-e.");
      }

      // 2. Build NF-e 4.00 XML (with NT 2025.002 IBS/CBS when configured)
      const productName = [order.products?.brand, order.products?.model].filter(Boolean).join(" ").trim() || "Miniatura 1:64";
      const built = buildNFeXml({
        store: {
          ...settings,
          environment: reserved.environment === "producao" ? "producao" : "homologacao",
        },
        buyer: {
          ...finalBuyer,
          document_number: onlyDigits(finalBuyer.document_number),
          cep: onlyDigits(finalBuyer.cep),
          codigo_municipio_ibge: onlyDigits(finalBuyer.codigo_municipio_ibge),
        },
        items: [
          {
            code: order.products?.sku || order.products?.id?.slice(0, 8) || "ITEM-1",
            description: productName,
            quantity,
            unitPrice: Number(order.total_price || 0),
            ncm: order.products?.fiscal_ncm,
            cest: order.products?.fiscal_cest,
            cfop: order.products?.fiscal_cfop,
            origem: order.products?.fiscal_origem,
            unidade: order.products?.fiscal_unidade,
            csosn: order.products?.fiscal_csosn,
            ibsCbsCst: order.products?.fiscal_ibs_cbs_cst,
            ibsCbsCClassTrib: order.products?.fiscal_ibs_cbs_cclasstrib,
          },
        ],
        nNF: reserved.number,
        serie: reserved.series,
        paymentMethod,
      });

      // 3. Sign locally in browser RAM & validate before transmission
      const signedXml = signNFeXml(built.xml, session.certificate, "infNFe");
      const validation = validateNFeXml(signedXml, { requireSignature: true });
      if (!validation.valid) {
        throw new Error(validation.errors[0] || "XML assinado falhou na validação local.");
      }

      // 4. Ephemeral RAM mTLS transmission to SEFAZ
      const txResult = await transmitNFe({
        storeId,
        nfeDocumentId: reserved.id,
        signedXml,
        pfxBase64: uint8ArrayToBase64(session.pfxBytes),
        passphrase: session.password,
      });

      setResult(txResult);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["nfe-documents", storeId] }),
        queryClient.invalidateQueries({ queryKey: ["store-nfe-docs", storeId] }),
        queryClient.invalidateQueries({ queryKey: ["store-fiscal-settings", storeId] }),
      ]);

      if (txResult.ok) {
        toast.success(`NF-e nº ${reserved.number} autorizada pela SEFAZ!`);
        onSuccess?.();
      } else {
        toast.error(txResult.friendly.title);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao emitir NF-e.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setEmitting(false);
    }
  }

  if (!order) return null;

  const totalValue = Number(order.total_price || 0) * quantity;
  const prodLabel = [order.products?.brand, order.products?.model].filter(Boolean).join(" ") || "Miniatura";

  return (
    <Dialog open={open} onOpenChange={(next) => (!emitting ? onOpenChange(next) : undefined)}>
      <DialogContent className="max-w-2xl panel border-border/60 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-sky-500" />
            Emitir NF-e — Pedido #{order.id.slice(0, 8)}
          </DialogTitle>
          <DialogDescription>
            {prodLabel} ({quantity}x) — Total: <strong>{brl(totalValue)}</strong>
            {settings && (
              <>
                {" · "}Ambiente:{" "}
                <strong>{settings.environment === "producao" ? "Produção" : "Homologação (teste)"}</strong>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {loadingSettings ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando configuração fiscal...
          </div>
        ) : !settings || !settings.enabled ? (
          <Alert>
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="text-xs">
              A emissão de NF-e ainda não está ativa para esta loja. Acesse a aba <strong>Fiscal / NF-e</strong>, preencha os dados da empresa e ative o emissor.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-4">
            {/* A1 Certificate status or quick unlock */}
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-3">
              {certSession ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="h-4 w-4" />
                    Certificado A1 em memória: {certSession.certificate.commonName} (CNPJ{" "}
                    {certSession.certificate.cnpj ? formatCpfCnpj(certSession.certificate.cnpj) : "N/D"})
                  </span>
                  <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Pronto</Badge>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs font-medium flex items-center gap-1.5">
                    <KeyRound className="h-4 w-4 text-emerald-500" />
                    Desbloquear certificado A1 (.pfx) nesta aba
                  </p>
                  <div className="grid gap-2 sm:grid-cols-5">
                    <Input
                      type="file"
                      accept=".pfx,.p12,application/x-pkcs12"
                      className="sm:col-span-2 text-xs"
                      onChange={(e) => setPfxFile(e.target.files?.[0] ?? null)}
                    />
                    <Input
                      type="password"
                      autoComplete="off"
                      placeholder="Senha do .pfx"
                      className="sm:col-span-2 text-xs"
                      value={pfxPassword}
                      onChange={(e) => setPfxPassword(e.target.value)}
                    />
                    <Button type="button" size="sm" onClick={() => void handleUnlockCert()} disabled={unlocking}>
                      {unlocking ? <Loader2 className="h-4 w-4 animate-spin" /> : "Validar"}
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Buyer fiscal details */}
            <div className="space-y-3 rounded-lg border border-border/50 p-3">
              <p className="text-xs font-semibold">Dados fiscais do comprador (destinatário)</p>
              <div className="grid gap-2.5 sm:grid-cols-6">
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[11px]">CPF / CNPJ *</Label>
                  <Input
                    className="h-8 text-xs"
                    value={buyerForm.document_number}
                    onChange={(e) =>
                      setBuyerForm((prev) => ({
                        ...prev,
                        document_number: formatCpfCnpj(e.target.value),
                        document_type: onlyDigits(e.target.value).length > 11 ? "CNPJ" : "CPF",
                      }))
                    }
                  />
                </div>
                <div className="space-y-1 sm:col-span-4">
                  <Label className="text-[11px]">Nome completo / Razão Social *</Label>
                  <Input
                    className="h-8 text-xs"
                    value={buyerForm.legal_name}
                    onChange={(e) => setBuyerForm((prev) => ({ ...prev, legal_name: e.target.value }))}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[11px]">CEP *</Label>
                  <div className="flex gap-1">
                    <Input
                      className="h-8 text-xs"
                      value={buyerForm.cep}
                      onChange={(e) => setBuyerForm((prev) => ({ ...prev, cep: formatCep(e.target.value) }))}
                    />
                    <Button type="button" size="icon" variant="outline" className="h-8 w-8 shrink-0" onClick={handleLookupCep} disabled={lookingUpCep}>
                      {lookingUpCep ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                </div>
                <div className="space-y-1 sm:col-span-3">
                  <Label className="text-[11px]">Logradouro *</Label>
                  <Input className="h-8 text-xs" value={buyerForm.logradouro} onChange={(e) => setBuyerForm((prev) => ({ ...prev, logradouro: e.target.value }))} />
                </div>
                <div className="space-y-1 sm:col-span-1">
                  <Label className="text-[11px]">Nº *</Label>
                  <Input className="h-8 text-xs" value={buyerForm.numero} onChange={(e) => setBuyerForm((prev) => ({ ...prev, numero: e.target.value }))} />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[11px]">Bairro *</Label>
                  <Input className="h-8 text-xs" value={buyerForm.bairro} onChange={(e) => setBuyerForm((prev) => ({ ...prev, bairro: e.target.value }))} />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[11px]">Município *</Label>
                  <Input className="h-8 text-xs" value={buyerForm.municipio} onChange={(e) => setBuyerForm((prev) => ({ ...prev, municipio: e.target.value }))} />
                </div>
                <div className="space-y-1 sm:col-span-1">
                  <Label className="text-[11px]">UF *</Label>
                  <Select value={buyerForm.uf} onValueChange={(v) => setBuyerForm((prev) => ({ ...prev, uf: v }))}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {UF_LIST.map((u) => (
                        <SelectItem key={u.code} value={u.code}>
                          {u.code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 sm:col-span-1">
                  <Label className="text-[11px]">IBGE *</Label>
                  <Input
                    className="h-8 text-xs"
                    value={buyerForm.codigo_municipio_ibge}
                    onChange={(e) => setBuyerForm((prev) => ({ ...prev, codigo_municipio_ibge: onlyDigits(e.target.value).slice(0, 7) }))}
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 items-end">
              <div className="space-y-1">
                <Label className="text-xs">Forma de pagamento (tPag)</Label>
                <Select value={paymentMethod} onValueChange={(v) => setPaymentMethod(v as typeof paymentMethod)}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pix">PIX (17)</SelectItem>
                    <SelectItem value="credit_card">Cartão de Crédito (03)</SelectItem>
                    <SelectItem value="debit_card">Cartão de Débito (04)</SelectItem>
                    <SelectItem value="cash">Dinheiro (01)</SelectItem>
                    <SelectItem value="other">Outros (99)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button type="button" onClick={() => void handleEmit()} disabled={emitting || !certSession}>
                {emitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Assinando e enviando...
                  </>
                ) : (
                  <>
                    <Send className="mr-2 h-4 w-4" />
                    Assinar e enviar para SEFAZ
                  </>
                )}
              </Button>
            </div>

            {errorMsg && (
              <Alert variant="destructive">
                <AlertDescription className="text-xs">{errorMsg}</AlertDescription>
              </Alert>
            )}

            {result && (
              <div
                className={`rounded-lg border p-3.5 space-y-2 text-xs ${
                  result.ok ? "border-emerald-500/40 bg-emerald-500/10" : "border-destructive/40 bg-destructive/10"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold">
                    {result.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-destructive" />
                    )}
                    <span>
                      {result.friendly.title} (cStat {result.cStat || "?"})
                    </span>
                  </div>
                  {result.ok && result.xmlAuthorized && (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void import("@/lib/nfe/danfePdf")
                            .then(({ downloadDanfePdf }) =>
                              downloadDanfePdf(`danfe-${result.accessKey || order.id}.pdf`, result.xmlAuthorized!),
                            )
                            .catch((e) => toast.error(e instanceof Error ? e.message : "Erro ao gerar DANFE."));
                        }}
                      >
                        <FileText className="mr-1.5 h-3.5 w-3.5" />
                        DANFE (PDF)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => downloadXmlFile(`nfe-${result.accessKey || order.id}.xml`, result.xmlAuthorized!)}
                      >
                        <Download className="mr-1.5 h-3.5 w-3.5" />
                        XML
                      </Button>
                      {onlyDigits(buyerForm.phone || order.profiles?.phone).length >= 10 && (
                        <Button type="button" size="sm" variant="secondary" asChild>
                          <a
                            href={whatsappLink(
                              buyerForm.phone || order.profiles?.phone || "",
                              `Olá ${buyerForm.legal_name || "colecionador"}! A NF-e do seu pedido já foi autorizada na SEFAZ.\nChave de acesso: ${result.accessKey ? formatAccessKey(result.accessKey) : ""}\nVocê pode baixar o DANFE (PDF) e o XML em "Meus Pedidos" no Vendas 1:64.`,
                            )}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                            WhatsApp
                          </a>
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-muted-foreground">{result.friendly.friendlyMessage}</p>
                {result.protocol && (
                  <p className="font-mono text-[11px]">Protocolo: {result.protocol}</p>
                )}
                {result.accessKey && (
                  <p className="font-mono text-[11px] break-all">Chave: {formatAccessKey(result.accessKey)}</p>
                )}
                {!result.ok && (
                  <p className="text-[11px] text-muted-foreground">
                    O número da NF-e foi preservado no rascunho para você corrigir e reenviar sem duplicar nota nem perder numeração.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
