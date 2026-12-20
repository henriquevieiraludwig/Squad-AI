// Marca da empresa no portal: o dono envia a logo, que substitui o nome da empresa no topo do menu lateral.
// O servidor confere o tipo pelo conteúdo (PNG, JPG ou WebP, até 300 KB).
import { useState } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { PageHead } from './common.jsx';
import { logoDoPortal } from './logo.js';

const MAX = 300 * 1024;

function lerBase64(f) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
    r.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(f);
  });
}

export default function Marca({ notify }) {
  const { user, refresh } = useAuth();
  const [enviando, setEnviando] = useState(false);
  const logo = logoDoPortal(user);

  async function enviar(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) return notify?.('Use uma imagem PNG, JPG ou WebP.', 'error');
    if (f.size > MAX) return notify?.('A logo pode ter até 300 KB.', 'error');
    setEnviando(true);
    try {
      await api('/org/logo', { method: 'PUT', body: { data: await lerBase64(f) } });
      await refresh();
      notify?.('Logo atualizada.');
    } catch (err) {
      notify?.(err.message, 'error');
    } finally {
      setEnviando(false);
    }
  }

  async function remover() {
    setEnviando(true);
    try {
      await api('/org/logo', { method: 'DELETE' });
      await refresh();
      notify?.('Logo removida. O portal volta a mostrar o nome da empresa.');
    } catch (err) {
      notify?.(err.message, 'error');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="marca">
      <PageHead title="Marca da empresa" lede="A logo aparece no topo do menu lateral, no lugar do nome da empresa, para todas as pessoas da equipe." />
      <section className="panel marca-painel">
        <div className="marca-previa" aria-label="Como fica no menu">
          <span className="muted">Como fica no menu</span>
          <div className="marca-amostra">
            {logo ? (
              <span className="portal-id has-logo">
                <span className="portal-logo">
                  <img src={logo.claro} alt={user.orgName} className="portal-logo-claro" />
                  <img src={logo.escuro} alt="" aria-hidden="true" className="portal-logo-escuro" />
                </span>
              </span>
            ) : (
              <strong>{user.orgName}</strong>
            )}
          </div>
          {!logo?.propria && user.isStudio && <span className="hint muted">Marca padrão da EC11. Envie outra logo para substituir.</span>}
        </div>
        <div className="marca-acoes">
          <label className={`btn btn-primary ${enviando ? 'is-disabled' : ''}`}>
            {logo?.propria ? 'Trocar logo' : 'Enviar logo'}
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={enviar} disabled={enviando} hidden />
          </label>
          {logo?.propria && (
            <button type="button" className="btn btn-ghost" onClick={remover} disabled={enviando}>
              Remover
            </button>
          )}
        </div>
        <p className="hint muted">PNG com fundo transparente funciona melhor; até 300 KB. A imagem fica com até 56 pixels de altura no menu. No modo escuro, a logo ganha um fundo branco para continuar legível.</p>
      </section>
    </div>
  );
}
