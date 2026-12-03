import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api.js';

const AuthContext = createContext(null);

// Phase 6: the login is an httpOnly cookie set by the server, so the page never stores or reads a token.
// On load we simply ask the server who is logged in.
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState({ inviteRequired: false, demo: false }); // from GET /auth/config

  useEffect(() => {
    api('/auth/config').then(setConfig).catch(() => {});
    api('/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => setUser(null)) // not logged in, or the login expired
      .finally(() => setLoading(false));
  }, []);

  async function login(email, password) {
    const data = await api('/auth/login', { method: 'POST', body: { email, password } });
    setUser(data.user);
    return data.user;
  }

  async function signup(name, email, password, inviteCode) {
    const data = await api('/auth/signup', { method: 'POST', body: { name, email, password, inviteCode } });
    setUser(data.user);
    return data.user;
  }

  async function startDemo() {
    const data = await api('/auth/demo', { method: 'POST' });
    setUser(data.user);
    return data.user;
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, setUser, loading, config, login, signup, startDemo, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
