// utilitários compartilhados
const U = (() => {
  const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const DIAS_LONGOS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const deIso = (s) => { if (!s) return null; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const hoje = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const hojeIso = () => iso(hoje());
  const somar = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const difDias = (a, b) => Math.round((deIso(a) - deIso(b)) / 86400000);

  function curta(s) {
    const d = deIso(s); if (!d) return '';
    const dd = difDias(s, hojeIso());
    if (dd === 0) return 'hoje';
    if (dd === 1) return 'amanhã';
    if (dd === -1) return 'ontem';
    if (dd > 1 && dd < 7) return DIAS[d.getDay()];
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  // @hoje @amanhã @+3 @+2s @sex @15/01 @15/01/2027 @2027-01-15
  function parseData(t) {
    if (!t) return null;
    t = t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const h = hoje();
    if (t === 'hoje') return iso(h);
    if (t === 'amanha') return iso(somar(h, 1));
    if (t === 'depois') return iso(somar(h, 2));
    let m;
    if ((m = /^\+(\d+)(d|s|m)?$/.exec(t))) { const n = +m[1]; return iso(m[2] === 's' ? somar(h, n * 7) : m[2] === 'm' ? new Date(h.getFullYear(), h.getMonth() + n, h.getDate()) : somar(h, n)); }
    const sem = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'].indexOf(t.slice(0, 3));
    if (sem >= 0 && /^[a-z]+$/.test(t)) { let n = (sem - h.getDay() + 7) % 7; if (n === 0) n = 7; return iso(somar(h, n)); }
    if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(t))) {
      let a = m[3] ? +m[3] : h.getFullYear(); if (a < 100) a += 2000;
      let d = new Date(a, +m[2] - 1, +m[1]);
      if (!m[3] && d < h) d = new Date(a + 1, +m[2] - 1, +m[1]);
      return iso(d);
    }
    if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t))) return t;
    return null;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function fmtBytes(b, casas = 1) {
    const gb = b / 1024 ** 3;
    if (gb >= 1) return gb.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + ' GB';
    return Math.round(b / 1024 ** 2).toLocaleString('pt-BR') + ' MB';
  }

  function textoTarefa(t) {
    // destaca #tags e [[links]]
    return esc(t).replace(/(^|\s)#([\w\-/À-ú]+)/g, '$1<span class="tag">#$2</span>')
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => `<span class="tag">${b || a}</span>`);
  }

  // "texto @data +Projeto !"  ->  { texto, prazo, projeto, prioridade }
  function interpretarTarefa(s, projetos = []) {
    let prazo = null, projeto = null, prioridade = null;
    s = s.replace(/(^|\s)@(\S+)/g, (m, a, d) => { const x = parseData(d); if (x) { prazo = x; return a; } return m; });
    s = s.replace(/(^|\s)\+"([^"]+)"/g, (_m, a, p) => { projeto = p; return a; });
    s = s.replace(/(^|\s)\+(\S+)/g, (m, a, p) => {
      const alvo = p.replace(/_/g, ' ').toLowerCase();
      const achou = projetos.find(x => x.nome.toLowerCase() === alvo) || projetos.find(x => x.nome.toLowerCase().startsWith(alvo));
      projeto = achou ? achou.nome : p.replace(/_/g, ' '); return a;
    });
    s = s.replace(/(^|\s)!(?=\s|$)/g, () => { prioridade = 'alta'; return ' '; });
    return { texto: s.replace(/\s{2,}/g, ' ').trim(), prazo, projeto, prioridade };
  }

  return { interpretarTarefa, DIAS, MESES, MESES_LONGOS, DIAS_LONGOS, iso, deIso, hoje, hojeIso, somar, difDias, curta, parseData, esc, fmtBytes, textoTarefa };
})();
