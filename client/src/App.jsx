import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Journey from './pages/Journey.jsx';
import Practice from './pages/Practice.jsx';
import History from './pages/History.jsx';
import Aptitude from './pages/Aptitude.jsx';
import AdminHome from './pages/AdminHome.jsx';
import Analyze from './pages/Analyze.jsx';
import AnalysisDetail from './pages/AnalysisDetail.jsx';
import Interview from './pages/Interview.jsx';
import SetupCheck from './pages/SetupCheck.jsx';
import Account from './pages/Account.jsx';
import ServerGate from './components/ServerGate.jsx';

export default function App() {
  return (
    <ServerGate>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/setup" element={<SetupCheck />} />

          {/* Everything inside here needs a logged-in user */}
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<Journey />} />
            <Route path="/practice" element={<Practice />} />
            <Route path="/history" element={<History />} />
            <Route path="/aptitude/:id" element={<Aptitude />} />
            <Route path="/analyze" element={<Analyze />} />
            <Route path="/analysis/:id" element={<AnalysisDetail />} />
            <Route path="/interview/:id" element={<Interview />} />
            <Route path="/account" element={<Account />} />
            <Route
              path="/admin"
              element={
                <ProtectedRoute roles={['admin']}>
                  <AdminHome />
                </ProtectedRoute>
              }
            />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </ServerGate>
  );
}
