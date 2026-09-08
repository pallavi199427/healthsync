import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { DashboardConfig, Patient } from '../types';
import { getPatientList } from '../services/patientSelectionService';
import { setApiAuthToken } from '../services/apiClient';

const SESSION_KEY = 'hs_session';

interface AppContextType {
  isAuthenticated: boolean;
  config: DashboardConfig | null;
  patients: Patient[];
  loading: boolean;
  error: string | null;
  handleAuth: (cfg: DashboardConfig, rememberMe: boolean) => void;
  handleLogout: () => void;
  reloadPatients: () => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [config, setConfig] = useState<DashboardConfig | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (saved) {
      try {
        const cfg: DashboardConfig = JSON.parse(saved);
        setApiAuthToken(cfg.authToken);
        setConfig(cfg);
        setIsAuthenticated(true);
        loadPatients(cfg);
      } catch {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_KEY);
      }
    }
  }, []);

  const handleLogout = () => {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
    setApiAuthToken(null);
    setIsAuthenticated(false);
    setConfig(null);
    setPatients([]);
  };

  const handleAuth = (cfg: DashboardConfig, rememberMe: boolean) => {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(cfg));
    if (rememberMe) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(cfg));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
    setApiAuthToken(cfg.authToken);
    setConfig(cfg);
    setIsAuthenticated(true);
    loadPatients(cfg);
  };

  const loadPatients = async (cfg: DashboardConfig) => {
    // technical_admin has no patient-facing UI (system-status Home + Settings only)
    // — skip fetching patient data entirely for that role.
    if (cfg.role === 'technical_admin') {
      setPatients([]);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const data = await getPatientList(cfg.userId, cfg.authToken);
      setPatients(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load patients');
    } finally {
      setLoading(false);
    }
  };

  const reloadPatients = async () => {
    if (config) {
      await loadPatients(config);
    }
  };

  return (
    <AppContext.Provider value={{ isAuthenticated, config, patients, loading, error, handleAuth, handleLogout, reloadPatients }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
