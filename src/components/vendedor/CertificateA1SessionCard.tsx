import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatAccessKey } from "@/lib/nfe/accessKey";
import { parsePfxCertificate, type ParsedA1Certificate } from "@/lib/nfe/certificateA1";
import {
  clearStoreCertificateSession,
  getStoreCertificateSession,
  setStoreCertificateSession,
  subscribeCertificateSession,
} from "@/lib/nfe/certificateSession";
import { formatCpfCnpj, validateStoreFiscalReadiness, type StoreFiscalSettings } from "@/lib/nfe/fiscalValidation";
import { buildNFeXml } from "@/lib/nfe/xmlBuilder";
import { signNFeXml } from "@/lib/nfe/xmlSigner";
import { validateNFeXml } from "@/lib/nfe/xmlValidator";

export function CertificateA1SessionCard({
  settings,
  onCertificateLoaded,
}: {
  settings: StoreFiscalSettings;
  onCertificateLoaded?: (cert: ParsedA1Certificate | null) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [keepInSession, setKeepInSession] = useState(true);
  const [loading, setLoading] = useState(false);
  const [localCert, setLocalCert] = useState<ParsedA1Certificate | null>(
    () => getStoreCertificateSession(settings.store_id)?.certificate ?? null,
  );
  const [errorMsg, setErrorMsg] = useState("");
  const [testXmlResult, setTestXmlResult] = useState<{
    xml: string;
    chNFe: string;
    valid: boolean;
    errors: string[];
    warnings: string[];
  } | null>(null);

  useEffect(() => {
    const sync = () => {
      const current = getStoreCertificateSession(settings.store_id)?.certificate ?? null;
      setLocalCert(current);
      onCertificateLoaded?.(current);
    };
    sync();
    return subscribeCertificateSession(sync);
  }, [settings.store_id, onCertificateLoaded]);

  async function handleLoadCertificate() {
    setErrorMsg("");
    setTestXmlResult(null);
    if (!file) {
      setErrorMsg("Selecione o arquivo .pfx ou .p12 do seu certificado digital A1.");
      return;
    }
    if (!password) {
      setErrorMsg("Informe a senha do certificado A1.");
      return;
    }

    setLoading(true);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const parsed = parsePfxCertificate(bytes, password, settings.cnpj || undefined);
      setLocalCert(parsed);
      if (keepInSession) {
        setStoreCertificateSession(settings.store_id, parsed, bytes, password);
      } else {
        clearStoreCertificateSession(settings.store_id);
        bytes.fill(0);
      }
      setPassword("");
      onCertificateLoaded?.(parsed);
      toast.success("Certificado A1 validado na memória do navegador.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Não foi possível validar o certificado A1.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  function handleClearCertificate() {
    clearStoreCertificateSession(settings.store_id);
    setLocalCert(null);
    setFile(null);
    setPassword("");
    setErrorMsg("");
    setTestXmlResult(null);
    onCertificateLoaded?.(null);
    toast.info("Certificado removido da memória desta aba.");
  }

  function handleTestSignXml() {
    setErrorMsg("");
    if (!localCert) {
      toast.error("Carregue e valide seu certificado A1 antes de gerar o XML de teste.");
      return;
    }

    const readiness = validateStoreFiscalReadiness(settings);
    if (!readiness.readyForHomologacao) {
      toast.error(`Complete os dados fiscais da loja primeiro: ${readiness.missingFields[0]}.`);
      return;
    }

    try {
      const built = buildNFeXml({
        store: { ...settings, environment: "homologacao" },
        buyer: {
          document_type: "CPF",
          document_number: "52998224725",
          legal_name: "Comprador Teste Homologacao",
          email: "teste@vendas164.com.br",
          cep: "88015100",
          logradouro: "Rua Teste",
          numero: "100",
          bairro: "Centro",
          municipio: "Florianópolis",
          codigo_municipio_ibge: "4205407",
          uf: settings.uf || "SC",
        },
        items: [
          {
            code: "TESTE-164",
            description: "Miniatura Diecast 1:64 Teste Homologacao",
            quantity: 1,
            unitPrice: 99.9,
          },
        ],
        nNF: 1,
        serie: settings.nfe_series || 1,
        paymentMethod: "pix",
      });

      const signed = signNFeXml(built.xml, localCert, "infNFe");
      const validation = validateNFeXml(signed, { requireSignature: true });

      setTestXmlResult({
        xml: signed,
        chNFe: built.chNFe,
        valid: validation.valid,
        errors: validation.errors,
        warnings: validation.warnings,
      });

      if (validation.valid) {
        toast.success("XML NF-e 4.00 montado, assinado localmente e validado!");
      } else {
        toast.error(validation.errors[0] || "XML de teste apresentou erros de validação.");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao montar/assinar XML de teste.";
      setErrorMsg(msg);
      toast.error(msg);
    }
  }

  function handleDownloadTestXml() {
    if (!testXmlResult) return;
    const blob = new Blob([testXmlResult.xml], { type: "application/xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nfe-teste-homologacao-${testXmlResult.chNFe}.xml`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const readiness = validateStoreFiscalReadiness(settings);

  return (
    <Card className="panel border-emerald-500/30 bg-emerald-500/5">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-500 shrink-0" />
            <CardTitle className="text-base">Certificado Digital A1 — Assinatura Local em Memória</CardTitle>
          </div>
          {localCert ? (
            <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
              Validado em memória
            </Badge>
          ) : (
            <Badge variant="outline">Não carregado</Badge>
          )}
        </div>
        <CardDescription className="text-xs">
          O arquivo <code className="px-1 py-0.5 rounded bg-muted">.pfx/.p12</code> e a senha são lidos exclusivamente na memória JavaScript desta aba para validar e assinar o XML localmente. Nada é salvo em banco, storage ou logs.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {localCert ? (
          <div className="rounded-lg border border-emerald-500/30 bg-background/70 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-sm text-foreground flex items-center gap-1.5">
                  <KeyRound className="h-4 w-4 text-emerald-500" />
                  {localCert.commonName}
                </p>
                <p className="text-muted-foreground">
                  <strong>CNPJ:</strong> {localCert.cnpj ? formatCpfCnpj(localCert.cnpj) : "Não encontrado"}
                </p>
                <p className="text-muted-foreground">
                  <strong>Emissor:</strong> {localCert.issuerName}
                </p>
                <p className="text-muted-foreground">
                  <strong>Validade:</strong>{" "}
                  {localCert.validTo.toLocaleDateString("pt-BR")} ({localCert.daysUntilExpiry} dias restantes)
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={handleClearCertificate}>
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Remover da memória
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleTestSignXml}
                disabled={!readiness.readyForHomologacao}
              >
                <FileCode2 className="mr-1.5 h-4 w-4" />
                Testar montagem e assinatura XML (Homologação)
              </Button>
              {!readiness.readyForHomologacao && (
                <span className="text-[11px] text-muted-foreground">
                  Complete os campos obrigatórios acima para testar o XML.
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="a1-pfx-file" className="text-xs">Arquivo A1 (.pfx ou .p12)</Label>
              <Input
                id="a1-pfx-file"
                type="file"
                accept=".pfx,.p12,application/x-pkcs12"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setErrorMsg("");
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="a1-pfx-password" className="text-xs">Senha do certificado</Label>
              <Input
                id="a1-pfx-password"
                type="password"
                autoComplete="off"
                placeholder="Digite a senha do .pfx"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setErrorMsg("");
                }}
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                <Checkbox
                  checked={keepInSession}
                  onCheckedChange={(checked) => setKeepInSession(checked === true)}
                />
                Manter na memória desta aba durante a sessão (apagado ao fechar ou recarregar)
              </label>

              <Button type="button" size="sm" onClick={() => void handleLoadCertificate()} disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Validando...
                  </>
                ) : (
                  <>
                    <Upload className="mr-1.5 h-4 w-4" />
                    Carregar e validar certificado
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {errorMsg && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{errorMsg}</AlertDescription>
          </Alert>
        )}

        {testXmlResult && (
          <div className="rounded-lg border border-border/60 bg-background/80 p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className={`h-4 w-4 ${testXmlResult.valid ? "text-emerald-500" : "text-destructive"}`} />
                <span>{testXmlResult.valid ? "XML NF-e 4.00 válido e assinado localmente" : "XML com erros de validação"}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void import("@/lib/nfe/danfePdf")
                      .then(({ openDanfePdfInNewTab }) => openDanfePdfInNewTab(testXmlResult.xml))
                      .catch((e) => toast.error(e instanceof Error ? e.message : "Erro ao gerar DANFE."));
                  }}
                >
                  <FileText className="mr-1.5 h-3.5 w-3.5" />
                  Prévia DANFE (PDF)
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleDownloadTestXml}>
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Baixar XML assinado
                </Button>
              </div>
            </div>
            <p className="font-mono text-[11px] break-all text-muted-foreground">
              Chave: {formatAccessKey(testXmlResult.chNFe)}
            </p>
            {testXmlResult.errors.length > 0 && (
              <ul className="list-disc pl-5 text-destructive space-y-0.5">
                {testXmlResult.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}
            {testXmlResult.warnings.length > 0 && (
              <ul className="list-disc pl-5 text-amber-500 space-y-0.5">
                {testXmlResult.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
