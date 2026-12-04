/* GiraXterm — servidores: lista, visão geral, servidor aberto (terminal SSH + SFTP + monitor), cadastro e alertas */
const Srv = {
  d: { servidores: [], estado: {}, alertas: [], regras: [] },
  sel: null, filtroGrupo: '', fechados: new Set(), abertos: new Map(), monitorVisivel: true,

  async carregar() {
    try { this.d = await api.srv.painel(); } catch { return; }
    try { this.pb = await api.pb.estado(); } catch { this.pb = null; }
    renderStatus();
    if (E.vista === 'servidores') this.render();
  },
  est(id) { return this.d.estado[id] || { status: 'aguardando' }; },
  srv(id) { return this.d.servidores.find(s => s.id === id); },
  ativos() { return this.d.alertas.filter(a => !a.fim); },
  contagem() { return this.ativos().filter(a => a.nivel !== 'info').length; },
  foraDoAr() { return this.d.servidores.filter(s => ['offline', 'erro'].includes(this.est(s.id).status)).length; },

  cor(st) { return { online: 'var(--verde)', offline: 'var(--vermelho)', erro: 'var(--vermelho)', pausado: 'var(--fraco)', aguardando: 'var(--fraco)' }[st] || 'var(--fraco)'; },
  corServidor(s) {
    const e = this.est(s.id);
    if (e.status !== 'online') return this.cor(e.status);
    const al = this.ativos().filter(a => a.servidor === s.id);
    return al.some(a => a.nivel === 'critico') ? 'var(--vermelho)' : al.some(a => a.nivel === 'atencao') ? 'var(--amarelo)' : 'var(--verde)';
  },

  render() { this.renderLista(); this.renderCentro(); this.renderAbas(); },

  // ---------- abas dos servidores abertos ----------
  renderAbas() {
    const el = $('#srv-abas');
    const abertos = [...this.abertos.keys()].filter(id => this.srv(id));
    let h = `<button class="srv-aba${!this.sel ? ' ativa' : ''}" data-aba=""><span class="vd">◆</span> visão geral</button>`;
    for (const id of abertos) {
      const s = this.srv(id), a = this.abertos.get(id), n = a.term.sessoes.size;
      h += `<button class="srv-aba${this.sel === id ? ' ativa' : ''}" data-aba="${id}" title="${U.esc(s.usuario + '@' + s.host)} · botão do meio fecha"><span style="color:${this.corServidor(s)}">●</span> ${U.esc(s.nome)}${n ? ` <span class="fraco">${n}</span>` : ''}<span class="x" data-fechar-aba="${id}" title="fechar (encerra as sessões SSH)">×</span></button>`;
    }
    if (abertos.length > 1) h += `<button class="srv-aba fechar-todas" data-fechar-todas="1" title="fechar todos os servidores abertos">fechar todas</button>`;
    el.innerHTML = h;
  },
  fecharAba(id) {
    const a = this.abertos.get(id); if (!a) return;
    this.fechar(id); this.render();
  },

  // ---------- lista lateral ----------
  renderLista() {
    const q = ($('#srv-busca').value || '').toLowerCase();
    const grupos = new Map();
    if (!q) for (const g of (this.d.grupos || [])) grupos.set(g, []);
    for (const s of this.d.servidores) {
      if (q && !(s.nome + ' ' + s.host + ' ' + s.grupo).toLowerCase().includes(q)) continue;
      if (!grupos.has(s.grupo)) grupos.set(s.grupo, []); grupos.get(s.grupo).push(s);
    }
    const fora = this.foraDoAr(), at = this.contagem();
    let h = `<div class="srv-it${!this.sel ? ' ativo' : ''}" data-srv=""><span class="vd">◆</span><span class="nm">visão geral</span><span class="fraco">${this.d.servidores.length}</span></div>`;
    for (const [g, lista] of [...grupos.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const fechado = this.fechados.has(g);
      h += `<div class="srv-grupo" data-grupo="${U.esc(g)}" title="botão direito: renomear, novo servidor, excluir">${fechado ? '▸' : '▾'} ${U.esc(g)} · ${lista.length}</div>`;
      if (fechado) continue;
      if (!lista.length) h += `<div class="srv-vazio-grupo" data-grupo-alvo="${U.esc(g)}">vazio · arraste servidores para cá</div>`;
      for (const s of lista.sort((a, b) => a.nome.localeCompare(b.nome))) {
        const e = this.est(s.id);
        const val = e.status === 'online' ? `${Math.round(e.cpu || 0)}%` : e.status === 'offline' ? 'offline' : e.status === 'erro' ? 'erro' : e.status === 'pausado' ? (s.pendente ? 'sem senha' : 'pausado') : '…';
        const sessoes = this.abertos.get(s.id) ? this.abertos.get(s.id).term.sessoes.size : 0;
        h += `<div class="srv-it${this.sel === s.id ? ' ativo' : ''}" data-srv="${s.id}" draggable="true" data-dica="${U.esc(`${s.usuario}@${s.host}:${s.porta}${e.so ? '\n' + e.so : ''}${e.erro ? '\n' + e.erro : ''}`)}"><span style="color:${this.corServidor(s)}">●</span><span class="nm">${U.esc(s.nome)}${sessoes ? ' <span class="fraco">›_</span>' : ''}</span><span class="${['offline', 'erro'].includes(e.status) ? 'vm' : 'fraco'}">${val}</span></div>`;
      }
    }
    if (!this.d.servidores.length) h += '<div class="vazio">nenhum servidor ainda.</div>';
    $('#srv-lista').innerHTML = h;
    $('#srv-resumo').innerHTML = `${this.d.servidores.length}${fora ? ` · <span class="vm">${fora} fora</span>` : ''}${at ? ` · <span class="al">${at} alerta${at > 1 ? 's' : ''}</span>` : ''}`;
  },

  // ---------- centro ----------
  renderCentro() {
    const c = $('#srv-centro');
    if (!this.sel || !this.srv(this.sel)) { this.sel = null; if (!this.elGeral) { this.elGeral = document.createElement('div'); this.elGeral.className = 'srv-geral'; } if (c.firstChild !== this.elGeral) c.replaceChildren(this.elGeral); this.renderGeral(); return; }
    const a = this.abrirDetalhe(this.sel);
    if (c.firstChild !== a.el) c.replaceChildren(a.el);
    this.renderDetalhe(a);
    requestAnimationFrame(() => a.term.ajustar());
  },

  renderGeral() {
    const el = this.elGeral;
    if (!this.d.servidores.length) {
      el.innerHTML = `<div class="srv-boasvindas"><h2>bem-vindo ao GiraXterm</h2><p>Cadastre os servidores Linux para abrir terminais SSH, navegar pelos arquivos (SFTP) e acompanhar CPU, memória, discos e serviços, com alertas no Windows.</p>
        <p class="fraco">Nada é instalado nos servidores: o GiraXterm lê as informações pelo próprio SSH. Senhas e chaves ficam cifradas pelo Windows.</p>
        <p class="fraco">Recebeu uma lista da equipe? <b>importar ▾</b> › de um arquivo de lista. Também dá para trazer do PuTTY, do ~/.ssh/config e do Devbox.</p>
        <div class="acoes"><button class="botao" data-sa="novo">+ cadastrar servidor</button><button class="botao sec" data-sa="importar">importar ▾</button></div></div>`;
      return;
    }
    const n = this.d.servidores.length, ok = this.d.servidores.filter(s => this.corServidor(s) === 'var(--verde)').length;
    const grupos = [...new Set(this.d.servidores.map(s => s.grupo))].sort();
    const lista = this.d.servidores.filter(s => !this.filtroGrupo || s.grupo === this.filtroGrupo).sort((a, b) => a.grupo.localeCompare(b.grupo) || a.nome.localeCompare(b.nome));
    const cards = lista.map(s => this.htmlCartao(s)).join('');
    const ativos = this.ativos().sort((a, b) => b.inicio - a.inicio);
    const recentes = this.d.alertas.filter(a => a.fim).sort((a, b) => b.fim - a.fim).slice(0, 6);
    const sessoes = [...this.abertos.entries()].filter(([, a]) => a.term.sessoes.size);
    const hora = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    el.innerHTML = `<div class="srv-geral-main">
      <div class="srv-barra"><b>servidores</b><span class="fraco">${n} monitorado${n > 1 ? 's' : ''}</span><span class="vd">● ${ok} ok</span>
        ${this.d.servidores.length - ok - this.foraDoAr() ? `<span class="al">● ${this.d.servidores.length - ok - this.foraDoAr()} atenção</span>` : ''}${this.foraDoAr() ? `<span class="vm">● ${this.foraDoAr()} fora do ar</span>` : ''}
        <span class="dir"><select id="srv-filtro" aria-label="filtrar por grupo"><option value="">todos os grupos</option>${grupos.map(g => `<option ${g === this.filtroGrupo ? 'selected' : ''}>${U.esc(g)}</option>`).join('')}</select>
        <button class="mini largo" data-sa="passbolt" title="senhas dos servidores direto do Passbolt">Passbolt${this.pb && this.pb.configurado ? (this.pb.desbloqueado ? ' ●' : ' ○') : ''}</button><button class="mini largo" data-sa="regras">regras de alerta</button><button class="mini largo" data-sa="novo">+ servidor</button></span></div>
      ${this.pb && !this.pb.desbloqueado && this.d.servidores.some(x => x.auth === 'passbolt') ? `<div class="srv-aviso-pb"><span class="al">●</span> O Passbolt está bloqueado: ${this.d.servidores.filter(x => x.auth === 'passbolt').length} servidor(es) que usam senha do Passbolt não conseguem conectar. <button class="botao" data-sa="passbolt">desbloquear</button></div>` : ''}
      <div class="srv-cartoes">${cards}</div></div>
      <aside class="srv-geral-lado">
        <section><div class="srv-sec-tit"><b>alertas</b><span class="fraco">${ativos.length ? ativos.length + ' ativo' + (ativos.length > 1 ? 's' : '') : 'tudo certo'}</span></div>
          ${ativos.map(a => `<div class="srv-al ${a.nivel}" data-srv="${a.servidor}"><span class="t">${{ critico: 'crítico', atencao: 'atenção', info: 'info' }[a.nivel]} · ${hora(a.inicio)}</span><b>${U.esc(a.nomeServidor)}</b> ${U.esc(a.nomeRegra)}<span class="m">${U.esc(a.msg)}</span></div>`).join('') || '<div class="fraco pad">nenhum alerta ativo</div>'}
          ${recentes.length ? '<div class="srv-sub">resolvidos</div>' + recentes.map(a => `<div class="srv-al ok" data-srv="${a.servidor}"><span class="t">${hora(a.fim)} · durou ${Math.max(1, Math.round((a.fim - a.inicio) / 60000))} min</span><b>${U.esc(a.nomeServidor)}</b> ${U.esc(a.nomeRegra)}</div>`).join('') : ''}
        </section>
        <section><div class="srv-sec-tit"><b>sessões abertas</b></div>
          ${sessoes.map(([id, a]) => `<div class="srv-ses" data-srv="${id}">▸ ${U.esc((this.srv(id) || {}).nome || id)} <span class="fraco">· ${a.term.sessoes.size} aba${a.term.sessoes.size > 1 ? 's' : ''}</span></div>`).join('') || '<div class="fraco pad">nenhuma sessão SSH aberta</div>'}
        </section>
      </aside>`;
    $('#srv-filtro', el).onchange = (e) => { this.filtroGrupo = e.target.value; this.renderGeral(); };
  },

  htmlCartao(s) {
    const e = this.est(s.id);
    const cor = this.corServidor(s);
    const barra = (rot, v) => { const c = v >= 90 ? 'var(--vermelho)' : v >= 75 ? 'var(--amarelo)' : 'var(--verde)'; return `<span>${rot}</span><span class="b"><i style="width:${Math.min(100, v)}%;background:${c}"></i></span><span class="v">${Math.round(v)}%</span>`; };
    let corpo;
    if (e.status === 'online') {
      const disco = Math.max(0, ...(e.discos || []).map(d => d.pct));
      const hist = (this.histCache && this.histCache[s.id]) || [];
      corpo = `<div class="srv-barras">${barra('CPU', e.cpu || 0)}${barra('mem', e.memPct || 0)}${barra('disco', disco)}</div>
        ${spark(hist.map(x => x.cpu))}
        <div class="srv-rod"><span>load ${(e.load || [0])[0].toFixed(2)} · ligado ${fmtDur(e.uptime)}</span><button class="mini largo" data-sa="ssh" data-id="${s.id}">ssh ›</button></div>`;
    } else if (e.status === 'offline' || e.status === 'erro') {
      corpo = `<div class="vm srv-erro">${e.status === 'offline' ? `sem resposta${e.offlineDesde ? ' há ' + fmtDur((Date.now() - e.offlineDesde) / 1000) : ''}` : 'falha ao coletar'}<br><span class="fraco">${U.esc(e.erro || '')}</span></div>
        <div class="srv-rod"><button class="mini largo" data-sa="coletar" data-id="${s.id}">testar agora</button><button class="mini largo" data-sa="silenciar" data-id="${s.id}">${s.silenciarAte > Date.now() ? 'silenciado' : 'silenciar 1 h'}</button></div>`;
    } else corpo = `<div class="fraco srv-erro">${e.status === 'pausado' ? (s.pendente ? 'importado: informe a senha ou chave em editar' : 'monitoramento pausado') : 'conectando…'}</div>`;
    return `<div class="srv-cartao" data-srv="${s.id}" style="${cor === 'var(--verde)' || cor === 'var(--fraco)' ? '' : `border-color:color-mix(in srgb, ${cor} 45%, transparent)`}">
      <div class="srv-cab"><span style="color:${cor}">●</span><b>${U.esc(s.nome)}</b><span class="fraco">${e.latencia != null ? e.latencia + ' ms' : ''}</span></div>
      <div class="fraco srv-sub2">${U.esc(s.host)} · ${U.esc(e.so || s.grupo)}</div>${corpo}</div>`;
  },

  // ---------- servidor aberto ----------
  abrirDetalhe(id) {
    let a = this.abertos.get(id);
    if (a) return a;
    const el = document.createElement('div'); el.className = 'srv-det';
    el.innerHTML = `<div class="srv-det-cab"></div>
      <div class="srv-det-corpo"><div class="srv-trabalho"><div class="srv-sftp"></div><div class="divisor v srv-div-sftp"></div><div class="srv-term"></div></div><aside class="srv-mon rolavel"></aside></div>`;
    a = { id, el, modo: 'terminal', sftp: { caminho: null, itens: [], hist: [], ocultos: false, sel: null } };
    // terminal SSH reaproveitando o painel de terminal
    const tel = document.createElement('div'); tel.className = 'painel';
    tel.innerHTML = '<div class="cab"><span class="rot"></span><div class="cab-meio"></div><span class="cab-dir"><span class="cab-extra"></span></span></div><div class="corpo"></div><div class="srv-rapidos"></div>';
    $('.srv-term', el).appendChild(tel);
    const inst = {
      id: 'srv-' + id, tipo: 'terminal', aba: 'srv', el: tel, semConfig: true, semReabrir: true,
      node: { op: { perfil: 'ssh:' + id, titulo: 'ssh' } },
      cab: $('.cab', tel), rot: $('.rot', tel), meio: $('.cab-meio', tel), extra: $('.cab-extra', tel), corpo: $('.corpo', tel),
      definirRotulo(x, y) { this.rot.innerHTML = `<b>${U.esc(x)}</b>${y ? ` · ${U.esc(y)}` : ''}`; },
    };
    a.term = new TermPainel(inst);
    this.montarRapidos(a, $('.srv-rapidos', tel));
    this.montarSftp(a);
    this.abertos.set(id, a);
    return a;
  },

  renderDetalhe(a) {
    const s = this.srv(a.id); const e = this.est(a.id);
    const silenciado = s.silenciarAte > Date.now();
    $('.srv-det-cab', a.el).innerHTML = `<span style="color:${this.corServidor(s)}">●</span><b class="nome">${U.esc(s.nome)}</b>
      <span class="fraco">${U.esc(s.usuario)}@${U.esc(s.host)}:${s.porta}${e.so ? ' · ' + U.esc(e.so) : ''}${e.uptime ? ' · ligado há ' + fmtDur(e.uptime) : ''}${e.latencia != null ? ' · ' + e.latencia + ' ms' : ''}</span>
      <span class="dir"><span class="seg">${['terminal', 'arquivos', 'lado a lado'].map(m => `<button data-modo="${m}" class="${a.modo === m ? 'ativa' : ''}">${m}</button>`).join('')}</span>
      <button class="mini largo" data-da="monitor">${this.monitorVisivel ? 'monitor ▸' : '◂ monitor'}</button>
      <button class="mini largo" data-da="silenciar" title="silenciar alertas deste servidor">${silenciado ? 'silenciado até ' + new Date(s.silenciarAte).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'silenciar 1 h'}</button>
      <button class="mini largo" data-da="editar">editar</button><button class="mini" data-da="mais" title="mais opções">⋯</button></span>`;
    $$('.srv-det-cab [data-modo]', a.el).forEach(b => b.onclick = () => { a.modo = b.dataset.modo; this.aplicarModo(a); this.renderDetalhe(a); });
    $('.srv-det-cab [data-da=monitor]', a.el).onclick = () => { this.monitorVisivel = !this.monitorVisivel; this.renderDetalhe(a); setTimeout(() => a.term.ajustar(), 30); };
    $('.srv-det-cab [data-da=silenciar]', a.el).onclick = async () => { await api.srv.silenciar(s.id, silenciado ? 0 : 60); msg(silenciado ? 'alertas reativados' : 'alertas silenciados por 1 h'); };
    $('.srv-det-cab [data-da=editar]', a.el).onclick = () => formServidor(s);
    $('.srv-det-cab [data-da=mais]', a.el).onclick = (ev) => {
      const r = ev.currentTarget.getBoundingClientRect();
      menu([
        { rotulo: 'nova aba SSH', acao: () => { if (a.modo === 'arquivos') { a.modo = 'terminal'; this.aplicarModo(a); } a.term.nova({ perfil: 'ssh:' + s.id }); } },
        { rotulo: 'coletar métricas agora', acao: () => api.srv.coletar(s.id) },
        { rotulo: 'gerar e instalar chave SSH…', acao: () => assistenteChave(s) },
        { rotulo: 'abrir terminal SSH num painel…', acao: () => msg('nos painéis: ⋯ › trocar por › terminal, depois ▾ › SSH · ' + s.nome) },
        '-',
        { rotulo: 'esquecer identidade do servidor', dica: 'se ele foi reinstalado', acao: async () => { if (await confirmar('esquecer a identidade de ' + s.nome + '?', 'Use só se o servidor foi reinstalado ou trocou a chave SSH. Na próxima conexão a nova identidade será aceita.')) { await api.srv.esquecerHost(s.id); msg('identidade esquecida'); } } },
        { rotulo: 'excluir servidor', acao: async () => { if (await confirmar('excluir ' + s.nome + '?', 'Remove o cadastro, o histórico de métricas e a senha salva. Nada é alterado no servidor.')) { this.fechar(s.id); await api.srv.excluir(s.id); } } },
      ], r.right - 260, r.bottom + 4);
    };
    a.el.classList.toggle('sem-monitor', !this.monitorVisivel);
    this.aplicarModo(a);
    this.renderMonitor(a);
  },

  aplicarModo(a) {
    const t = $('.srv-trabalho', a.el);
    t.classList.remove('m-terminal', 'm-arquivos', 'm-lado');
    t.classList.add(a.modo === 'terminal' ? 'm-terminal' : a.modo === 'arquivos' ? 'm-arquivos' : 'm-lado');
    if (a.modo !== 'terminal' && !a.sftp.caminho && !a.sftp.carregando) this.navegar(a, null);
    setTimeout(() => a.term.ajustar(), 30);
  },

  fechar(id) {
    const a = this.abertos.get(id); if (!a) return;
    a.term.destruir(); a.el.remove(); this.abertos.delete(id);
    if (this.sel === id) { const resto = [...this.abertos.keys()]; this.sel = resto.length ? resto[resto.length - 1] : null; }
  },

  abrir(id) { this.sel = id || null; if (E.vista !== 'servidores') irPara('servidores'); else this.render(); },

  async renderMonitor(a) {
    const el = $('.srv-mon', a.el); if (!this.monitorVisivel) return;
    const e = this.est(a.id); const s = this.srv(a.id);
    if (e.status !== 'online') {
      el.innerHTML = `<section><b>monitor</b><div class="${['offline', 'erro'].includes(e.status) ? 'vm' : 'fraco'} pad">${e.status === 'pausado' ? ((this.srv(a.id) || {}).pendente ? 'importado sem credencial: informe a senha ou chave em editar e o monitoramento começa sozinho' : 'monitoramento pausado (editar › monitoramento)') : e.status === 'aguardando' ? 'coletando…' : U.esc(e.erro || e.status)}</div></section>`;
      return;
    }
    let hist = [];
    try { hist = await api.srv.historico(a.id); } catch {}
    const ult = hist.filter(x => x.t > Date.now() - 3600e3);
    const limite = ((this.d.regras.find(r => r.chave === 'cpu') || {}).limite) || 90;
    const gb = (b) => (b / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    const linha = (rot, usado, total, txt) => { const p = total ? usado / total * 100 : 0; const c = p >= 90 ? 'var(--vermelho)' : p >= 75 ? 'var(--amarelo)' : 'var(--verde)'; return `<span class="r">${U.esc(rot)}</span><span class="b"><i style="width:${Math.min(100, p)}%;background:${c}"></i></span><span class="v">${txt}</span>`; };
    const mb = (bits) => bits >= 1e6 ? (bits / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' Mb/s' : Math.round(bits / 1e3) + ' kb/s';
    el.innerHTML = `
      <section><div class="srv-sec-tit"><b>CPU</b><span class="fraco">última hora · ${e.nucleos || '?'} núcleos</span><b class="grande">${Math.round(e.cpu)}%</b></div>${grafico(ult.map(x => x.cpu), limite)}
        <div class="srv-eixo"><span>${ult.length ? new Date(ult[0].t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''}</span><span>alerta em ${limite}%</span><span>agora</span></div></section>
      <section class="srv-grade">${linha('memória', e.memUsada, e.memTotal, `${gb(e.memUsada)}/${gb(e.memTotal)} GB`)}${e.swapTotal ? linha('swap', e.swapUsada, e.swapTotal, `${gb(e.swapUsada)}/${gb(e.swapTotal)} GB`) : ''}
        ${(e.discos || []).map(d => linha(d.ponto, d.usado, d.total, `${gb(d.usado)}/${gb(d.total)} GB`)).join('')}
        <span class="r">rede</span><span class="fraco" style="grid-column:span 2">↓ ${mb(e.rx || 0)} · ↑ ${mb(e.tx || 0)}</span>
        <span class="r">load</span><span class="fraco" style="grid-column:span 2">${e.load.map(x => x.toFixed(2)).join(' · ')} <span class="fraco">(1, 5, 15 min)</span></span></section>
      ${(e.servicos || []).length ? `<section><b>serviços</b><div class="srv-svc">${e.servicos.map(v => `<span><span style="color:${v.ativo ? 'var(--verde)' : 'var(--vermelho)'}">●</span> ${U.esc(v.nome)}</span><span class="fraco">${v.ativo ? 'ativo' : U.esc(v.estado)}</span><button class="mini largo" data-svc="${U.esc(v.nome)}" title="reiniciar no terminal (pede a senha do sudo)">reiniciar</button>`).join('')}</div></section>` : ''}
      ${e.portas ? `<section><b>portas</b><div class="srv-svc">${Object.entries(e.portas).map(([p, ok]) => `<span><span style="color:${ok ? 'var(--verde)' : 'var(--vermelho)'}">●</span> ${p}</span><span class="fraco">${ok ? 'aberta' : 'fechada'}</span><span></span>`).join('')}</div></section>` : ''}
      <section><b>processos</b><div class="srv-proc"><span class="fraco">nome</span><span class="fraco">CPU</span><span class="fraco">mem</span>${(e.processos || []).slice(0, 7).map(p => `<span>${U.esc(p.nome)}</span><span>${p.cpu.toFixed(1)}%</span><span>${U.fmtBytes(p.mem)}</span>`).join('')}</div></section>
      <div class="fraco srv-coleta">coletado às ${new Date(e.quando).toLocaleTimeString('pt-BR')} · a cada ${s.intervalo || 30} s</div>`;
    $$('[data-svc]', el).forEach(b => b.onclick = () => this.noTerminal(a, `sudo systemctl restart ${b.dataset.svc} && systemctl status ${b.dataset.svc} --no-pager | head -5`));
  },

  noTerminal(a, cmd) {
    if (a.modo === 'arquivos') { a.modo = 'lado a lado'; this.renderDetalhe(a); }
    a.term.executar(cmd);
  },

  // ---------- comandos rápidos ----------
  montarRapidos(a, el) {
    const R = [['disco', 'df -h -x tmpfs -x devtmpfs'], ['memória', 'free -h'], ['top processos', 'ps aux --sort=-%cpu | head -15'], ['serviços com falha', 'systemctl --failed --no-pager'], ['erros recentes', 'journalctl -p err -n 30 --no-pager'], ['últimos logins', 'last -n 10']];
    el.innerHTML = `<span class="fraco">rápidos:</span>${R.map(([n, c]) => `<button class="mini largo" data-c="${U.esc(c)}" title="${U.esc(c)}">${n}</button>`).join('')}<button class="mini largo" data-c="@meus">meus comandos ▾</button>`;
    el.onclick = async (ev) => {
      const b = ev.target.closest('[data-c]'); if (!b) return;
      if (b.dataset.c !== '@meus') return this.noTerminal(a, b.dataset.c);
      const lista = meusComandos();
      const r = b.getBoundingClientRect();
      menu([...(lista.length ? [{ cab: 'meus comandos' }, ...lista.map(x => ({ rotulo: x.nome, dica: x.codigo.split('\n')[0].slice(0, 40), acao: () => this.rodarScript(a, x) }))] : [{ cab: 'nenhum comando salvo ainda' }]), '-', { rotulo: 'editar meus comandos…', acao: () => abrirConfig('comandos') }], r.left, r.top - 8);
    };
  },
  async rodarScript(a, sc) {
    const vals = {};
    for (const p of sc.params) { const v = await pedirTexto(sc.nome, p.nome, p.padrao); if (v === null) return; vals[p.nome] = v; }
    const cod = substituirParams(sc.codigo, vals);
    if (sc.confirmar && !(await confirmar(`executar "${sc.nome}" em ${(this.srv(a.id) || {}).nome}?`, `<pre class="sc-codigo">${U.esc(cod)}</pre>`))) return;
    this.noTerminal(a, cod.includes('\n') ? `bash -s <<'GIRAXTERM_FIM'\n${cod}\nGIRAXTERM_FIM` : cod);
  },

  // ---------- SFTP ----------
  montarSftp(a) {
    const el = $('.srv-sftp', a.el);
    el.innerHTML = `<div class="painel"><div class="cab sftp-barra">
        <button class="mini" data-f="voltar" title="voltar">←</button><button class="mini" data-f="subir" title="pasta acima">↑</button><button class="mini" data-f="home" title="pasta inicial">⌂</button>
        <input class="sftp-caminho" spellcheck="false" aria-label="caminho"><button class="mini" data-f="atualizar" title="atualizar">↻</button>
        <span class="cab-dir"><button class="mini largo" data-f="pasta">+ pasta</button><button class="mini largo" data-f="enviar" title="enviar arquivos ou uma pasta inteira (ou arraste do Windows)">enviar ▾</button><button class="mini" data-f="ocultos" title="mostrar ocultos">.*</button></span></div>
      <div class="corpo rolavel sftp-lista" tabindex="0"></div><div class="sftp-rodape fraco"></div></div>`;
    const lista = $('.sftp-lista', el);
    el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => this.acaoSftp(a, b.dataset.f));
    $('.sftp-caminho', el).onkeydown = (e) => { if (e.key === 'Enter') this.navegar(a, e.target.value.trim()); };
    lista.addEventListener('click', (e) => { const r = e.target.closest('[data-nome]'); if (!r) return; a.sftp.sel = r.dataset.nome; lista.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); r.classList.add('sel'); });
    lista.addEventListener('dblclick', (e) => { const r = e.target.closest('[data-nome]'); if (r) this.abrirItem(a, r.dataset.nome); });
    lista.addEventListener('contextmenu', (e) => { e.preventDefault(); const r = e.target.closest('[data-nome]'); if (r) { a.sftp.sel = r.dataset.nome; r.click(); } this.menuSftp(a, r ? r.dataset.nome : null, e.clientX, e.clientY); });
    lista.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace') { e.preventDefault(); this.acaoSftp(a, 'subir'); }
      else if (e.key === 'Enter' && a.sftp.sel) this.abrirItem(a, a.sftp.sel);
      else if (e.key === 'Delete' && a.sftp.sel) this.excluirItem(a, a.sftp.sel);
      else if (e.key === 'F2' && a.sftp.sel) this.renomearItem(a, a.sftp.sel);
    });
    const alvoPasta = (e) => { const r = e.target.closest('[data-nome]'); const it = r && this.item(a, r.dataset.nome); return it && it.tipo === 'pasta' ? this.juntar(a.sftp.caminho, it.nome) : null; };
    lista.addEventListener('dragover', (e) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault(); lista.classList.add('soltar');
      lista.querySelectorAll('.alvo-soltar').forEach(x => x.classList.remove('alvo-soltar'));
      const p = alvoPasta(e); if (p) e.target.closest('[data-nome]').classList.add('alvo-soltar');
    });
    lista.addEventListener('dragleave', (e) => { if (!lista.contains(e.relatedTarget)) { lista.classList.remove('soltar'); lista.querySelectorAll('.alvo-soltar').forEach(x => x.classList.remove('alvo-soltar')); } });
    lista.addEventListener('drop', async (e) => {
      e.preventDefault(); lista.classList.remove('soltar'); lista.querySelectorAll('.alvo-soltar').forEach(x => x.classList.remove('alvo-soltar'));
      const locais = [...e.dataTransfer.files].map(f => api.srv.caminhoDe(f)).filter(Boolean);
      if (!locais.length || !a.sftp.caminho) return;
      const p = alvoPasta(e);
      this.enviarPara(a, locais, p || a.sftp.caminho);
    });
    // divisor entre SFTP e terminal
    const dv = $('.srv-div-sftp', a.el);
    dv.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); dv.setPointerCapture(ev.pointerId); document.body.classList.add('redimensionando');
      const t = $('.srv-trabalho', a.el).getBoundingClientRect();
      const mover = (m) => { const w = Math.max(220, Math.min(t.width - 260, m.clientX - t.left)); el.style.flex = `0 0 ${w}px`; };
      dv.addEventListener('pointermove', mover);
      dv.addEventListener('pointerup', () => { dv.removeEventListener('pointermove', mover); document.body.classList.remove('redimensionando'); a.term.ajustar(); }, { once: true });
    });
  },

  async navegar(a, caminho, semHistorico) {
    const el = $('.srv-sftp', a.el);
    a.sftp.carregando = true;
    $('.sftp-rodape', el).textContent = 'carregando…';
    try {
      const r = await api.srv.listar(a.id, caminho);
      if (!semHistorico && a.sftp.caminho && a.sftp.caminho !== r.caminho) a.sftp.hist.push(a.sftp.caminho);
      a.sftp.caminho = r.caminho; a.sftp.itens = r.itens; a.sftp.sel = null;
      this.renderSftp(a);
    } catch (e) { $('.sftp-rodape', el).innerHTML = `<span class="vm">${U.esc(limparErro(e))}</span>`; }
    a.sftp.carregando = false;
  },

  renderSftp(a) {
    const el = $('.srv-sftp', a.el);
    $('.sftp-caminho', el).value = a.sftp.caminho;
    const itens = a.sftp.itens.filter(i => a.sftp.ocultos || !i.nome.startsWith('.'));
    const dt = (ms) => { const d = new Date(ms); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`; };
    $('.sftp-lista', el).innerHTML = `<div class="sftp-cab"><span>nome</span><span>tamanho</span><span>modificado</span><span>perm.</span></div>` +
      itens.map(i => `<div class="sftp-it ${i.tipo}" data-nome="${U.esc(i.nome)}"><span class="nm">${i.tipo === 'pasta' ? '▸' : i.tipo === 'link' ? '↪' : '·'} ${U.esc(i.nome)}</span><span>${i.tipo === 'pasta' ? '' : fmtTam(i.tamanho)}</span><span>${dt(i.mod)}</span><span>${i.perm}</span></div>`).join('') +
      (itens.length ? '' : '<div class="vazio">pasta vazia</div>');
    $('.sftp-rodape', el).textContent = `${itens.length} itens${a.sftp.itens.length > itens.length ? ` (${a.sftp.itens.length - itens.length} ocultos)` : ''} · arraste arquivos ou pastas do Windows para cá (ou sobre uma pasta) para enviar`;
  },

  juntar(dir, nome) { return (dir.endsWith('/') ? dir : dir + '/') + nome; },
  item(a, nome) { return a.sftp.itens.find(i => i.nome === nome); },

  async abrirItem(a, nome) {
    const i = this.item(a, nome); if (!i) return;
    const c = this.juntar(a.sftp.caminho, nome);
    if (i.tipo === 'pasta' || i.tipo === 'link') return this.navegar(a, c);
    if (i.tamanho > 2 * 1024 * 1024) return this.baixarItem(a, nome);
    this.editarRemoto(a, c);
  },

  async editarRemoto(a, caminho) {
    let txt;
    try { txt = await api.srv.ler(a.id, caminho); } catch (e) { return msg(limparErro(e), true); }
    modal(`<h2>${U.esc(caminho.split('/').pop())} <span class="versao">${U.esc((this.srv(a.id) || {}).nome)}:${U.esc(caminho)}</span></h2>
      <textarea id="m-rem" class="editor-remoto" spellcheck="false">${U.esc(txt)}</textarea>
      <div class="rodape"><span class="fraco" style="margin-right:auto">Ctrl+S salva no servidor</span><button class="botao sec" data-fechar>fechar</button><button class="botao" id="m-salvar">salvar no servidor</button></div>`, (c, fechar) => {
      c.classList.add('larga');
      const ta = $('#m-rem', c);
      const salvar = async () => { try { await api.srv.gravar(a.id, caminho, ta.value); msg('salvo em ' + caminho); fechar(); this.navegar(a, a.sftp.caminho, true); } catch (e) { msg(limparErro(e) + ' (sem permissão? edite com sudo no terminal)', true); } };
      $('#m-salvar', c).onclick = salvar;
      ta.onkeydown = (e) => { if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); salvar(); } if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); } };
    });
  },

  async baixarItem(a, nome) {
    const c = this.juntar(a.sftp.caminho, nome);
    if ((this.item(a, nome) || {}).tipo === 'pasta') return msg('para baixar uma pasta, compacte antes no terminal (tar czf)', true);
    msg('baixando ' + nome + '…');
    try { const dest = await api.srv.baixar(a.id, c); if (dest) { msg('salvo em ' + dest); } } catch (e) { msg(limparErro(e), true); }
  },
  async renomearItem(a, nome) {
    const n = await pedirTexto('renomear', 'novo nome', nome); if (!n || n === nome) return;
    try { await api.srv.renomear(a.id, this.juntar(a.sftp.caminho, nome), n.includes('/') ? n : this.juntar(a.sftp.caminho, n)); this.navegar(a, a.sftp.caminho, true); } catch (e) { msg(limparErro(e), true); }
  },
  async excluirItem(a, nome) {
    const i = this.item(a, nome); if (!i) return;
    const c = this.juntar(a.sftp.caminho, nome);
    if (!(await confirmar(`excluir ${nome}?`, i.tipo === 'pasta' ? `A pasta <b>${U.esc(c)}</b> e tudo dentro dela serão apagados no servidor. Não há lixeira.` : `O arquivo <b>${U.esc(c)}</b> será apagado no servidor. Não há lixeira.`))) return;
    try { await api.srv.excluirRemoto(a.id, c, i.tipo === 'pasta'); msg('excluído'); this.navegar(a, a.sftp.caminho, true); } catch (e) { msg(limparErro(e), true); }
  },

  menuSftp(a, nome, x, y) {
    const i = nome ? this.item(a, nome) : null;
    const c = nome ? this.juntar(a.sftp.caminho, nome) : a.sftp.caminho;
    menu([
      ...(i ? [
        { cab: nome },
        { rotulo: i.tipo === 'pasta' ? 'abrir' : 'abrir / editar', acao: () => this.abrirItem(a, nome) },
        ...(i.tipo !== 'pasta' ? [{ rotulo: 'baixar…', acao: () => this.baixarItem(a, nome) }] : []),
        { rotulo: 'renomear', dica: 'F2', acao: () => this.renomearItem(a, nome) },
        { rotulo: 'copiar caminho', acao: () => { api.clip.escrever(c); msg('caminho copiado'); } },
        { rotulo: 'abrir no terminal', acao: () => this.noTerminal(a, `cd '${(i.tipo === 'pasta' ? c : a.sftp.caminho).replace(/'/g, "'\\''")}'`) },
        { rotulo: 'excluir', dica: 'Del', acao: () => this.excluirItem(a, nome) },
        '-',
      ] : []),
      { rotulo: 'nova pasta', acao: () => this.acaoSftp(a, 'pasta') },
      { rotulo: 'enviar arquivos…', acao: () => this.acaoSftp(a, 'enviar') },
      { rotulo: 'abrir terminal nesta pasta', acao: () => this.noTerminal(a, `cd '${a.sftp.caminho.replace(/'/g, "'\\''")}'`) },
      { rotulo: 'atualizar', acao: () => this.acaoSftp(a, 'atualizar') },
    ], x, y);
  },

  async acaoSftp(a, f) {
    const cam = a.sftp.caminho || '.';
    if (f === 'voltar') { const p = a.sftp.hist.pop(); if (p) this.navegar(a, p, true); }
    else if (f === 'subir') { if (cam !== '/') this.navegar(a, cam.replace(/\/[^/]+\/?$/, '') || '/'); }
    else if (f === 'home') this.navegar(a, '.');
    else if (f === 'atualizar') this.navegar(a, cam, true);
    else if (f === 'ocultos') { a.sftp.ocultos = !a.sftp.ocultos; this.renderSftp(a); }
    else if (f === 'pasta') { const n = await pedirTexto('nova pasta', 'nome'); if (!n) return; try { await api.srv.criarPasta(a.id, this.juntar(cam, n)); this.navegar(a, cam, true); } catch (e) { msg(limparErro(e), true); } }
    else if (f === 'enviar') {
      const b = $('.srv-sftp [data-f="enviar"]', a.el); const r = b.getBoundingClientRect();
      const escolher = async (tipo) => { const l = await api.srv.escolherEnvio(tipo); if (l && l.length) this.enviarPara(a, l, cam); };
      menu([{ cab: `enviar para ${cam}` }, { rotulo: 'arquivos…', acao: () => escolher('arquivos') }, { rotulo: 'uma pasta inteira…', acao: () => escolher('pasta') }, '-', { cab: 'ou arraste arquivos e pastas do Windows' }], r.left, r.bottom + 4);
    }
  },
  // envia arquivos e pastas (recursivo) mostrando o progresso na barra de baixo
  async enviarPara(a, locais, dir) {
    const nome = (this.srv(a.id) || {}).nome || '';
    const parar = api.srv.aoProgresso((p) => { if (p.id === a.id && !p.fim) msg(`enviando para ${nome}: ${p.feitos + 1}/${p.total} · ${p.nome}`); });
    try {
      const r = await api.srv.enviarVarios(a.id, locais, dir);
      msg(`${r.arquivos} arquivo${r.arquivos === 1 ? '' : 's'}${r.pastas ? ` e ${r.pastas} pasta${r.pastas === 1 ? '' : 's'}` : ''} enviado${r.arquivos === 1 && !r.pastas ? '' : 's'} para ${dir}`);
      if (a.sftp.caminho) this.navegar(a, a.sftp.caminho, true);
    } catch (e) { msg(limparErro(e), true); }
    finally { parar(); }
  },
};

// ---------- Passbolt ----------
function pbEndereco(uri) {
  let u = String(uri || '').trim(); if (!u) return null;
  let porta = 22; const m = /^([a-z][\w+.-]*):\/\/(.*)$/i.exec(u); if (m) u = m[2];
  u = u.replace(/[/?#].*$/, ''); const at = u.lastIndexOf('@'); if (at > 0) u = u.slice(at + 1);
  const pm = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(u); if (!pm) return null;
  if (pm[2] && !(m && /^https?$/i.test(m[1]))) porta = +pm[2];
  const host = pm[1].replace(/^\[|\]$/g, ''); return /^[\w.-]+$|^[0-9a-f:]+$/i.test(host) ? { host, porta } : null;
}
async function configurarPassbolt(depois) {
  const e = await api.pb.estado();
  modal(`<div class="cfg-topo"><h2>Passbolt</h2><span class="versao">${e.configurado ? U.esc(e.usuario || e.url) : 'senhas dos servidores direto do cofre da equipe'}</span></div>
  <div class="cfg-corpo"><nav class="cfg-nav"><button data-sec="con">conexão</button><button data-sec="como">como funciona</button></nav><div class="cfg-secoes">
    <div class="cfg-sec" data-sec="con">
      ${e.configurado ? `<div class="form">
        <label>Passbolt</label><span style="align-self:center">${U.esc(e.url)}</span>
        <label>conta</label><span style="align-self:center">${U.esc(e.nome ? e.nome + ' · ' : '')}${U.esc(e.usuario || '')}</span>
        <label>situação</label><span style="align-self:center" class="${e.desbloqueado ? 'vd' : 'al'}">${e.desbloqueado ? '● desbloqueado' : '● bloqueado: informe a frase secreta'}</span>
        <label for="pb-frase">frase secreta</label><input id="pb-frase" type="password" autocomplete="off" placeholder="${e.desbloqueado ? 'já desbloqueado' : 'a mesma do Passbolt'}">
        <label></label><label class="chk"><input type="checkbox" id="pb-lembrar" ${e.lembrar ? 'checked' : ''}> lembrar a frase neste computador (cifrada pelo Windows)</label>
        <label></label><div class="lin"><button class="botao" id="pb-desbl">${e.desbloqueado ? 'testar' : 'desbloquear e testar'}</button>${e.desbloqueado ? '<button class="botao sec" id="pb-bloq">bloquear</button>' : ''}<button class="botao sec" id="pb-esq">desconectar conta</button></div>
        <label></label><span id="pb-res" class="fraco"></span>
      </div>` : `<p class="fraco" style="margin-top:0">Use o <b>kit de conta</b> do Passbolt (o mesmo do app de desktop): no Passbolt, <b>Gerenciar conta › Configuração do app de desktop › baixar o kit de conta</b>. Ele traz o endereço, o seu usuário e a sua chave.</p>
      <div class="form">
        <label>kit de conta</label><div class="lin"><button class="botao" id="pb-kit">escolher arquivo .passbolt…</button></div>
        <label></label><span class="fraco">ou, sem o kit:</span>
        <label for="pb-url">endereço</label><input id="pb-url" placeholder="https://passbolt.empresa.local" spellcheck="false">
        <label for="pb-uid">ID do usuário</label><input id="pb-uid" placeholder="8e3874ae-4b40-590b-968a-418f704b9d9a" spellcheck="false">
        <div class="ajuda">em Usuários, clique no seu nome: o ID aparece no endereço da página</div>
        <label>chave privada</label><div class="lin"><button class="botao sec" id="pb-asc">escolher .asc (kit de recuperação)…</button><span id="pb-asc-nome" class="fraco" style="align-self:center"></span></div>
        <label></label><label class="chk"><input type="checkbox" id="pb-inseguro"> aceitar certificado HTTPS não confiável (só se o Passbolt interno usar certificado próprio)</label>
        <label></label><div class="lin"><button class="botao" id="pb-salvar">salvar</button></div>
        <label></label><span id="pb-res" class="fraco"></span>
      </div>`}
    </div>
    <div class="cfg-sec" data-sec="como"><div class="ajuda-txt">
      <p>Com o Passbolt conectado, um servidor pode usar a autenticação <b>Passbolt</b>: você escolhe a senha no cofre e ela é <b>buscada na hora de conectar</b>, sem ficar salva no app. Se a senha mudar no Passbolt, a próxima conexão já usa a nova.</p>
      <p>Também dá para <b>importar servidores</b> a partir das senhas do Passbolt (⇣ › do Passbolt): o endereço vem do campo URI (ex.: <code>ssh://root@10.0.1.10:22</code> ou <code>srv-erp.local</code>) e o usuário do campo usuário.</p>
      <p><b>Segurança:</b> a chave privada e (se marcar) a frase ficam cifradas pelo Windows, só na sua conta. As senhas lidas ficam só na memória por 10 minutos. Você só vê as senhas que o Passbolt já compartilha com você.</p>
      <p><b>Limitação:</b> contas com autenticação em 2 fatores (MFA) ativa no Passbolt não são suportadas por enquanto.</p>
    </div></div>
  </div></div>
  <div class="rodape"><button class="botao sec" data-fechar>fechar</button></div>`, (cx, fechar) => {
    cx.classList.add('config');
    const mostrar = (k) => { $$('.cfg-nav button', cx).forEach(b => b.classList.toggle('ativa', b.dataset.sec === k)); $$('.cfg-sec', cx).forEach(sc => sc.classList.toggle('ativa', sc.dataset.sec === k)); };
    $$('.cfg-nav button', cx).forEach(b => b.onclick = () => mostrar(b.dataset.sec)); mostrar('con');
    const res = (t, ok) => { const r = $('#pb-res', cx); if (r) { r.innerHTML = t; r.className = ok === true ? 'vd' : ok === false ? 'vm' : 'fraco'; } };
    const reabrir = () => { fechar(); configurarPassbolt(depois); };
    if (e.configurado) {
      $('#pb-desbl', cx).onclick = async () => {
        res('conectando…');
        try {
          const f = $('#pb-frase', cx).value;
          if (!e.desbloqueado || f) { if (!f) return res('informe a frase secreta', false); await api.pb.desbloquear(f, $('#pb-lembrar', cx).checked); }
          const t = await api.pb.testar();
          res(`✓ conectado como ${U.esc(t.usuario)} · ${t.senhas} senha${t.senhas === 1 ? '' : 's'} visíveis`, true);
          setTimeout(() => { fechar(); if (depois) depois(); }, 900);
        } catch (er) { res(U.esc(limparErro(er)), false); }
      };
      $('#pb-lembrar', cx).onchange = async (ev) => { if (!ev.target.checked) await api.pb.esquecerFrase(); };
      const bq = $('#pb-bloq', cx); if (bq) bq.onclick = async () => { await api.pb.bloquear(); reabrir(); };
      $('#pb-esq', cx).onclick = async () => { if (!(await confirmar('desconectar o Passbolt?', 'Apaga daqui a chave e a frase guardadas. Servidores que usam Passbolt ficam sem conseguir conectar até você conectar de novo.'))) return; await api.pb.esquecer(); configurarPassbolt(depois); };
      setTimeout(() => $('#pb-frase', cx).focus(), 40);
    } else {
      let asc = null;
      $('#pb-kit', cx).onclick = async () => { try { const r = await api.pb.importarKit(); if (r) { reabrir(); msg('kit do Passbolt importado: agora informe a frase secreta'); } } catch (er) { res(U.esc(limparErro(er)), false); } };
      $('#pb-asc', cx).onclick = async () => { const r = await api.pb.escolherChave(); if (r) { asc = r; $('#pb-asc-nome', cx).textContent = r.nome; } };
      $('#pb-salvar', cx).onclick = async () => {
        try { if (!asc) return res('escolha a chave privada (.asc)', false); await api.pb.configurar({ url: $('#pb-url', cx).value, userId: $('#pb-uid', cx).value, arquivoChave: asc.caminho, inseguro: $('#pb-inseguro', cx).checked }); reabrir(); }
        catch (er) { res(U.esc(limparErro(er)), false); }
      };
    }
  });
}
async function importarDoPassbolt() {
  const e = await api.pb.estado();
  if (!e.configurado || !e.desbloqueado) return configurarPassbolt(() => importarDoPassbolt());
  let lista;
  try { lista = await api.pb.recursos(true); } catch (er) { return msg(limparErro(er), true); }
  const ja = new Set(Srv.d.servidores.map(s => s.host + ':' + (s.porta || 22)));
  const itens = lista.map(r => ({ r, end: pbEndereco(r.uri) })).filter(x => x.end);
  const pareceSsh = (x) => /^(ssh|sftp):\/\//i.test(x.r.uri) || !/^https?:\/\//i.test(x.r.uri);
  if (!itens.length) return msg('nenhuma senha do Passbolt tem endereço (URI) de servidor', true);
  const grupos = [...new Set([...(Srv.d.grupos || []), 'geral'])];
  modal(`<h2>importar do Passbolt</h2><p class="fraco">Senhas que têm um endereço no campo URI. A senha continua só no Passbolt e é buscada a cada conexão. Marcadas: as que parecem SSH (ssh://, IP ou nome sem http).</p>
    <div class="lin" style="margin:6px 0 10px"><input id="pbi-busca" placeholder="filtrar…" spellcheck="false" style="flex:1"><select id="pbi-grupo">${grupos.map(g => `<option>${U.esc(g)}</option>`).join('')}</select></div>
    <div class="imp-lista" id="pbi-lista">${itens.map((x, i) => `<label class="chk" data-txt="${U.esc((x.r.nome + ' ' + x.r.usuario + ' ' + x.r.uri).toLowerCase())}"><input type="checkbox" data-imp="${i}" ${pareceSsh(x) && !ja.has(x.end.host + ':' + x.end.porta) ? 'checked' : ''} ${ja.has(x.end.host + ':' + x.end.porta) ? 'disabled' : ''}> <b>${U.esc(x.r.nome)}</b> <span class="fraco">${U.esc(x.r.usuario || '?')}@${U.esc(x.end.host)}:${x.end.porta}${ja.has(x.end.host + ':' + x.end.porta) ? ' · já cadastrado' : ''}</span></label>`).join('')}</div>
    <div class="rodape"><button class="botao sec" data-fechar>cancelar</button><button class="botao" id="pbi-ok">importar</button></div>`, (cx, fechar) => {
    $('#pbi-busca', cx).oninput = (ev) => { const q = ev.target.value.toLowerCase(); $$('#pbi-lista [data-txt]', cx).forEach(l => { l.style.display = l.dataset.txt.includes(q) ? '' : 'none'; }); };
    $('#pbi-ok', cx).onclick = async () => {
      const grupo = $('#pbi-grupo', cx).value; let n = 0;
      for (const b of $$('[data-imp]', cx)) {
        if (!b.checked || b.disabled) continue; const x = itens[+b.dataset.imp];
        await api.srv.salvar({ nome: x.r.nome, grupo, host: x.end.host, porta: x.end.porta, usuario: x.r.usuario || 'root', auth: 'passbolt', passbolt: { id: x.r.id, nome: x.r.nome }, monitorar: true }); n++;
      }
      fechar(); msg(`${n} servidor(es) importado(s) do Passbolt`); Srv.carregar();
    };
  });
}

// ---------- grupos: menu do botão direito e arrastar ----------
function menuGrupo(g, x, y) {
  const qtd = Srv.d.servidores.filter(s => s.grupo === g).length;
  menu([
    { cab: `grupo ${g}` },
    { rotulo: 'novo servidor neste grupo…', acao: () => formServidor(null, g) },
    { rotulo: 'renomear grupo…', acao: async () => { const n = await pedirTexto('renomear grupo', 'novo nome', g); if (n && n !== g) { await tentar(() => api.srv.renomearGrupo(g, n), 'grupo renomeado'); Srv.fechados.delete(g); Srv.carregar(); } } },
    { rotulo: 'novo grupo…', acao: novoGrupo },
    '-',
    { rotulo: Srv.fechados.has(g) ? 'expandir' : 'recolher', acao: () => { Srv.fechados.has(g) ? Srv.fechados.delete(g) : Srv.fechados.add(g); Srv.renderLista(); } },
    { rotulo: 'recolher todos', acao: () => { (Srv.d.grupos || []).forEach(x => Srv.fechados.add(x)); Srv.renderLista(); } },
    { rotulo: 'expandir todos', acao: () => { Srv.fechados.clear(); Srv.renderLista(); } },
    '-',
    { rotulo: qtd ? `excluir grupo (${qtd} servidor${qtd > 1 ? 'es vão' : ' vai'} para "geral")` : 'excluir grupo', desativado: g === 'geral' && !!qtd, acao: async () => { await tentar(() => api.srv.excluirGrupo(g), 'grupo excluído'); Srv.carregar(); } },
  ], x, y);
}
function menuServidorLista(id, x, y) {
  const s = Srv.srv(id); if (!s) return;
  const outros = (Srv.d.grupos || []).filter(g => g !== s.grupo);
  menu([
    { cab: s.nome },
    { rotulo: 'abrir', acao: () => Srv.abrir(id) },
    { rotulo: 'editar…', acao: () => formServidor(s) },
    '-',
    { cab: 'mover para o grupo' },
    ...outros.map(g => ({ rotulo: g, acao: async () => { await api.srv.moverParaGrupo([id], g); Srv.carregar(); } })),
    { rotulo: 'novo grupo…', acao: async () => { const n = await pedirTexto('mover para um grupo novo', 'nome do grupo'); if (n) { await api.srv.moverParaGrupo([id], n); Srv.carregar(); } } },
  ], x, y);
}
async function novoGrupo() { const n = await pedirTexto('novo grupo', 'nome do grupo'); if (n) { await tentar(() => api.srv.criarGrupo(n), 'grupo criado'); Srv.carregar(); } }
(() => {
  const el = $('#srv-lista'); let arrastando = null;
  el.addEventListener('contextmenu', (e) => {
    const g = e.target.closest('.srv-grupo'); if (g) { e.preventDefault(); return menuGrupo(g.dataset.grupo, e.clientX, e.clientY); }
    const it = e.target.closest('.srv-it[data-srv]'); if (it && it.dataset.srv) { e.preventDefault(); return menuServidorLista(it.dataset.srv, e.clientX, e.clientY); }
    e.preventDefault(); menu([{ rotulo: 'novo grupo…', acao: novoGrupo }, { rotulo: 'novo servidor…', acao: () => formServidor() }], e.clientX, e.clientY);
  });
  el.addEventListener('dragstart', (e) => { const it = e.target.closest('.srv-it[data-srv]'); if (!it || !it.dataset.srv) return; arrastando = it.dataset.srv; it.classList.add('arrastando'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', arrastando); });
  el.addEventListener('dragend', () => { arrastando = null; el.querySelectorAll('.arrastando,.alvo-grupo').forEach(x => x.classList.remove('arrastando', 'alvo-grupo')); });
  const grupoDe = (t) => { const g = t.closest('.srv-grupo, .srv-vazio-grupo'); if (g) return g.dataset.grupo || g.dataset.grupoAlvo; const it = t.closest('.srv-it[data-srv]'); const s = it && Srv.srv(it.dataset.srv); return s ? s.grupo : null; };
  el.addEventListener('dragover', (e) => {
    if (!arrastando) return; const g = grupoDe(e.target); if (!g) return;
    e.preventDefault(); el.querySelectorAll('.alvo-grupo').forEach(x => x.classList.remove('alvo-grupo'));
    const cab = [...el.querySelectorAll('.srv-grupo')].find(x => x.dataset.grupo === g); if (cab) cab.classList.add('alvo-grupo');
  });
  el.addEventListener('drop', async (e) => {
    if (!arrastando) return; e.preventDefault(); const g = grupoDe(e.target); const id = arrastando; arrastando = null;
    const s = Srv.srv(id); if (!g || !s || s.grupo === g) return Srv.renderLista();
    await api.srv.moverParaGrupo([id], g); Srv.fechados.delete(g); msg(`${s.nome} → ${g}`); Srv.carregar();
  });
})();

// ---------- utilidades ----------
const limparErro = (e) => String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
function fmtTam(b) { if (b < 1024) return b + ' B'; const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; do { b /= 1024; i++; } while (b >= 1024 && i < 3); return b.toLocaleString('pt-BR', { maximumFractionDigits: b < 10 ? 1 : 0 }) + ' ' + u[i]; }
function fmtDur(s) { s = Math.max(0, s || 0); if (s < 60) return 'menos de 1 min'; const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; }
function spark(v) {
  if (v.length < 2) return '<div class="srv-spark"></div>';
  const pts = v.slice(-60).map((y, i, arr) => `${(i / (arr.length - 1) * 120).toFixed(1)},${(24 - Math.min(100, y) * 0.22).toFixed(1)}`).join(' ');
  return `<svg class="srv-spark" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="var(--verde)" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>`;
}
function grafico(v, limite) {
  const yl = (70 - limite * 0.66).toFixed(1);
  const pts = v.length > 1 ? v.map((y, i) => `${(i / (v.length - 1) * 300).toFixed(1)},${(70 - Math.min(100, y) * 0.66).toFixed(1)}`).join(' ') : '';
  return `<svg class="srv-graf" viewBox="0 0 300 70" preserveAspectRatio="none" role="img" aria-label="CPU na última hora"><line x1="0" y1="${yl}" x2="300" y2="${yl}" stroke="rgba(224,122,106,.55)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>${pts ? `<polyline points="${pts}" fill="none" stroke="var(--verde)" stroke-width="1.6" vector-effect="non-scaling-stroke"/>` : ''}</svg>`;
}

// ---------- cadastro ----------
async function formServidor(s = null, grupoInicial = null) {
  const d = Srv.d;
  const r0 = s || { nome: '', grupo: grupoInicial || 'geral', host: '', porta: 22, usuario: 'root', auth: 'senha', intervalo: 30, servicos: [], portas: [], monitorar: true, regras: {} };
  const grupos = [...new Set([...(d.grupos || []), ...d.servidores.map(x => x.grupo), r0.grupo || 'geral'])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const pbEst = await api.pb.estado().catch(() => ({ configurado: false }));
  const regras = d.regras.map(r => ({ ...r, ...((r0.regras || {})[r.chave] || {}) }));
  const nivelSel = (v, i) => `<select data-rg="nivel" data-i="${i}">${[['critico', 'crítico'], ['atencao', 'atenção'], ['info', 'só no painel']].map(([k, n]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  modal(`<div class="cfg-topo"><h2>${s ? 'editar ' + U.esc(s.nome) : 'novo servidor'}</h2><span class="versao">conexão, monitoramento e alertas</span></div>
  <div class="cfg-corpo"><nav class="cfg-nav"><button data-sec="con">conexão</button><button data-sec="mon">monitoramento</button><button data-sec="al">alertas</button></nav>
  <div class="cfg-secoes">
    <div class="cfg-sec" data-sec="con"><div class="form">
      <label for="f-nome">nome</label><input id="f-nome" value="${U.esc(r0.nome)}" placeholder="ex.: srv-erp">
      <label for="f-grupo">grupo</label><div class="lin"><select id="f-grupo">${grupos.map(g => `<option ${g === (r0.grupo || 'geral') ? 'selected' : ''}>${U.esc(g)}</option>`).join('')}<option value="@novo">+ novo grupo…</option></select><input id="f-grupo-novo" placeholder="nome do novo grupo" style="display:none"></div>
      <label for="f-host">host : porta</label><div class="lin"><input id="f-host" value="${U.esc(r0.host)}" placeholder="10.0.1.10 ou srv.empresa.local"><input id="f-porta" aria-label="porta" value="${r0.porta}" style="max-width:8ch;flex:none"></div>
      <label for="f-user">usuário</label><input id="f-user" value="${U.esc(r0.usuario)}">
      <label>autenticação</label><span class="seg" id="f-auth">${[['senha', 'senha'], ['chave', 'chave SSH'], ['agente', 'agente/Pageant'], ['passbolt', 'Passbolt']].map(([k, n]) => `<button data-auth="${k}" class="${r0.auth === k ? 'ativa' : ''}">${n}</button>`).join('')}</span>
      <label for="f-senha" class="so-senha">senha</label><input id="f-senha" class="so-senha" type="password" autocomplete="off" placeholder="${r0.temSenha ? '•••••• (salva; deixe vazio para manter)' : ''}">
      <label for="f-chave" class="so-chave">chave privada</label><div class="lin so-chave"><input id="f-chave" value="${U.esc(r0.chave || '')}" placeholder="C:\\Users\\voce\\.ssh\\id_ed25519"><button class="mini largo" id="f-chave-esc">…</button><button class="mini largo" id="f-gerar">gerar nova</button></div>
      <label for="f-frase" class="so-chave">frase da chave</label><input id="f-frase" class="so-chave" type="password" autocomplete="off" placeholder="${r0.temFrase ? '•••••• (salva)' : 'opcional'}">
      <label class="so-pb">senha no Passbolt</label><div class="lin so-pb"><input id="f-pb-busca" placeholder="${pbEst.configurado ? 'buscar no Passbolt (nome, usuário, endereço)…' : 'configure o Passbolt primeiro'}" value="${U.esc((r0.passbolt && r0.passbolt.nome) || '')}" ${pbEst.configurado ? '' : 'disabled'} spellcheck="false" autocomplete="off"><button class="mini largo" id="f-pb-cfg">${pbEst.configurado ? (pbEst.desbloqueado ? 'conectado' : 'desbloquear') : 'configurar…'}</button></div>
      <label class="so-pb"></label><div class="pb-res so-pb" id="f-pb-res">${r0.passbolt ? `<span class="vd">✓</span> ${U.esc(r0.passbolt.nome)} <span class="fraco">· a senha é buscada no Passbolt a cada conexão (não fica salva aqui)</span>` : '<span class="fraco">a senha fica no Passbolt e é buscada na hora de conectar</span>'}</div>
      <label for="f-salto">via (salto)</label><select id="f-salto"><option value="">direto</option>${d.servidores.filter(x => !s || x.id !== s.id).map(x => `<option value="${x.id}" ${r0.salto === x.id ? 'selected' : ''}>${U.esc(x.nome)}</option>`).join('')}</select>
      <label></label><div class="lin"><button class="botao sec" id="f-testar">testar conexão</button><span id="f-res" class="fraco" style="align-self:center"></span></div>
    </div><p class="nota-cfg">Senhas e frases ficam cifradas pelo Windows, ligadas à sua conta. Na primeira conexão o GiraXterm guarda a identidade do servidor e bloqueia a conexão se ela mudar (proteção contra interceptação).</p></div>
    <div class="cfg-sec" data-sec="mon"><div class="form">
      <label></label><label class="chk"><input type="checkbox" id="f-mon" ${r0.monitorar !== false ? 'checked' : ''}> monitorar este servidor</label>
      <label for="f-int">coletar a cada</label><div class="lin"><input id="f-int" type="number" min="10" value="${r0.intervalo || 30}" style="max-width:10ch"><span class="fraco" style="align-self:center">segundos</span></div>
      <label for="f-svc">serviços a vigiar</label><input id="f-svc" value="${U.esc((r0.servicos || []).join(', '))}" placeholder="nginx, postgresql, docker">
      <div class="ajuda">nomes do systemd; alerta se algum não estiver "active"</div>
      <label for="f-portas">portas a testar</label><input id="f-portas" value="${U.esc((r0.portas || []).join(', '))}" placeholder="443, 5432">
    </div><p class="nota-cfg">Coleta sem instalar nada no servidor: CPU, memória, swap, discos, rede, load, processos e serviços, lidos de /proc, df, ps e systemctl pelo próprio SSH. O histórico das últimas 24 h fica no seu PC.</p></div>
    <div class="cfg-sec" data-sec="al"><div class="tab-regras">
      <span class="fraco">ativa</span><span class="fraco">regra</span><span class="fraco">limite</span><span class="fraco">por (min)</span><span class="fraco">nível</span>
      ${regras.map((r, i) => `<input type="checkbox" data-rg="ativo" data-i="${i}" ${r.ativo ? 'checked' : ''} aria-label="ativar ${U.esc(r.nome)}"><span>${U.esc(r.nome)}</span>${r.limite != null ? `<input data-rg="limite" data-i="${i}" value="${r.limite}" aria-label="limite">` : '<span class="fraco">—</span>'}<input data-rg="duracao" data-i="${i}" value="${r.duracao}" aria-label="duração em minutos">${nivelSel(r.nivel, i)}`).join('')}
    </div><p class="nota-cfg">Valores em % (latência em ms). "por" é quanto tempo a condição precisa durar para avisar (0 = na hora). Crítico notifica sempre; atenção respeita o horário de silêncio. As regras padrão de todos os servidores ficam em <b>regras de alerta</b> na visão geral.</p></div>
  </div></div>
  <div class="rodape">${s ? '<button class="botao sec" id="f-excluir" style="margin-right:auto">excluir</button>' : ''}<button class="botao sec" data-fechar>cancelar</button><button class="botao" id="f-ok">${s ? 'salvar' : 'salvar e conectar'}</button></div>`, (cx, fechar) => {
    cx.classList.add('config');
    const mostrar = (k) => { $$('.cfg-nav button', cx).forEach(b => b.classList.toggle('ativa', b.dataset.sec === k)); $$('.cfg-sec', cx).forEach(sc => sc.classList.toggle('ativa', sc.dataset.sec === k)); };
    $$('.cfg-nav button', cx).forEach(b => b.onclick = () => mostrar(b.dataset.sec)); mostrar('con');
    let auth = r0.auth || 'senha';
    const pintarAuth = () => { $$('#f-auth button', cx).forEach(b => b.classList.toggle('ativa', b.dataset.auth === auth)); $$('.so-senha', cx).forEach(x => x.style.display = auth === 'senha' ? '' : 'none'); $$('.so-chave', cx).forEach(x => x.style.display = auth === 'chave' ? '' : 'none'); $$('.so-pb', cx).forEach(x => x.style.display = auth === 'passbolt' ? '' : 'none'); };
    // grupo: lista dos existentes + novo
    $('#f-grupo', cx).onchange = (e) => { const novo = e.target.value === '@novo'; $('#f-grupo-novo', cx).style.display = novo ? '' : 'none'; if (novo) $('#f-grupo-novo', cx).focus(); };
    // Passbolt: busca e escolha da senha
    let pbSel = r0.passbolt || null;
    const pbRes = $('#f-pb-res', cx);
    const pintarPb = (lista) => {
      pbRes.innerHTML = lista.length ? lista.slice(0, 8).map((r, i) => `<button class="pb-op" data-pb="${i}"><b>${U.esc(r.nome)}</b> <span class="fraco">${U.esc(r.usuario || '')}${r.uri ? ' · ' + U.esc(r.uri) : ''}</span></button>`).join('') : '<span class="fraco">nada encontrado</span>';
      $$('[data-pb]', pbRes).forEach(b => b.onclick = () => {
        const r = lista[+b.dataset.pb]; pbSel = { id: r.id, nome: r.nome };
        $('#f-pb-busca', cx).value = r.nome;
        if (r.usuario && (!v('#f-user') || v('#f-user') === 'root')) $('#f-user', cx).value = r.usuario;
        const end = r.uri && pbEndereco(r.uri);
        if (end && !v('#f-host')) { $('#f-host', cx).value = end.host; $('#f-porta', cx).value = end.porta; }
        if (!v('#f-nome')) $('#f-nome', cx).value = r.nome;
        pbRes.innerHTML = `<span class="vd">✓</span> ${U.esc(r.nome)} <span class="fraco">· a senha é buscada no Passbolt a cada conexão</span>`;
      });
    };
    let pbT = null;
    if ($('#f-pb-busca', cx)) $('#f-pb-busca', cx).oninput = (e) => {
      clearTimeout(pbT); const q = e.target.value.trim().toLowerCase();
      pbT = setTimeout(async () => {
        try { const l = await api.pb.recursos(); pintarPb(l.filter(r => !q || (r.nome + ' ' + r.usuario + ' ' + r.uri).toLowerCase().includes(q))); }
        catch (er) { pbRes.innerHTML = `<span class="vm">${U.esc(limparErro(er))}</span>`; }
      }, 250);
    };
    $('#f-pb-cfg', cx).onclick = () => configurarPassbolt(() => { fechar(); formServidor(s); });
    $$('#f-auth button', cx).forEach(b => b.onclick = () => { auth = b.dataset.auth; pintarAuth(); }); pintarAuth();
    const v = (id) => $(id, cx).value.trim();
    const coletar = () => {
      const grupoSel = $('#f-grupo', cx).value === '@novo' ? v('#f-grupo-novo') : $('#f-grupo', cx).value;
      const o = { id: s ? s.id : undefined, nome: v('#f-nome') || v('#f-host'), grupo: grupoSel || 'geral', passbolt: auth === 'passbolt' ? pbSel : undefined, host: v('#f-host'), porta: +v('#f-porta') || 22, usuario: v('#f-user'), auth, chave: v('#f-chave'), salto: $('#f-salto', cx).value || null,
        monitorar: $('#f-mon', cx).checked, intervalo: +v('#f-int') || 30, servicos: v('#f-svc'), portas: v('#f-portas') };
      if ($('#f-senha', cx).value) o.senha = $('#f-senha', cx).value;
      if ($('#f-frase', cx).value) o.frase = $('#f-frase', cx).value;
      const rg = {};
      d.regras.forEach((pad, i) => {
        const at = $(`[data-rg=ativo][data-i="${i}"]`, cx).checked, lim = $(`[data-rg=limite][data-i="${i}"]`, cx), du = +$(`[data-rg=duracao][data-i="${i}"]`, cx).value || 0, nv = $(`[data-rg=nivel][data-i="${i}"]`, cx).value;
        const x = { ativo: at, duracao: du, nivel: nv }; if (lim) x.limite = +lim.value || pad.limite;
        if (x.ativo !== pad.ativo || x.duracao !== pad.duracao || x.nivel !== pad.nivel || (lim && x.limite !== pad.limite)) rg[pad.chave] = x;
      });
      o.regras = rg;
      return o;
    };
    $('#f-chave-esc', cx).onclick = async () => { const p = await api.srv.escolherChave(); if (p) $('#f-chave', cx).value = p; };
    $('#f-gerar', cx).onclick = async () => {
      try { const k = await api.srv.gerarChave(v('#f-nome') || v('#f-host') || 'servidor', $('#f-frase', cx).value || ''); $('#f-chave', cx).value = k.privada; $('#f-res', cx).innerHTML = `<span class="vd">chave criada:</span> ${U.esc(k.privada)} · depois de salvar, use ⋯ › "gerar e instalar chave" ou copie a pública (.pub) para o servidor`; }
      catch (e) { msg(limparErro(e), true); }
    };
    $('#f-testar', cx).onclick = async () => {
      const r = $('#f-res', cx); r.innerHTML = 'conectando…';
      try { const t = await api.srv.testar(coletar()); r.innerHTML = `<span class="vd">✓ conectado</span> · ${U.esc(t.so)}${t.nucleos ? ' · ' + t.nucleos + ' núcleos' : ''} · ${t.ms} ms${t.novaChave ? `<br><span class="fraco">identidade guardada: ${U.esc(t.novaChave)}</span>` : ''}`; }
      catch (e) { r.innerHTML = `<span class="vm">${U.esc(limparErro(e))}</span>`; }
    };
    $('#f-ok', cx).onclick = async () => {
      const o = coletar();
      if (!o.host || !o.usuario) { mostrar('con'); return msg('preencha host e usuário', true); }
      if (!s && auth === 'senha' && !o.senha) { mostrar('con'); return msg('informe a senha', true); }
      if (auth === 'passbolt' && !o.passbolt) { mostrar('con'); return msg('escolha a senha no Passbolt', true); }
      try { const salvo = await api.srv.salvar(o); fechar(); await Srv.carregar(); Srv.abrir(salvo.id); msg(s ? 'servidor atualizado' : 'servidor cadastrado'); }
      catch (e) { msg(limparErro(e), true); }
    };
    if (s) $('#f-excluir', cx).onclick = async () => { fechar(); if (await confirmar('excluir ' + s.nome + '?', 'Remove o cadastro, o histórico e a senha salva. Nada é alterado no servidor.')) { Srv.fechar(s.id); await api.srv.excluir(s.id); } };
  });
}

async function assistenteChave(s) {
  if (!(await confirmar(`gerar e instalar chave em ${s.nome}?`, `Vou criar uma chave ed25519 na pasta .ssh do seu usuário, instalá-la em <b>~/.ssh/authorized_keys</b> de <b>${U.esc(s.usuario)}@${U.esc(s.host)}</b> usando o acesso atual e passar o cadastro para "chave SSH". A senha salva continua guardada como reserva.`))) return;
  try {
    const k = await api.srv.gerarChave(s.nome);
    await api.srv.instalarChave(s.id, k.privada + '.pub');
    await api.srv.salvar({ id: s.id, auth: 'chave', chave: k.privada });
    const t = await api.srv.testar({ ...s, auth: 'chave', chave: k.privada });
    msg(`chave instalada e testada (${t.ms} ms) · ${k.privada}`);
  } catch (e) { msg(limparErro(e), true); }
}

function formRegras() {
  const d = Srv.d;
  modal(`<h2>regras de alerta padrão <span class="versao">valem para todos os servidores, salvo exceções no cadastro</span></h2>
    <div class="tab-regras"><span class="fraco">ativa</span><span class="fraco">regra</span><span class="fraco">limite</span><span class="fraco">por (min)</span><span class="fraco">nível</span>
    ${d.regras.map((r, i) => `<input type="checkbox" data-rg="ativo" data-i="${i}" ${r.ativo ? 'checked' : ''} aria-label="ativar ${U.esc(r.nome)}"><span>${U.esc(r.nome)}</span>${r.limite != null ? `<input data-rg="limite" data-i="${i}" value="${r.limite}" aria-label="limite">` : '<span class="fraco">—</span>'}<input data-rg="duracao" data-i="${i}" value="${r.duracao}" aria-label="duração"><select data-rg="nivel" data-i="${i}">${[['critico', 'crítico'], ['atencao', 'atenção'], ['info', 'só no painel']].map(([k, n]) => `<option value="${k}" ${r.nivel === k ? 'selected' : ''}>${n}</option>`).join('')}</select>`).join('')}</div>
    <div class="chks" style="display:flex;flex-direction:column;gap:6px;margin-top:14px">
      <label class="chk"><input type="checkbox" id="r-sil" ${E.cfg.srvSilencio !== false ? 'checked' : ''}> silêncio das 22h às 7h, exceto crítico</label>
      <label class="chk"><input type="checkbox" id="r-norm" ${E.cfg.srvAvisarNormalizou !== false ? 'checked' : ''}> avisar quando normalizar</label>
      <label class="chk"><input type="checkbox" id="r-vault" ${E.cfg.srvRegistrarLog !== false ? 'checked' : ''}> registrar incidentes em incidentes.csv (⚙ › alertas abre o arquivo)</label>
    </div>
    <div class="rodape"><button class="botao sec" data-fechar>cancelar</button><button class="botao" id="r-ok">salvar</button></div>`, (cx, fechar) => {
    $('#r-ok', cx).onclick = async () => {
      const lista = d.regras.map((r, i) => { const lim = $(`[data-rg=limite][data-i="${i}"]`, cx); return { chave: r.chave, ativo: $(`[data-rg=ativo][data-i="${i}"]`, cx).checked, duracao: +$(`[data-rg=duracao][data-i="${i}"]`, cx).value || 0, nivel: $(`[data-rg=nivel][data-i="${i}"]`, cx).value, ...(lim ? { limite: +lim.value || r.limite } : {}) }; });
      await api.srv.regras(lista);
      E.cfg = await api.config.definir({ srvSilencio: $('#r-sil', cx).checked, srvAvisarNormalizou: $('#r-norm', cx).checked, srvRegistrarLog: $('#r-vault', cx).checked });
      fechar(); msg('regras salvas'); Srv.carregar();
    };
  });
}

async function importarServidores(fonte = 'locais') {
  let lista = [];
  try { lista = fonte === 'arquivo' ? await api.srv.importarArquivo() : await api.srv.importar(); } catch (e) { return msg(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); }
  if (lista === null) return;
  const ja = new Set(Srv.d.servidores.map(s => s.host + ':' + (s.porta || 22)));
  const vistos = new Set();
  lista = lista.filter(x => { const k = x.host + ':' + (x.porta || 22); if (ja.has(k) || vistos.has(k)) return false; vistos.add(k); return true; });
  if (!lista.length) return msg(fonte === 'arquivo' ? 'todos os servidores do arquivo já estão cadastrados' : 'nada novo no PuTTY, no ~/.ssh/config nem no Devbox deste PC', true);
  modal(`<h2>importar servidores</h2><p class="fraco">${fonte === 'arquivo' ? 'Lista recebida de outra pessoa.' : 'Encontrados no PuTTY, no ~/.ssh/config e no Devbox deste PC.'} Senhas não vêm junto: informe a sua em <b>editar</b> (ou use chave). O monitoramento começa depois que a credencial estiver salva.</p>
    <div class="imp-lista">${lista.map((x, i) => `<label class="chk"><input type="checkbox" data-imp="${i}" checked> <b>${U.esc(x.nome || x.host)}</b> <span class="fraco">${U.esc(x.usuario || '?')}@${U.esc(x.host)}:${x.porta || 22} · ${U.esc(x.grupo || 'geral')}${x.origem ? ' · ' + U.esc(x.origem) : ''}</span></label>`).join('')}</div>
    <div class="rodape"><button class="botao sec" data-fechar>cancelar</button><button class="botao" id="imp-ok">importar</button></div>`, (cx, fechar) => {
    $('#imp-ok', cx).onclick = async () => {
      const itens = $$('[data-imp]', cx).filter(b => b.checked).map(b => lista[+b.dataset.imp]);
      const n = await tentar(() => api.srv.gravarImportados(itens));
      fechar(); msg(`${n} servidor(es) importado(s)`); Srv.carregar();
    };
  });
}
function menuImportar(botao) {
  const r = botao.getBoundingClientRect();
  menu([
    { cab: 'importar' },
    { rotulo: 'do PuTTY, ~/.ssh/config e Devbox', acao: () => importarServidores('locais') },
    { rotulo: 'de um arquivo de lista (.json)…', acao: () => importarServidores('arquivo') },
    { rotulo: 'do Passbolt (senhas com endereço)…', acao: () => importarDoPassbolt() },
    '-',
    { cab: 'compartilhar com a equipe' },
    { rotulo: 'exportar lista (sem senhas)…', acao: () => exportarServidores() },
  ], r.left, r.bottom + 4);
}
async function exportarServidores() {
  if (!Srv.d.servidores.length) return msg('nenhum servidor para exportar', true);
  const grupos = [...new Set(Srv.d.servidores.map(s => s.grupo))].sort();
  modal(`<h2>exportar lista de servidores</h2>
    <p class="fraco">Gera um arquivo .json para mandar para a equipe. <b>Senhas, frases e chaves privadas não vão junto</b>; cada pessoa usa as próprias credenciais. Vão nome, grupo, host, porta, usuário, salto, serviços e portas vigiadas e regras.</p>
    <div class="imp-lista">${grupos.map(g => `<label class="chk"><input type="checkbox" data-g="${U.esc(g)}" checked> <b>${U.esc(g)}</b> <span class="fraco">${Srv.d.servidores.filter(s => s.grupo === g).length} servidor(es)</span></label>`).join('')}</div>
    <div class="rodape"><button class="botao sec" data-fechar>cancelar</button><button class="botao" id="exp-ok">exportar…</button></div>`, (cx, fechar) => {
    $('#exp-ok', cx).onclick = async () => {
      const gs = new Set($$('[data-g]', cx).filter(b => b.checked).map(b => b.dataset.g));
      const ids = Srv.d.servidores.filter(s => gs.has(s.grupo)).map(s => s.id);
      const r = await tentar(() => api.srv.exportar(ids));
      if (r) { fechar(); msg(`${r.n} servidor(es) exportado(s)`); }
    };
  });
}
function meusComandos() {
  return (E.cfg.comandosSalvos || []).map(l => { const k = String(l).indexOf('|'); return k < 0 ? null : { nome: l.slice(0, k).trim(), codigo: l.slice(k + 1).trim().replace(/\\n/g, '\n'), params: [] }; })
    .filter(x => x && x.nome && x.codigo)
    .map(x => { const ps = []; for (const m of x.codigo.matchAll(/\{\{\s*([\wÀ-ſ]+)(?::([^}]*))?\s*\}\}/g)) if (!ps.find(p => p.nome === m[1])) ps.push({ nome: m[1], padrao: (m[2] || '').trim() }); return { ...x, params: ps, confirmar: /\b(rm|reboot|shutdown|systemctl\s+(stop|restart)|kill)\b/.test(x.codigo) }; });
}

// ---------- eventos ----------
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-sa]');
  if (b) {
    e.stopPropagation();
    const k = b.dataset.sa;
    if (k === 'novo') return formServidor();
    if (k === 'importar') return menuImportar(b);
    if (k === 'regras') return formRegras();
    if (k === 'passbolt') return configurarPassbolt(() => Srv.carregar());
    if (k === 'ssh') return Srv.abrir(b.dataset.id);
    if (k === 'coletar') { api.srv.coletar(b.dataset.id); return msg('testando…'); }
    if (k === 'silenciar') { api.srv.silenciar(b.dataset.id, 60); return msg('silenciado por 1 h'); }
  }
  if (E.vista !== 'servidores') return;
  const s = e.target.closest('#v-servidores [data-srv]');
  if (s && !e.target.closest('.srv-det')) Srv.abrir(s.dataset.srv || null);
  const g = e.target.closest('#srv-lista [data-grupo]');
  if (g) { const k = g.dataset.grupo; Srv.fechados.has(k) ? Srv.fechados.delete(k) : Srv.fechados.add(k); Srv.renderLista(); }
});
$('#srv-abas').addEventListener('click', (e) => {
  const x = e.target.closest('[data-fechar-aba]'); if (x) { e.stopPropagation(); return Srv.fecharAba(x.dataset.fecharAba); }
  if (e.target.closest('[data-fechar-todas]')) { [...Srv.abertos.keys()].forEach(id => Srv.fechar(id)); Srv.sel = null; return Srv.render(); }
  const b = e.target.closest('[data-aba]'); if (b) Srv.abrir(b.dataset.aba || null);
});
$('#srv-abas').addEventListener('auxclick', (e) => { const b = e.target.closest('[data-aba]'); if (e.button === 1 && b && b.dataset.aba) { e.preventDefault(); Srv.fecharAba(b.dataset.aba); } });
$('#srv-busca').addEventListener('input', () => Srv.renderLista());
$('#srv-novo').onclick = () => formServidor();
$('#srv-importar').onclick = (e) => menuImportar(e.currentTarget);
api.pb.aoMudar(() => Srv.carregar());
api.srv.aoMudar(async () => {
  await Srv.carregar();
  // histórico para as miniaturas da visão geral
  if (E.vista === 'servidores' && !Srv.sel) {
    Srv.histCache = Srv.histCache || {};
    for (const s of Srv.d.servidores) { try { Srv.histCache[s.id] = (await api.srv.historico(s.id)).slice(-60); } catch {} }
    Srv.renderGeral();
  }
});
