/* GiraXterm — manual (botão ? ou F1) */
const AJUDA = [
  ['inicio', 'começar', `
<h3>o que é o GiraXterm</h3>
<p>Um painel para os servidores Linux da equipe: terminal SSH, arquivos (SFTP), monitoramento e alertas, tudo numa janela. Nada é instalado nos servidores: as informações são lidas pelo próprio SSH.</p>
<h3>primeiros passos</h3>
<ol>
<li><b>+</b> (no topo da lista à esquerda) cadastra um servidor: nome, grupo, host, porta, usuário e senha ou chave. Use <b>testar conexão</b> antes de salvar.</li>
<li>Recebeu uma lista da equipe? <b>⇣</b> › <b>de um arquivo de lista</b>. Já tem servidores no PuTTY, no <code>~/.ssh/config</code> ou no Devbox? <b>⇣</b> › <b>do PuTTY, ~/.ssh/config e Devbox</b>.</li>
<li>Clique num servidor para abrir: terminal, arquivos e monitor.</li>
</ol>
<p>O GiraXterm fica na bandeja ao fechar a janela e continua monitorando. Pela bandeja dá para abrir direto qualquer servidor.</p>`],

  ['conexao', 'cadastro e conexão', `
<h3>autenticação</h3>
<ul><li><b>senha</b>: guardada cifrada pelo Windows, só abre na sua conta.</li>
<li><b>chave SSH</b>: aponte o arquivo da chave (e a frase, se tiver).</li>
<li><b>Pageant</b>: usa as chaves carregadas no agente do PuTTY.</li>
<li><b>Passbolt</b>: a senha vem do cofre da equipe na hora de conectar (veja <a data-ir-ajuda="passbolt">Passbolt</a>).</li></ul>
<h3>gerar e instalar chave, sem complicação</h3>
<p>No <b>⋯</b> do servidor › <b>gerar e instalar chave SSH</b>: cria a chave na pasta <code>.ssh</code> do seu usuário, instala no servidor usando a senha atual e passa o cadastro para chave.</p>
<h3>salto (jump host)</h3>
<p>Para servidores que só são acessíveis passando por outro: em editar › conexão, escolha o servidor de salto.</p>
<h3>identidade do servidor</h3>
<p>Na primeira conexão o GiraXterm guarda a impressão digital do servidor. Se ela mudar, a conexão é bloqueada (pode ser reinstalação do servidor ou tentativa de interceptação). Se a mudança for esperada: <b>⋯</b> › <b>esquecer identidade</b>.</p>`],

  ['terminal', 'terminal e arquivos', `
<h3>terminal</h3>
<ul><li>Cada servidor aberto vira uma aba no topo; <b>×</b> ou o botão do meio do mouse fecha.</li>
<li><b>+</b> no terminal abre outra sessão no mesmo servidor.</li>
<li>Selecionar copia com <kbd>Ctrl+C</kbd>; <kbd>Ctrl+V</kbd> cola; botão direito copia ou cola.</li>
<li><b>rápidos</b>: disco, memória, processos, serviços com falha, erros recentes, últimos logins.</li>
<li><b>meus comandos ▾</b>: seus comandos salvos (⚙ › meus comandos), com perguntas tipo <code>{{serviço:nginx}}</code>.</li></ul>
<h3>arquivos (SFTP)</h3>
<ul><li>Botões <b>terminal</b>, <b>arquivos</b> e <b>lado a lado</b> no topo do servidor.</li>
<li>Duplo clique abre pasta ou edita arquivo de texto no servidor (<kbd>Ctrl+S</kbd> salva).</li>
<li><b>Enviar</b>: botão <b>enviar ▾</b> (arquivos ou uma pasta inteira) ou arraste arquivos e pastas do Windows para a lista. Soltando <b>sobre uma pasta</b>, vai para dentro dela. O progresso aparece na barra de baixo.</li>
<li>Botão direito: baixar, renomear, excluir, copiar caminho, abrir no terminal.</li>
<li><kbd>Backspace</kbd> sobe, <kbd>F2</kbd> renomeia, <kbd>Del</kbd> exclui.</li></ul>`],

  ['monitor', 'monitoramento e alertas', `
<h3>visão geral</h3>
<p>Cartões com CPU, memória, disco, latência e gráfico. À direita, os alertas ativos e resolvidos e as sessões abertas.</p>
<h3>monitor do servidor</h3>
<p>CPU da última hora, memória e swap, partições, rede, load, serviços vigiados (com <b>reiniciar</b>), portas e processos. Serviços e portas a vigiar ficam em editar › monitoramento.</p>
<h3>regras de alerta</h3>
<ul><li>Fora do ar, CPU, memória, disco, serviço parado e latência, com limite, duração ("por") e nível.</li>
<li>Padrão de todos: visão geral › <b>regras de alerta</b>. Exceções por servidor: editar › alertas.</li>
<li>Crítico avisa sempre; atenção respeita o silêncio das 22h às 7h. <b>silenciar 1 h</b> no servidor durante manutenção.</li>
<li>Incidentes ficam em <code>incidentes.csv</code> (⚙ › alertas › abrir), que abre no Excel.</li></ul>
<h3>como coleta</h3>
<p>A cada 30 s (ajustável) lê <code>/proc</code>, <code>df</code>, <code>ps</code> e <code>systemctl</code> pelo SSH. Servidores importados sem senha só começam a ser monitorados depois que você informa a credencial.</p>`],

  ['grupos', 'grupos', `
<p>Os servidores ficam organizados em grupos na lista à esquerda.</p>
<ul><li><b>Arraste</b> um servidor para outro grupo (sobre o nome do grupo ou sobre outro servidor dele). As sessões abertas continuam.</li>
<li><b>Botão direito no grupo</b>: novo servidor neste grupo, renomear, novo grupo, recolher/expandir, excluir (os servidores vão para "geral").</li>
<li><b>Botão direito no servidor</b>: abrir, editar e mover para outro grupo (inclusive um novo).</li>
<li>No cadastro, o campo <b>grupo</b> lista os grupos existentes; "+ novo grupo…" cria outro.</li>
<li>Grupos vazios continuam na lista até você excluir.</li></ul>`],

  ['passbolt', 'Passbolt', `
<h3>conectar</h3>
<ol><li>No Passbolt: <b>Gerenciar conta › Configuração do app de desktop</b> › baixe o <b>kit de conta</b> (arquivo .passbolt).</li>
<li>Aqui: visão geral › <b>Passbolt</b> › <b>escolher arquivo .passbolt</b> e informe a sua frase secreta. Marque "lembrar" para não pedir de novo neste computador.</li>
<li>Sem o kit: informe o endereço, o seu ID de usuário (Usuários › seu nome: o ID aparece no endereço) e a chave privada do kit de recuperação (.asc).</li></ol>
<h3>usar nos servidores</h3>
<p>Em <b>editar › conexão › autenticação</b>, escolha <b>Passbolt</b> e busque a senha (nome, usuário ou endereço). A senha não é guardada no app: é buscada no Passbolt a cada conexão e fica só na memória por 10 minutos. Se mudar no Passbolt, a próxima conexão já usa a nova.</p>
<p><b>⇣ › do Passbolt</b> cria servidores a partir das senhas que têm endereço no campo URI (<code>ssh://usuario@10.0.1.10:22</code>, <code>srv.empresa.local</code>…).</p>
<h3>bloqueado</h3>
<p>Sem a frase (ao abrir o app, se não marcou "lembrar"), servidores com senha do Passbolt não conectam e aparece um aviso na visão geral com o botão <b>desbloquear</b>.</p>
<p><b>Segurança:</b> chave privada e frase ficam cifradas pelo Windows, só na sua conta. Você só vê as senhas que o Passbolt já compartilha com você. Contas com MFA (2 fatores) no Passbolt ainda não são suportadas.</p>`],

  ['equipe', 'compartilhar com a equipe', `
<h3>exportar a lista</h3>
<p><b>⇣</b> › <b>exportar lista (sem senhas)</b>: escolha os grupos e salve o arquivo <code>.json</code>. Vão nome, grupo, host, porta, usuário, salto, serviços e portas vigiadas e regras. <b>Senhas, frases e chaves privadas nunca vão junto.</b></p>
<h3>importar a lista</h3>
<p><b>⇣</b> › <b>de um arquivo de lista</b>: escolha os servidores e importe. Depois, em cada um, <b>editar</b> › informe a sua senha ou chave. Servidores que você já tem (mesmo host e porta) são ignorados.</p>
<h3>boa prática</h3>
<p>Cada pessoa com o próprio usuário nos servidores e, de preferência, chave SSH (⋯ › gerar e instalar chave SSH). Assim ninguém precisa compartilhar senha.</p>`],

  ['atalhos', 'atalhos', `
<table><tr><td><kbd>F1</kbd></td><td>este manual</td></tr>
<tr><td><kbd>Ctrl+Shift+T</kbd></td><td>nova sessão SSH no servidor aberto</td></tr>
<tr><td><kbd>Ctrl+Shift+W</kbd></td><td>fecha a sessão do terminal</td></tr>
<tr><td><kbd>Ctrl+C</kbd> / <kbd>Ctrl+V</kbd></td><td>copiar seleção / colar no terminal</td></tr>
<tr><td><kbd>Ctrl+S</kbd></td><td>salva arquivo editado no servidor</td></tr>
<tr><td>botão do meio</td><td>fecha a aba do servidor</td></tr>
<tr><td><kbd>Esc</kbd></td><td>fecha menus e janelas</td></tr></table>`],
];

function abrirAjuda(secao = 'inicio') {
  modal(`<div class="cfg-topo"><h2>manual do GiraXterm</h2><span class="versao">${U.esc((E.cfg && E.cfg.versao) || '')}</span>
      <input id="aj-busca" class="aj-busca" placeholder="buscar no manual…" spellcheck="false"></div>
    <div class="cfg-corpo"><nav class="cfg-nav">${AJUDA.map(([k, n]) => `<button data-sec="${k}">${n}</button>`).join('')}</nav>
    <div class="cfg-secoes ajuda-txt">${AJUDA.map(([k, , h]) => `<div class="cfg-sec" data-sec="${k}">${h}</div>`).join('')}</div></div>
    <div class="rodape"><span class="fraco" style="margin-right:auto">F1 abre este manual a qualquer momento</span><button class="botao" data-fechar>fechar</button></div>`, (cx) => {
    cx.classList.add('config');
    const mostrar = (k) => { $$('.cfg-nav button', cx).forEach(b => b.classList.toggle('ativa', b.dataset.sec === k)); $$('.cfg-sec', cx).forEach(sc => sc.classList.toggle('ativa', sc.dataset.sec === k)); $('.cfg-secoes', cx).scrollTop = 0; };
    $$('.cfg-nav button', cx).forEach(b => b.onclick = () => mostrar(b.dataset.sec));
    $('#aj-busca', cx).oninput = (e) => {
      const q = e.target.value.trim().toLowerCase(); let primeira = null;
      $$('.cfg-nav button', cx).forEach(b => { const ok = !q || $(`.cfg-sec[data-sec="${b.dataset.sec}"]`, cx).textContent.toLowerCase().includes(q); b.style.display = ok ? '' : 'none'; if (ok && !primeira) primeira = b.dataset.sec; });
      if (primeira) mostrar(primeira);
    };
    mostrar(secao);
    setTimeout(() => $('#aj-busca', cx).blur(), 50);
  });
}
