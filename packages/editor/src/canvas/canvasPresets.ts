import type { CanvasClipParams } from "../project/types";
import { defaultCanvasParams } from "./compileCanvasCode";

export type CanvasPreset = {
  id: string;
  name: string;
  category: string;
  description: string;
  defaultDurationMs: number;
  blendMode?: "normal" | "screen" | "overlay";
  params: CanvasClipParams["params"];
  code: string;
};

/** Seeded procedural overlays (CanvasFlow-inspired). */
export const CANVAS_PRESETS: CanvasPreset[] = [
  {
    id: "tactical_hud",
    name: "Tactical HUD",
    category: "HUD",
    description: "Targeting reticle with rotating ring and telemetry",
    defaultDurationMs: 5000,
    blendMode: "screen",
    params: defaultCanvasParams({
      text: "LOCK",
      color: "#22d3ee",
      speed: 1,
      intensity: 1,
      scale: 1,
    }),
    code: `
const tm = t * (p.speed || 1);
const cx = w * 0.5, cy = h * 0.5;
const s = Math.min(w, h) * 0.22 * (p.scale || 1);
ctx.save();
ctx.globalAlpha *= utils.fade * 0.95;
ctx.strokeStyle = utils.hexToRgba(p.color, 0.85 * (p.intensity || 1));
ctx.lineWidth = Math.max(1.5, s * 0.035);
ctx.beginPath();
ctx.arc(cx, cy, s, 0, Math.PI * 2);
ctx.stroke();
ctx.beginPath();
ctx.arc(cx, cy, s * 0.72, tm, tm + Math.PI * 1.2);
ctx.stroke();
ctx.beginPath();
ctx.moveTo(cx - s * 1.15, cy); ctx.lineTo(cx - s * 0.55, cy);
ctx.moveTo(cx + s * 0.55, cy); ctx.lineTo(cx + s * 1.15, cy);
ctx.moveTo(cx, cy - s * 1.15); ctx.lineTo(cx, cy - s * 0.55);
ctx.moveTo(cx, cy + s * 0.55); ctx.lineTo(cx, cy + s * 1.15);
ctx.stroke();
ctx.fillStyle = utils.hexToRgba(p.color, 0.9);
ctx.font = "600 " + Math.round(s * 0.22) + "px ui-monospace, monospace";
ctx.textAlign = "center";
ctx.fillText(String(p.text || "LOCK"), cx, cy + s * 1.45);
ctx.font = "500 " + Math.round(s * 0.14) + "px ui-monospace, monospace";
ctx.fillStyle = utils.hexToRgba(p.color, 0.65);
const alt = Math.floor(1200 + utils.noise(tm * 0.4) * 80);
ctx.fillText("ALT " + alt + "m", cx, cy + s * 1.7);
ctx.restore();
`,
  },
  {
    id: "kinetic_lower_third",
    name: "Kinetic Lower-Third",
    category: "Broadcast",
    description: "Sliding accent bar with headline label",
    defaultDurationMs: 4000,
    blendMode: "normal",
    params: defaultCanvasParams({
      text: "BREAKING",
      color: "#f472b6",
      speed: 1,
      intensity: 1,
      scale: 1,
    }),
    code: `
const tm = utils.localT * (p.speed || 1);
const enter = utils.easeOutCubic(utils.clamp(tm / 0.45, 0, 1));
const barH = Math.min(h, w) * 0.09 * (p.scale || 1);
const y = h * 0.78;
const x = w * 0.06 + (1 - enter) * w * 0.25;
const bw = w * 0.55 * enter;
ctx.save();
ctx.globalAlpha *= utils.fade;
ctx.fillStyle = utils.hexToRgba("#0f172a", 0.72 * (p.intensity || 1));
utils.roundRect(ctx, x, y, bw, barH, barH * 0.2);
ctx.fill();
ctx.fillStyle = p.color || "#f472b6";
utils.roundRect(ctx, x, y, Math.max(4, barH * 0.18), barH, 2);
ctx.fill();
ctx.fillStyle = "#fff";
ctx.font = "700 " + Math.round(barH * 0.42) + "px system-ui, sans-serif";
ctx.textBaseline = "middle";
ctx.fillText(String(p.text || "TITLE"), x + barH * 0.45, y + barH * 0.52);
ctx.restore();
`,
  },
  {
    id: "spectrum_halo",
    name: "Spectrum Halo",
    category: "VFX",
    description: "Pulsing radial bars around frame center",
    defaultDurationMs: 5000,
    blendMode: "screen",
    params: defaultCanvasParams({
      text: "",
      color: "#a78bfa",
      speed: 1.2,
      intensity: 1.1,
      scale: 1,
    }),
    code: `
const tm = t * (p.speed || 1);
const cx = w / 2, cy = h / 2;
const r0 = Math.min(w, h) * 0.18 * (p.scale || 1);
const bars = 36;
ctx.save();
ctx.globalAlpha *= utils.fade * 0.9;
for (let i = 0; i < bars; i++) {
  const a = (i / bars) * Math.PI * 2 + tm * 0.4;
  const amp = 0.35 + utils.noise(i * 0.3, tm * 2) * 0.9 * (p.intensity || 1);
  const len = r0 * (0.35 + amp * utils.beat(tm, 110));
  const x0 = cx + Math.cos(a) * r0;
  const y0 = cy + Math.sin(a) * r0;
  const x1 = cx + Math.cos(a) * (r0 + len);
  const y1 = cy + Math.sin(a) * (r0 + len);
  ctx.strokeStyle = utils.hexToRgba(p.color, 0.35 + amp * 0.45);
  ctx.lineWidth = Math.max(2, r0 * 0.04);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}
ctx.restore();
`,
  },
  {
    id: "vhs_camcorder",
    name: "VHS Overlay",
    category: "Retro",
    description: "REC badge, timestamp, and scanline veil",
    defaultDurationMs: 6000,
    blendMode: "overlay",
    params: defaultCanvasParams({
      text: "REC",
      color: "#ef4444",
      speed: 1,
      intensity: 0.7,
      scale: 1,
    }),
    code: `
const tm = t * (p.speed || 1);
ctx.save();
ctx.globalAlpha *= utils.fade;
const pad = Math.min(w, h) * 0.04 * (p.scale || 1);
ctx.fillStyle = utils.hexToRgba(p.color, 0.9);
const blink = Math.floor(tm * 2) % 2 === 0;
if (blink) {
  ctx.beginPath();
  ctx.arc(pad + 10, pad + 12, 6, 0, Math.PI * 2);
  ctx.fill();
}
ctx.fillStyle = "#fff";
ctx.font = "700 " + Math.round(pad * 0.9) + "px ui-monospace, monospace";
ctx.fillText(String(p.text || "REC"), pad + 24, pad + 18);
ctx.font = "500 " + Math.round(pad * 0.7) + "px ui-monospace, monospace";
ctx.fillStyle = utils.hexToRgba("#e2e8f0", 0.85);
const mm = String(Math.floor(tm / 60)).padStart(2, "0");
const ss = String(Math.floor(tm % 60)).padStart(2, "0");
ctx.fillText(mm + ":" + ss + ":00", w - pad - 110, pad + 18);
ctx.globalAlpha *= 0.12 * (p.intensity || 1);
ctx.fillStyle = "#000";
for (let y = 0; y < h; y += 3) {
  ctx.fillRect(0, y, w, 1);
}
ctx.restore();
`,
  },
];

export function findCanvasPreset(id: string): CanvasPreset | undefined {
  return CANVAS_PRESETS.find((p) => p.id === id);
}

export function canvasPresetToClipParams(preset: CanvasPreset): CanvasClipParams {
  return {
    name: preset.name,
    category: preset.category,
    code: preset.code.trim(),
    params: { ...preset.params },
    presetId: preset.id,
    runtimeError: null,
  };
}
