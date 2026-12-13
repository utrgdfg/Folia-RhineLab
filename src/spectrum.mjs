// Folia supplies a mono Uint8Array. The upstream envelope expects 2 × 64 floats.
// Keep every FFT bin, including narrow peaks between the old sample positions.
export function fillBands(fft, samples) {
  for (let i=0;i<64;i++) {
    const start = Math.floor(i*fft.length/64)
    const end = Math.max(start+1, Math.floor((i+1)*fft.length/64))
    let peak=0
    for(let j=start;j<end;j++) if(fft[j]>peak) peak=fft[j]
    samples[i]=samples[i+64]=peak/255
  }
}
// Gentle, non-repeating synthetic playback pulse when the host tab exposes no public analyser.
export function fillPlaybackPulse(time, samples) {
  const beat = 0.5 + 0.5 * Math.sin(time * 2.15)
  const breath = 0.5 + 0.5 * Math.sin(time * 0.83 + 1.1)
  for (let i=0;i<64;i++) {
    let v
    if (i < 8) v = 0.16 + 0.22 * beat * (0.65 + 0.35 * Math.sin(time * 3.1 + i * 0.45))
    else if (i < 32) v = 0.12 + 0.17 * breath * (0.5 + 0.5 * Math.sin(time * 2.6 + i * 0.34))
    else v = 0.06 + 0.10 * (0.5 + 0.5 * Math.sin(time * 3.9 + i * 0.52)) * (0.6 + 0.4 * beat)
    samples[i] = samples[i+64] = v
  }
}
