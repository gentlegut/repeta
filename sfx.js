// sfx.js - Shared Smart Jump audio module for REPETA
// Author: gentlegut | License: MIT | https://github.com/gentlegut/repeta
const SMART_JUMP_SFX_URL = './smart-jump.mp3';
const DEFAULT_SFX_DELAY_MS = 350;
const MAX_SFX_DELAY_MS = 2000;

let audioCtx = null;
let decodedBuffer = null;
let bufferLoadPromise = null;
let fallbackAudio = null;
let htmlAudioUnlocked = false;
let unlockCancelled = false;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  return audioCtx;
}

function loadDecodedBuffer() {
  if (decodedBuffer) return Promise.resolve(decodedBuffer);
  if (bufferLoadPromise) return bufferLoadPromise;
  const ctx = getAudioContext();
  if (!ctx || typeof fetch !== 'function') return Promise.resolve(null);

  bufferLoadPromise = fetch(SMART_JUMP_SFX_URL)
    .then((res) => {
      if (!res.ok) throw new Error('SFX fetch failed');
      return res.arrayBuffer();
    })
    .then((buf) => ctx.decodeAudioData(buf))
    .then((decoded) => {
      decodedBuffer = decoded;
      return decoded;
    })
    .catch(() => null);

  return bufferLoadPromise;
}

function getFallbackAudio() {
  if (typeof Audio === 'undefined') return null;
  if (!fallbackAudio) {
    fallbackAudio = new Audio(SMART_JUMP_SFX_URL);
    fallbackAudio.preload = 'auto';
  }
  return fallbackAudio;
}

// Preload early so smart-jump.mp3 is cached and decoded before playback
getFallbackAudio();
if (typeof window !== 'undefined' && typeof fetch === 'function') {
  loadDecodedBuffer();
}

/**
 * Unlocks Web Audio (primary, reliable across iOS/Android async callbacks) and
 * HTMLAudioElement fallback inside a user gesture.
 */
export function unlockSmartJumpSfx() {
  const ctx = getAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => { });
      }
      // A 1-sample silent buffer unlocks iOS Safari Web Audio for subsequent async playback
      const silentBuffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = silentBuffer;
      source.connect(ctx.destination);
      source.start(0);
      loadDecodedBuffer();
    } catch {
      // Ignore Web Audio unlock errors
    }
  }

  const audio = getFallbackAudio();
  if (!audio || htmlAudioUnlocked) return;
  try {
    const prevMuted = audio.muted;
    unlockCancelled = false;
    audio.muted = true;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (!unlockCancelled) {
            audio.pause();
            audio.currentTime = 0;
          }
          audio.muted = prevMuted;
          htmlAudioUnlocked = true;
        })
        .catch(() => {
          audio.muted = prevMuted;
        });
    } else {
      audio.pause();
      audio.currentTime = 0;
      audio.muted = prevMuted;
      htmlAudioUnlocked = true;
    }
  } catch {
    // Ignore HTMLAudio unlock errors
  }
}

/**
 * Plays the cached smart-jump sound effect and returns the recommended delay
 * in milliseconds before starting TTS so speech does not overlap the SFX.
 */
export function playSmartJumpSfx() {
  const ctx = getAudioContext();
  if (ctx && decodedBuffer) {
    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => { });
      }
      const source = ctx.createBufferSource();
      source.buffer = decodedBuffer;
      source.connect(ctx.destination);
      source.start(0);
      return Math.min(MAX_SFX_DELAY_MS, Math.ceil(decodedBuffer.duration * 1000) + 50);
    } catch {
      // Fall through to HTMLAudioElement fallback
    }
  }

  const audio = getFallbackAudio();
  if (!audio) return 0;
  try {
    unlockCancelled = true;
    audio.muted = false;
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => { });
    }
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      return Math.min(MAX_SFX_DELAY_MS, Math.ceil(audio.duration * 1000) + 50);
    }
    return DEFAULT_SFX_DELAY_MS;
  } catch {
    return 0;
  }
}
