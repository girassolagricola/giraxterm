/* GiraXterm — terminal (xterm.js sobre o canal SSH), menus e divisória */
const TEMA = {
  background: '#00000000', foreground: '#d6d0c4', cursor: '#a78bfa', cursorAccent: '#1b1915',
  selectionBackground: '#a78bfa55',
  black: '#1b1915', red: '#d9776a', green: '#3ecf8e', yellow: '#e0b86b', blue: '#7aa2c9', magenta: '#a78bfa', cyan: '#6cc4b8', white: '#d6d0c4',
  brightBlack: '#6e685e', brightRed: '#ef8f80', brightGreen: '#5fe0a5', brightYellow: '#f0cc85', brightBlue: '#96b9db', brightMagenta: '#c4b0ff', brightCyan: '#8fd9cd', brightWhite: '#f2ede3',
};
const SESSOES = new Map();      // id do pty -> sessão
const PENDENTES = new Map();
let PERFIS = { perfis: [], padrao: null };
let ultimoTerminal = null;


class TermPainel {
  constructor(inst) {
    this.inst = inst; this.sessoes = new Map(); this.ativa = null; this.n = 0;
    inst.corpo.classList.add('term-corpo');
    inst.meio.innerHTML = '<div class="term-abas"></div>';
    inst.extra.innerHTML = '<button class="mini" data-t="novo" title="Nova sessão SSH neste servidor (Ctrl+Shift+T)">+</button>';
    inst.extra.querySelector('[data-t=novo]').onclick = () => this.nova();
    this.ro = new ResizeObserver(() => this.ajustar()); this.ro.observe(inst.corpo);
    const o = inst.node.op || {};
    setTimeout(() => this.nova({ perfil: o.perfil, cwd: o.cwd, comando: o.comando }), 30);
  }

  rotulo() {
    const o = this.inst.node.op || {};
    const s = this.sessoes.get(this.ativa);
    this.inst.definirRotulo(o.titulo || 'terminal', s ? s.shell : '');
  }

  async nova({ perfil, cwd, comando, nome } = {}) {
    const o = this.inst.node.op || {};
    const div = document.createElement('div'); div.className = 'sessao';
    this.inst.corpo.appendChild(div);
    this.sessoes.forEach(s => s.div.classList.remove('ativa')); div.classList.add('ativa');
    const t = new Terminal({
      fontFamily: getComputedStyle(document.body).getPropertyValue('--mono'),
      fontSize: (E.cfg && E.cfg.fonte) || 13, lineHeight: 1.15, cursorBlink: true, cursorStyle: 'bar',
      allowTransparency: true, theme: TEMA, scrollback: 8000,
    });
    const fit = new FitAddon.FitAddon(); t.loadAddon(fit); t.open(div);
    try { fit.fit(); } catch {}
    let info;
    try { info = await api.pty.criar({ cols: t.cols, rows: t.rows, cwd: cwd || o.cwd, comando, perfil: perfil || o.perfil }); }
    catch (e) {
      const m = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      if (this.inst.semReabrir) { t.dispose(); div.remove(); this.mostrarReconectar(m); return; }
      t.write('\x1b[31m' + m + '\x1b[0m\r\n'); return;
    }
    this.limparReconectar();
    this.n++;
    const s = { id: info.id, t, fit, div, painel: this, shell: info.shell, nome: nome || (this.n > 1 || comando ? `${info.shell} ${this.n}` : info.shell) };
    if (nome) s.nome = nome;
    this.sessoes.set(info.id, s); SESSOES.set(info.id, s);
    (PENDENTES.get(info.id) || []).forEach(d => t.write(d)); PENDENTES.delete(info.id);

    t.onData(d => api.pty.escrever(s.id, d));
    t.textarea && t.textarea.addEventListener('focus', () => { ultimoTerminal = this; });
    t.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true;
      const k = ev.key.toLowerCase();
      if (ev.ctrlKey && ev.shiftKey && k === 'c') { this.copiar(t); return false; }
      if (ev.ctrlKey && k === 'v') { api.clip.ler().then(x => x && t.paste(x)); ev.preventDefault(); return false; }
      if (ev.ctrlKey && !ev.shiftKey && k === 'c' && t.hasSelection()) { this.copiar(t); t.clearSelection(); return false; }
      if (ev.ctrlKey && ev.shiftKey && k === 't') { this.nova(); return false; }
      if (ev.ctrlKey && ev.shiftKey && k === 'w') { this.fechar(s.id); return false; }
      if (ev.ctrlKey && /^[1-9]$/.test(k)) return false;
      return true;
    });
    div.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      if (t.hasSelection()) { this.copiar(t); t.clearSelection(); }
      else api.clip.ler().then(x => x && t.paste(x));
    });
    ultimoTerminal = this;
    this.ativar(s.id);
    return s;
  }

  mostrarReconectar(m) {
    this.limparReconectar();
    const d = document.createElement('div'); d.className = 'term-reconectar';
    d.innerHTML = `<div>${U.esc(m)}</div><button class="botao">reconectar</button>`;
    d.querySelector('button').onclick = () => { d.innerHTML = '<div class="fraco">conectando…</div>'; this.nova(); };
    this.inst.corpo.appendChild(d); this.abas(); this.inst.definirRotulo((this.inst.node.op || {}).titulo || 'terminal', 'desconectado');
  }
  limparReconectar() { const d = this.inst.corpo.querySelector('.term-reconectar'); if (d) d.remove(); }

  copiar(t) { const x = t.getSelection(); if (x) { api.clip.escrever(x); msg('copiado'); } }

  ativar(id) {
    const s = this.sessoes.get(id); if (!s) return;
    this.ativa = id;
    this.sessoes.forEach(o => o.div.classList.toggle('ativa', o.id === id));
    this.abas(); this.rotulo(); this.ajustar();
    setTimeout(() => s.t.focus(), 10);
  }

  fechar(id) {
    const s = this.sessoes.get(id); if (!s) return;
    api.pty.fechar(id); s.t.dispose(); s.div.remove(); this.sessoes.delete(id); SESSOES.delete(id);
    if (this.ativa === id) { const prox = [...this.sessoes.keys()].pop(); if (prox) this.ativar(prox); else if (!this.destruido) { if (this.inst.semReabrir) this.mostrarReconectar('sessão encerrada'); else this.nova(); } }
    this.abas();
  }

  abas() {
    const el = this.inst.meio.querySelector('.term-abas'); el.innerHTML = '';
    if (this.sessoes.size < 2 && ![...this.sessoes.values()].some(s => /·|▶/.test(s.nome))) return;
    this.sessoes.forEach(s => {
      const b = document.createElement('button');
      b.className = s.id === this.ativa ? 'ativa' : '';
      b.innerHTML = `${U.esc(s.nome.length > 22 ? s.nome.slice(0, 21) + '…' : s.nome)}<span class="x" title="fechar (Ctrl+Shift+W)">×</span>`; b.title = s.nome;
      b.onclick = (e) => { if (e.target.classList.contains('x')) this.fechar(s.id); else this.ativar(s.id); };
      el.appendChild(b);
    });
  }

  ajustar() {
    const s = this.sessoes.get(this.ativa); if (!s || !s.div.offsetWidth) return;
    try { s.fit.fit(); api.pty.redimensionar(s.id, s.t.cols, s.t.rows); } catch {}
  }

  executar(cmd) { const s = this.sessoes.get(this.ativa); if (!s) return; api.pty.escrever(s.id, cmd + '\r'); s.t.focus(); }

  destruir() {
    this.destruido = true; this.ro.disconnect();
    for (const id of [...this.sessoes.keys()]) { const s = this.sessoes.get(id); api.pty.fechar(id); s.t.dispose(); SESSOES.delete(id); }
    this.sessoes.clear();
    if (ultimoTerminal === this) ultimoTerminal = null;
  }
}

api.pty.aoReceber((id, d) => {
  const s = SESSOES.get(id);
  if (s) s.t.write(d); else { if (!PENDENTES.has(id)) PENDENTES.set(id, []); PENDENTES.get(id).push(d); }
});
api.pty.aoSair((id) => {
  const s = SESSOES.get(id); if (!s) return;
  s.t.write('\r\n\x1b[90m[processo encerrado]\x1b[0m\r\n');
  setTimeout(() => s.painel.fechar(id), 600);
});


function menu(itens, x, y) {
  fecharMenu();
  const m = document.createElement('div'); m.className = 'menu-susp'; m.id = 'menu-susp';
  for (const it of itens) {
    if (it === '-') { m.insertAdjacentHTML('beforeend', '<div class="sep"></div>'); continue; }
    if (it.cab) { m.insertAdjacentHTML('beforeend', `<div class="cab-m">${U.esc(it.cab)}</div>`); continue; }
    const b = document.createElement('button');
    b.innerHTML = `${it.marcado ? '<span class="vd">●</span> ' : ''}${U.esc(it.rotulo)}${it.dica ? `<span class="dica-m">${U.esc(it.dica)}</span>` : ''}`;
    if (it.desativado) b.disabled = true;
    b.onclick = () => { fecharMenu(); it.acao && it.acao(); };
    m.appendChild(b);
  }
  document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(4, Math.min(x, innerWidth - w - 6)) + 'px';
  m.style.top = Math.max(4, (y + h > innerHeight - 6 ? y - h - 30 : y)) + 'px';
  setTimeout(() => document.addEventListener('mousedown', fecharMenuFora, { once: true }), 0);
}
function fecharMenuFora(e) { const m = $('#menu-susp'); if (m && m.contains(e.target)) { document.addEventListener('mousedown', fecharMenuFora, { once: true }); return; } fecharMenu(); }
function fecharMenu() { const m = $('#menu-susp'); if (m) m.remove(); }


function divisorFixo(divisor, alvo, chave, lado, min, max) {
  const aplicar = (w) => { alvo.style.flex = `0 0 ${w}px`; };
  const salvo = E.cfg && E.cfg.tamanhos && E.cfg.tamanhos[chave];
  if (salvo) aplicar(salvo);
  divisor.addEventListener('pointerdown', (ev) => {
    ev.preventDefault(); divisor.setPointerCapture(ev.pointerId); divisor.classList.add('arrastando'); document.body.classList.add('redimensionando');
    const pai = divisor.parentElement.getBoundingClientRect();
    let w = alvo.offsetWidth;
    const mover = (e) => { w = lado === 'esq' ? e.clientX - pai.left - 8 : pai.right - e.clientX - 8; w = Math.max(min, Math.min(max, w)); aplicar(w); };
    divisor.addEventListener('pointermove', mover);
    divisor.addEventListener('pointerup', () => {
      divisor.removeEventListener('pointermove', mover); divisor.classList.remove('arrastando'); document.body.classList.remove('redimensionando');
      api.config.definir({ tamanhos: { ...(E.cfg.tamanhos || {}), [chave]: Math.round(w) } }).then(c => { E.cfg = c; });
    }, { once: true });
  });
}
