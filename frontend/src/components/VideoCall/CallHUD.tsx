import { useEffect, useState } from 'react';
import { NetworkQuality } from '../../types/telecall';
import './CallHUD.css';

interface CallHUDProps {
  networkQuality: NetworkQuality;
  recordingEnabled: boolean;
  startTime: number;
  durationLimitSeconds?: number; // Maximum call duration (for countdown)
}

function CallHUD({ networkQuality, recordingEnabled, startTime, durationLimitSeconds }: CallHUDProps) {
  const [elapsedTime, setElapsedTime] = useState(0);
  const [remainingTime, setRemainingTime] = useState<number | null>(null);

  useEffect(() => {
    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      setElapsedTime(elapsed);

      // Calculate remaining time if duration limit is set
      if (durationLimitSeconds) {
        const remaining = Math.max(0, durationLimitSeconds - elapsed);
        setRemainingTime(remaining);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [startTime, durationLimitSeconds]);

  const formatTime = (seconds: number): string => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const getQualityColor = (quality: NetworkQuality): string => {
    switch (quality) {
      case 'excellent': return '#10B981';
      case 'good': return '#3B82F6';
      case 'fair': return '#F59E0B';
      case 'poor': return '#EF4444';
      default: return '#6B7280';
    }
  };

  const getQualityIcon = (quality: NetworkQuality): string => {
    switch (quality) {
      case 'excellent': return '📶';
      case 'good': return '📶';
      case 'fair': return '📶';
      case 'poor': return '📵';
      default: return '❓';
    }
  };

  const getQualityBars = (quality: NetworkQuality): number => {
    switch (quality) {
      case 'excellent': return 4;
      case 'good': return 3;
      case 'fair': return 2;
      case 'poor': return 1;
      default: return 0;
    }
  };

  return (
    <div className="call-hud">
      {/* Call Timer - Elapsed Time */}
      <div className="hud-item hud-timer">
        <span className="hud-icon">⏱️</span>
        <span className="hud-value">{formatTime(elapsedTime)}</span>
        {durationLimitSeconds && (
          <span className="hud-label">Elapsed</span>
        )}
      </div>

      {/* Countdown Timer - Remaining Time */}
      {remainingTime !== null && (
        <div className={`hud-item hud-countdown ${remainingTime < 60 ? 'warning' : ''}`}>
          <span className="hud-icon">⏳</span>
          <span className="hud-value">{formatTime(remainingTime)}</span>
          <span className="hud-label">Remaining</span>
        </div>
      )}

      {/* Network Quality Indicator */}
      <div className="hud-item hud-quality">
        <span className="hud-icon">{getQualityIcon(networkQuality)}</span>
        <div className="quality-bars">
          {[1, 2, 3, 4].map((bar) => (
            <div
              key={bar}
              className={`quality-bar ${bar <= getQualityBars(networkQuality) ? 'active' : ''}`}
              style={{
                backgroundColor: bar <= getQualityBars(networkQuality) ? getQualityColor(networkQuality) : '#374151'
              }}
            />
          ))}
        </div>
        <span
          className="hud-label"
          style={{ color: getQualityColor(networkQuality) }}
        >
          {networkQuality.charAt(0).toUpperCase() + networkQuality.slice(1)}
        </span>
      </div>

      {/* Recording Indicator */}
      {recordingEnabled && (
        <div className="hud-item hud-recording">
          <span className="hud-icon recording-pulse">🔴</span>
          <span className="hud-label">Recording</span>
        </div>
      )}
    </div>
  );
}

export default CallHUD;
