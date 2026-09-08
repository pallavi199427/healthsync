import React, { useState } from 'react';
import './IFrameViewer.css';

interface IFrameViewerProps {
  url: string;
  title: string;
  onBack: () => void;
  showDetailedReport?: boolean;
  detailedReportUrl?: string;
}

const IFrameViewer: React.FC<IFrameViewerProps> = ({ url, title, onBack: _onBack, showDetailedReport, detailedReportUrl }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  const handleIframeLoad = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
    setIsLoading(false);
    // Hide the iframe's own header/back-link since our sidebar handles navigation
    try {
      const doc = (e.target as HTMLIFrameElement).contentDocument;
      if (doc) {
        const style = doc.createElement('style');
        style.textContent = '.page-header, .back-link { display: none !important; }';
        doc.head.appendChild(style);
      }
    } catch {
      // cross-origin — ignore
    }
  };

  const handleIframeError = () => {
    setIsLoading(false);
    setHasError(true);
  };

  return (
    <div className="iframe-viewer">
      {/* Slim action bar — only shown when there's an action button */}
      {showDetailedReport && detailedReportUrl ? (
        <div className="iframe-action-bar">
          <button
            className="iframe-action-btn"
            onClick={() => window.open(detailedReportUrl, '_blank')}
          >
            📊 Detailed Report
          </button>
        </div>
      ) : null}

      {/* Loading State */}
      {isLoading && (
        <div className="iframe-loading">
          <div className="spinner"></div>
          <p>Loading {title.toLowerCase()}...</p>
        </div>
      )}

      {/* Error State */}
      {hasError && (
        <div className="iframe-error">
          <div className="error-icon">⚠️</div>
          <h3>Failed to Load {title}</h3>
          <p>The page could not be loaded. Please check your connection or try again later.</p>
          <button className="retry-button" onClick={() => window.location.reload()}>
            Retry
          </button>
        </div>
      )}

      {/* iFrame Content */}
      {!hasError && (
        <iframe
          src={url}
          className="iframe-content"
          title={title}
          onLoad={handleIframeLoad}
          onError={handleIframeError}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          sandbox="allow-same-origin allow-scripts allow-popups allow-forms"
        />
      )}
    </div>
  );
};

export default IFrameViewer;
