import { Link, Navigate, Route, Routes } from 'react-router-dom';
import Signup from './pages/Signup.jsx';
import { GuestOnly, RequireAuth, RequirePartner } from './auth.jsx';
import Home from './pages/site/Home.jsx';
import Gestores from './pages/site/Gestores.jsx';
import ComoFunciona from './pages/site/ComoFunciona.jsx';
import Seguranca from './pages/site/Seguranca.jsx';
import Duvidas from './pages/site/Duvidas.jsx';
import Contato from './pages/site/Contato.jsx';
import PreDiagnostico, { PreDiagnosticoComplemento } from './pages/site/PreDiagnostico.jsx';
import { Privacidade, Termos, PoliticaCookies, TransparenciaIA, Suboperadores, Cancelamento } from './pages/site/Legal.jsx';
import PublicDashboard from './pages/PublicDashboard.jsx';
import { useBrand } from './brand.jsx';
import Login from './pages/Login.jsx';
import Platform from './pages/Platform.jsx';
import PartnerConsole from './pages/partner/PartnerConsole.jsx';
import { ForgotPassword, ResetPassword, VerifyEmail, AcceptInvite } from './pages/AccountPages.jsx';
import { DEMO } from './api.js';
import { useNewVersion } from './useNewVersion.js';
import Cookies from './components/Cookies.jsx';

const guest = (el) => <GuestOnly>{el}</GuestOnly>;

export default function App() {
  const newVersion = useNewVersion();
  const brand = useBrand();
  return (
    <>
      {DEMO && (
        <p className="demo-banner">
          Versão de demonstração do PENN App. Os dados ficam salvos só neste navegador. <Link to="/entrar">Entrar</Link>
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
      <Cookies />
      <Routes>
        {/* Site do PENN App (empresa mãe EC11). Parceiros com marca própria vão direto ao login. */}
        {[
          ['/', <Home />],
          ['/gestores', <Gestores />],
          ['/como-funciona', <ComoFunciona />],
          ['/seguranca', <Seguranca />],
          ['/duvidas', <Duvidas />],
          ['/contato', <Contato />],
          ['/pre-diagnostico', <PreDiagnostico />],
          ['/pre-diagnostico/complemento/:area', <PreDiagnosticoComplemento />],
        ].map(([path, page]) => (
          <Route key={path} path={path} element={brand.isPlatform ? page : <Navigate to="/entrar" replace />} />
        ))}
        {/* Documentos legais: abertos para todos, inclusive nos domínios de parceiros. */}
        <Route path="/privacidade" element={<Privacidade />} />
        <Route path="/termos" element={<Termos />} />
        <Route path="/cookies" element={<PoliticaCookies />} />
        <Route path="/transparencia-ia" element={<TransparenciaIA />} />
        <Route path="/suboperadores" element={<Suboperadores />} />
        <Route path="/cancelamento" element={<Cancelamento />} />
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
