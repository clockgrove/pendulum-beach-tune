function noise(context) {
  const buffer = context.createBuffer(1, context.sampleRate * 9, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

function rattle(context) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, rate * 7, rate);
  const samples = buffer.getChannelData(0);
  for (let t = 0; t < buffer.duration - 0.05; t += Math.random() * 0.024 + 0.002) {
    const start = Math.floor(t * rate);
    const pitch = (2 * Math.PI * (800 + Math.random() * 2800)) / rate;
    const decay = Math.exp(-1 / (rate * (0.002 + Math.random() * 0.006)));
    let amplitude = 0.2 + Math.random() * 0.6;
    for (let i = 0; amplitude > 0.002; i++) {
      samples[start + i] += amplitude * (Math.sin(i * pitch) + Math.random() - 0.5);
      amplitude *= decay;
    }
  }
  return buffer;
}

function ramp(param, target, now, duration) {
  const from = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(from, now);
  param.linearRampToValueAtTime(target, now + duration);
}

export function createBeachAudio(context) {
  const master = context.createGain();
  master.connect(context.destination);
  const air = noise(context);

  function voice(name, gain, frequency, rate) {
    const source = context.createBufferSource();
    const volume = context.createGain();
    const panner = context.createPanner();
    volume.gain.value = 0;
    panner.refDistance = 2;
    panner.rolloffFactor = 0.2;
    volume.connect(panner).connect(master);
    if (frequency) {
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = frequency;
      filter.Q.value = 0.75;
      source.buffer = air;
      source.playbackRate.value = rate;
      source.connect(filter).connect(volume);
    } else {
      source.buffer = rattle(context);
      source.connect(volume);
    }
    source.loop = true;
    source.start();
    return { name, gain, volume, panner };
  }

  const voices = [
    voice("break", 2.4, 105, 1),
    voice("wash", 0.2, 3700, 0.93),
    voice("pebbles", 0.32),
    voice("wind", 0.55, 430, 0.82),
  ];

  function update(sources, camera) {
    const now = context.currentTime;
    const { listener } = context;
    const { offshore, height, distance, yaw, pitch } = camera;
    // Mirror scene Z so the camera's right stays right in Web Audio's -Z view.
    listener.positionX.value = offshore;
    listener.positionY.value = height;
    listener.positionZ.value = -distance;
    listener.forwardX.value = Math.sin(yaw) * Math.cos(pitch);
    listener.forwardY.value = Math.sin(pitch);
    listener.forwardZ.value = -Math.cos(yaw) * Math.cos(pitch);
    listener.upX.value = -Math.sin(yaw) * Math.sin(pitch);
    listener.upY.value = Math.cos(pitch);
    listener.upZ.value = Math.cos(yaw) * Math.sin(pitch);
    for (const { name, gain, volume, panner } of voices) {
      const { x, y, z, level } = sources[name];
      ramp(panner.positionX, x, now, 0.04);
      ramp(panner.positionY, y, now, 0.04);
      ramp(panner.positionZ, -z, now, 0.04);
      ramp(volume.gain, gain * level, now, 0.06);
    }
  }

  function setMuted(muted) {
    ramp(master.gain, muted ? 0 : 1, context.currentTime, 0.01);
  }

  return { update, setMuted };
}
