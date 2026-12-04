// GiraXterm — servidores SSH: terminal, SFTP, monitoramento sem agente e alertas.
// Derivado da aba "servidores" do Devbox (TI Girassol Agrícola).
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Tray, nativeImage, clipboard, Notification, safeStorage, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Servidores } = require('./servidores');
const { Atualizador } = require('./atualizador');
const { criarPassbolt, registrarIpc } = require('./passbolt-ipc');

const APP_ID = 'br.com.girassolagricola.giraxterm';
app.setAppUserModelId(APP_ID);
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
const INICIAR_OCULTO = process.argv.includes('--oculto');
const ICONE = path.join(__dirname, '..', 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const ICONE_PNG = path.join(__dirname, '..', 'assets', 'icon.png');

// ======================================================================
// configuração
// ======================================================================
const arqConfig = () => path.join(app.getPath('userData'), 'config.json');
const PADRAO = () => ({
  material: 'acrylic', opacidade: 0.7, fonte: 13,
  iniciarComWindows: false, fecharParaBandeja: true, notificacoes: true,
  srvSilencio: true, srvAvisarNormalizou: true, srvRegistrarLog: true,
  comandosSalvos: [], tamanhos: {},
});
let config = PADRAO();
try { config = { ...config, ...JSON.parse(fs.readFileSync(arqConfig(), 'utf8')) }; } catch {}
function salvarConfig() { fs.mkdirSync(path.dirname(arqConfig()), { recursive: true }); fs.writeFileSync(arqConfig(), JSON.stringify(config, null, 2)); }
function suportaMaterial() { return process.platform === 'win32' && parseInt(os.release().split('.')[2] || '0', 10) >= 22621; }
const materialAtual = () => suportaMaterial() ? (config.material || 'acrylic') : 'none';

// ======================================================================
// janela, bandeja, notificações
// ======================================================================
let win = null, tray = null, servidores = null, atualizador = null, avisouBandeja = false, passbolt = null;
const cifrar = (t) => safeStorage.isEncryptionAvailable() ? 'dpapi:' + safeStorage.encryptString(t).toString('base64') : 'b64:' + Buffer.from(t).toString('base64');
const decifrar = (t) => !t ? '' : t.startsWith('dpapi:') ? safeStorage.decryptString(Buffer.from(t.slice(6), 'base64')) : Buffer.from(String(t).replace(/^b64:/, ''), 'base64').toString();

function notificar(titulo, corpo, destino) {
  if (!config.notificacoes || !Notification.isSupported()) return;
  const n = new Notification({ title: titulo, body: corpo, icon: ICONE_PNG });
  n.on('click', () => mostrarJanela(destino));
  n.show();
}

function criarJanela() {
  win = new BrowserWindow({
    width: 1400, height: 880, minWidth: 900, minHeight: 560, title: 'GiraXterm', icon: ICONE, show: false,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#cfc8ba', height: 40 },
    backgroundColor: '#00000000', backgroundMaterial: materialAtual(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => { if (!INICIAR_OCULTO) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); } });
  win.webContents.on('before-input-event', (_e, i) => {
    if (i.type === 'keyDown' && i.key === 'F12') win.webContents.toggleDevTools();
    if (i.type === 'keyDown' && i.control && i.shift && i.key.toLowerCase() === 'r') win.webContents.reload();
  });
  win.on('close', (e) => {
    if (app.isQuitting || !config.fecharParaBandeja) return;
    e.preventDefault(); win.hide();
    if (!avisouBandeja && Notification.isSupported()) {
      avisouBandeja = true;
      new Notification({ title: 'O GiraXterm continua rodando', body: 'Ele fica na bandeja perto do relógio e segue monitorando os servidores.', icon: ICONE_PNG }).show();
    }
  });
  win.on('closed', () => { win = null; });

  if (process.env.DEVBOX_SHOT) { // capturas de tela em teste
    win.webContents.on('console-message', (e) => console.log('[ui]', e.level, e.message, e.lineNumber, e.sourceId));
    win.once('ready-to-show', () => win.show());
    setTimeout(async () => {
      if (process.env.DEVBOX_JS) await win.webContents.executeJavaScript(fs.readFileSync(process.env.DEVBOX_JS, 'utf8'));
      await new Promise(r => setTimeout(r, +(process.env.DEVBOX_ESPERA || 1500)));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.DEVBOX_SHOT, img.toPNG()); app.isQuitting = true; app.quit();
    }, 4000);
  }
}
function mostrarJanela(destino) {
  if (!win) criarJanela();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (destino) {
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => win.webContents.send('navegar', destino));
    else win.webContents.send('navegar', destino);
  }
}

function atualizarBandeja() {
  if (!tray) return;
  const lista = servidores ? servidores.lista() : [];
  const est = servidores ? servidores.painel().estado : {};
  const fora = Object.values(est).filter(e => ['offline', 'erro'].includes(e.status)).length;
  tray.setToolTip(`GiraXterm · ${lista.length} servidor${lista.length === 1 ? '' : 'es'}${fora ? ` · ${fora} fora do ar` : ''}`);
  const at = atualizador ? atualizador.estado : {};
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir GiraXterm', click: () => mostrarJanela() },
    { type: 'separator' },
    ...lista.slice().sort((a, b) => a.nome.localeCompare(b.nome)).slice(0, 15).map(s => ({ label: s.nome, click: () => mostrarJanela({ servidor: s.id }) })),
    ...(lista.length ? [{ type: 'separator' }] : []),
    { label: 'Notificações', type: 'checkbox', checked: !!config.notificacoes, click: (i) => { config.notificacoes = i.checked; salvarConfig(); } },
    { label: 'Iniciar com o Windows', type: 'checkbox', checked: !!config.iniciarComWindows, click: (i) => { config.iniciarComWindows = i.checked; salvarConfig(); aplicarAutoInicio(); } },
    ...(at.status === 'pronto' ? [{ label: `Reiniciar e atualizar para ${at.nova}`, click: () => atualizador.instalarAgora() }] : []),
    { type: 'separator' },
    { label: 'Sair', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}
function aplicarAutoInicio() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!config.iniciarComWindows, path: process.execPath, args: ['--oculto'] });
}
function garantirAtalhoMenuIniciar() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'GiraXterm.lnk');
    shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'update' : 'create', { target: process.execPath, appUserModelId: APP_ID, icon: process.execPath, iconIndex: 0, description: 'GiraXterm' });
  } catch (e) { console.error('atalho', e); }
}

// incidentes num CSV local (abre no Excel)
function registrarIncidente(a, s) {
  if (config.srvRegistrarLog === false || a.nivel === 'info') return;
  try {
    const arq = path.join(app.getPath('userData'), 'incidentes.csv');
    const novo = !fs.existsSync(arq);
    const q = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const quando = new Date(a.fim || a.inicio).toLocaleString('pt-BR');
    const linha = [quando, s.nome, s.host, a.nivel, a.nomeRegra, a.fim ? 'normalizou' : 'começou', a.fim ? Math.max(1, Math.round((a.fim - a.inicio) / 60000)) : '', a.msg].map(q).join(';');
    fs.appendFileSync(arq, (novo ? '﻿quando;servidor;host;nível;regra;evento;duração (min);detalhe\r\n' : '') + linha + '\r\n');
  } catch {}
}

// ======================================================================
// ciclo de vida
// ======================================================================
app.on('second-instance', () => mostrarJanela());
app.whenReady().then(() => {
  garantirAtalhoMenuIniciar();
  aplicarAutoInicio();
  criarJanela();
  tray = new Tray(nativeImage.createFromPath(ICONE).resize({ width: 16, height: 16 }));
  tray.on('click', () => { if (win && win.isVisible() && win.isFocused()) win.hide(); else mostrarJanela(); });

  let srvTimer = null;
  passbolt = criarPassbolt({ app, session, cifrar, decifrar, aoMudar: () => { if (win && !win.isDestroyed()) win.webContents.send('pb:mudou'); } });
  servidores = new Servidores({
    pasta: app.getPath('userData'), cifrar, decifrar, prefixo: 'giraxterm',
    senhaPassbolt: (id) => passbolt.segredo(id),
    notificar: (t, c, d) => notificar(t, c, d),
    obterConfig: () => config,
    aoMudar: () => { clearTimeout(srvTimer); srvTimer = setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send('srv:mudou'); atualizarBandeja(); }, 250); },
    aoIncidente: (a, s) => registrarIncidente(a, s),
  });
  servidores.iniciar();
  atualizarBandeja();

  atualizador = new Atualizador({
    aoMudar: (e) => { if (win && !win.isDestroyed()) win.webContents.send('atualizacao', e); atualizarBandeja(); },
    notificar: (t, c) => notificar(t, c),
  });
  atualizador.iniciar();
});
app.on('before-quit', () => { app.isQuitting = true; });
app.on('will-quit', () => { if (servidores) servidores.pararTudo(); for (const t of terminais.values()) { try { t.kill(); } catch {} } });
app.on('window-all-closed', () => { if (app.isQuitting || !config.fecharParaBandeja) app.quit(); });

// ======================================================================
// IPC: config e app
// ======================================================================
const cfgPublica = () => ({ ...config, suportaMaterial: suportaMaterial(), plataforma: process.platform, versao: app.getVersion(), empacotado: app.isPackaged, pastaDados: app.getPath('userData') });
ipcMain.handle('config:obter', () => cfgPublica());
ipcMain.handle('config:definir', (_e, parcial) => {
  const antes = { ...config };
  config = { ...config, ...parcial }; salvarConfig();
  if (parcial.material && suportaMaterial() && win) { try { win.setBackgroundMaterial(parcial.material); } catch {} }
  if (antes.iniciarComWindows !== config.iniciarComWindows) aplicarAutoInicio();
  atualizarBandeja();
  return cfgPublica();
});
ipcMain.handle('app:atualizacao', () => atualizador ? atualizador.estado : {});
ipcMain.handle('app:verificarAtualizacao', () => atualizador ? atualizador.verificar() : {});
ipcMain.handle('app:instalarAtualizacao', () => atualizador && atualizador.instalarAgora());
ipcMain.handle('app:testarNotificacao', () => { notificar('Notificações do GiraXterm funcionando', 'Alertas dos servidores vão aparecer assim.'); return Notification.isSupported(); });
ipcMain.handle('app:abrirIncidentes', () => { const a = path.join(app.getPath('userData'), 'incidentes.csv'); return fs.existsSync(a) ? shell.openPath(a) : 'ainda não há incidentes registrados'; });
ipcMain.handle('clip:ler', () => clipboard.readText());
ipcMain.handle('clip:escrever', (_e, t) => clipboard.writeText(String(t || '')));

// ======================================================================
// IPC: servidores SSH
// ======================================================================
const S = () => { if (!servidores) throw new Error('módulo de servidores não iniciado'); return servidores; };
ipcMain.handle('srv:painel', () => S().painel());
ipcMain.handle('srv:historico', (_e, id) => S().historico(id));
ipcMain.handle('srv:salvar', (_e, d) => S().salvarServidor(d));
ipcMain.handle('srv:excluir', (_e, id) => S().excluir(id));
ipcMain.handle('srv:testar', (_e, d) => S().testar(d));
ipcMain.handle('srv:regras', (_e, r) => S().salvarRegras(r));
ipcMain.handle('srv:silenciar', (_e, id, min) => S().silenciar(id, min));
ipcMain.handle('srv:coletar', (_e, id) => S().coletar(id));
ipcMain.handle('srv:exec', (_e, id, cmd) => S().exec(id, cmd));
ipcMain.handle('srv:esquecerHost', (_e, id) => S().esquecerHost(id));
ipcMain.handle('srv:listar', (_e, id, dir) => S().listar(id, dir));
ipcMain.handle('srv:ler', (_e, id, c) => S().lerArquivo(id, c));
ipcMain.handle('srv:gravar', (_e, id, c, t) => S().gravarArquivo(id, c, t));
ipcMain.handle('srv:criarPasta', (_e, id, c) => S().criarPasta(id, c));
ipcMain.handle('srv:renomear', (_e, id, a, b) => S().renomear(id, a, b));
ipcMain.handle('srv:excluirRemoto', (_e, id, c, pasta) => S().excluirRemoto(id, c, pasta));
ipcMain.handle('srv:baixar', async (_e, id, remoto) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), path.posix.basename(remoto)) });
  if (r.canceled || !r.filePath) return null;
  await S().baixar(id, remoto, r.filePath); return r.filePath;
});
ipcMain.handle('srv:enviar', async (_e, id, dir, locais) => {
  if (!locais || !locais.length) { const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] }); if (r.canceled) return 0; locais = r.filePaths; }
  for (const l of locais) { if (fs.statSync(l).isFile()) await S().enviar(id, l, path.posix.join(dir, path.basename(l))); }
  return locais.length;
});
ipcMain.handle('srv:gerarChave', (_e, nome, frase) => S().gerarChave(nome, frase));
ipcMain.handle('srv:instalarChave', (_e, id, pub) => S().instalarChave(id, pub));
ipcMain.handle('srv:escolherChave', async () => {
  const r = await dialog.showOpenDialog(win, { defaultPath: path.join(os.homedir(), '.ssh'), properties: ['openFile', 'showHiddenFiles'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('srv:abrirPastaLocal', (_e, p) => shell.showItemInFolder(p));

// ---------- importar / exportar (compartilhar a lista com a equipe; senhas nunca vão junto) ----------
const CAMPOS_EXPORT = ['nome', 'grupo', 'host', 'porta', 'usuario', 'auth', 'intervalo', 'servicos', 'portas', 'monitorar', 'notas', 'regras'];
function doDevbox() {
  // servidores cadastrados no Devbox deste PC (sem senhas: elas são cifradas só para o Devbox)
  const arq = path.join(app.getPath('appData'), 'Devbox', 'servidores.json');
  try {
    const d = JSON.parse(fs.readFileSync(arq, 'utf8'));
    const porId = new Map((d.servidores || []).map(s => [s.id, s]));
    return (d.servidores || []).map(s => ({ ...Object.fromEntries(CAMPOS_EXPORT.map(k => [k, s[k]])), chave: s.auth === 'chave' ? s.chave : undefined, saltoNome: s.salto && porId.get(s.salto) ? porId.get(s.salto).nome : undefined, origem: 'Devbox' }));
  } catch { return []; }
}
ipcMain.handle('srv:importar', async () => [
  ...S().importarSshConfig().map(x => ({ ...x, origem: x.origem || '~/.ssh/config' })),
  ...(await S().importarPutty()).map(x => ({ ...x, origem: x.origem || 'PuTTY' })),
  ...doDevbox(),
]);
ipcMain.handle('srv:importarArquivo', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar lista de servidores', filters: [{ name: 'Lista do GiraXterm', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  const d = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  if (!Array.isArray(d.servidores)) throw new Error('arquivo não parece uma lista do GiraXterm');
  return d.servidores.map(s => ({ ...Object.fromEntries(CAMPOS_EXPORT.map(k => [k, s[k]])), saltoNome: s.saltoNome, origem: path.basename(r.filePaths[0]) }));
});
ipcMain.handle('srv:exportar', async (_e, ids) => {
  const todos = S().lista(); const porId = new Map(todos.map(s => [s.id, s]));
  const lista = todos.filter(s => !ids || ids.includes(s.id));
  const r = await dialog.showSaveDialog(win, { title: 'Exportar lista de servidores', defaultPath: path.join(app.getPath('documents'), 'servidores-giraxterm.json'), filters: [{ name: 'Lista do GiraXterm', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return null;
  const dados = {
    formato: 'giraxterm-servidores', versao: 1, exportadoEm: new Date().toISOString(),
    aviso: 'Sem senhas nem chaves privadas. Cada pessoa informa as próprias credenciais ao importar.',
    servidores: lista.map(s => ({ ...Object.fromEntries(CAMPOS_EXPORT.map(k => [k, s[k]])), saltoNome: s.salto && porId.get(s.salto) ? porId.get(s.salto).nome : undefined })),
  };
  fs.writeFileSync(r.filePath, JSON.stringify(dados, null, 2));
  return { arquivo: r.filePath, n: lista.length };
});
// grava importados e liga os saltos (jump host) pelo nome
ipcMain.handle('srv:gravarImportados', (_e, itens) => {
  let n = 0; const criados = [];
  for (const x of itens) {
    const { saltoNome, origem, chave, ...d } = x;
    const comChave = d.auth === 'chave' && !!chave && fs.existsSync(String(chave).replace(/^~/, os.homedir()));
    const s = S().salvarServidor({ ...d, usuario: d.usuario || 'root', auth: comChave ? 'chave' : d.auth === 'agente' ? 'agente' : 'senha', chave: comChave ? chave : undefined, monitorar: comChave || d.auth === 'agente' ? d.monitorar !== false : false, pendente: !(comChave || d.auth === 'agente') && d.monitorar !== false });
    criados.push({ s, saltoNome }); n++;
  }
  const todos = S().lista();
  for (const { s, saltoNome } of criados) if (saltoNome) { const alvo = todos.find(t => t.nome === saltoNome && t.id !== s.id); if (alvo) S().salvarServidor({ id: s.id, salto: alvo.id }); }
  return n;
});

registrarIpc({ ipcMain, dialog, obterJanela: () => win, pb: { estado: (...a) => passbolt.estado(...a), desbloquear: (...a) => passbolt.desbloquear(...a), bloquear: () => passbolt.bloquear(), esquecer: () => passbolt.esquecer(), definir: (x) => passbolt.definir(x), testar: () => passbolt.testar(), recursos: (f) => passbolt.recursos(f), configurarKit: (k) => passbolt.configurarKit(k), configurar: (d) => passbolt.configurar(d) }, S, enviar: (c, d) => { if (win && !win.isDestroyed()) win.webContents.send(c, d); } });

// ======================================================================
// IPC: terminal SSH (o terminal do GiraXterm é sempre um canal SSH)
// ======================================================================
const terminais = new Map();
let proxId = 1;
ipcMain.handle('terminal:perfis', () => ({ perfis: S().lista().map(s => ({ id: 'ssh:' + s.id, nome: 'SSH · ' + s.nome, curto: s.nome, ssh: true })), padrao: null }));
ipcMain.handle('pty:criar', async (e, { cols, rows, perfil }) => {
  if (!perfil || !perfil.startsWith('ssh:')) throw new Error('escolha um servidor');
  const id = proxId++;
  const p = await S().abrirShell(perfil.slice(4), cols || 100, rows || 30);
  terminais.set(id, p);
  const wc = e.sender;
  p.onData(d => { if (!wc.isDestroyed()) wc.send('pty:dados', id, d); });
  p.onExit(({ exitCode }) => { terminais.delete(id); if (!wc.isDestroyed()) wc.send('pty:saiu', id, exitCode); });
  const s = S().lista().find(x => x.id === perfil.slice(4));
  return { id, shell: s ? s.nome : 'ssh', perfil, nomePerfil: s ? s.nome : 'ssh' };
});
ipcMain.on('pty:escrever', (_e, id, d) => { const t = terminais.get(id); if (t) t.write(d); });
ipcMain.on('pty:redimensionar', (_e, id, c, r) => { const t = terminais.get(id); if (t && c > 0 && r > 0) { try { t.resize(c, r); } catch {} } });
ipcMain.on('pty:fechar', (_e, id) => { const t = terminais.get(id); if (t) { try { t.kill(); } catch {} terminais.delete(id); } });
