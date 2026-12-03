import type { Lang } from "./types";

const LOCALE: Record<Lang, string> = { he: "he-IL", en: "en-US" };

export function canListen(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/** Listen once and resolve with every alternative the engine offers (empty if nothing was heard). */
export function listenOnce(lang: Lang): { promise: Promise<string[]>; stop: () => void } {
  const w = window as any;
  const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
  const rec = new Rec();
  rec.lang = LOCALE[lang];
  rec.maxAlternatives = 5;
  rec.interimResults = false;
  const promise = new Promise<string[]>((resolve) => {
    let out: string[] = [];
    rec.onresult = (e: any) => {
      out = Array.from(e.results[0] as ArrayLike<{ transcript: string }>).map((a) => a.transcript);
    };
    rec.onerror = () => resolve([]);
    rec.onend = () => resolve(out);
    try {
      rec.start();
    } catch {
      resolve([]);
    }
  });
  return { promise, stop: () => rec.abort() };
}

/**
 * Hebrew text without vowels does not say who is being spoken to: "שלך" reads
 * as shelkha (to a man) or shelakh (to a woman), and phone voices pick the
 * masculine. Everything spoken to the player is spoken to her, so the
 * second-person words get their feminine vowels before they reach the voice.
 * Only the spoken text changes; nothing on screen is vocalized.
 */
const TO_HER: Record<string, string> = {
  שלך: "שֶׁלָּךְ",
  לך: "לָךְ",
  אותך: "אוֹתָךְ",
  איתך: "אִתָּךְ",
  אתך: "אִתָּךְ",
  ממך: "מִמֵּךְ",
  בשבילך: "בִּשְׁבִילֵךְ",
  אלייך: "אֵלַיִךְ",
  אליך: "אֵלַיִךְ",
  עלייך: "עָלַיִךְ",
  עליך: "עָלַיִךְ",
  בך: "בָּךְ",
  בעלך: "בַּעְלֵךְ",
  אשתך: "אִשְׁתֵּךְ",
  נכדך: "נֶכְדֵּךְ",
  נכדתך: "נֶכְדָּתֵךְ",
  נכדייך: "נְכָדַיִךְ",
  נכדיך: "נְכָדַיִךְ",
  ילדייך: "יְלָדַיִךְ",
  ילדיך: "יְלָדַיִךְ",
  בנך: "בְּנֵךְ",
  בתך: "בִּתֵּךְ",
};
const TO_HER_RE = new RegExp(
  `(^|[^\u0590-\u05FF])(${Object.keys(TO_HER)
    .sort((a, b) => b.length - a.length)
    .join("|")})(?=$|[^\u0590-\u05FF])`,
  "g",
);

export function toHer(text: string): string {
  return text.replace(TO_HER_RE, (_, pre: string, word: string) => pre + TO_HER[word]);
}

let current: HTMLAudioElement | null = null;
let currentDone: (() => void) | null = null;

/** Silence everything this app is saying: a recording that is playing and any spoken line. */
export function stopSound() {
  if (typeof window === "undefined") return;
  if (current) {
    current.pause();
    currentDone?.();
  }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

export function speak(text: string, lang: Lang) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(lang === "he" ? toHer(text) : text);
  u.lang = LOCALE[lang];
  const prefix = lang === "he" ? ["he", "iw"] : ["en"];
  const voice = synth.getVoices().find((v) => prefix.some((p) => v.lang.toLowerCase().startsWith(p)));
  if (voice) u.voice = voice;
  u.rate = 0.9;
  synth.speak(u);
}

let ctx: AudioContext | null = null;

/** A soft two-note chime; deliberately quiet and warm, never a buzzer. */
export function chime() {
  try {
    ctx = ctx ?? new (window.AudioContext || (window as any).webkitAudioContext)();
    const now = ctx.currentTime;
    [523.25, 783.99].forEach((f, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0, now + i * 0.16);
      g.gain.linearRampToValueAtTime(0.12, now + i * 0.16 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 1.1);
      o.connect(g).connect(ctx!.destination);
      o.start(now + i * 0.16);
      o.stop(now + i * 0.16 + 1.2);
    });
  } catch {
    /* sound is optional */
  }
}

/** Play a recording. Only one plays at a time: a new one (or stopSound) ends the last. */
export function playBlob(blob: Blob): Promise<void> {
  stopSound();
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      if (current === a) {
        current = null;
        currentDone = null;
      }
      URL.revokeObjectURL(url);
      resolve();
    };
    current = a;
    currentDone = done;
    a.onended = done;
    a.onerror = done;
    a.play().catch(done);
  });
}
