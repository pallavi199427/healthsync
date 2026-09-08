import { useState, useEffect, useRef } from 'react';
import './DebugConsole.css';

export interface DebugEvent {
  id: string;
  timestamp: number;
  phase: string;
  step: string;
  type: 'info' | 'success' | 'error' | 'warning' | 'ws-send' | 'ws-receive' | 'api-call' | 'api-response';
  message: string;
  data?: any;
}

interface DebugConsoleProps {
  enabled: boolean;
  onToggle: () => void;
}

const CALL_PHASES = [
  { id: 1, name: 'PHASE 1', label: 'Call Initiation (REST API)' },
  { id: 2, name: 'PHASE 2', label: 'WebSocket Connection' },
  { id: 3, name: 'PHASE 3', label: 'WebSocket Registration' },
  { id: 4, name: 'PHASE 4', label: 'Waiting for Patient' },
  { id: 5, name: 'PHASE 5', label: 'WebRTC Offer Reception' },
  { id: 6, name: 'PHASE 6', label: 'Process Offer & Create Answer' },
  { id: 7, name: 'PHASE 7', label: 'ICE Candidate Exchange' },
  { id: 8, name: 'PHASE 8', label: 'Connection Establishment' },
  { id: 9, name: 'PHASE 9', label: 'Media Streaming' },
  { id: 10, name: 'PHASE 10', label: 'Active Call' },
  { id: 11, name: 'PHASE 11', label: 'End Call' }
];

export function DebugConsole({ enabled, onToggle }: DebugConsoleProps) {
  const [events, setEvents] = useState<DebugEvent[]>([]);
  const [currentPhase, setCurrentPhase] = useState<number>(0);
  const [isMinimized, setIsMinimized] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const eventListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (autoScroll && eventListRef.current) {
      eventListRef.current.scrollTop = eventListRef.current.scrollHeight;
    }
  }, [events, autoScroll]);

  // Expose addEvent function globally for use by other components
  useEffect(() => {
    if (enabled) {
      (window as any).debugConsole = {
        addEvent: (event: Omit<DebugEvent, 'id' | 'timestamp'>) => {
          const newEvent: DebugEvent = {
            ...event,
            id: `${Date.now()}-${Math.random()}`,
            timestamp: Date.now()
          };
          setEvents(prev => [...prev, newEvent]);

          // Update phase based on event
          const phaseMatch = event.phase.match(/PHASE (\d+)/);
          if (phaseMatch) {
            setCurrentPhase(parseInt(phaseMatch[1]));
          }
        },
        clear: () => {
          setEvents([]);
          setCurrentPhase(0);
        }
      };
    } else {
      delete (window as any).debugConsole;
    }

    return () => {
      delete (window as any).debugConsole;
    };
  }, [enabled]);

  if (!enabled) {
    return (
      <button className="debug-toggle-btn" onClick={onToggle} title="Enable Debug Console">
        🐛 Debug
      </button>
    );
  }

  const clearEvents = () => {
    setEvents([]);
    setCurrentPhase(0);
  };

  const getEventIcon = (type: DebugEvent['type']) => {
    switch (type) {
      case 'success': return '✅';
      case 'error': return '❌';
      case 'warning': return '⚠️';
      case 'ws-send': return '📤';
      case 'ws-receive': return '📨';
      case 'api-call': return '🌐';
      case 'api-response': return '📬';
      default: return 'ℹ️';
    }
  };

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    const timeStr = date.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    const ms = date.getMilliseconds().toString().padStart(3, '0');
    return `${timeStr}.${ms}`;
  };

  const exportLogs = () => {
    const logData = events.map(e => ({
      time: formatTime(e.timestamp),
      phase: e.phase,
      step: e.step,
      type: e.type,
      message: e.message,
      data: e.data
    }));

    const blob = new Blob([JSON.stringify(logData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `telecall-debug-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={`debug-console ${isMinimized ? 'minimized' : ''}`}>
      <div className="debug-header">
        <div className="debug-title">
          <span className="debug-icon">🐛</span>
          <span>Telecall Debug Console</span>
          <span className="debug-event-count">{events.length} events</span>
        </div>
        <div className="debug-controls">
          <button
            className="debug-btn"
            onClick={() => setAutoScroll(!autoScroll)}
            title={autoScroll ? 'Disable auto-scroll' : 'Enable auto-scroll'}
          >
            {autoScroll ? '📌' : '📍'}
          </button>
          <button className="debug-btn" onClick={exportLogs} title="Export logs">
            💾
          </button>
          <button className="debug-btn" onClick={clearEvents} title="Clear events">
            🗑️
          </button>
          <button
            className="debug-btn"
            onClick={() => setIsMinimized(!isMinimized)}
            title={isMinimized ? 'Maximize' : 'Minimize'}
          >
            {isMinimized ? '⬆️' : '⬇️'}
          </button>
          <button className="debug-btn debug-close" onClick={onToggle} title="Close debug console">
            ✖️
          </button>
        </div>
      </div>

      {!isMinimized && (
        <>
          {/* Phase Timeline */}
          <div className="debug-timeline">
            {CALL_PHASES.map((phase) => (
              <div
                key={phase.id}
                className={`timeline-phase ${currentPhase === phase.id ? 'active' : ''} ${currentPhase > phase.id ? 'completed' : ''}`}
                title={phase.label}
              >
                <div className="timeline-phase-number">{phase.id}</div>
                <div className="timeline-phase-label">{phase.name}</div>
              </div>
            ))}
          </div>

          {/* Current Phase Info */}
          {currentPhase > 0 && (
            <div className="debug-current-phase">
              <strong>Current Phase:</strong> {CALL_PHASES.find(p => p.id === currentPhase)?.label || 'Unknown'}
            </div>
          )}

          {/* Event List */}
          <div className="debug-events" ref={eventListRef}>
            {events.length === 0 ? (
              <div className="debug-empty">
                <p>No events yet. Start a call to see the sequence.</p>
              </div>
            ) : (
              events.map((event) => (
                <div key={event.id} className={`debug-event debug-event-${event.type}`}>
                  <div className="debug-event-header">
                    <span className="debug-event-icon">{getEventIcon(event.type)}</span>
                    <span className="debug-event-time">{formatTime(event.timestamp)}</span>
                    <span className="debug-event-phase">{event.phase}</span>
                    <span className="debug-event-step">{event.step}</span>
                  </div>
                  <div className="debug-event-message">{event.message}</div>
                  {event.data && (
                    <details className="debug-event-data">
                      <summary>Data</summary>
                      <pre>{JSON.stringify(event.data, null, 2)}</pre>
                    </details>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Helper function to add debug events (can be called from anywhere)
export function addDebugEvent(event: Omit<DebugEvent, 'id' | 'timestamp'>) {
  if ((window as any).debugConsole) {
    (window as any).debugConsole.addEvent(event);
  }
}

export function clearDebugEvents() {
  if ((window as any).debugConsole) {
    (window as any).debugConsole.clear();
  }
}
