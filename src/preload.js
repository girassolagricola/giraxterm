const { contextBridge, ipcRenderer, webUtils } = require('electron');

const inv = (c) => (...a) => ipcRenderer.invoke(c, ...a);
const ouvir = (c) => (cb) => { const f = (_e, ...a) => cb(...a); ipcRenderer.on(c, f); return () => ipcRenderer.removeListener(c, f); };

contextBridge.exposeInMainWorld('api', {
  config: { obter: inv('config:obter'), definir: inv('config:definir') },
  app: {
    atualizacao: inv('app:atualizacao'), verificarAtualizacao: inv('app:verificarAtualizacao'), instalarAtualizacao: inv('app:instalarAtualizacao'),
    testarNotificacao: inv('app:testarNotificacao'), abrirIncidentes: inv('app:abrirIncidentes'),
    aoAtualizar: ouvir('atualizacao'), aoNavegar: ouvir('navegar'),
  },
  terminal: { perfis: inv('terminal:perfis') },
  srv: {
    painel: inv('srv:painel'), historico: inv('srv:historico'), salvar: inv('srv:salvar'), excluir: inv('srv:excluir'), testar: inv('srv:testar'),
    regras: inv('srv:regras'), silenciar: inv('srv:silenciar'), coletar: inv('srv:coletar'), exec: inv('srv:exec'), esquecerHost: inv('srv:esquecerHost'),
    listar: inv('srv:listar'), ler: inv('srv:ler'), gravar: inv('srv:gravar'), criarPasta: inv('srv:criarPasta'), renomear: inv('srv:renomear'),
    excluirRemoto: inv('srv:excluirRemoto'), baixar: inv('srv:baixar'), enviar: inv('srv:enviar'),
    gerarChave: inv('srv:gerarChave'), instalarChave: inv('srv:instalarChave'), escolherChave: inv('srv:escolherChave'),
    importar: inv('srv:importar'), importarArquivo: inv('srv:importarArquivo'), exportar: inv('srv:exportar'), gravarImportados: inv('srv:gravarImportados'),
    abrirPastaLocal: inv('srv:abrirPastaLocal'), aoMudar: ouvir('srv:mudou'),
    criarGrupo: inv('srv:criarGrupo'), renomearGrupo: inv('srv:renomearGrupo'), excluirGrupo: inv('srv:excluirGrupo'), moverParaGrupo: inv('srv:moverParaGrupo'),
    escolherEnvio: inv('srv:escolherEnvio'), enviarVarios: inv('srv:enviarVarios'), aoProgresso: ouvir('srv:progresso'),
    caminhoDe: (f) => { try { return webUtils.getPathForFile(f); } catch { return null; } },
  },
  pb: {
    estado: inv('pb:estado'), desbloquear: inv('pb:desbloquear'), bloquear: inv('pb:bloquear'), esquecer: inv('pb:esquecer'), esquecerFrase: inv('pb:esquecerFrase'),
    testar: inv('pb:testar'), recursos: inv('pb:recursos'), importarKit: inv('pb:importarKit'), escolherChave: inv('pb:escolherChave'), configurar: inv('pb:configurar'),
    aoMudar: ouvir('pb:mudou'),
  },
  clip: { ler: inv('clip:ler'), escrever: inv('clip:escrever') },
  pty: {
    criar: inv('pty:criar'),
    escrever: (id, d) => ipcRenderer.send('pty:escrever', id, d),
    redimensionar: (id, c, r) => ipcRenderer.send('pty:redimensionar', id, c, r),
    fechar: (id) => ipcRenderer.send('pty:fechar', id),
    aoReceber: ouvir('pty:dados'), aoSair: ouvir('pty:saiu'),
  },
});
