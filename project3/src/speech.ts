import { createModel, type Model, type KaldiRecognizer } from 'vosk-browser';
import type { RecognizerMessage } from 'vosk-browser/dist/interfaces';

export type VoiceCommand = 'einloggen' | 'zurückdrehen';

let model: Model | null = null;
let recognizer: KaldiRecognizer | null = null;
let audioContext: AudioContext | null = null;
let mediaStream: MediaStream | null = null;

let lastTriggerTime = 0;
const COOLDOWN_MS = 1500;

const COMMANDS: readonly VoiceCommand[] = ['einloggen', 'zurückdrehen'];

const MIN_CONFIDENCE = 0.9;

// Füllwörter: Kennt die Grammatik nur die Kommandos, MUSS Vosk jedes Geräusch
// auf eines davon abbilden ("zurück" → "zurückdrehen"). Ähnlich klingende Wörter
// geben ihm eine Alternative; sie lösen nichts aus. Wörter, die das Modell
// nicht kennt, ignoriert Vosk mit einer Warnung in der Konsole.
const DISTRACTORS = [
  'zurück', 'drehen', 'umdrehen', 'zurücklegen', 'zurückgehen', 'zurückziehen',
  'drücken', 'stehen', 'gehen', 'sehen', 'drehe', 'eingang', 'einladen',
  'eins', 'ein', 'nein', 'ja', 'okay', 'noch', 'doch', 'nicht', 'mal',
  'und', 'das', 'die', 'der', 'ist', 'ich', 'du', 'karte', 'machen',
];

// --- Noise Gate -------------------------------------------------------------
// In einer lauten Umgebung gibt es nie echte Stille, also wird Vosk nie fertig.
// Das Gate misst laufend den Grundpegel des Raums und lässt nur Audio durch,
// das deutlich lauter ist (die Person direkt am Mikrofon). Alles andere wird
// zu Stille.

// 2048 Samples bei 16 kHz = 128 ms pro Block
const CHUNK_SIZE = 2048;
// Um wie viel lauter als der Raum muss es sein? 3 ≈ +10 dB
const GATE_FACTOR = 3;
// Untergrenze, damit in einem sehr stillen Raum nicht jedes Rascheln öffnet
const MIN_LEVEL = 0.01;
// So lange bleibt das Gate nach dem letzten lauten Block offen (Wortenden)
const HANGOVER_MS = 300;
// Längere Äußerungen sind kein Kommando: Ergebnis erzwingen und neu anfangen
const MAX_UTTERANCE_MS = 2500;
// Wie schnell sich der Grundpegel an einen lauter werdenden Raum anpasst
const FLOOR_RISE = 0.02;

/** Gibt zurück, was an Vosk geht, und ob das Ergebnis erzwungen werden soll */
function createNoiseGate(sampleRate: number) {
  const chunkMs = (CHUNK_SIZE / sampleRate) * 1000;
  let noiseFloor = MIN_LEVEL / GATE_FACTOR;
  let previous: Float32Array | null = null;
  let openMs = 0;
  let quietMs = Infinity;

  return (chunk: Float32Array): { audio: Float32Array[]; forceFinal: boolean } => {
    let sum = 0;
    for (const sample of chunk) sum += sample * sample;
    const level = Math.sqrt(sum / chunk.length);

    const loud = level > Math.max(noiseFloor * GATE_FACTOR, MIN_LEVEL);
    const wasOpen = quietMs < HANGOVER_MS;

    if (loud) {
      quietMs = 0;
    } else {
      quietMs += chunkMs;
      // Grundpegel nur außerhalb von Sprache nachführen: sinkt sofort, steigt langsam
      noiseFloor = level < noiseFloor ? level : noiseFloor + (level - noiseFloor) * FLOOR_RISE;
    }
    const isOpen = quietMs < HANGOVER_MS;

    let audio: Float32Array[];
    if (isOpen && !wasOpen && previous) {
      // Beim Öffnen den vorigen Block mitschicken, sonst fehlt der Wortanfang
      audio = [previous, chunk];
    } else {
      audio = [isOpen ? chunk : new Float32Array(chunk.length)];
    }
    previous = chunk;

    openMs = isOpen ? openMs + chunkMs : 0;
    const forceFinal = openMs > MAX_UTTERANCE_MS;
    if (forceFinal) openMs = 0;

    return { audio, forceFinal };
  };
}

export async function startVoiceCommands(
  onCommandDetected: (command: VoiceCommand) => void
): Promise<void> {
  // Bei einer neuen Runde den alten Recognizer und das Mikrofon schließen,
  // sonst laufen mehrere Erkenner parallel und lösen doppelt aus.
  await stopVoiceCommands();

  if (!model) {
    model = await createModel('/models/vosk-model-small-de-0.15.zip');
  }

  // 2. Recognizer mit Grammatik aus Kommandos + Füllwörtern erstellen
  const grammar = JSON.stringify([...COMMANDS, ...DISTRACTORS, '[unk]']);
  recognizer = new model.KaldiRecognizer(16000, grammar);
  recognizer.setWords(true);

  // 3. Nur Endergebnisse auswerten: Teilergebnisse ("partialresult") sind
  // unsichere Zwischenstände ohne Konfidenz und lösen deshalb oft falsch aus.
  // Ausgelöst wird nur, wenn die Äußerung genau aus einem Kommandowort besteht
  // und Vosk sich sicher genug ist. "das ist möglich" oder Rauschen + Wort zählen nicht.
  recognizer.on('result', (message: RecognizerMessage) => {
    if (message.event !== 'result') return;
    const words = message.result.result ?? [];
    if (words.length === 0) return;
    console.debug('Vosk:', words.map((w) => `${w.word} (${w.conf.toFixed(2)})`).join(' '));

    if (words.length !== 1) return;
    const [{ word, conf }] = words;
    const command = COMMANDS.find((c) => c === word);
    if (!command || conf < MIN_CONFIDENCE) return;

    const now = Date.now();
    if (now - lastTriggerTime < COOLDOWN_MS) return;
    lastTriggerTime = now;
    onCommandDetected(command);
  });

  // 4. Mikrofon mit Störgeräusch-Filter anfordern
  mediaStream = await navigator.mediaDevices.getUserMedia({
    video: false,
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      // Aus: Die automatische Verstärkung zieht in leisen Momenten das
      // Hintergrundrauschen hoch und macht so das Noise Gate unten unbrauchbar.
      autoGainControl: false,
      channelCount: 1,
      sampleRate: 16000,
    },
  });

  // 5. Audio-Stream über ein Noise Gate an Vosk weiterleiten
  audioContext = new AudioContext({ sampleRate: 16000 });
  const source = audioContext.createMediaStreamSource(mediaStream);
  const sampleRate = audioContext.sampleRate;
  const gate = createNoiseGate(sampleRate);

  const recognizerNode = audioContext.createScriptProcessor(CHUNK_SIZE, 1, 1);
  recognizerNode.onaudioprocess = (event: AudioProcessingEvent) => {
    if (!recognizer) return;
    try {
      const chunk = new Float32Array(event.inputBuffer.getChannelData(0));
      const { audio, forceFinal } = gate(chunk);
      // Unter der Schwelle bekommt Vosk echte Stille. Damit erkennt es das
      // Ende eines Worts auch bei dauerhaftem Museumslärm.
      for (const part of audio) recognizer.acceptWaveformFloat(part, sampleRate);
      if (forceFinal) recognizer.retrieveFinalResult();
    } catch (error) {
      console.error('Vosk Audio-Fehler:', error);
    }
  };

  source.connect(recognizerNode);
  recognizerNode.connect(audioContext.destination);
}

export async function stopVoiceCommands(): Promise<void> {
  if (recognizer) {
    recognizer.remove();
    recognizer = null;
  }
  if (audioContext) {
    await audioContext.close();
    audioContext = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }
}