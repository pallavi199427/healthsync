import { useState, useEffect, useRef } from 'react';
import { PreCallCheckResult, NetworkQuality } from '../../types/telecall';
import { performPreCallCheck } from '../../services/telecallService';
import { WebRTCService } from '../../services/webrtcService';
import { logger } from '../../utils/logger';
import './PreCallCheck.css';

interface PreCallCheckProps {
  onProceed: (callDurationSeconds: number, previewStream?: MediaStream, webrtcService?: WebRTCService) => void;
  onCancel: () => void;
}

type DiagStep = 'camera' | 'microphone' | 'network' | 'done';

function IconCheck() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="icon">
      <path fillRule="evenodd" d="M16.707 5.293a1 1 0 00-1.414 0L8 12.586 4.707 9.293a1 1 0 00-1.414 1.414l4 4a1 1 0 001.414 0l8-8a1 1 0 000-1.414z" clipRule="evenodd" />
    </svg>
  );
}

function IconX() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="icon">
      <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
    </svg>
  );
}

function IconVolume() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="icon">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    </svg>
  );
}

function IconRefresh() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="icon">
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
  );
}

function IconCamera() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ width: 32, height: 32 }}>
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

function IconShield() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ width: 36, height: 36 }}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

// ─── Mic level meter ──────────────────────────────────────────────────────────

function MicLevelMeter({ stream }: { stream: MediaStream | null }) {
  const [level, setLevel] = useState(0);
  const animRef = useRef<number>(0);
  const ctxRef  = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!stream) return;
    try {
      const ctx      = new AudioContext();
      const source   = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      ctxRef.current = ctx;
      const buf = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(buf);
        setLevel(Math.min(100, (buf.reduce((s, v) => s + v, 0) / buf.length / 128) * 100));
        animRef.current = requestAnimationFrame(tick);
      };
      animRef.current = requestAnimationFrame(tick);
    } catch { /* unavailable */ }
    return () => { cancelAnimationFrame(animRef.current); ctxRef.current?.close(); };
  }, [stream]);

  return (
    <div className="mic-meter">
      {Array.from({ length: 16 }).map((_, i) => {
        const active = level > (i / 16) * 100;
        const color  = i < 10 ? '#22c55e' : i < 13 ? '#f59e0b' : '#ef4444';
        return <div key={i} className="mic-bar" style={{ background: active ? color : '#e5e7eb' }} />;
      })}
    </div>
  );
}

function playTestTone() {
  try {
    const ctx  = new AudioContext();
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.start(); osc.stop(ctx.currentTime + 0.6);
    osc.onended = () => ctx.close();
  } catch { /* unavailable */ }
}

// ─── Main component ───────────────────────────────────────────────────────────

function PreCallCheck({ onProceed, onCancel }: PreCallCheckProps) {
  const [checkResult, setCheckResult]     = useState<PreCallCheckResult | null>(null);
  const [diagStep, setDiagStep]           = useState<DiagStep>('camera');
  const [checking, setChecking]           = useState(true);
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [pingMs, setPingMs]               = useState<number | null>(null);
  const [speakerTested, setSpeakerTested] = useState(false);

  const videoRef         = useRef<HTMLVideoElement>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);
  const [webrtcService]  = useState(() => new WebRTCService());

  const videoCallbackRef = (el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && previewStreamRef.current) {
      el.srcObject = previewStreamRef.current;
      el.play().catch(() => {});
    }
  };

  useEffect(() => {
    runPreCallCheck();
    const t = setTimeout(() => webrtcService.preWarm().catch((err) => console.warn('WebRTC pre-warm failed:', err)), 500);
    return () => {
      clearTimeout(t);
      previewStreamRef.current?.getTracks().forEach(tk => tk.stop());
      previewStreamRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (videoRef.current && previewStream) {
      videoRef.current.srcObject = previewStream;
      videoRef.current.play().catch(() => {});
    }
  }, [previewStream]);

  const runPreCallCheck = async () => {
    setChecking(true);
    setCheckResult(null);
    setPingMs(null);
    setDiagStep('camera');

    try {
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        previewStreamRef.current = stream;
        setPreviewStream(stream);
        if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play().catch(() => {}); }
      } catch { /* denied */ }

      setDiagStep('microphone');
      await new Promise(r => setTimeout(r, 250));

      setDiagStep('network');
      let ticker = 0;
      const iv = setInterval(() => { ticker += 7; setPingMs(ticker); }, 30);
      const result = await performPreCallCheck(stream ?? undefined);
      clearInterval(iv);
      setPingMs(result.network.latency ? Math.round(result.network.latency) : null);
      setCheckResult(result);
      setDiagStep('done');
    } catch (err) {
      logger.error('Pre-call check failed:', err);
      setDiagStep('done');
    } finally {
      setChecking(false);
    }
  };

  const handleProceed = () => {
    previewStreamRef.current = null;
    onProceed(600, previewStream || undefined, webrtcService);
  };

  const canProceed     = !!(checkResult?.camera.available && checkResult?.microphone.available);
  const networkQuality = checkResult?.network.quality ?? 'unknown';
  const networkColor   = networkQuality === 'excellent' ? '#16a34a' : networkQuality === 'good' ? '#2563eb' : networkQuality === 'fair' ? '#d97706' : networkQuality === 'poor' ? '#dc2626' : '#9ca3af';
  const networkBg      = networkQuality === 'excellent' ? '#f0fdf4' : networkQuality === 'good' ? '#eff6ff' : networkQuality === 'fair' ? '#fffbeb' : networkQuality === 'poor' ? '#fef2f2' : '#f9fafb';

  const permissionDenied = checkResult && (!checkResult.camera.available || !checkResult.microphone.available);

  // ── Checking state ─────────────────────────────────────────────────────────
  if (checking) {
    const steps: DiagStep[] = ['camera', 'microphone', 'network'];
    const curIdx = steps.indexOf(diagStep as DiagStep);
    const labels = ['Camera', 'Microphone', 'Network'];
    return (
      <div className="pcc-page">
        <div className="pcc-card pcc-card--checking">
          <div className="pcc-checking-icon">
            <div className="pcc-pulse-ring" />
            <IconCamera />
          </div>
          <h2 className="pcc-checking-title">Setting up your devices</h2>
          <p className="pcc-checking-sub">
            {diagStep === 'network' && pingMs !== null ? `Measuring network latency — ${pingMs} ms` : `Checking ${labels[Math.max(0, curIdx)]}…`}
          </p>
          <div className="pcc-steps-track">
            {steps.map((s, i) => (
              <div key={s} className="pcc-step">
                <div className={`pcc-step-node ${i < curIdx ? 'done' : i === curIdx ? 'active' : 'pending'}`}>
                  {i < curIdx ? <IconCheck /> : <span>{i + 1}</span>}
                </div>
                <span className={`pcc-step-label ${i === curIdx ? 'active' : ''}`}>{labels[i]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ── Permission denied state ────────────────────────────────────────────────
  if (permissionDenied) {
    return (
      <div className="pcc-page">
        <div className="pcc-card pcc-card--denied">
          <div className="pcc-denied-icon"><IconShield /></div>
          <h2 className="pcc-denied-title">Permission required</h2>
          <p className="pcc-denied-sub">
            {!checkResult!.camera.available && !checkResult!.microphone.available
              ? 'Camera and microphone access was blocked.'
              : !checkResult!.camera.available
              ? 'Camera access was blocked.'
              : 'Microphone access was blocked.'}
          </p>

          <div className="pcc-denied-steps">
            <div className="pcc-denied-step">
              <div className="pcc-denied-step-num">1</div>
              <span>Click the <strong>lock</strong> or <strong>camera</strong> icon in your browser's address bar</span>
            </div>
            <div className="pcc-denied-step">
              <div className="pcc-denied-step-num">2</div>
              <span>Set <strong>Camera</strong> and <strong>Microphone</strong> to <strong>Allow</strong></span>
            </div>
            <div className="pcc-denied-step">
              <div className="pcc-denied-step-num">3</div>
              <span>Click <strong>Retry</strong> below</span>
            </div>
          </div>

          <div className="pcc-denied-actions">
            <button className="pcc-btn-ghost" onClick={onCancel}>Cancel</button>
            <button className="pcc-btn-primary" onClick={runPreCallCheck}><IconRefresh />Retry</button>
          </div>
        </div>
      </div>
    );
  }

  // ── Ready state ────────────────────────────────────────────────────────────
  return (
    <div className="pcc-page">
      <div className="pcc-card">

        <div className="pcc-ready-header">
          <h2 className="pcc-ready-title">Ready to join?</h2>
          <p className="pcc-ready-sub">Your camera and audio look good</p>
        </div>

        <div className="pcc-body">

          {/* Left: camera preview */}
          <div className="pcc-preview-col">
            <div className="pcc-video-wrap">
              <video ref={videoCallbackRef} autoPlay muted playsInline className="pcc-video mirrored" />
              <div className="pcc-live-badge">
                <span className="pcc-live-dot" />
                Live
              </div>
            </div>
            <p className="pcc-preview-hint">Your video preview (not transmitted yet)</p>
          </div>

          {/* Right: device checks */}
          <div className="pcc-checks-col">

            <div className="pcc-check-row ok">
              <div className="pcc-check-info">
                <span className="pcc-status-dot ok" />
                <span className="pcc-check-name">Microphone</span>
              </div>
              <MicLevelMeter stream={previewStream} />
            </div>

            <div className={`pcc-check-row ${speakerTested ? 'ok' : 'idle'}`}>
              <div className="pcc-check-info">
                <span className={`pcc-status-dot ${speakerTested ? 'ok' : 'idle'}`} />
                <span className="pcc-check-name">Speaker</span>
              </div>
              <button
                className={`pcc-test-btn ${speakerTested ? 'done' : ''}`}
                onClick={() => { playTestTone(); setSpeakerTested(true); }}
              >
                {speakerTested ? <><IconCheck />Tested</> : <><IconVolume />Test speaker</>}
              </button>
            </div>

            <div className="pcc-check-row ok" style={{ background: networkBg }}>
              <div className="pcc-check-info">
                <span className="pcc-status-dot ok" />
                <span className="pcc-check-name">Network</span>
              </div>
              <div className="pcc-net-badge" style={{ color: networkColor, background: networkBg }}>
                <span className="pcc-net-label">{networkQuality.charAt(0).toUpperCase() + networkQuality.slice(1)}</span>
                {pingMs !== null && <span className="pcc-net-ping">{pingMs} ms</span>}
              </div>
            </div>

          </div>
        </div>

        <div className="pcc-footer">
          <button className="pcc-btn-ghost" onClick={onCancel}>Cancel</button>
          <button className="pcc-btn-primary" onClick={handleProceed}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 16, height: 16 }}>
              <polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
            </svg>
            Join Consultation
          </button>
        </div>

      </div>
    </div>
  );
}

export default PreCallCheck;
