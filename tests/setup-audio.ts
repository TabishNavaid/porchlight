/**
 * Node has no Web Audio. The polyfill installs a real (Rust) implementation of
 * AudioContext and OfflineAudioContext on globalThis, so Tone.js renders in
 * tests exactly as it does in a browser.
 */
import "node-web-audio-api/polyfill.js";
