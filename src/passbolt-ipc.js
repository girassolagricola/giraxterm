// IPC do Passbolt e das melhorias de servidores (grupos, envio de pastas) compartilhado pelo Devbox e pelo GiraXterm.
const fs = require('fs');
const path = require('path');
const { Passbolt } = require('./passbolt');

function criarPassbolt({ app, session, cifrar, decifrar, aoMudar }) {
  const ses = session.fromPartition('persist:passbolt');
  let pb = null;
  // certificado próprio de Passbolt interno: só aceita se a pessoa marcou e só para o host configurado
  ses.setCertificateVerifyProc((req, cb) => {
    try { if (pb && pb.cfg.inseguro && pb.cfg.url && new URL(pb.cfg.url).hostname === req.hostname) return cb(0); } catch {}
    cb(-3);
  });
  pb = new Passbolt({ arquivo: path.join(app.getPath('userData'), 'passbolt.json'), cifrar, decifrar, fetch: (u, o) => ses.fetch(u, o), aoMudar });
  return pb;
}

function registrarIpc({ ipcMain, dialog, obterJanela, pb, S, enviar }) {
  ipcMain.handle('pb:estado', () => pb.estado());
  ipcMain.handle('pb:desbloquear', (_e, frase, lembrar) => pb.desbloquear(frase, lembrar));
  ipcMain.handle('pb:bloquear', () => pb.bloquear());
  ipcMain.handle('pb:esquecer', () => pb.esquecer());
  ipcMain.handle('pb:esquecerFrase', () => pb.definir({ frase: null }));
  ipcMain.handle('pb:testar', () => pb.testar());
  ipcMain.handle('pb:recursos', (_e, forcar) => pb.recursos(!!forcar));
  ipcMain.handle('pb:importarKit', async () => {
    const r = await dialog.showOpenDialog(obterJanela(), { title: 'Kit de conta do Passbolt', filters: [{ name: 'Kit do Passbolt', extensions: ['passbolt', 'txt', 'json'] }, { name: 'Todos', extensions: ['*'] }], properties: ['openFile'] });
    if (r.canceled) return null;
    return pb.configurarKit(fs.readFileSync(r.filePaths[0], 'utf8'));
  });
  ipcMain.handle('pb:escolherChave', async () => {
    const r = await dialog.showOpenDialog(obterJanela(), { title: 'Chave privada do Passbolt', filters: [{ name: 'Chave OpenPGP', extensions: ['asc', 'txt', 'key'] }, { name: 'Todos', extensions: ['*'] }], properties: ['openFile'] });
    return r.canceled ? null : { caminho: r.filePaths[0], nome: path.basename(r.filePaths[0]) };
  });
  ipcMain.handle('pb:configurar', (_e, d) => pb.configurar({ url: d.url, userId: d.userId, chavePrivada: fs.readFileSync(d.arquivoChave, 'utf8'), inseguro: !!d.inseguro }));

  // grupos
  ipcMain.handle('srv:criarGrupo', (_e, n) => S().criarGrupo(n));
  ipcMain.handle('srv:renomearGrupo', (_e, a, b) => S().renomearGrupo(a, b));
  ipcMain.handle('srv:excluirGrupo', (_e, g) => S().excluirGrupo(g));
  ipcMain.handle('srv:moverParaGrupo', (_e, ids, g) => S().moverParaGrupo(ids, g));
  // envio de arquivos e pastas
  ipcMain.handle('srv:escolherEnvio', async (_e, tipo) => {
    const r = await dialog.showOpenDialog(obterJanela(), { title: tipo === 'pasta' ? 'Enviar pasta' : 'Enviar arquivos', properties: tipo === 'pasta' ? ['openDirectory', 'multiSelections'] : ['openFile', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('srv:enviarVarios', (_e, id, locais, dir) => S().enviarVarios(id, locais, dir, (p) => enviar('srv:progresso', { id, ...p })));
}

module.exports = { criarPassbolt, registrarIpc };
