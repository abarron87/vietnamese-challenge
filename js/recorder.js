/* Microphone recorder (MediaRecorder). Prefers AAC/MP4 so recordings made on an
 * iPhone play on a computer and the other way round. */
window.Recorder = (function () {
  'use strict';

  const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
  const supported = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);

  function pickType() {
    if (!MediaRecorder.isTypeSupported) return '';
    return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  }

  let rec = null, stream = null, chunks = [], startedAt = 0, by = '';

  return {
    supported,
    get recording() { return !!rec && rec.state === 'recording'; },
    // Who started the current recording ('today', or a Dialogue question id): one mic, one user.
    get by() { return this.recording ? by : ''; },
    elapsed() { return rec ? Date.now() - startedAt : 0; },

    async start(owner) {
      by = owner || '';
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const type = pickType();
      rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 64000 } : undefined);
      chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.start(1000); // gather data every second so nothing is lost if stopping is abrupt
      startedAt = Date.now();
    },

    // Resolves with { blob, mime, durationMs }.
    stop() {
      return new Promise((resolve) => {
        const r = rec;
        const durationMs = Date.now() - startedAt;
        r.onstop = () => {
          const mime = (r.mimeType || chunks[0]?.type || 'audio/mp4').split(';')[0];
          stream.getTracks().forEach((t) => t.stop()); // turn the mic indicator off
          rec = null; stream = null;
          resolve({ blob: new Blob(chunks, { type: mime }), mime, durationMs });
        };
        r.stop();
      });
    },

    cancel() {
      if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); }
      if (stream) stream.getTracks().forEach((t) => t.stop());
      rec = null; stream = null; chunks = [];
    },
  };
})();
