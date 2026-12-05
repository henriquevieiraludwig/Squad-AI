// Fale com a EC11: formulário de contato, que avisa os administradores.
// O Pré-Diagnóstico de 7 perguntas fica para a Fase 1 (shared/mvp.js).
import { ContactForm } from '../../components/Penn.jsx';
import { SitePage, SiteHero } from './SiteChrome.jsx';
import '../penn-site.css';

export default function Contato() {
  return (
    <SitePage title="PENN App · Fale com a EC11" cta={false}>
      <SiteHero eyebrow="Contato" title="Fale com a EC11." lede="Conte como a empresa funciona hoje e qual é a maior dor. Alguém da EC11 responde por e-mail." />
      <section className="ss-section ss-paper" id="contato">
        <div className="ss-wrap ss-split">
          <div className="rv ss-split-text">
            <span className="ss-eyebrow">Sem compromisso</span>
            <h2>Comece por aqui</h2>
            <p>Preencha o formulário. Se preferir, crie a conta da sua empresa e comece pela Fundação.</p>
          </div>
          <div className="ss-form-card">
            <ContactForm />
          </div>
        </div>
      </section>
    </SitePage>
  );
}
