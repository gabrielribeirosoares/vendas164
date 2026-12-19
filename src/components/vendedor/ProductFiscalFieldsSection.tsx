import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CSOSN_OPTIONS, ORIGEM_OPTIONS, isValidCfop, isValidNcm, onlyDigits } from "@/lib/nfe/fiscalValidation";

export interface ProductFiscalFormFields {
  fiscal_ncm: string;
  fiscal_cfop: string;
  fiscal_origem: string;
  fiscal_unidade: string;
  fiscal_csosn: string;
  fiscal_ibs_cbs_cst: string;
  fiscal_ibs_cbs_cclasstrib: string;
}

export const EMPTY_PRODUCT_FISCAL_FIELDS: ProductFiscalFormFields = {
  fiscal_ncm: "",
  fiscal_cfop: "",
  fiscal_origem: "",
  fiscal_unidade: "",
  fiscal_csosn: "",
  fiscal_ibs_cbs_cst: "",
  fiscal_ibs_cbs_cclasstrib: "",
};

export function validateAndBuildProductFiscalPayload(fields: Partial<ProductFiscalFormFields>): {
  error?: string;
  payload: Record<string, string | number | null>;
} {
  const ncm = onlyDigits(fields.fiscal_ncm);
  if (ncm && !isValidNcm(ncm)) {
    return { error: "NCM do produto deve conter exatamente 8 dígitos.", payload: {} };
  }
  const cfop = onlyDigits(fields.fiscal_cfop);
  if (cfop && !isValidCfop(cfop)) {
    return { error: "CFOP do produto deve conter 4 dígitos válidos (ex: 5102 ou 6102).", payload: {} };
  }

  return {
    payload: {
      fiscal_ncm: ncm || null,
      fiscal_cfop: cfop || null,
      fiscal_origem: fields.fiscal_origem !== "" && fields.fiscal_origem !== undefined ? Number(fields.fiscal_origem) : null,
      fiscal_unidade: fields.fiscal_unidade?.trim().toUpperCase() || null,
      fiscal_csosn: fields.fiscal_csosn?.trim() || null,
      fiscal_ibs_cbs_cst: fields.fiscal_ibs_cbs_cst?.trim() || null,
      fiscal_ibs_cbs_cclasstrib: fields.fiscal_ibs_cbs_cclasstrib?.trim() || null,
    },
  };
}

export function stripFiscalColumns(payload: Record<string, unknown>) {
  delete payload.fiscal_ncm;
  delete payload.fiscal_cfop;
  delete payload.fiscal_origem;
  delete payload.fiscal_unidade;
  delete payload.fiscal_csosn;
  delete payload.fiscal_cest;
  delete payload.fiscal_ibs_cbs_cst;
  delete payload.fiscal_ibs_cbs_cclasstrib;
}

export function ProductFiscalFieldsSection({
  values,
  onChange,
}: {
  values: ProductFiscalFormFields;
  onChange: (patch: Partial<ProductFiscalFormFields>) => void;
}) {
  return (
    <details className="rounded-lg border border-border/40 bg-muted/10 p-3">
      <summary className="cursor-pointer text-xs font-semibold text-foreground select-none">
        Dados Fiscais (NF-e — opcional)
      </summary>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        Campos em branco herdam automaticamente os padrões fiscais configurados na loja (Fiscal / NF-e).
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">NCM (8 dígitos)</Label>
          <Input
            placeholder="Herdar padrão da loja"
            value={values.fiscal_ncm}
            onChange={(e) => onChange({ fiscal_ncm: onlyDigits(e.target.value).slice(0, 8) })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">CFOP padrão (4 dígitos)</Label>
          <Input
            placeholder="Herdar padrão da loja"
            value={values.fiscal_cfop}
            onChange={(e) => onChange({ fiscal_cfop: onlyDigits(e.target.value).slice(0, 4) })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Origem</Label>
          <Select
            value={values.fiscal_origem || "__default__"}
            onValueChange={(v) => onChange({ fiscal_origem: v === "__default__" ? "" : v })}
          >
            <SelectTrigger className="text-xs">
              <SelectValue placeholder="Herdar padrão da loja" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__default__">Herdar padrão da loja</SelectItem>
              {ORIGEM_OPTIONS.map((item) => (
                <SelectItem key={item.code} value={String(item.code)}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">CSOSN (Simples Nacional)</Label>
          <Select
            value={values.fiscal_csosn || "__default__"}
            onValueChange={(v) => onChange({ fiscal_csosn: v === "__default__" ? "" : v })}
          >
            <SelectTrigger className="text-xs">
              <SelectValue placeholder="Herdar padrão da loja" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__default__">Herdar padrão da loja</SelectItem>
              {CSOSN_OPTIONS.map((item) => (
                <SelectItem key={item.code} value={item.code}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Unidade comercial</Label>
          <Input
            placeholder="Ex: UN, CX, PC"
            maxLength={6}
            value={values.fiscal_unidade}
            onChange={(e) => onChange({ fiscal_unidade: e.target.value.toUpperCase() })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">CST IBS/CBS (NT 2025.002)</Label>
          <Input
            placeholder="Herdar padrão da loja"
            maxLength={6}
            value={values.fiscal_ibs_cbs_cst}
            onChange={(e) => onChange({ fiscal_ibs_cbs_cst: e.target.value })}
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label className="text-xs">cClassTrib IBS/CBS (NT 2025.002)</Label>
          <Input
            placeholder="Herdar padrão da loja"
            maxLength={10}
            value={values.fiscal_ibs_cbs_cclasstrib}
            onChange={(e) => onChange({ fiscal_ibs_cbs_cclasstrib: e.target.value })}
          />
        </div>
      </div>
    </details>
  );
}
