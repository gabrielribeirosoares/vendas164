import { useEffect, useState } from "react";
import { Copy, Download, Loader2, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface StoreShareQrDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeName: string;
  storeUrl: string;
  displayDomain: string;
  onCopyLink: () => void;
}

/**
 * Generates and displays a scannable store QR Code for stories, groups, and in-person events.
 */
export function StoreShareQrDialog({
  open,
  onOpenChange,
  storeName,
  storeUrl,
  displayDomain,
  onCopyLink,
}: StoreShareQrDialogProps) {
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !storeUrl) return;
    let active = true;
    setLoading(true);

    import("qrcode")
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(storeUrl, {
          width: 320,
          margin: 2,
          color: { dark: "#111827", light: "#ffffff" },
        }),
      )
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, storeUrl]);

  function handleDownload() {
    if (!qrDataUrl) return;
    const safeSlug = storeName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "loja";
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = `qrcode-${safeSlug}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="size-4 text-primary" aria-hidden="true" />
            QR Code da loja
          </DialogTitle>
          <DialogDescription>
            Compartilhe nos stories ou imprima para feiras e encontros de colecionadores.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <div className="flex size-56 items-center justify-center rounded-2xl border border-border/60 bg-white p-3 shadow-sm">
            {loading || !qrDataUrl ? (
              <Loader2 className="size-8 animate-spin text-muted-foreground" aria-label="Gerando QR Code" />
            ) : (
              <img
                src={qrDataUrl}
                alt={`QR Code para acessar a loja ${storeName}`}
                className="size-full rounded-lg object-contain"
              />
            )}
          </div>

          <div className="max-w-full space-y-0.5">
            <p className="text-sm font-bold text-foreground truncate">{storeName}</p>
            <p className="text-xs font-mono text-muted-foreground truncate">{displayDomain}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={!qrDataUrl}
            onClick={handleDownload}
            className="gap-1.5 text-xs font-semibold"
          >
            <Download className="size-3.5" /> Baixar PNG
          </Button>
          <Button
            type="button"
            onClick={onCopyLink}
            className="gap-1.5 text-xs font-semibold"
          >
            <Copy className="size-3.5" /> Copiar link
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
