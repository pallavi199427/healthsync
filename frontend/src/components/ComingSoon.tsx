import './ComingSoon.css';

interface ComingSoonProps {
  title: string;
  onBack: () => void;
}

function ComingSoon({ title, onBack }: ComingSoonProps) {
  return (
    <div className="coming-soon">
      <div className="coming-soon-content">
        <div className="coming-soon-icon">🚧</div>
        <h1>{title}</h1>
        <p className="coming-soon-message">This feature is coming soon!</p>
        <p className="coming-soon-description">
          We're working hard to bring you this functionality. Check back later.
        </p>
        <button className="btn btn-primary" onClick={onBack}>
          ← Back to Patient Details
        </button>
      </div>
    </div>
  );
}

export default ComingSoon;
