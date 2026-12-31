// مؤثرات لعب قصيرة تُولّد عند الحاجة بعد تفاعل اللاعب.
function createGameSound(key) {
  let audio, bus;
  let enabled = true;
  try { enabled = localStorage.getItem(key) !== 'off'; } catch {}

  function unlock() {
    if (!enabled) return;
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      if (!audio) {
        audio = new Context();
        bus = audio.createGain();
        bus.gain.value = .66;
        bus.connect(audio.destination);
      }
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch {}
  }

  function sweep(start, end, duration, volume, delay = 0, waveform = 'sine') {
    const at = audio.currentTime + delay;
    const source = audio.createOscillator(), envelope = audio.createGain();
    source.type = waveform;
    source.frequency.setValueAtTime(start, at);
    source.frequency.exponentialRampToValueAtTime(end, at + duration);
    envelope.gain.setValueAtTime(.001, at);
    envelope.gain.exponentialRampToValueAtTime(volume, at + .009);
    envelope.gain.exponentialRampToValueAtTime(.001, at + duration);
    source.connect(envelope).connect(bus);
    source.start(at);
    source.stop(at + duration);
  }

  function texture(frequency, duration, volume, delay = 0) {
    const at = audio.currentTime + delay;
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 2;
    const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
    source.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    gain.gain.value = volume;
    source.connect(filter).connect(gain).connect(bus);
    source.start(at);
  }

  const effects = {
    tap() { sweep(500, 340, .052, .09); },
    lock() { sweep(740, 540, .11, .15); texture(2000, .07, .18); },
    open() { texture(1000, .26, .23); sweep(170, 410, .19, .11); },
    reveal() { texture(1600, .24, .28); sweep(350, 910, .19, .13, .06); },
    success() { sweep(540, 800, .16, .16); texture(2300, .10, .19, .075); },
    miss() { sweep(250, 110, .23, .16, 0, 'triangle'); },
    tick() { sweep(660, 720, .062, .094); },
    win() { texture(450, .34, .36); sweep(240, 850, .36, .19); texture(2100, .36, .25, .095); },
  };

  function play(name) {
    if (!enabled || audio?.state !== 'running' || document.hidden) return;
    try { effects[name]?.(); } catch {}
  }

  function label(button) {
    button.setAttribute('aria-pressed', String(!enabled));
    button.textContent = enabled ? 'كتم الصوت' : 'تشغيل الصوت';
  }

  const button = document.querySelector('[data-game-sound]');
  if (button) {
    label(button);
    button.addEventListener('click', () => {
      enabled = !enabled;
      try { localStorage.setItem(key, enabled ? 'on' : 'off'); } catch {}
      label(button);
      if (enabled) { unlock(); audio?.resume().then(() => play('tap')).catch(() => {}); }
    });
  }
  document.addEventListener('pointerdown', unlock, {passive: true});
  document.addEventListener('keydown', unlock);
  document.addEventListener('click', event => {
    const target = event.target instanceof Element && event.target.closest('button');
    if (target && !target.disabled && target !== button) play('tap');
  });
  return {play};
}
