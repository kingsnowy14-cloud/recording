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
async function startCapture(config = {}) {
  await stopCapture();
  stopped = false;
  window.rec.diagnostic('isolated-capture-start', JSON.stringify({ fps: Math.max(1, Math.min(60, Number(config.fps) || 30)) }));
  try {
    const selected = await window.rec.source(config.sourceId);
    if (!selected || !selected.id) throw new Error('Aufnahmequelle wurde nicht gefunden.');
    window.rec.diagnostic('isolated-source-selected');
    const fps = Math.max(1, Math.min(60, Number(config.fps) || 30));
    window.rec.diagnostic('isolated-getusermedia-start');
    stream = await navigator.mediaDevices.getUserMedia({
      audio: config.systemAudio ? { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: selected.id } } : false,
      video: { cursor: 'never', mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: selected.id, maxFrameRate: fps } }
    });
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
