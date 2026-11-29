export const SOUNDS = {
    login:        'sounds_interaction3/09_login.mp3',
    gameStart:    'sounds_interaction3/02_start.mp3',
    correct:      'sounds_interaction3/06_correct.mp3',
    wrong:        'sounds_interaction3/08_wrong.mp3',
    gameOver:     'sounds_interaction3/04_finished.mp3',
    outOfFrame:   'sounds_interaction3/07_outOfFrame.mp3',
    flip:         'sounds_interaction3/10_flip.mp3',
    back:         'sounds_interaction3/11_back.mp3',
} as const;

/**
 * Short one-shot sound effect.
 * If the browser blocks playback (no user interaction yet), the effect is skipped:
 * playing it later would no longer match the moment.
 */
export class SoundEffect {
    private readonly audio: HTMLAudioElement;
    private readonly cooldownMs: number;
    private lastPlayedAt = 0;

    constructor(src: string, volume = 1, cooldownMs = 0) {
        this.audio = new Audio(src);
        this.audio.preload = 'auto';
        this.audio.volume = Math.min(Math.max(volume, 0), 1);
        this.cooldownMs = cooldownMs;
    }

    play(): void {
        if (document.hidden) return;
        
        const now = performance.now();
        if (this.cooldownMs > 0 && now - this.lastPlayedAt < this.cooldownMs) {
            return; 
        }
        this.lastPlayedAt = now;

        this.audio.currentTime = 0;
        this.audio.play().catch(() => {});
    }
}

export const sfx = {
    login:      new SoundEffect(SOUNDS.login),
    gameStart:  new SoundEffect(SOUNDS.gameStart),
    correct:    new SoundEffect(SOUNDS.correct),
    wrong:      new SoundEffect(SOUNDS.wrong),
    gameOver:   new SoundEffect(SOUNDS.gameOver),
    // Spielt maximal alle 4 Sekunden, falls der Spieler länger außerhalb des Bildes steht:
    outOfFrame: new SoundEffect(SOUNDS.outOfFrame, 0.8, 4000), 
    flip:   new SoundEffect(SOUNDS.flip),
    back:   new SoundEffect(SOUNDS.back),
} as const;