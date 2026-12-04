// Componentes do design system do PENN App: selo de situação, escada de autonomia, etapas da tarefa,
// origem do dado e aviso de próxima onda.
import { AUTONOMY_LEVELS } from '../../../../shared/gestores.js';

export function Pill({ tone = 'neutral', children }) {
  return <span className={`ppill ppill-${tone}`}>{children}</span>;
}

export const LEVEL_TONE = { critico: 'danger', importante: 'warn', rotina: 'neutral' };

export function AutonomyLevel({ level, limit }) {
  if (!level) return <span className="pauto-level muted">Autonomia a definir</span>;
  const label = AUTONOMY_LEVELS.find((l) => l.level === level)?.label;
  return (
    <span className="pauto-level">
      <span className="pdash4" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <i key={i} className={i <= level ? 'on' : ''} />
        ))}
      </span>
      Nível {level} · {label}
      {limit && <small>Limite: {limit}</small>}
    </span>
  );
}

const STEPS = ['Entrada', 'Agenda', 'Lembrete', 'Execução', 'Validação', 'Fechamento'];

export function TaskStepper({ state }) {
  return (
    <ol className="pstepper" aria-label={`Etapa ${state} de 6: ${STEPS[state - 1]}`}>
      {STEPS.map((s, i) => {
        const n = i + 1;
        const cls = n < state ? 'done' : n === state ? (state === 6 ? 'done' : 'current') : '';
        return (
          <li key={s} className={cls}>
            <span className="pstep-mark" aria-hidden="true">
              {cls === 'done' ? '✓' : ''}
            </span>
            <span>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

// Origem de cada número: nativo, importado ou extraído (sujeito a conferência).
export function SourceTag({ kind = 'nativo', detail }) {
  const label = { nativo: 'Dado nativo', importado: 'Dado importado', extraido: 'Dado extraído, sujeito a conferência', informado: 'Dado informado' }[kind];
  return (
    <span className={`psource psource-${kind}`}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
      </svg>
      <strong>{label}</strong>
      {detail && <span>{detail}</span>}
    </span>
  );
}

// Tela de uma onda futura: explica o que faz e do que depende, sem números inventados.
export function NextWave({ wave, title, lede, items, depends }) {
  return (
    <section className="panel pwave">
      <Pill tone="gold">Onda {wave}</Pill>
      <h2>{title}</h2>
      <p className="muted">{lede}</p>
      <ul>
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
      {depends && (
        <div className="palert palert-info">
          <strong>Depende de</strong>
          <span>{depends}</span>
        </div>
      )}
      <p className="hint">Regra do PENN: nenhum número aparece sem fonte, período e porta de origem. Por isso esta tela fica vazia até os dados chegarem.</p>
    </section>
  );
}
