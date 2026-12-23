/** Map a spoken emotion name onto ElevenLabs voice_settings. */

export function voiceSettingsForEmotion(emotion?: string | null): {
  stability: number;
  similarity_boost: number;
  style: number;
  use_speaker_boost: boolean;
} {
  const e = String(emotion || "neutral").toLowerCase();
  const presets: Record<
    string,
    { stability: number; similarity_boost: number; style: number }
  > = {
    happy: { stability: 0.42, similarity_boost: 0.78, style: 0.22 },
    excited: { stability: 0.3, similarity_boost: 0.75, style: 0.42 },
    surprised: { stability: 0.35, similarity_boost: 0.74, style: 0.35 },
    sad: { stability: 0.55, similarity_boost: 0.8, style: 0.12 },
    concerned: { stability: 0.46, similarity_boost: 0.8, style: 0.14 },
    angry: { stability: 0.38, similarity_boost: 0.72, style: 0.36 },
    serious: { stability: 0.52, similarity_boost: 0.78, style: 0.1 },
    neutral: { stability: 0.45, similarity_boost: 0.75, style: 0.15 },
    proud: { stability: 0.4, similarity_boost: 0.76, style: 0.28 },
    playful: { stability: 0.36, similarity_boost: 0.74, style: 0.32 },
  };
  const base = presets[e] || presets.neutral;
  return { ...base, use_speaker_boost: true };
}
