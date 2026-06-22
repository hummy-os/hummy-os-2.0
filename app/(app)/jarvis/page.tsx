import dynamicLib from "next/dynamic";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/context";
import { LoadingState } from "@/components/ui/states";

const JarvisVoiceChat = dynamicLib(
  () =>
    import("@/components/ai/jarvis-voice-chat").then((m) => ({
      default: m.JarvisVoiceChat,
    })),
  { ssr: false, loading: () => <LoadingState label="Carregando Jarvis..." /> },
);

export const dynamic = "force-dynamic";
export const metadata = { title: "Jarvis · Hummy OS" };

export default async function JarvisPage() {
  const ctx = await requirePermission("jarvis:use");

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-[#030712]">
      <Link
        href="/dashboard"
        className="absolute left-4 top-4 z-50 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs uppercase tracking-[0.18em] text-slate-300 backdrop-blur transition hover:border-cyan-300/40 hover:text-cyan-100 sm:left-6 sm:top-6"
      >
        Sair
      </Link>
      <JarvisVoiceChat
        userId={ctx.user.id}
        companyId={ctx.organization.id}
      />
    </div>
  );
}
