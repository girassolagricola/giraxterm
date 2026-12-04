/* GiraXterm — base da interface: utilidades, mensagens, janelas, configurações e manual */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const E = { cfg: null, vista: 'servidores' };

let msgTimer = null;
function msg(t, erro = false) {
  const el = $('#msg'); el.textContent = t; el.classList.toggle('erro', erro);
  clearTimeout(msgTimer); msgTimer = setTimeout(() => { el.textContent = ''; }, erro ? 7000 : 3500);
}
async function tentar(fn, ok) {
  try { const r = await fn(); if (ok) msg(ok); return r; }
  catch (e) { msg(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); throw e; }
}
document.addEventListener('mouseover', (e) => {
  const alvo = e.target.closest('[data-dica]'); const d = $('#dica');
  if (!alvo) { d.classList.add('oculto'); return; }
  d.textContent = alvo.dataset.dica; d.classList.remove('oculto');
});
document.addEventListener('mousemove', (e) => {
  const d = $('#dica'); if (d.classList.contains('oculto')) return;
  const w = d.offsetWidth, h = d.offsetHeight;
  d.style.left = Math.min(e.clientX + 14, innerWidth - w - 8) + 'px';
  d.style.top = (e.clientY + 18 + h > innerHeight ? e.clientY - h - 10 : e.clientY + 18) + 'px';
});

function modal(html, aoMontar) {
  const m = $('#modal'), c = $('#modal-caixa');
  c.innerHTML = html; m.classList.remove('oculto');
  c.classList.remove('config');
  const fechar = () => { m.classList.add('oculto'); c.classList.remove('config'); };
  m.onclick = (e) => { if (e.target === m) fechar(); };
  $$('[data-fechar]', c).forEach(b => b.onclick = fechar);
  if (aoMontar) aoMontar(c, fechar);
  const pri = $('input, textarea, select', c); if (pri) setTimeout(() => pri.focus(), 30);
  return fechar;
}
function pedirTexto(titulo, rotulo, valor = '') {
  return new Promise((res) => {
    modal(`<h2>${U.esc(titulo)}</h2><div class="form"><label>${U.esc(rotulo)}</label><input id="m-txt" value="${U.esc(valor)}"></div>
      <div class="rodape"><button class="botao sec" data-fechar>cancelar</button><button class="botao" id="m-ok">ok</button></div>`,
    (c, fechar) => {
      const ok = () => { const v = $('#m-txt', c).value.trim(); fechar(); res(v || null); };
      $('#m-ok', c).onclick = ok;
      $('#m-txt', c).onkeydown = (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') { fechar(); res(null); } };
      $('[data-fechar]', c).addEventListener('click', () => res(null));
    });
  });
}
function confirmar(titulo, texto) {
  return new Promise((res) => {
    modal(`<h2>${U.esc(titulo)}</h2><div class="sc-desc">${texto}</div>
      <div class="rodape"><button class="botao sec" data-fechar>cancelar</button><button class="botao" id="m-sim">executar</button></div>`,
    (c, fechar) => { $('#m-sim', c).onclick = () => { fechar(); res(true); }; $('[data-fechar]', c).addEventListener('click', () => res(false)); setTimeout(() => $('#m-sim', c).focus(), 40); });
  });
}
function substituirParams(codigo, valores) {
  return codigo.replace(/\{\{\s*([\wÀ-ſ]+)(?::([^}]*))?\s*\}\}/g, (_m, n, pad) => (valores[n] !== undefined && valores[n] !== '' ? valores[n] : (pad || '').trim()));
}
function irPara() { Srv.render(); }

// ---------------------------------------------------------------- barra de status e título
function renderStatus() {
  if (typeof Srv === 'undefined' || !Srv.d) return;
  const n = Srv.d.servidores.length, f = Srv.foraDoAr(), al = (Srv.ativos ? Srv.ativos() : []).length;
  const sep = '<span class="sep">·</span>';
  $('#status').innerHTML = `<span class="cur">▌</span>giraxterm${sep}${n} servidor${n === 1 ? '' : 'es'}${f ? `${sep}<span class="vm">${f} fora do ar</span>` : n ? `${sep}<span class="vd">todos no ar</span>` : ''}${al ? `${sep}<span class="al">${al} alerta${al > 1 ? 's' : ''}</span>` : ''}`;
}
function relogio() {
  const d = new Date();
  $('#info-titulo').textContent = `${U.DIAS[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')} ${U.MESES[d.getMonth()]} · ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
setInterval(relogio, 15000); relogio();
function aplicarAparencia(c) {
  document.documentElement.style.setProperty('--op', c.opacidade ?? 0.7);
  document.documentElement.style.setProperty('--fonte', (c.fonte || 13) + 'px');
  document.body.classList.toggle('opaco', !c.suportaMaterial || c.material === 'none');
}

// ---------------------------------------------------------------- configurações
function abrirConfig(secaoInicial = 'aparencia') {
  const c = E.cfg;
  const ck = (id, v, t) => `<label class="chk"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}> ${t}</label>`;
  const SEC = [['aparencia', 'aparência'], ['alertas', 'alertas e notificações'], ['comandos', 'meus comandos'], ['comportamento', 'comportamento'], ['atualizacoes', 'atualizações']];
  modal(`<div class="cfg-topo"><h2>configurações</h2><span class="versao">GiraXterm ${U.esc(c.versao || '')}</span></div>
  <div class="cfg-corpo"><nav class="cfg-nav">${SEC.map(([k, n]) => `<button data-sec="${k}">${n}</button>`).join('')}</nav>
    <div class="cfg-secoes">
      <div class="cfg-sec" data-sec="aparencia"><h3>aparência</h3><div class="form">
        <label>efeito</label><select id="c-mat" ${c.suportaMaterial ? '' : 'disabled'}>${['acrylic', 'mica', 'tabbed', 'none'].map(m => `<option value="${m}" ${c.material === m ? 'selected' : ''}>${{ acrylic: 'acrílico (translúcido)', mica: 'mica', tabbed: 'mica alternativo', none: 'sólido' }[m]}</option>`).join('')}</select>
        ${c.suportaMaterial ? '' : '<div class="ajuda">o efeito translúcido precisa do Windows 11 22H2 ou mais novo</div>'}
        <label>transparência</label><input type="range" id="c-op" min="0.2" max="0.95" step="0.01" value="${c.opacidade}">
        <label>tamanho fonte</label><input type="number" id="c-fonte" min="10" max="20" value="${c.fonte}">
      </div></div>
      <div class="cfg-sec" data-sec="alertas"><h3>alertas e notificações</h3><div class="form">
        <label></label><div class="chks">
          ${ck('c-not', c.notificacoes, 'mostrar alertas como notificação do Windows')}
          ${ck('c-sil', c.srvSilencio !== false, 'silêncio das 22h às 7h para alertas que não são críticos')}
          ${ck('c-norm', c.srvAvisarNormalizou !== false, 'avisar quando um alerta normalizar')}
          ${ck('c-log', c.srvRegistrarLog !== false, 'registrar incidentes num arquivo (incidentes.csv, abre no Excel)')}
        </div>
        <label></label><div class="lin"><button class="botao sec" id="c-testar">testar notificação</button><button class="botao sec" id="c-inc">abrir incidentes.csv</button><button class="botao sec" id="c-regras">regras de alerta…</button></div>
      </div></div>
      <div class="cfg-sec" data-sec="comandos"><h3>meus comandos</h3><div class="form">
        <label>comandos</label><textarea id="c-cmds" spellcheck="false" rows="10" placeholder="um por linha:  Nome | comando\nEspaço em /var | du -sh /var/* | sort -h | tail\nReiniciar serviço | sudo systemctl restart {{serviço:nginx}}\nLogs do serviço | journalctl -u {{serviço}} -n 50 --no-pager">${U.esc((c.comandosSalvos || []).join('\n'))}</textarea>
        <div class="ajuda">aparecem em <b>meus comandos ▾</b> embaixo do terminal de cada servidor. <code>{{nome:padrão}}</code> pergunta um valor antes de rodar; para várias linhas use <code>\\n</code>. Comandos com rm, reboot, stop… pedem confirmação.</div>
      </div></div>
      <div class="cfg-sec" data-sec="comportamento"><h3>comportamento</h3><div class="form">
        <label></label><div class="chks">
          ${ck('c-auto', c.iniciarComWindows, 'iniciar com o Windows (minimizado na bandeja, monitorando)')}
          ${ck('c-bandeja', c.fecharParaBandeja, 'fechar a janela mantém o GiraXterm na bandeja')}
        </div>
      </div><p class="nota-cfg">Dados ficam em <code>${U.esc(c.pastaDados || '')}</code>: lista de servidores, identidades (known_hosts), alertas e métricas. Senhas e frases são cifradas pelo Windows e só abrem na sua conta.</p></div>
      <div class="cfg-sec" data-sec="atualizacoes"><h3>atualizações</h3><div class="form">
        <label>versão</label><div class="lin"><span id="c-upd" class="fraco" style="align-self:center;flex:1"></span><button class="botao sec" id="c-verificar">verificar</button></div>
      </div></div>
    </div></div>
  <div class="rodape"><button class="botao sec" data-fechar>cancelar</button><button class="botao" id="c-ok">salvar</button></div>`, (cx, fechar) => {
    cx.classList.add('config');
    const mostrar = (k) => { $$('.cfg-nav button', cx).forEach(b => b.classList.toggle('ativa', b.dataset.sec === k)); $$('.cfg-sec', cx).forEach(s => s.classList.toggle('ativa', s.dataset.sec === k)); };
    $$('.cfg-nav button', cx).forEach(b => b.onclick = () => mostrar(b.dataset.sec));
    mostrar(secaoInicial);
    $('#c-op', cx).oninput = (e) => document.documentElement.style.setProperty('--op', e.target.value);
    $('[data-fechar]', cx).addEventListener('click', () => aplicarAparencia(E.cfg));
    $('#c-testar', cx).onclick = () => api.app.testarNotificacao();
    $('#c-inc', cx).onclick = async () => { const r = await api.app.abrirIncidentes(); if (r) msg(r, true); };
    $('#c-regras', cx).onclick = () => { fechar(); formRegras(); };
    const pintar = (u) => { const el = $('#c-upd', cx); if (el) el.textContent = textoAtualizacao(u); };
    api.app.atualizacao().then(pintar);
    $('#c-verificar', cx).onclick = async () => pintar(await api.app.verificarAtualizacao());
    $('#c-ok', cx).onclick = async () => {
      const b = (id) => $(id, cx).checked;
      const fonte = +$('#c-fonte', cx).value || 13;
      E.cfg = await api.config.definir({
        material: $('#c-mat', cx).value, opacidade: +$('#c-op', cx).value, fonte,
        notificacoes: b('#c-not'), srvSilencio: b('#c-sil'), srvAvisarNormalizou: b('#c-norm'), srvRegistrarLog: b('#c-log'),
        comandosSalvos: $('#c-cmds', cx).value.split(/\r?\n/).map(l => l.trim()).filter(l => l.includes('|')),
        iniciarComWindows: b('#c-auto'), fecharParaBandeja: b('#c-bandeja'),
      });
      aplicarAparencia(E.cfg); fechar();
      SESSOES.forEach(s => { s.t.options.fontSize = fonte; }); Srv.abertos.forEach(a => a.term.ajustar());
      msg('configurações salvas');
    };
  });
}
function textoAtualizacao(u) {
  if (!u) return '';
  return `GiraXterm ${u.versao || ''} · ` + ({
    desenvolvimento: 'modo desenvolvimento', 'sem-repositorio': 'atualização automática ativa quando o projeto estiver no GitHub',
    inativo: 'aguardando', verificando: 'verificando…', atualizado: 'você está na versão mais recente',
    baixando: `baixando ${u.nova || ''} ${u.progresso ? u.progresso + '%' : ''}`, pronto: `versão ${u.nova} pronta, reinicie para instalar`, erro: 'erro: ' + (u.erro || ''),
  }[u.status] || u.status);
}

// ---------------------------------------------------------------- teclado e atualização
document.addEventListener('keydown', (e) => {
  if (e.key === 'F1') { e.preventDefault(); abrirAjuda(); }
  else if (e.key === 'Escape') {
    if (!$('#modal').classList.contains('oculto')) { $('#modal').classList.add('oculto'); $('#modal-caixa').classList.remove('config'); aplicarAparencia(E.cfg); }
    else if ($('#menu-susp')) fecharMenu();
  }
});
$('#btn-config').onclick = () => abrirConfig();
$('#btn-ajuda').onclick = () => abrirAjuda();
function mostrarAtualizacao(u) {
  const b = $('#btn-atualizar');
  b.classList.toggle('oculto', !(u && u.status === 'pronto'));
  if (u && u.status === 'pronto') b.title = `Versão ${u.nova} pronta: clique para reiniciar e instalar`;
}
api.app.aoAtualizar(mostrarAtualizacao);
$('#btn-atualizar').onclick = () => api.app.instalarAtualizacao();
api.app.aoNavegar((d) => { if (d && d.servidor) Srv.abrir(d.servidor); });
