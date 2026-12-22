import { createFileRoute } from "@tanstack/react-router";
import { isValidUuid, type AdminOwnerMode } from "@/lib/adminStoreHelpers";
import {
  httpStatusFromError,
  requirePlatformAdmin,
  resolveOrCreateStoreOwner,
} from "@/lib/adminStores.server";

export const Route = createFileRoute("/api/admin/transfer-store")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { admin } = await requirePlatformAdmin(request);
          const body = (await request.json()) as {
            storeId?: string;
            ownerMode?: Extract<AdminOwnerMode, "existing" | "new">;
            existingUserId?: string;
            ownerName?: string;
            ownerEmail?: string;
            ownerPhone?: string;
            ownerPassword?: string;
            updateStoreContacts?: boolean;
          };

          const storeId = String(body.storeId ?? "").trim();
          if (!isValidUuid(storeId)) {
            return Response.json({ error: "Loja inválida." }, { status: 400 });
          }

          const { data: storeRow, error: storeFetchErr } = await admin
            .from("stores")
            .select("id, name, slug")
            .eq("id", storeId)
            .maybeSingle();

          if (storeFetchErr || !storeRow) {
            return Response.json({ error: "Loja não encontrada." }, { status: 404 });
          }

          const ownerMode = body.ownerMode === "existing" ? "existing" : "new";
          const owner = await resolveOrCreateStoreOwner(admin, {
            ownerMode,
            existingUserId: body.existingUserId,
            ownerName: body.ownerName,
            ownerEmail: body.ownerEmail,
            ownerPhone: body.ownerPhone,
            ownerPassword: body.ownerPassword,
            storeName: storeRow.name,
            slug: storeRow.slug,
            excludeStoreId: storeId,
          });

          const updatePayload: {
            owner_id: string;
            contact_email?: string | null;
            whatsapp_number?: string | null;
          } = { owner_id: owner.ownerId };

          if (body.updateStoreContacts) {
            if (owner.ownerEmail && !owner.isDemo) updatePayload.contact_email = owner.ownerEmail;
            if (owner.ownerPhone) updatePayload.whatsapp_number = owner.ownerPhone;
          }

          const { data: updatedStore, error: updateErr } = await admin
            .from("stores")
            .update(updatePayload)
            .eq("id", storeId)
            .select("*")
            .single();

          if (updateErr || !updatedStore) {
            if (owner.createdAuthUser) {
              await admin.auth.admin.deleteUser(owner.ownerId).catch(() => {});
            }
            throw Object.assign(
              new Error(updateErr?.message || "Não foi possível transferir a propriedade da loja."),
              { status: 400 },
            );
          }

          return Response.json({
            ok: true,
            store: updatedStore,
            owner: {
              id: owner.ownerId,
              name: owner.ownerName,
              email: owner.ownerEmail,
              phone: owner.ownerPhone,
              isDemo: owner.isDemo,
            },
            credentials: owner.createdAuthUser
              ? {
                  email: owner.ownerEmail,
                  tempPassword: owner.tempPassword,
                  setupLink: owner.setupLink,
                }
              : null,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : "Erro ao transferir loja.";
          return Response.json({ error: message }, { status: httpStatusFromError(err) });
        }
      },
    },
  },
});
