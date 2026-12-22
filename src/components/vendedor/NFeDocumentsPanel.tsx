import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Ban,
  Download,
  FileText,
  Hash,
  Loader2,
  Mail,
  MessageCircle,
  RefreshCw,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
import { brl, whatsappLink } from "@/lib/format";
import { getStoreFullUrl } from "@/lib/subdomain";
import { formatAccessKey } from "@/lib/nfe/accessKey";
import { uint8ArrayToBase64 } from "@/lib/nfe/certificateA1";
import { getStoreCertificateSession } from "@/lib/nfe/certificateSession";
import { getUfInfo, onlyDigits, type StoreFiscalSettings } from "@/lib/nfe/fiscalValidation";
import {
  cancelNFe,
  checkSefazStatus,
  downloadXmlFile,
  inutilizeNFeRange,
} from "@/lib/nfe/nfeApi";
import { buildCancelEventXml, buildInutilizacaoXml } from "@/lib/nfe/xmlBuilder";
import { signNFeXml } from "@/lib/nfe/xmlSigner";

type NFeDocRow = {
  id: string;
  order_id: string;
  user_id: string;
  environment: string;
  series: number;
  number: number | null;
  access_key: string | null;
  status: string;
  sefaz_status_code: string | null;
  sefaz_friendly_message: string | null;
  protocol_number: string | null;
  xml_authorized: string | null;
  xml_signed: string | null;
  xml_cancel: string | null;
  total_value: number;
  created_at: string;
};

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  draft: { label: "Rascunho", className: "bg-muted text-muted-foreground" },
  queued: { label: "Na fila", className: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
  sending: { label: "Enviando", className: "bg-sky-500/15 text-sky-600 dark:text-sky-400" },
  authorized: { label: "Autorizada", className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
  rejected: { label: "Rejeitada", className: "bg-destructive/15 text-destructive" },
  cancelled: { label: "Cancelada", className: "bg-slate-500/15 text-slate-600 dark:text-slate-300" },
  inutilized: { label: "Inutilizada", className: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-300" },
};

export function NFeDocumentsPanel({
  storeId,
  settings,
}: {
  storeId: string;
  settings: StoreFiscalSettings;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<string>("all");
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<NFeDocRow | null>(null);
  const [cancelJust, setCancelJust] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [inutOpen, setInutOpen] = useState(false);
  const [inutSerie, setInutSerie] = useState(String(settings.nfe_series || 1));
  const [inutIni, setInutIni] = useState("");
  const [inutFin, setInutFin] = useState("");
  const [inutJust, setInutJust] = useState("");
  const [inutilizing, setInutilizing] = useState(false);
  const [deliverTarget, setDeliverTarget] = useState<{
    doc: NFeDocRow;
    name: string;
    phone: string;
    email: string;
    storeSlug: string;
  } | null>(null);
  const [loadingDeliver, setLoadingDeliver] = useState(false);

  const { data: docs = [], isLoading, refetch, isFetching } = useQuery({
    queryKey: ["nfe-documents", storeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("nfe_documents")
        .select("id, order_id, user_id, environment, series, number, access_key, status, sefaz_status_code, sefaz_friendly_message, protocol_number, xml_authorized, xml_signed, xml_cancel, total_value, created_at")
        .eq("store_id", storeId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as NFeDocRow[];
    },
  });

  const filtered = useMemo(
    () => (filter === "all" ? docs : docs.filter((d) => d.status === filter)),
    [docs, filter],
  );

  async function handleCheckSefaz() {
    const session = getStoreCertificateSession(storeId);
    if (!session) {
      toast.error("Carregue e valide seu certificado A1 abaixo antes de consultar o status da SEFAZ.");
      return;
    }
    setCheckingStatus(true);
    try {
      const res = await checkSefazStatus({
        storeId,
        pfxBase64: uint8ArrayToBase64(session.pfxBytes),
        passphrase: session.password,
      });
      if (res.ok) {
        toast.success(`SEFAZ ${res.authorizer} (${res.environment}): ${res.friendly.title}${res.tMed ? ` (${res.tMed}s)` : ""}`);
      } else {
        toast.error(`SEFAZ ${res.authorizer}: ${res.friendly.friendlyMessage}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao consultar SEFAZ.");
    } finally {
      setCheckingStatus(false);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget || !cancelTarget.access_key || !cancelTarget.protocol_number) {
      toast.error("Chave ou protocolo ausentes para cancelamento.");
      return;
    }
    if (cancelJust.trim().length < 15) {
      toast.error("A justificativa precisa ter no mínimo 15 caracteres.");
      return;
    }
    const session = getStoreCertificateSession(storeId);
    if (!session) {
      toast.error("Carregue seu certificado A1 na memória antes de cancelar.");
      return;
    }
    const ufInfo = getUfInfo(settings.uf);
    if (!ufInfo) return toast.error("UF inválida.");

    setCancelling(true);
    try {
      const event = buildCancelEventXml({
        cUF: ufInfo.cUF,
        tpAmb: cancelTarget.environment === "producao" ? "1" : "2",
        cnpj: onlyDigits(settings.cnpj),
        chNFe: cancelTarget.access_key,
        nProt: cancelTarget.protocol_number,
        xJust: cancelJust.trim(),
      });
      const signedEvent = signNFeXml(event.xml, session.certificate, "infEvento");
      const res = await cancelNFe({
        storeId,
        nfeDocumentId: cancelTarget.id,
        signedEventXml: signedEvent,
        justification: cancelJust.trim(),
        pfxBase64: uint8ArrayToBase64(session.pfxBytes),
        passphrase: session.password,
      });
      if (res.ok) {
        toast.success(`NF-e nº ${cancelTarget.number} cancelada na SEFAZ.`);
        setCancelTarget(null);
        setCancelJust("");
        await queryClient.invalidateQueries({ queryKey: ["nfe-documents", storeId] });
      } else {
        toast.error(res.friendly.friendlyMessage);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao cancelar NF-e.");
    } finally {
      setCancelling(false);
    }
  }

  async function handleConfirmInutilize() {
    const ini = Number(inutIni);
    const fin = Number(inutFin);
    const serie = Number(inutSerie) || 1;
    if (!ini || !fin || fin < ini) {
      toast.error("Informe um intervalo numérico válido.");
      return;
    }
    if (inutJust.trim().length < 15) {
      toast.error("A justificativa deve ter no mínimo 15 caracteres.");
      return;
    }
    const session = getStoreCertificateSession(storeId);
    if (!session) {
      toast.error("Carregue seu certificado A1 na memória antes de inutilizar.");
      return;
    }
    const ufInfo = getUfInfo(settings.uf);
    if (!ufInfo) return toast.error("UF inválida.");

    setInutilizing(true);
    try {
      const inut = buildInutilizacaoXml({
        cUF: ufInfo.cUF,
        tpAmb: settings.environment === "producao" ? "1" : "2",
        ano: String(new Date().getFullYear()).slice(-2),
        cnpj: onlyDigits(settings.cnpj),
        serie,
        nNFIni: ini,
        nNFFin: fin,
        xJust: inutJust.trim(),
      });
      const signedInut = signNFeXml(inut.xml, session.certificate, "infInut");
      const res = await inutilizeNFeRange({
        storeId,
        serie,
        nNFIni: ini,
        nNFFin: fin,
        justification: inutJust.trim(),
        signedInutXml: signedInut,
        pfxBase64: uint8ArrayToBase64(session.pfxBytes),
        passphrase: session.password,
      });
      if (res.ok) {
        toast.success(`Faixa ${ini}-${fin} (série ${serie}) inutilizada na SEFAZ.`);
        setInutOpen(false);
        setInutIni("");
        setInutFin("");
        setInutJust("");
        await queryClient.invalidateQueries({ queryKey: ["nfe-documents", storeId] });
      } else {
        toast.error(res.friendly.friendlyMessage);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao inutilizar numeração.");
    } finally {
      setInutilizing(false);
    }
  }

  async function openDeliverDialog(doc: NFeDocRow) {
    setLoadingDeliver(true);
    try {
      const [{ data: orderRow }, { data: storeRow }, { data: buyerFiscal }] = await Promise.all([
        supabase.from("orders").select("buyer_fiscal_snapshot").eq("id", doc.order_id).maybeSingle(),
        supabase.from("stores").select("slug").eq("id", storeId).maybeSingle(),
        supabase.from("buyer_fiscal_profiles").select("legal_name, phone, email").eq("user_id", doc.user_id).maybeSingle(),
      ]);
      const snap = orderRow?.buyer_fiscal_snapshot as { legal_name?: string; phone?: string; email?: string } | null | undefined;
      setDeliverTarget({
        doc,
        name: snap?.legal_name || buyerFiscal?.legal_name || "Colecionador",
        phone: snap?.phone || buyerFiscal?.phone || "",
        email: snap?.email || buyerFiscal?.email || "",
        storeSlug: storeRow?.slug || "",
      });
    } catch {
      toast.error("Não foi possível carregar os contatos do comprador.");
    } finally {
      setLoadingDeliver(false);
    }
  }

  async function logDelivery(doc: NFeDocRow, channel: "whatsapp" | "email") {
    try {
      await supabase.from("nfe_events").insert({
        nfe_document_id: doc.id,
        store_id: storeId,
        event_type: "delivered_buyer",
        message: `Link da NF-e nº ${doc.number} enviado ao comprador via ${channel}.`,
      });
    } catch {
      // non-blocking audit log
    }
  }

  return (
    <Card className="panel border-border/60">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <FileText className="h-4 w-4 text-sky-500" />
            Notas Emitidas e Fila NF-e ({docs.length})
          </CardTitle>
          <CardDescription className="text-xs">
            Histórico fiscal com retenção obrigatória de 5 anos, download de XML e cancelamento auditado.
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void handleCheckSefaz()} disabled={checkingStatus}>
            {checkingStatus ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Activity className="mr-1.5 h-3.5 w-3.5" />}
            Testar SEFAZ
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setInutOpen(true)}>
            <Hash className="mr-1.5 h-3.5 w-3.5" />
            Inutilizar numeração
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Atualizar notas" onClick={() => void refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {[
            ["all", "Todas"],
            ["authorized", "Autorizadas"],
            ["rejected", "Rejeitadas"],
            ["draft", "Rascunhos"],
            ["cancelled", "Canceladas"],
            ["inutilized", "Inutilizadas"],
          ].map(([key, label]) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={filter === key ? "default" : "outline"}
              className="h-7 rounded-full text-xs px-3"
              onClick={() => setFilter(key)}
            >
              {label}
            </Button>
          ))}
        </div>

        {isLoading ? (
          <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando notas fiscais...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border/60 p-6 text-center text-xs text-muted-foreground">
            Nenhuma NF-e encontrada neste filtro. Emita sua primeira nota diretamente na aba <strong>Reservas e pedidos</strong>.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((doc) => {
              const meta = STATUS_LABELS[doc.status] ?? { label: doc.status, className: "bg-muted text-foreground" };
              const downloadableXml = doc.xml_authorized || doc.xml_cancel || doc.xml_signed;
              return (
                <div
                  key={doc.id}
                  className="rounded-lg border border-border/50 bg-background/50 p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm">
                        NF-e #{doc.number ?? "—"} · Série {doc.series}
                      </span>
                      <Badge className={`text-[10px] ${meta.className}`}>{meta.label}</Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {doc.environment === "producao" ? "Produção" : "Homologação"}
                      </Badge>
                      <span className="text-xs font-medium tabular-nums">{brl(Number(doc.total_value || 0))}</span>
                    </div>
                    {doc.access_key && (
                      <p className="font-mono text-[10px] text-muted-foreground break-all">
                        {formatAccessKey(doc.access_key)}
                      </p>
                    )}
                    {doc.sefaz_friendly_message && (
                      <p className={`text-[11px] ${doc.status === "rejected" ? "text-destructive" : "text-muted-foreground"}`}>
                        {doc.sefaz_status_code ? `[${doc.sefaz_status_code}] ` : ""}
                        {doc.sefaz_friendly_message}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 shrink-0">
                    {(doc.xml_authorized || doc.xml_signed) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => {
                          void import("@/lib/nfe/danfePdf")
                            .then(({ downloadDanfePdf }) =>
                              downloadDanfePdf(`danfe-${doc.number ?? doc.id}.pdf`, (doc.xml_authorized || doc.xml_signed)!),
                            )
                            .catch((e) => toast.error(e instanceof Error ? e.message : "Erro ao gerar DANFE."));
                        }}
                      >
                        <FileText className="mr-1 h-3.5 w-3.5" />
                        DANFE
                      </Button>
                    )}
                    {downloadableXml && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => downloadXmlFile(`nfe-${doc.number ?? doc.id}.xml`, downloadableXml)}
                      >
                        <Download className="mr-1 h-3.5 w-3.5" />
                        XML
                      </Button>
                    )}
                    {doc.status === "authorized" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-8 text-xs"
                        disabled={loadingDeliver}
                        onClick={() => void openDeliverDialog(doc)}
                      >
                        <Send className="mr-1 h-3.5 w-3.5" />
                        Enviar
                      </Button>
                    )}
                    {doc.status === "authorized" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs text-destructive hover:text-destructive"
                        onClick={() => {
                          setCancelTarget(doc);
                          setCancelJust("");
                        }}
                      >
                        <Ban className="mr-1 h-3.5 w-3.5" />
                        Cancelar
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      {/* Cancel dialog */}
      <Dialog open={!!cancelTarget} onOpenChange={(o) => (!cancelling && !o ? setCancelTarget(null) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancelar NF-e #{cancelTarget?.number}</DialogTitle>
            <DialogDescription>
              O cancelamento será assinado localmente com seu certificado A1 e enviado à SEFAZ. Informe uma justificativa clara (mínimo 15 caracteres).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="cancel-just">Justificativa *</Label>
            <Textarea
              id="cancel-just"
              rows={3}
              placeholder="Ex: Pedido cancelado pelo comprador antes do envio da mercadoria."
              value={cancelJust}
              onChange={(e) => setCancelJust(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelTarget(null)} disabled={cancelling}>
              Voltar
            </Button>
            <Button variant="destructive" onClick={() => void handleConfirmCancel()} disabled={cancelling || cancelJust.trim().length < 15}>
              {cancelling && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar cancelamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Inutilização dialog */}
      <Dialog open={inutOpen} onOpenChange={(o) => (!inutilizing ? setInutOpen(o) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Inutilizar faixa de numeração</DialogTitle>
            <DialogDescription>
              Informe a série e o intervalo de números não utilizados que precisam ser inutilizados junto à SEFAZ.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>Série</Label>
              <Input type="number" min={1} max={999} value={inutSerie} onChange={(e) => setInutSerie(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Número inicial</Label>
              <Input type="number" min={1} value={inutIni} onChange={(e) => setInutIni(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Número final</Label>
              <Input type="number" min={1} value={inutFin} onChange={(e) => setInutFin(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Justificativa (mínimo 15 caracteres)</Label>
            <Textarea
              rows={2}
              placeholder="Ex: Quebra de sequência numérica por falha operacional."
              value={inutJust}
              onChange={(e) => setInutJust(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInutOpen(false)} disabled={inutilizing}>
              Cancelar
            </Button>
            <Button onClick={() => void handleConfirmInutilize()} disabled={inutilizing || inutJust.trim().length < 15}>
              {inutilizing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Inutilizar na SEFAZ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Buyer delivery dialog (WhatsApp / Email) */}
      <Dialog open={!!deliverTarget} onOpenChange={(o) => (!o ? setDeliverTarget(null) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enviar NF-e #{deliverTarget?.doc.number} ao comprador</DialogTitle>
            <DialogDescription>
              Escolha o canal para avisar {deliverTarget?.name} que o DANFE (PDF) e o XML autorizado já estão disponíveis em Meus Pedidos.
            </DialogDescription>
          </DialogHeader>
          {deliverTarget && (() => {
            const ordersUrl = deliverTarget.storeSlug
              ? `${getStoreFullUrl(deliverTarget.storeSlug)}#meus-pedidos`
              : "https://vendas164.com.br/painel";
            const keyFmt = deliverTarget.doc.access_key ? formatAccessKey(deliverTarget.doc.access_key) : "";
            const message = `Olá ${deliverTarget.name}! A NF-e nº ${deliverTarget.doc.number} (Série ${deliverTarget.doc.series}) do seu pedido foi autorizada na SEFAZ.\n${keyFmt ? `Chave de acesso: ${keyFmt}\n` : ""}Baixe o DANFE (PDF) e o XML em Meus Pedidos: ${ordersUrl}`;
            const subject = `NF-e nº ${deliverTarget.doc.number} autorizada — ${settings.nome_fantasia || settings.razao_social || "Vendas 1:64"}`;
            const hasPhone = onlyDigits(deliverTarget.phone).length >= 10;
            const hasEmail = Boolean(deliverTarget.email.trim());
            return (
              <div className="space-y-3">
                <div className="rounded-lg border border-border/50 bg-muted/20 p-3 text-xs whitespace-pre-line">
                  {message}
                </div>
                <div className="flex flex-wrap gap-2 justify-end">
                  {hasPhone && (
                    <Button asChild size="sm" onClick={() => void logDelivery(deliverTarget.doc, "whatsapp")}>
                      <a href={whatsappLink(deliverTarget.phone, message)} target="_blank" rel="noreferrer">
                        <MessageCircle className="mr-1.5 h-4 w-4" />
                        Enviar por WhatsApp
                      </a>
                    </Button>
                  )}
                  {hasEmail && (
                    <Button asChild size="sm" variant="secondary" onClick={() => void logDelivery(deliverTarget.doc, "email")}>
                      <a
                        href={`mailto:${encodeURIComponent(deliverTarget.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`}
                      >
                        <Mail className="mr-1.5 h-4 w-4" />
                        Enviar por E-mail
                      </a>
                    </Button>
                  )}
                  {!hasPhone && !hasEmail && (
                    <p className="text-xs text-muted-foreground">
                      Telefone e e-mail do comprador não informados neste pedido.
                    </p>
                  )}
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
