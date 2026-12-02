"use client";
import Link from "next/link";
import { usePro } from "@/components/pro-provider";
import { avisoPro } from "@/lib/pro";
export function ProAviso() {
  const pro = usePro();
  const aviso = avisoPro(pro?.acesso ?? null, pro?.agora);
  if (!aviso) return null;
  return <aside role="status" className="mb-6 rounded-xl border border-warning/40 bg-surface p-4 text-sm text-ink">
    <p>{aviso}</p><Link href="/pro" className="mt-2 inline-block font-semibold text-primary underline">Ver meu PRO e detalhes do período</Link>
    <p className="mt-1 text-xs text-muted">Aviso dentro do app. Cobrança e renovação automática ainda não estão disponíveis.</p>
  </aside>;
}
