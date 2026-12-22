import { Copy, Download, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatAccessKey } from "@/lib/nfe/accessKey";
import { downloadXmlFile } from "@/lib/nfe/nfeApi";

export interface BuyerAuthorizedNFe {
  id: string;
  order_id: string;
  number: number | null;
  series: number;
  access_key: string | null;
  protocol_number: string | null;
  xml_authorized: string | null;
  authorized_at: string | null;
}

export function BuyerOrderNFeCard({ doc }: { doc: BuyerAuthorizedNFe | undefined }) {
  if (!doc || !doc.xml_authorized) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <FileText className="size-4 text-emerald-500 shrink-0" />
        <span className="font-semibold text-foreground">
          NF-e nº {doc.number ?? "—"} (Série {doc.series})
        </span>
        {doc.access_key && (
          <>
            <code className="rounded bg-background/80 px-2 py-0.5 font-mono text-[10px] text-emerald-600 dark:text-emerald-400 border border-border/30 break-all">
              {formatAccessKey(doc.access_key)}
            </code>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px] gap-1"
              onClick={() => {
                void navigator.clipboard.writeText(doc.access_key!);
                toast.success("Chave da NF-e copiada!");
              }}
            >
              <Copy className="size-3" /> Copiar chave
            </Button>
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 shrink-0">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 text-[11px] gap-1"
          onClick={() => {
            void import("@/lib/nfe/danfePdf")
              .then(({ downloadDanfePdf }) => downloadDanfePdf(`danfe-${doc.number ?? doc.id}.pdf`, doc.xml_authorized!))
              .catch((e) => toast.error(e instanceof Error ? e.message : "Erro ao gerar DANFE."));
          }}
        >
          <FileText className="size-3" /> DANFE (PDF)
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 text-[11px] gap-1"
          onClick={() => downloadXmlFile(`nfe-${doc.number ?? doc.id}.xml`, doc.xml_authorized!)}
        >
          <Download className="size-3" /> XML
        </Button>
      </div>
    </div>
  );
}
