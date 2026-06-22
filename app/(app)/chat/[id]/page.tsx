import { requirePermission } from "@/lib/auth/context";
import { listAccessibleAgents } from "@/lib/agents/access";
import { ChatApp } from "../chat-app";

export const dynamic = "force-dynamic";
export const metadata = { title: "Chat IA · Hummy OS" };

export default async function ChatConversationPage({
  params,
}: {
  params: { id: string };
}) {
  const ctx = await requirePermission("chat:use");
  const agents = await listAccessibleAgents(ctx);
  return <ChatApp agents={agents} initialConversationId={params.id} />;
}
