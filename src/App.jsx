import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { GuestOnly, RequireAuth, RequirePartner } from './auth.jsx';
import PennSite from './pages/PennSite.jsx';
import Seguranca from './pages/site/Seguranca.jsx';
import PublicDashboard from './pages/PublicDashboard.jsx';
import { useBrand } from './brand.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Platform from './pages/Platform.jsx';
import PartnerConsole from './pages/partner/PartnerConsole.jsx';
import { ForgotPassword, ResetPassword, VerifyEmail, AcceptInvite } from './pages/AccountPages.jsx';
import { DEMO } from './api.js';
import { useNewVersion } from './useNewVersion.js';

const guest = (el) => <GuestOnly>{el}</GuestOnly>;

export default function App() {
  const newVersion = useNewVersion();
  const brand = useBrand();
  return (
    <>
      {DEMO && (
        <p className="demo-banner">
          Versão de demonstração do PENN App. Os dados ficam salvos só neste navegador. <Link to="/criar-conta">Experimentar</Link>
        </p>
      )}
      {newVersion && (
        <div className="update-banner" role="status">
          <span>Há uma versão nova da plataforma.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
            Atualizar agora
          </button>
        </div>
      )}
      <Routes>
        {/* Site do PENN App (empresa mãe EC11). Parceiros com marca própria vão direto ao login. */}
        <Route path="/" element={brand.isPlatform ? <PennSite /> : <Navigate to="/entrar" replace />} />
        <Route path="/seguranca" element={brand.isPlatform ? <Seguranca /> : <Navigate to="/entrar" replace />} />
        <Route path="/entrar" element={guest(<Login />)} />
        <Route path="/acesso/:slug" element={guest(<Login />)} />
        <Route path="/d/:token" element={<PublicDashboard />} />
        <Route path="/criar-conta" element={guest(<Signup />)} />
        <Route path="/esqueci-senha" element={guest(<ForgotPassword />)} />
        <Route path="/redefinir-senha" element={<ResetPassword />} />
        <Route path="/confirmar-email" element={<VerifyEmail />} />
        <Route path="/convite" element={<AcceptInvite />} />
        <Route
          path="/app/*"
          element={
            <RequireAuth>
              <Platform />
            </RequireAuth>
          }
        />
        <Route
          path="/parceiro/*"
          element={
            <RequirePartner>
              <PartnerConsole />
            </RequirePartner>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
