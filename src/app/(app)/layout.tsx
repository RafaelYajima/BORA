"use client";

import { AuthProvider, useAuth } from "@/components/auth-provider";
import { ProProvider } from "@/components/pro-provider";
import { Shell } from "@/components/shell";

function AppShell({ children }: { children: React.ReactNode }) {
  const { perfil, email, userId } = useAuth();
  return (
    <ProProvider key={userId} usuarioId={userId}><Shell usuario={{ id: userId, nome: perfil.nome, tag: perfil.tag, foto: perfil.foto, email }}>
      {children}
    </Shell></ProProvider>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AppShell>{children}</AppShell>
    </AuthProvider>
  );
}
