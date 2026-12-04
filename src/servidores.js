// Servidores SSH: cadastro, conexões (terminal, coleta, SFTP), métricas sem agente, regras de alerta e chaves.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const net = require('net');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Client, utils: sshUtils } = require('ssh2');

const REGRAS_PADRAO = [
  { chave: 'offline', nome: 'fora do ar (sem resposta)', limite: null, duracao: 2, nivel: 'critico', ativo: true },
  { chave: 'cpu', nome: 'CPU', limite: 90, duracao: 5, nivel: 'atencao', ativo: true },
  { chave: 'mem', nome: 'memória', limite: 92, duracao: 5, nivel: 'atencao', ativo: true },
  { chave: 'disco', nome: 'disco (qualquer partição)', limite: 90, duracao: 0, nivel: 'atencao', ativo: true },
  { chave: 'servico', nome: 'serviço vigiado parado', limite: null, duracao: 1, nivel: 'critico', ativo: true },
  { chave: 'latencia', nome: 'latência', limite: 150, duracao: 10, nivel: 'info', ativo: true },
];

const novoId = () => crypto.randomBytes(5).toString('hex');
const nomeSeguro = (s) => String(s || '').replace(/[^\w@.\-]/g, '');

class Servidores {
  constructor({ pasta, cifrar, decifrar, notificar, aoMudar, aoIncidente, obterConfig, prefixo, senhaPassbolt }) {
    this.prefixo = prefixo || 'giraxterm';
    this.senhaPassbolt = senhaPassbolt || (async () => { throw new Error('Passbolt não disponível'); });
    this.pasta = pasta;
    this.arq = path.join(pasta, 'servidores.json');
    this.arqHosts = path.join(pasta, 'known_hosts.json');
    this.cifrar = cifrar; this.decifrar = decifrar;
    this.notificar = notificar; this.aoMudar = aoMudar; this.aoIncidente = aoIncidente; this.obterConfig = obterConfig;
    this.dados = { servidores: [], regras: REGRAS_PADRAO.map(r => ({ ...r })) };
    this.hosts = {};
    this.con = new Map();      // id -> { client, pronto, conectando, erro, ultimoUso }
    this.estado = new Map();   // id -> estado de monitoramento
    this.hist = new Map();     // id -> [{t,cpu,mem,rx,tx}]
    this.alertas = [];         // ativos + histórico recente
    this.timers = new Map();
    this.carregar();
  }

  // ---------- persistência ----------
  carregar() {
    try { const d = JSON.parse(fs.readFileSync(this.arq, 'utf8')); this.dados = { ...this.dados, ...d }; } catch {}
    for (const r of REGRAS_PADRAO) if (!this.dados.regras.find(x => x.chave === r.chave)) this.dados.regras.push({ ...r });
    try { this.hosts = JSON.parse(fs.readFileSync(this.arqHosts, 'utf8')); } catch {}
    try { this.alertas = JSON.parse(fs.readFileSync(path.join(this.pasta, 'alertas-servidores.json'), 'utf8')).slice(-200); } catch {}
    try { const h = JSON.parse(fs.readFileSync(path.join(this.pasta, 'metricas-servidores.json'), 'utf8')); for (const [k, v] of Object.entries(h)) this.hist.set(k, v); } catch {}
  }
  salvar() { fs.mkdirSync(this.pasta, { recursive: true }); fs.writeFileSync(this.arq, JSON.stringify(this.dados, null, 2)); }
  salvarHosts() { fs.mkdirSync(this.pasta, { recursive: true }); fs.writeFileSync(this.arqHosts, JSON.stringify(this.hosts, null, 2)); }
  salvarAlertas() { try { fs.mkdirSync(this.pasta, { recursive: true }); fs.writeFileSync(path.join(this.pasta, 'alertas-servidores.json'), JSON.stringify(this.alertas.slice(-200))); } catch {} }
  salvarHist() { try { fs.writeFileSync(path.join(this.pasta, 'metricas-servidores.json'), JSON.stringify(Object.fromEntries(this.hist))); } catch {} }

  publico(s) {
    const { senha, frase, ...resto } = s;
    return { ...resto, temSenha: !!senha, temFrase: !!frase };
  }
  lista() { return this.dados.servidores.map(s => this.publico(s)); }
  obter(id) { const s = this.dados.servidores.find(x => x.id === id); if (!s) throw new Error('Servidor não encontrado'); return s; }

  salvarServidor(d) {
    let s = d.id ? this.dados.servidores.find(x => x.id === d.id) : null;
    const novo = !s;
    if (!s) { s = { id: novoId(), criado: Date.now() }; this.dados.servidores.push(s); }
    const campos = ['nome', 'grupo', 'host', 'porta', 'usuario', 'auth', 'chave', 'salto', 'intervalo', 'servicos', 'portas', 'monitorar', 'regras', 'notas', 'pendente', 'passbolt'];
    for (const k of campos) if (d[k] !== undefined) s[k] = d[k];
    s.porta = +s.porta || 22; s.intervalo = Math.max(10, +s.intervalo || 30);
    s.grupo = (s.grupo || 'geral').trim(); s.nome = (s.nome || s.host).trim();
    if (!(this.dados.grupos || []).includes(s.grupo)) this.dados.grupos = [...(this.dados.grupos || []), s.grupo];
    s.servicos = (Array.isArray(s.servicos) ? s.servicos : String(s.servicos || '').split(/[,\s]+/)).map(nomeSeguro).filter(Boolean);
    s.portas = (Array.isArray(s.portas) ? s.portas : String(s.portas || '').split(/[,\s]+/)).map(Number).filter(p => p > 0 && p < 65536);
    if (s.monitorar === undefined) s.monitorar = true;
    if (d.senha !== undefined) s.senha = d.senha ? this.cifrar(d.senha) : null;
    if (d.frase !== undefined) s.frase = d.frase ? this.cifrar(d.frase) : null;
    // importado sem credencial: o monitoramento liga sozinho quando a senha/chave for informada
    if (s.pendente && (s.senha || (s.auth === 'chave' && s.chave) || s.auth === 'agente' || (s.auth === 'passbolt' && s.passbolt))) { s.pendente = false; s.monitorar = true; }
    this.salvar();
    if (!novo) this.desconectar(s.id);
    this.agendar(s);
    this.aoMudar();
    return this.publico(s);
  }

  excluir(id) {
    this.desconectar(id); clearInterval(this.timers.get(id)); this.timers.delete(id);
    this.dados.servidores = this.dados.servidores.filter(s => s.id !== id);
    this.estado.delete(id); this.hist.delete(id);
    this.salvar(); this.aoMudar();
  }

  // ---------- grupos (podem existir vazios; mover servidor de grupo não derruba as sessões) ----------
  // grupos explícitos (inclusive vazios) + os usados pelos servidores
  grupos() { return [...new Set([...(this.dados.grupos || []), ...this.dados.servidores.map(s => s.grupo || 'geral')])].sort((a, b) => a.localeCompare(b, 'pt-BR')); }
  criarGrupo(nome) {
    nome = String(nome || '').trim(); if (!nome) throw new Error('dê um nome ao grupo');
    this.dados.grupos = [...new Set([...(this.dados.grupos || []), nome])]; this.salvar(); this.aoMudar(); return this.grupos();
  }
  renomearGrupo(antigo, novo) {
    novo = String(novo || '').trim(); if (!novo) throw new Error('dê um nome ao grupo');
    for (const s of this.dados.servidores) if ((s.grupo || 'geral') === antigo) s.grupo = novo;
    this.dados.grupos = [...new Set((this.dados.grupos || []).map(g => g === antigo ? novo : g))];
    this.salvar(); this.aoMudar(); return this.grupos();
  }
  excluirGrupo(nome) {
    for (const s of this.dados.servidores) if ((s.grupo || 'geral') === nome) s.grupo = 'geral';
    this.dados.grupos = (this.dados.grupos || []).filter(g => g !== nome);
    this.salvar(); this.aoMudar(); return this.grupos();
  }
  moverParaGrupo(ids, grupo) {
    grupo = String(grupo || '').trim() || 'geral';
    // o grupo de origem continua existindo mesmo que fique vazio
    const origens = this.dados.servidores.filter(s => ids.includes(s.id)).map(s => s.grupo || 'geral');
    this.dados.grupos = [...new Set([...(this.dados.grupos || []), ...origens])];
    for (const s of this.dados.servidores) if (ids.includes(s.id)) s.grupo = grupo;
    if (!(this.dados.grupos || []).includes(grupo)) this.dados.grupos = [...(this.dados.grupos || []), grupo];
    this.salvar(); this.aoMudar(); return this.grupos();
  }

  salvarRegras(regras) {
    this.dados.regras = REGRAS_PADRAO.map(p => ({ ...p, ...(regras.find(r => r.chave === p.chave) || {}) }));
    this.salvar(); this.aoMudar(); return this.dados.regras;
  }

  // ---------- conexão ----------
  configSsh(s, extra = {}) {
    const c = { host: s.host, port: +s.porta || 22, username: s.usuario, readyTimeout: 15000, keepaliveInterval: 15000, keepaliveCountMax: 3, tryKeyboard: true, ...extra };
    if (s.auth === 'chave' && s.chave) {
      try { c.privateKey = fs.readFileSync(s.chave.replace(/^~/, os.homedir())); } catch (e) { throw new Error('Não consegui ler a chave: ' + s.chave); }
      if (s.frase) c.passphrase = this.decifrar(s.frase);
    } else if (s.auth === 'agente') {
      c.agent = process.platform === 'win32' ? 'pageant' : process.env.SSH_AUTH_SOCK;
    } else if (s.senha) c.password = this.decifrar(s.senha);
    const chaveHost = `${s.host}:${c.port}`;
    c.hostHash = 'sha256';
    c.hostVerifier = (hash) => {
      const fp = 'SHA256:' + Buffer.from(hash, 'hex').toString('base64').replace(/=+$/, '');
      const conhecido = this.hosts[chaveHost];
      if (!conhecido) { this.hosts[chaveHost] = { fp, desde: Date.now() }; this.salvarHosts(); c._novaChave = fp; return true; }
      if (conhecido.fp === fp) return true;
      c._chaveMudou = { antes: conhecido.fp, agora: fp };
      return false;
    };
    return c;
  }

  async abrirCliente(s, extra = {}) {
    let sock;
    if (s.salto) {
      const j = this.obter(s.salto);
      if (j.id === s.id) throw new Error('O servidor não pode ser salto de si mesmo');
      const cj = await this.cliente(j.id);
      sock = await new Promise((res, rej) => cj.forwardOut('127.0.0.1', 0, s.host, +s.porta || 22, (e, st) => e ? rej(e) : res(st)));
    }
    if (s.auth === 'passbolt') {
      if (!s.passbolt || !s.passbolt.id) throw new Error('escolha a senha do Passbolt em editar');
      extra = { ...extra, password: await this.senhaPassbolt(s.passbolt.id) };
    }
    const cfg = this.configSsh(s, sock ? { ...extra, sock } : extra);
    return new Promise((res, rej) => {
      const c = new Client();
      c.on('keyboard-interactive', (_n, _i, _l, prompts, finish) => finish(prompts.map(() => cfg.password || '')));
      c.on('ready', () => { c._info = { novaChave: cfg._novaChave }; res(c); });
      c.on('error', (e) => {
        if (cfg._chaveMudou) return rej(new Error(`A identidade do servidor mudou (era ${cfg._chaveMudou.antes}, agora ${cfg._chaveMudou.agora}). Conexão bloqueada por segurança.`));
        const m = String(e.message || e);
        rej(new Error(/authentication/i.test(m) ? 'Usuário, senha ou chave recusados pelo servidor' : /ECONNREFUSED/.test(m) ? 'Conexão recusada (porta SSH fechada?)' : /ETIMEDOUT|Timed out/i.test(m) ? 'Tempo esgotado ao conectar' : /ENOTFOUND|EAI_AGAIN/.test(m) ? 'Endereço não encontrado' : m));
      });
      c.connect(cfg);
    });
  }

  // conexão compartilhada (monitor, SFTP, terminais)
  async cliente(id) {
    const s = this.obter(id);
    let k = this.con.get(id);
    if (k && k.pronto) return k.client;
    if (k && k.conectando) return k.conectando;
    k = { pronto: false };
    k.conectando = this.abrirCliente(s).then((c) => {
      k.client = c; k.pronto = true; k.conectando = null;
      c.on('close', () => { if (this.con.get(id) === k) this.con.delete(id); });
      c.on('error', () => {});
      return c;
    }).catch((e) => { this.con.delete(id); throw e; });
    this.con.set(id, k);
    return k.conectando;
  }
  desconectar(id) { const k = this.con.get(id); if (k && k.client) { try { k.client.end(); } catch {} } this.con.delete(id); }
  pararTudo() { for (const id of [...this.con.keys()]) this.desconectar(id); for (const t of this.timers.values()) clearInterval(t); this.salvarHist(); }

  exec(id, cmd, timeout = 20000) {
    return this.cliente(id).then(c => new Promise((res, rej) => {
      c.exec(cmd, (e, st) => {
        if (e) return rej(e);
        let out = '', err = '';
        const t = setTimeout(() => { try { st.close(); } catch {} rej(new Error('tempo esgotado no comando')); }, timeout);
        st.on('data', d => { out += d; if (out.length > 4e6) st.close(); });
        st.stderr.on('data', d => { err += d; });
        st.on('close', (code) => { clearTimeout(t); res({ out, err, code }); });
      });
    }));
  }

  async testar(dados) {
    const s = { ...dados, porta: +dados.porta || 22 };
    if (dados.id) { const atual = this.dados.servidores.find(x => x.id === dados.id); if (atual) { if (dados.senha === undefined) s.senha = atual.senha; if (dados.frase === undefined) s.frase = atual.frase; } }
    if (dados.senha) s.senha = this.cifrar(dados.senha);
    if (dados.frase) s.frase = this.cifrar(dados.frase);
    const t0 = Date.now();
    const c = await this.abrirCliente(s);
    const ms = Date.now() - t0;
    const r = await new Promise((res) => c.exec('. /etc/os-release 2>/dev/null; echo "$PRETTY_NAME"; nproc 2>/dev/null; uname -sr', (e, st) => {
      if (e) return res('');
      let o = ''; st.on('data', d => { o += d; }); st.on('close', () => res(o));
    }));
    c.end();
    const [so, nucleos, kernel] = r.trim().split('\n');
    return { ok: true, ms, so: so || kernel || 'Linux', nucleos: +nucleos || null, novaChave: c._info && c._info.novaChave };
  }

  // ---------- terminal SSH (adaptado à interface do node-pty) ----------
  async abrirShell(id, cols, rows) {
    const c = await this.cliente(id);
    const st = await new Promise((res, rej) => c.shell({ term: 'xterm-256color', cols, rows }, (e, s) => e ? rej(e) : res(s)));
    const ouv = { dados: [], saida: [] };
    st.on('data', d => ouv.dados.forEach(f => f(d.toString('utf8'))));
    st.stderr && st.stderr.on('data', d => ouv.dados.forEach(f => f(d.toString('utf8'))));
    st.on('close', (code) => ouv.saida.forEach(f => f({ exitCode: code || 0 })));
    return {
      write: (d) => st.write(d), resize: (c2, r2) => st.setWindow(r2, c2, 0, 0), kill: () => { try { st.close(); } catch {} },
      onData: (f) => ouv.dados.push(f), onExit: (f) => ouv.saida.push(f),
    };
  }

  // ---------- SFTP ----------
  async sftp(id) {
    const k = this.con.get(id);
    if (k && k.sftp) return k.sftp;
    const c = await this.cliente(id);
    const sf = await new Promise((res, rej) => c.sftp((e, s) => e ? rej(e) : res(s)));
    const kk = this.con.get(id); if (kk) kk.sftp = sf;
    sf.on('close', () => { const k2 = this.con.get(id); if (k2) k2.sftp = null; });
    return sf;
  }
  async listar(id, dir) {
    const sf = await this.sftp(id);
    const p = (fn, ...a) => new Promise((res, rej) => sf[fn](...a, (e, r) => e ? rej(e) : res(r)));
    const alvo = await p('realpath', dir || '.');
    const itens = await p('readdir', alvo);
    return {
      caminho: alvo,
      itens: itens.filter(i => i.filename !== '.' && i.filename !== '..').map(i => {
        const m = i.attrs.mode;
        const tipo = (m & 0o170000) === 0o040000 ? 'pasta' : (m & 0o170000) === 0o120000 ? 'link' : 'arquivo';
        return { nome: i.filename, tipo, tamanho: i.attrs.size, mod: i.attrs.mtime * 1000, perm: (m & 0o777).toString(8), dono: i.attrs.uid };
      }).sort((a, b) => (a.tipo === 'pasta' ? 0 : 1) - (b.tipo === 'pasta' ? 0 : 1) || a.nome.localeCompare(b.nome)),
    };
  }
  async lerArquivo(id, caminho) {
    const sf = await this.sftp(id);
    const st = await new Promise((res, rej) => sf.stat(caminho, (e, s) => e ? rej(e) : res(s)));
    if (st.size > 2 * 1024 * 1024) throw new Error('Arquivo grande demais para editar aqui (máx. 2 MB). Use baixar.');
    const buf = await new Promise((res, rej) => sf.readFile(caminho, (e, b) => e ? rej(e) : res(b)));
    if (buf.includes(0)) throw new Error('Parece um arquivo binário. Use baixar.');
    return buf.toString('utf8');
  }
  async gravarArquivo(id, caminho, txt) { const sf = await this.sftp(id); await new Promise((res, rej) => sf.writeFile(caminho, txt, (e) => e ? rej(e) : res())); }
  async baixar(id, remoto, local) { const sf = await this.sftp(id); await new Promise((res, rej) => sf.fastGet(remoto, local, (e) => e ? rej(e) : res())); }
  async enviar(id, local, remoto) { const sf = await this.sftp(id); await new Promise((res, rej) => sf.fastPut(local, remoto, (e) => e ? rej(e) : res())); }
  // envia arquivos e pastas inteiras (recursivo); progresso({ feitos, total, nome })
  async enviarVarios(id, locais, dirRemoto, progresso = () => {}) {
    const sf = await this.sftp(id);
    const fila = [];
    const listar = (local, remoto) => {
      const st = fs.statSync(local);
      if (st.isDirectory()) { fila.push({ pasta: remoto }); for (const n of fs.readdirSync(local)) listar(path.join(local, n), path.posix.join(remoto, n)); }
      else if (st.isFile()) fila.push({ local, remoto, tam: st.size });
    };
    for (const l of locais) listar(l, path.posix.join(dirRemoto, path.basename(l)));
    const total = fila.filter(x => x.local).length; let feitos = 0;
    for (const it of fila) {
      if (it.pasta) { await new Promise((res) => sf.mkdir(it.pasta, () => res())); continue; }
      progresso({ feitos, total, nome: path.basename(it.local) });
      await new Promise((res, rej) => sf.fastPut(it.local, it.remoto, (e) => e ? rej(new Error(`${path.basename(it.local)}: ${e.message}`)) : res()));
      feitos++;
    }
    progresso({ feitos, total, fim: true });
    return { arquivos: total, pastas: fila.filter(x => x.pasta).length };
  }
  async criarPasta(id, caminho) { const sf = await this.sftp(id); await new Promise((res, rej) => sf.mkdir(caminho, (e) => e ? rej(e) : res())); }
  async renomear(id, de, para) { const sf = await this.sftp(id); await new Promise((res, rej) => sf.rename(de, para, (e) => e ? rej(e) : res())); }
  async excluirRemoto(id, caminho, pasta) {
    if (pasta) { const r = await this.exec(id, `rm -rf -- '${caminho.replace(/'/g, "'\\''")}'`); if (r.code) throw new Error(r.err || 'falha ao excluir'); return; }
    const sf = await this.sftp(id); await new Promise((res, rej) => sf.unlink(caminho, (e) => e ? rej(e) : res()));
  }

  // ---------- chaves SSH ----------
  gerarChave(nome, frase) {
    const dir = path.join(os.homedir(), '.ssh');
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(dir, this.prefixo + '_' + (nomeSeguro(nome) || 'chave').replace(/[@.]/g, '_'));
    let arq = base, n = 1;
    while (fs.existsSync(arq)) arq = `${base}_${++n}`;
    const par = sshUtils.generateKeyPairSync('ed25519', { comment: `${os.userInfo().username}@${os.hostname()} (${this.prefixo})`, ...(frase ? { passphrase: frase, cipher: 'aes256-ctr' } : {}) });
    fs.writeFileSync(arq, par.private, { mode: 0o600 });
    fs.writeFileSync(arq + '.pub', par.public + '\n');
    if (process.platform === 'win32') execFile('icacls', [arq, '/inheritance:r', '/grant:r', `${os.userInfo().username}:F`], { windowsHide: true }, () => {});
    return { privada: arq, publica: par.public };
  }
  async instalarChave(id, pubFile) {
    const pub = fs.readFileSync(pubFile, 'utf8').trim();
    if (!/^ssh-(ed25519|rsa) /.test(pub)) throw new Error('Chave pública inválida');
    const q = pub.replace(/'/g, '');
    const r = await this.exec(id, `umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && (grep -qxF '${q}' ~/.ssh/authorized_keys || echo '${q}' >> ~/.ssh/authorized_keys) && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys && echo ok`);
    if (!/ok/.test(r.out)) throw new Error(r.err || 'não consegui gravar authorized_keys');
    return true;
  }

  // ---------- importação ----------
  importarSshConfig() {
    const arq = path.join(os.homedir(), '.ssh', 'config');
    let txt; try { txt = fs.readFileSync(arq, 'utf8'); } catch { return []; }
    const out = []; let cur = null;
    for (const l of txt.split(/\r?\n/)) {
      const m = /^\s*(\w+)\s+(.+?)\s*$/.exec(l); if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2];
      if (k === 'host') { cur = /[*?]/.test(v) ? null : { nome: v.split(/\s+/)[0], host: v.split(/\s+/)[0], porta: 22, usuario: os.userInfo().username, auth: 'senha', grupo: 'importados' }; if (cur) out.push(cur); }
      else if (cur && k === 'hostname') cur.host = v;
      else if (cur && k === 'user') cur.usuario = v;
      else if (cur && k === 'port') cur.porta = +v;
      else if (cur && k === 'identityfile') { cur.auth = 'chave'; cur.chave = v.replace(/^~/, os.homedir()); }
    }
    return out;
  }
  importarPutty() {
    if (process.platform !== 'win32') return Promise.resolve([]);
    return new Promise((res) => execFile('reg', ['query', 'HKCU\\Software\\SimonTatham\\PuTTY\\Sessions', '/s'], { windowsHide: true, maxBuffer: 4e6 }, (e, out) => {
      if (e) return res([]);
      const lista = []; let cur = null;
      for (const l of String(out).split(/\r?\n/)) {
        const sess = /Sessions\\(.+)$/.exec(l);
        if (sess) { cur = { nome: decodeURIComponent(sess[1]).replace(/%20/g, ' '), porta: 22, auth: 'senha', grupo: 'PuTTY' }; lista.push(cur); continue; }
        const m = /^\s+(\w+)\s+REG_\w+\s+(.*)$/.exec(l); if (!m || !cur) continue;
        if (m[1] === 'HostName') { const v = m[2].trim(); const at = v.indexOf('@'); if (at > 0) { cur.usuario = v.slice(0, at); cur.host = v.slice(at + 1); } else cur.host = v; }
        if (m[1] === 'UserName' && m[2].trim()) cur.usuario = m[2].trim();
        if (m[1] === 'PortNumber') cur.porta = parseInt(m[2], 16) || 22;
        if (m[1] === 'Protocol' && m[2].trim() !== 'ssh') cur.ignorar = true;
      }
      res(lista.filter(x => x.host && !x.ignorar && x.nome !== 'Default Settings'));
    }));
  }

  // ---------- monitoramento ----------
  iniciar() {
    for (const s of this.dados.servidores) this.agendar(s);
    setInterval(() => this.salvarHist(), 5 * 60 * 1000);
  }
  agendar(s) {
    clearInterval(this.timers.get(s.id));
    if (!s.monitorar) { this.estado.set(s.id, { status: 'pausado' }); return; }
    const tick = () => this.coletar(s.id).catch(() => {});
    setTimeout(tick, 1500 + Math.random() * 2000);
    this.timers.set(s.id, setInterval(tick, (s.intervalo || 30) * 1000));
  }

  tcp(host, porta, timeout = 4000) {
    return new Promise((res) => {
      const t0 = Date.now(); const sk = net.connect({ host, port: porta });
      const fim = (ok) => { sk.destroy(); res(ok ? Date.now() - t0 : null); };
      sk.setTimeout(timeout, () => fim(false)); sk.once('connect', () => fim(true)); sk.once('error', () => fim(false));
    });
  }

  async coletar(id) {
    let s; try { s = this.obter(id); } catch { return; }
    const ant = this.estado.get(id) || {};
    const e = { ...ant, quando: Date.now() };
    e.latencia = s.salto ? null : await this.tcp(s.host, s.porta || 22);
    if (e.latencia === null && !s.salto) {
      e.status = 'offline'; e.erro = 'sem resposta na porta ' + (s.porta || 22);
      if (!ant.offlineDesde) e.offlineDesde = Date.now();
      this.desconectar(id);
    } else {
      e.offlineDesde = null;
      const svc = (s.servicos || []).map(nomeSeguro).filter(Boolean);
      const cmd = [
        'export LC_ALL=C',
        "echo '##cpu'; head -1 /proc/stat",
        "echo '##mem'; grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo",
        "echo '##load'; cat /proc/loadavg",
        "echo '##up'; cat /proc/uptime",
        "echo '##disk'; df -PB1 -x tmpfs -x devtmpfs -x squashfs -x overlay -x efivarfs 2>/dev/null | tail -n +2",
        "echo '##net'; tail -n +3 /proc/net/dev",
        "echo '##os'; (. /etc/os-release 2>/dev/null; echo \"$PRETTY_NAME\"); nproc",
        "echo '##svc'; " + (svc.length ? `for s in ${svc.join(' ')}; do echo \"$s $(systemctl is-active $s 2>/dev/null || echo desconhecido)\"; done` : 'true'),
        "echo '##proc'; ps -eo comm,pcpu,rss --sort=-pcpu 2>/dev/null | head -9",
      ].join('; ');
      try {
        const r = await this.exec(id, cmd, 20000);
        this.interpretar(e, ant, r.out);
        e.status = 'online'; e.erro = null;
      } catch (err) {
        e.status = 'erro'; e.erro = String(err.message || err);
        this.desconectar(id);
      }
      if (s.portas && s.portas.length) {
        e.portas = {}; for (const p of s.portas) e.portas[p] = (await this.tcp(s.host, p, 3000)) !== null;
      }
    }
    this.estado.set(id, e);
    if (e.status === 'online') {
      const h = this.hist.get(id) || [];
      h.push({ t: e.quando, cpu: Math.round(e.cpu * 10) / 10, mem: Math.round(e.memPct * 10) / 10, rx: Math.round(e.rx || 0), tx: Math.round(e.tx || 0) });
      const limite = Date.now() - 24 * 3600 * 1000; while (h.length && h[0].t < limite) h.shift();
      this.hist.set(id, h);
    }
    this.avaliar(s, e);
    this.aoMudar('estado', id);
  }

  interpretar(e, ant, out) {
    const sec = {}; let atual = null;
    for (const l of out.split('\n')) { const m = /^##(\w+)$/.exec(l.trim()); if (m) { atual = m[1]; sec[atual] = []; } else if (atual && l.trim()) sec[atual].push(l); }
    const cpuL = (sec.cpu || [''])[0].trim().split(/\s+/).slice(1).map(Number);
    if (cpuL.length >= 4) {
      const ocioso = cpuL[3] + (cpuL[4] || 0), total = cpuL.reduce((a, b) => a + b, 0);
      e._cpu = { ocioso, total };
      e.cpu = ant._cpu && total > ant._cpu.total ? Math.max(0, Math.min(100, (1 - (ocioso - ant._cpu.ocioso) / (total - ant._cpu.total)) * 100)) : (ant.cpu || 0);
    }
    const mem = {}; for (const l of sec.mem || []) { const m = /^(\w+):\s+(\d+)/.exec(l); if (m) mem[m[1]] = +m[2] * 1024; }
    e.memTotal = mem.MemTotal || 0; e.memUsada = (mem.MemTotal || 0) - (mem.MemAvailable || 0);
    e.memPct = e.memTotal ? e.memUsada / e.memTotal * 100 : 0;
    e.swapTotal = mem.SwapTotal || 0; e.swapUsada = (mem.SwapTotal || 0) - (mem.SwapFree || 0);
    const ld = (sec.load || [''])[0].split(/\s+/); e.load = [+ld[0] || 0, +ld[1] || 0, +ld[2] || 0];
    e.uptime = parseFloat((sec.up || ['0'])[0]) || 0;
    e.discos = (sec.disk || []).map(l => { const p = l.trim().split(/\s+/); return { fs: p[0], total: +p[1], usado: +p[2], livre: +p[3], pct: parseInt(p[4]) || 0, ponto: p.slice(5).join(' ') }; })
      .filter(d => d.total > 200 * 1024 * 1024 && !/^\/(snap|boot\/efi)/.test(d.ponto)).slice(0, 8);
    let rx = 0, tx = 0;
    for (const l of sec.net || []) { const [ifc, resto] = l.split(':'); if (!resto || /^\s*lo$/.test(ifc)) continue; const v = resto.trim().split(/\s+/).map(Number); rx += v[0]; tx += v[8]; }
    e._net = { rx, tx, t: Date.now() };
    if (ant._net && rx >= ant._net.rx) { const dt = (e._net.t - ant._net.t) / 1000; e.rx = (rx - ant._net.rx) * 8 / dt; e.tx = (tx - ant._net.tx) * 8 / dt; }
    const osl = sec.os || []; if (osl[0]) e.so = osl[0]; if (osl[1]) e.nucleos = +osl[1];
    e.servicos = (sec.svc || []).map(l => { const [nome, st] = l.trim().split(/\s+/); return { nome, ativo: st === 'active', estado: st }; });
    e.processos = (sec.proc || []).slice(1).map(l => { const p = l.trim().split(/\s+/); return { nome: p[0], cpu: +p[1], mem: (+p[2] || 0) * 1024 }; });
  }

  regrasDe(s) { return this.dados.regras.map(r => ({ ...r, ...((s.regras || {})[r.chave] || {}) })); }

  avaliar(s, e) {
    const agora = Date.now();
    const cond = {};
    const st = (e._cond = { ...(this.estado.get(s.id) || {})._cond, ...(e._cond || {}) });
    for (const r of this.regrasDe(s)) {
      if (!r.ativo) { cond[r.chave] = null; continue; }
      let ativo = false, msg = '';
      if (r.chave === 'offline') { ativo = e.status === 'offline' || e.status === 'erro'; msg = e.status === 'erro' ? `erro: ${e.erro}` : 'não responde'; }
      else if (e.status !== 'online') { cond[r.chave] = undefined; continue; }
      else if (r.chave === 'cpu') { ativo = e.cpu > r.limite; msg = `CPU em ${Math.round(e.cpu)}%`; }
      else if (r.chave === 'mem') { ativo = e.memPct > r.limite; msg = `memória em ${Math.round(e.memPct)}%`; }
      else if (r.chave === 'disco') { const d = (e.discos || []).filter(x => x.pct > r.limite); ativo = d.length > 0; msg = d.map(x => `${x.ponto} em ${x.pct}%`).join(', '); }
      else if (r.chave === 'servico') { const p = (e.servicos || []).filter(x => !x.ativo); ativo = p.length > 0; msg = 'parado: ' + p.map(x => x.estado && x.estado !== 'inactive' ? `${x.nome} (${x.estado})` : x.nome).join(', '); }
      else if (r.chave === 'latencia') { ativo = e.latencia !== null && e.latencia > r.limite; msg = `latência ${e.latencia} ms`; }
      cond[r.chave] = { ativo, msg, r };
    }
    for (const [k, c] of Object.entries(cond)) {
      if (c === undefined) continue;
      const chave = s.id + '|' + k;
      const aberto = this.alertas.find(a => a.chave === chave && !a.fim);
      if (c && c.ativo) {
        if (!st[k]) st[k] = agora;
        if (!aberto && agora - st[k] >= (c.r.duracao || 0) * 60000) this.abrirAlerta(s, c.r, chave, c.msg);
        else if (aberto) aberto.msg = c.msg;
      } else {
        st[k] = null;
        if (aberto) this.fecharAlerta(s, aberto);
      }
    }
    e._cond = st;
  }

  silenciado(s, nivel) {
    if (s.silenciarAte && s.silenciarAte > Date.now()) return true;
    const cfg = this.obterConfig();
    if (nivel !== 'critico' && cfg.srvSilencio) {
      const h = new Date().getHours(); const [a, b] = [22, 7];
      if (h >= a || h < b) return true;
    }
    return false;
  }

  abrirAlerta(s, r, chave, msg) {
    const a = { id: novoId(), chave, servidor: s.id, nomeServidor: s.nome, regra: r.chave, nomeRegra: r.nome, nivel: r.nivel, msg, inicio: Date.now(), fim: null };
    this.alertas.push(a); this.salvarAlertas();
    if (!this.silenciado(s, r.nivel) && r.nivel !== 'info') this.notificar(`${r.nivel === 'critico' ? 'Crítico' : 'Atenção'} · ${s.nome}: ${r.nome}`, msg, { vista: 'servidores', servidor: s.id });
    this.aoIncidente && this.aoIncidente(a, s);
    this.aoMudar('alertas');
  }
  fecharAlerta(s, a) {
    a.fim = Date.now(); this.salvarAlertas();
    const cfg = this.obterConfig();
    if (cfg.srvAvisarNormalizou !== false && a.nivel !== 'info' && !this.silenciado(s, a.nivel)) this.notificar(`${s.nome}: normalizou`, `${a.nomeRegra} · durou ${Math.max(1, Math.round((a.fim - a.inicio) / 60000))} min`, { vista: 'servidores', servidor: s.id });
    this.aoIncidente && this.aoIncidente(a, s);
    this.aoMudar('alertas');
  }

  silenciar(id, minutos) { const s = this.obter(id); s.silenciarAte = minutos ? Date.now() + minutos * 60000 : null; this.salvar(); this.aoMudar(); }

  painel() {
    const est = {};
    for (const s of this.dados.servidores) {
      const e = this.estado.get(s.id) || { status: s.monitorar ? 'aguardando' : 'pausado' };
      const { _cpu, _net, _cond, ...pub } = e;
      est[s.id] = pub;
    }
    return { servidores: this.lista(), grupos: this.grupos(), estado: est, alertas: this.alertas.slice(-100), regras: this.dados.regras, hosts: this.hosts };
  }
  historico(id) { return this.hist.get(id) || []; }
  esquecerHost(id) { const s = this.obter(id); delete this.hosts[`${s.host}:${s.porta || 22}`]; this.salvarHosts(); }
}

module.exports = { Servidores, REGRAS_PADRAO };
