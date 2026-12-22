import { createFileRoute } from "@tanstack/react-router";
import {
  computeInitialStoreStatus,
  normalizeAdminStoreSlug,
  type AdminInitialPlan,
  type AdminOwnerMode,
} from "@/lib/adminStoreHelpers";
import {
  httpStatusFromError,
  requirePlatformAdmin,
  resolveOrCreateStoreOwner,
} from "@/lib/adminStores.server";

export const Route = createFileRoute("/api/admin/create-store")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { admin } = await requirePlatformAdmin(request);
          const body = (await request.json()) as {
            ownerMode?: AdminOwnerMode;
            existingUserId?: string;
            ownerName?: string;
            ownerEmail?: string;
            ownerPhone?: string;
            ownerPassword?: string;
            storeName?: string;
            slug?: string;
            description?: string;
            primaryColor?: string;
            whatsappNumber?: string;
            contactEmail?: string;
            contactInstagram?: string;
            initialPlan?: AdminInitialPlan;
            customTrialDays?: number;
            wheelsEnabled?: boolean;
          };

          const ownerMode: AdminOwnerMode =
            body.ownerMode === "existing" || body.ownerMode === "new" || body.ownerMode === "demo"
              ? body.ownerMode
              : "new";
          const storeName = String(body.storeName ?? "").trim();
          if (storeName.length < 2) {
            return Response.json({ error: "Informe o nome da loja (mínimo 2 caracteres)." }, { status: 400 });
          }

          const slug = normalizeAdminStoreSlug(body.slug?.trim() || storeName);
          if (slug.length < 2) {
            return Response.json({ error: "Slug inválido para a URL da loja." }, { status: 400 });
          }

          const { data: slugTaken } = await admin
            .from("stores")
            .select("id")
            .eq("slug", slug)
            .maybeSingle();

          if (slugTaken) {
            return Response.json(
              { error: "Este link (slug) já está em uso por outra loja." },
              { status: 409 },
            );
          }

          const owner = await resolveOrCreateStoreOwner(admin, {
            ownerMode,
            existingUserId: body.existingUserId,
            ownerName: body.ownerName,
            ownerEmail: body.ownerEmail,
            ownerPhone: body.ownerPhone,
            ownerPassword: body.ownerPassword,
            storeName,
            slug,
          });

          const status = computeInitialStoreStatus(body.initialPlan ?? "trial_14", body.customTrialDays);
          const primaryColor = /^#[0-9a-f]{6}$/i.test(String(body.primaryColor ?? "").trim())
            ? String(body.primaryColor).trim()
            : "#e11d48";

          const insertPayload = {
            owner_id: owner.ownerId,
            name: storeName,
            slug,
            description: body.description?.trim() || null,
            primary_color: primaryColor,
            whatsapp_number: body.whatsappNumber?.trim() || owner.ownerPhone || null,
            contact_email: body.contactEmail?.trim() || (owner.isDemo ? null : owner.ownerEmail) || null,
            contact_instagram: body.contactInstagram?.trim() || null,
            status,
            wheels_enabled: Boolean(body.wheelsEnabled),
          };

          const { data: createdStore, error: storeError } = await admin
            .from("stores")
            .insert(insertPayload)
            .select("*")
            .single();

          if (storeError || !createdStore) {
            if (owner.createdAuthUser) {
              await admin.auth.admin.deleteUser(owner.ownerId).catch(() => {});
            }
            throw Object.assign(
              new Error(storeError?.message || "Não foi possível criar a loja."),
              { status: 400 },
            );
          }

          return Response.json({
            ok: true,
            store: createdStore,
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
          const message = err instanceof Error ? err.message : "Erro ao criar loja pelo admin.";
          return Response.json({ error: message }, { status: httpStatusFromError(err) });
        }
      },
    },
  },
});
