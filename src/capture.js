'use strict';
let stream = null;
let peer = null;
let stopped = true;
let pendingCandidates = [];
function signal(payload) { try { window.rec.captureSignal(payload); } catch (_) {} }
async function stopCapture() {
  stopped = true;
  if (peer) { try { peer.close(); } catch (_) {} peer = null; }
  if (stream) { stream.getTracks().forEach(track => { try { track.stop(); } catch (_) {} }); stream = null; }
  pendingCandidates = [];
  signal({ type: 'stopped' });
}
async function acquireVideoStream(sourceId, fps) {
  const selected = await window.rec.source(sourceId);
  window.rec.diagnostic('isolated-legacy-capture-request', JSON.stringify({ fps: Math.min(fps, 30) }));
  const videoStream = await navigator.mediaDevices.getUserMedia({
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: selected.id,
        maxFrameRate: Math.min(fps, 30)
      }
    },
    audio: false
  });
  const track = videoStream.getVideoTracks()[0];
  if (!track) {
    videoStream.getTracks().forEach(item => item.stop());
    throw new Error('Windows hat keinen Bildschirm-Videostream bereitgestellt.');
  }
  try { await track.applyConstraints({ frameRate: { max: Math.min(fps, 30) } }); } catch (_) {}
  return videoStream;
}
async function switchCapture(config = {}) {
  if (stopped || !peer || !stream) return { switched: false };
  const fps = Math.max(1, Math.min(60, Number(config.fps) || 30));
  const nextStream = await acquireVideoStream(config.sourceId, fps);
  const nextTrack = nextStream.getVideoTracks()[0];
  const sender = peer.getSenders().find(item => item.track?.kind === 'video');
  if (!nextTrack || !sender) { nextStream.getTracks().forEach(t => t.stop()); throw new Error('Videoverbindung oder Aufnahmefenster nicht verfügbar.'); }
  await sender.replaceTrack(nextTrack);
  stream.getVideoTracks().forEach(track => { stream.removeTrack(track); try { track.stop(); } catch (_) {} });
  stream.addTrack(nextTrack);
  window.rec.diagnostic('isolated-window-switched', JSON.stringify({ fps }));
  signal({ type: 'window-switched', sourceId: config.sourceId });
  return { switched: true };
}
async function startCapture(config = {}) {
  await stopCapture();
  stopped = false;
  window.rec.diagnostic('isolated-capture-start', JSON.stringify({ fps: Math.max(1, Math.min(60, Number(config.fps) || 30)) }));
  try {
    await window.rec.source(config.sourceId);
    window.rec.diagnostic('isolated-source-selected');
    const fps = Math.max(1, Math.min(60, Number(config.fps) || 30));
    window.rec.diagnostic('isolated-getdisplaymedia-start');
    stream = await acquireVideoStream(config.sourceId, fps);
    if (config.systemAudio) {
      try {
        const selected = await window.rec.source(config.sourceId);
        const audioStream = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: selected.id } }, video: false });
        audioStream.getAudioTracks().forEach(track => stream.addTrack(track));
      } catch (audioError) {
        window.rec.diagnostic('isolated-system-audio-unavailable', audioError?.message || String(audioError));
      }
    }
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error('Windows hat keinen Bildschirm-Videostream bereitgestellt.');
    window.rec.diagnostic('isolated-stream-ready', JSON.stringify({ settings: track.getSettings?.(), audioTracks: stream.getAudioTracks().length }));
    track.addEventListener('ended', () => {
      if (!stopped) { window.rec.diagnostic('isolated-video-track-ended'); signal({ type: 'error', message: 'Der Bildschirm-Videostream wurde unerwartet beendet.' }); }
    }, { once: true });
    peer = new RTCPeerConnection({ iceServers: [] });
    peer.onicecandidate = event => { if (event.candidate && !stopped) signal({ type: 'ice', candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate }); };
    peer.onconnectionstatechange = () => {
      if (peer && peer.connectionState === 'failed' && !stopped) signal({ type: 'error', message: 'Die Verbindung zum Aufnahmefenster ist fehlgeschlagen.' });
    };
    stream.getTracks().forEach(item => peer.addTrack(item, stream));
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    window.rec.diagnostic('isolated-offer-created');
    signal({ type: 'offer', sdp: { type: peer.localDescription.type, sdp: peer.localDescription.sdp } });
  } catch (error) {
    window.rec.diagnostic('isolated-capture-failed', JSON.stringify({ name: error?.name, message: error?.message }));
    signal({ type: 'error', message: error?.message || String(error), name: error?.name || 'Error' });
    await stopCapture();
  }
}
window.rec.on('capture:command', message => {
  if (message?.action === 'switch') { switchCapture(message).catch(error => signal({ type: 'error', message: error?.message || String(error), name: error?.name || 'Error' })); return; }
  if (message?.action === 'start') startCapture(message);
  else if (message?.action === 'stop') stopCapture();
});
window.rec.on('capture:signal', async message => {
  if (!peer || !message) return;
  try {
    if (message.type === 'answer') {
      await peer.setRemoteDescription(new RTCSessionDescription(message.sdp));
      const queued = pendingCandidates; pendingCandidates = [];
      for (const candidate of queued) await peer.addIceCandidate(new RTCIceCandidate(candidate));
    } else if (message.type === 'ice' && message.candidate) {
      if (!peer.remoteDescription) pendingCandidates.push(message.candidate);
      else await peer.addIceCandidate(new RTCIceCandidate(message.candidate));
    } else if (message.type === 'stop') {
      await stopCapture();
    }
  } catch (error) {
    signal({ type: 'error', message: error?.message || String(error), name: error?.name || 'Error' });
  }
});

window.rec.diagnostic('capture-process-ready');
window.rec.captureSignal({ type: 'ready' });
