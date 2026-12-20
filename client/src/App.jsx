import { MotionConfig } from 'framer-motion';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Routes, Route, Navigate, useLocation, useMatch, useNavigate } from 'react-router-dom';
import AuthProvider from './auth/AuthProvider';
import { useAuth } from './auth/AuthContext';
import Layout from './layout/Layout';
import TABoard from './pages/TABoard';
import InterviewTracker from './pages/InterviewTracker';
import Positions from './pages/Positions';
import PositionsOverview from './pages/PositionsOverview';
import PositionWindow from './components/PositionWindow';
import NewPosition from './pages/NewPosition';
import ConfidentPositions from './pages/ConfidentPositions';
import Clients from './pages/Clients';
import TAs from './pages/TAs';
import Archive from './pages/Archive';
import Login, { ChangePassword } from './pages/Login';
import MyWork from './pages/MyWork';
import Accounts from './pages/Accounts';
import Results from './pages/Results';

// Create a client with default options
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes – data considered fresh
      retry: 1,                 // Retry failed requests once
    },
  },
});

function ChangePasswordPage() {
  const navigate = useNavigate();
  return <ChangePassword onDone={() => navigate('/')} onCancel={() => navigate(-1)} />;
}

function Screens() {
  const { user, status, retry } = useAuth();
  const location = useLocation();
  const cardMatch = useMatch('/positions/:id');
  const cardOpen = cardMatch && cardMatch.params.id !== 'new';
  // A position opens as a card, so the page it was opened from stays behind it
  const page = cardOpen ? location.state?.behind || { ...location, pathname: '/positions', search: '' } : location;

  if (status === 'loading') return <div className="login-page--full" />;
  if (status === 'error') {
    return (
      <div className="login-page--full">
        <div className="login-page">
          <div className="login-card">
            <h1>Cannot reach the planner</h1>
            <p>Check your connection, then try again. You are still signed in.</p>
            <button type="button" className="btn-primary" onClick={retry}>Try again</button>
          </div>
        </div>
      </div>
    );
  }
  if (!user) return <div className="login-page--full"><Login /></div>;
  if (user.mustChangePassword) return <div className="login-page--full"><ChangePassword /></div>;

  // TAs only get their own work. The server refuses everything else for them too.
  if (user.role !== 'admin') {
    return (
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Navigate to="/my-work" replace />} />
          <Route path="my-work" element={<MyWork />} />
          <Route path="change-password" element={<ChangePasswordPage />} />
          <Route path="*" element={<Navigate to="/my-work" replace />} />
        </Route>
      </Routes>
    );
  }

  return (
    <>
    <Routes location={page}>
      <Route path="/" element={<Layout />}>
        <Route index element={<Navigate to="/ta-board" replace />} />
        <Route path="ta-board" element={<TABoard />} />
        <Route path="positions" element={<Positions key="open" />} />
        <Route path="positions-overview" element={<PositionsOverview />} />
        <Route path="confident-positions" element={<ConfidentPositions key="confident" />} />
        <Route path="all-positions" element={<Navigate to="/positions-overview" replace />} />
        <Route path="positions/new" element={<NewPosition />} />
        <Route path="archive" element={<Archive />} />
        <Route path="interviews" element={<InterviewTracker />} />
        <Route path="interview-tracker" element={<InterviewTracker />} />
        <Route path="results" element={<Results />} />
        <Route path="clients" element={<Clients />} />
        <Route path="tas" element={<TAs />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="my-work" element={<MyWork />} />
        <Route path="change-password" element={<ChangePasswordPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
    {cardOpen && <Routes><Route path="/positions/:id" element={<PositionWindow key={cardMatch.params.id} />} /></Routes>}
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MotionConfig reducedMotion="user">
          <Screens />
        </MotionConfig>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;