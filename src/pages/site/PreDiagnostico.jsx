// Pré-Diagnóstico: enquanto a conversa de 7 perguntas não fica pronta, a pessoa conta a maior dor
// e a EC11 responde (formulário de contato, que avisa os administradores).
import { ContactForm } from '../../components/Penn.jsx';
import { SitePage, SiteHero } from './SiteChrome.jsx';
import '../penn-site.css';

export default function PreDiagnostico() {
  return (
    <SitePage title="PENN App · Pré-Diagnóstico" cta={false}>
      <SiteHero eyebrow="Pré-Diagnóstico" title="Descubra o que a sua gestão ainda não está vendo." lede="Conte como a empresa funciona hoje e qual é a maior dor. A EC11 responde com até 3 pontos cegos da sua gestão e o caminho para resolver." />
      <section className="ss-section ss-paper" id="contato">
        <div className="ss-wrap ss-split">
          <div className="rv ss-split-text">
            <span className="ss-eyebrow">Grátis e sem compromisso</span>
            <h2>Comece por aqui</h2>
            <p>A conversa guiada de 7 perguntas, direto no site, está a caminho. Por enquanto, preencha o formulário e alguém da EC11 entra em contato.</p>
          </div>
          <div className="ss-form-card">
            <ContactForm />
          </div>
        </div>
      </section>
    </SitePage>
  );
}
