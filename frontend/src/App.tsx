import { useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useApp } from './context/AppContext';
import PatientSelection from './components/PatientSelection';
import Login from './components/Login';
import Signup from './components/Signup';
import VerifyEmail from './components/VerifyEmail';
import './App.css';

function AuthGate() {
  const { isAuthenticated, config, patients, loading, error, handleAuth, handleLogout, reloadPatients } = useApp();
  const [showSignup, setShowSignup] = useState(false);

  if (!isAuthenticated) {
    if (showSignup) {
      return <Signup onBackToLogin={() => setShowSignup(false)} />;
    }
    return (
      <Login
        onLogin={(cfg, rememberMe) => {
          handleAuth(cfg, rememberMe);
        }}
        onShowSignup={() => setShowSignup(true)}
      />
    );
  }

  if (loading) {
    return (
      <div className="app">
        <div className="loading">
          <div className="loading-ecg-card">
            <span className="loading-ecg-label">HealthSync</span>
            <svg className="loading-ecg-svg" viewBox="0 0 220 60">
              <line x1="0" y1="30" x2="220" y2="30" stroke="#DEE2E6" strokeWidth="1" />
              <polyline
                className="ecg-line"
                points="0,30 30,30 40,30 50,5 58,55 66,30 80,30 110,30 120,30 130,5 138,55 146,30 160,30 190,30 200,30 210,5 218,55 220,30"
              />
            </svg>
            <div className="loading-ecg-status">
              <span className="loading-ecg-pulse-dot" />
              Fetching patient records...
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="app">
        <div className="error">
          <strong>Error:</strong> {error}
          <div style={{ marginTop: 16, display: 'flex', gap: 12, justifyContent: 'center' }}>
            <button type="button" onClick={() => void reloadPatients()}>Try again</button>
            <button type="button" onClick={handleLogout}>Log out</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      {config && <PatientSelection patients={patients} config={config} onLogout={handleLogout} />}
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="*" element={<AuthGate />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
