import { useState } from 'react';
import './CallControls.css';

interface CallControlsProps {
  isMicEnabled: boolean;
  isCameraEnabled: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onEndCall: () => void;
  onToggleChat?: () => void;
  onTogglePatientInfo?: () => void;
  disabled?: boolean;
}

function CallControls({
  isMicEnabled,
  isCameraEnabled,
  onToggleMic,
  onToggleCamera,
  onEndCall,
  onToggleChat,
  onTogglePatientInfo,
  disabled = false
}: CallControlsProps) {
  const [showEndConfirm, setShowEndConfirm] = useState(false);

  const handleEndCall = () => {
    if (!showEndConfirm) {
      setShowEndConfirm(true);
      // Auto-hide confirmation after 3 seconds
      setTimeout(() => setShowEndConfirm(false), 3000);
    } else {
      onEndCall();
    }
  };

  return (
    <div className="call-controls">
      <div className="controls-group">
        {/* Microphone Toggle */}
        <button
          className={`control-btn ${!isMicEnabled ? 'control-btn-disabled' : ''}`}
          onClick={onToggleMic}
          disabled={disabled}
          title={isMicEnabled ? 'Mute microphone' : 'Unmute microphone'}
        >
          <span className="control-icon">
            {isMicEnabled ? '🎤' : '🔇'}
          </span>
          <span className="control-label">
            {isMicEnabled ? 'Mute' : 'Unmute'}
          </span>
        </button>

        {/* Camera Toggle */}
        <button
          className={`control-btn ${!isCameraEnabled ? 'control-btn-disabled' : ''}`}
          onClick={onToggleCamera}
          disabled={disabled}
          title={isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
        >
          <span className="control-icon">
            {isCameraEnabled ? '📹' : '🚫'}
          </span>
          <span className="control-label">
            {isCameraEnabled ? 'Camera On' : 'Camera Off'}
          </span>
        </button>

        {/* Chat Toggle (optional) */}
        {onToggleChat && (
          <button
            className="control-btn"
            onClick={onToggleChat}
            disabled={disabled}
            title="Toggle chat panel"
          >
            <span className="control-icon">💬</span>
            <span className="control-label">Chat</span>
          </button>
        )}

        {/* Patient Info Toggle (optional) */}
        {onTogglePatientInfo && (
          <button
            className="control-btn"
            onClick={onTogglePatientInfo}
            disabled={disabled}
            title="Toggle patient information"
          >
            <span className="control-icon">📋</span>
            <span className="control-label">Patient Info</span>
          </button>
        )}
      </div>

      {/* End Call Button */}
      <div className="controls-group">
        <button
          className={`control-btn control-btn-end ${showEndConfirm ? 'control-btn-end-confirm' : ''}`}
          onClick={handleEndCall}
          disabled={disabled}
          title="End call"
        >
          <span className="control-icon">📞</span>
          <span className="control-label">
            {showEndConfirm ? 'Confirm?' : 'End Call'}
          </span>
        </button>
      </div>
    </div>
  );
}

export default CallControls;
