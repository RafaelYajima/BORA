"use client";

import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente do navegador. Usamos o @supabase/supabase-js puro (sessão em
 * localStorage) em vez do @supabase/ssr: o preview roda em iframe e cookies
 * de terceiros podem ser bloqueados, o que faria a sessão "sumir" entre
 * navegações e derrubar o usuário para o login.
 */
let cliente: SupabaseClient | undefined;

export function createClient() {
  if (cliente) return cliente;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Configure as variáveis públicas do Supabase para usar o app.");
  cliente = createSupabaseClient(
    url,
    key,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    },
  );
  return cliente;
}
