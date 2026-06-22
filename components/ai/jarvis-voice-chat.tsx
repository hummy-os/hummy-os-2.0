"use client";

import { VoiceJarvisButton } from "@/components/ai/voice-jarvis-button";

type JarvisVoiceChatProps = {
  userId: string;
  companyId: string;
};

export function JarvisVoiceChat({ userId, companyId }: JarvisVoiceChatProps) {
  return (
    <VoiceJarvisButton
      userId={userId}
      companyId={companyId}
      sessionId="jarvis-voice"
    />
  );
}
