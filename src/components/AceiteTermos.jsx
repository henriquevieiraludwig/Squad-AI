// Caixa de aceite dos termos de uso e da política de privacidade (cadastro e convite).
// Não vem marcada: o aceite é um ato da pessoa. O servidor grava a versão aceita.
export default function AceiteTermos({ checked, onChange, error, brand }) {
  const termos = brand?.termsUrl || '/termos';
  const privacidade = brand?.privacyUrl || '/privacidade';
  return (
    <div className="field">
      <label className="checkbox-line" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14, lineHeight: 1.45 }}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-invalid={error ? 'true' : undefined} style={{ marginTop: 3 }} />
        <span>
          Li e aceito os{' '}
          <a href={termos} target="_blank" rel="noopener noreferrer">Termos de uso</a> e a{' '}
          <a href={privacidade} target="_blank" rel="noopener noreferrer">Política de privacidade</a>.
        </span>
      </label>
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}
