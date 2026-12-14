import { createContext, useContext, useState } from "react";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // Keep bearer token strictly in React memory (never persisted in localStorage)
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);

  const loginSession = (accessToken, userProfile) => {
    setToken(accessToken);
    setUser(userProfile);
  };

  const logoutSession = () => {
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ token, user, loginSession, logoutSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
