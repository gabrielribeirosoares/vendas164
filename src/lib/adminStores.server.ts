import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { appBaseUrl } from "@/lib/infinitePay.server";
import {
  buildDemoStoreEmail,
  isValidUuid,
  type AdminOwnerMode,
} from "./adminStoreHelpers.ts";

export function adminSupabase() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw Object.assign(new Error("Configuração do servidor indisponível (service role)."), { status: 500 });
  }
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

export function generateTempPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = randomBytes(14);
  let pwd = "";
  for (let i = 0; i < bytes.length; i++) {
    pwd += alphabet[bytes[i] % alphabet.length];
  }
  return `${pwd}!A1`;
}

export function httpStatusFromError(err: unknown): number {
  const status = (err as { status?: number })?.status;
  if (typeof status === "number" && status >= 400 && status <= 599) return status;
  return 400;
}

export async function requirePlatformAdmin(request: Request) {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!bearer) {
    throw Object.assign(new Error("Entre na sua conta de administrador para continuar."), { status: 401 });
  }
  const admin = adminSupabase();
  const {
    data: { user },
    error: authError,
  } = await admin.auth.getUser(bearer);
  if (authError || !user) {
    throw Object.assign(new Error("Sessão inválida ou expirada."), { status: 401 });
  }

  let isAdmin = false;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

  if (url && anonKey) {
    const userClient = createClient<Database>(url, anonKey, {
      auth: { persistSession: false },
      global: { headers: { Authorization: `Bearer ${bearer}` } },
    });
    const { data: rpcResult } = await userClient.rpc("is_platform_admin");
    isAdmin = rpcResult === true;
  } else {
    const { data: adminRow } = await admin
      .schema("private" as never)
      .from("platform_admins" as never)
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();
    isAdmin = Boolean(adminRow);
  }

  if (!isAdmin) {
    throw Object.assign(new Error("Acesso restrito a administradores da plataforma."), { status: 403 });
  }

  return { admin, user };
}

export interface ResolveOwnerInput {
  ownerMode: AdminOwnerMode;
  existingUserId?: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  ownerPassword?: string;
  storeName: string;
  slug: string;
  excludeStoreId?: string;
}

export interface ResolvedOwnerResult {
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  ownerPhone: string | null;
  isDemo: boolean;
  createdAuthUser: boolean;
  tempPassword?: string;
  setupLink?: string;
}

export async function resolveOrCreateStoreOwner(
  admin: ReturnType<typeof adminSupabase>,
  input: ResolveOwnerInput,
): Promise<ResolvedOwnerResult> {
  if (input.ownerMode === "existing") {
    const userId = String(input.existingUserId ?? "").trim();
    if (!isValidUuid(userId)) {
      throw Object.assign(new Error("Selecione um usuário válido já cadastrado."), { status: 400 });
    }

    const { data: existingStore } = await admin
      .from("stores")
      .select("id, name")
      .eq("owner_id", userId)
      .maybeSingle();

    if (existingStore && existingStore.id !== input.excludeStoreId) {
      throw Object.assign(
        new Error(`Este usuário já possui a loja "${existingStore.name}".`),
        { status: 409 },
      );
    }

    const { data: profile } = await admin
      .from("profiles")
      .select("id, name, email, phone")
      .eq("id", userId)
      .maybeSingle();

    let email = profile?.email || "";
    let name = profile?.name || "";
    if (!email) {
      const { data: authUser } = await admin.auth.admin.getUserById(userId);
      if (!authUser?.user) {
        throw Object.assign(new Error("Usuário não encontrado na plataforma."), { status: 404 });
      }
      email = authUser.user.email || "";
      name = name || String(authUser.user.user_metadata?.name || "");
    }

    return {
      ownerId: userId,
      ownerEmail: email,
      ownerName: name || email.split("@")[0] || "Lojista",
      ownerPhone: profile?.phone || null,
      isDemo: false,
      createdAuthUser: false,
    };
  }

  if (input.ownerMode === "new") {
    const email = String(input.ownerEmail ?? "").trim().toLowerCase();
    const ownerName = String(input.ownerName ?? "").trim();
    const ownerPhone = String(input.ownerPhone ?? "").trim() || null;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw Object.assign(new Error("Informe um e-mail válido para o novo lojista."), { status: 400 });
    }
    if (ownerName.length < 2) {
      throw Object.assign(new Error("Informe o nome do novo lojista."), { status: 400 });
    }

    const { data: existingProfile } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle();

    if (existingProfile) {
      throw Object.assign(
        new Error("Já existe um usuário com este e-mail. Use a opção \"Usuário já cadastrado\"."),
        { status: 409 },
      );
    }

    const tempPassword = input.ownerPassword?.trim() || generateTempPassword();
    if (tempPassword.length < 6) {
      throw Object.assign(new Error("A senha temporária deve ter ao menos 6 caracteres."), { status: 400 });
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: true,
      user_metadata: {
        name: ownerName,
        ...(ownerPhone ? { phone: ownerPhone } : {}),
      },
    });

    if (createErr || !created.user) {
      const message = createErr?.message?.toLowerCase().includes("already")
        ? "Este e-mail já está cadastrado. Use a opção \"Usuário já cadastrado\"."
        : createErr?.message || "Não foi possível criar o usuário no Supabase Auth.";
      throw Object.assign(new Error(message), { status: 409 });
    }

    await admin.from("profiles").upsert(
      {
        id: created.user.id,
        name: ownerName,
        email,
        phone: ownerPhone,
      },
      { onConflict: "id" },
    );

    let setupLink: string | undefined;
    try {
      const { data: linkData } = await admin.auth.admin.generateLink({
        type: "recovery",
        email,
        options: { redirectTo: `${appBaseUrl()}/update-password` },
      });
      setupLink = linkData?.properties?.action_link;
    } catch {
      // Non-blocking: admin still receives temporary password
    }

    return {
      ownerId: created.user.id,
      ownerEmail: email,
      ownerName,
      ownerPhone,
      isDemo: false,
      createdAuthUser: true,
      tempPassword,
      setupLink,
    };
  }

  // demo mode
  const demoEmail = buildDemoStoreEmail(input.slug, randomBytes(3).toString("hex"));
  const demoPassword = generateTempPassword();
  const demoName = String(input.ownerName ?? "").trim() || `Demo — ${input.storeName}`;

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: demoEmail,
    password: demoPassword,
    email_confirm: true,
    user_metadata: {
      name: demoName,
      is_demo_store: true,
    },
  });

  if (createErr || !created.user) {
    throw Object.assign(
      new Error(createErr?.message || "Não foi possível criar a conta demonstrativa."),
      { status: 500 },
    );
  }

  await admin.from("profiles").upsert(
    {
      id: created.user.id,
      name: demoName,
      email: demoEmail,
      phone: null,
    },
    { onConflict: "id" },
  );

  return {
    ownerId: created.user.id,
    ownerEmail: demoEmail,
    ownerName: demoName,
    ownerPhone: null,
    isDemo: true,
    createdAuthUser: true,
    tempPassword: demoPassword,
  };
}
