/* GiraXterm — inicialização */
(async function iniciar() {
  E.cfg = await api.config.obter();
  aplicarAparencia(E.cfg);
  divisorFixo($('#div-srv'), $('#v-servidores .pn-srv-lista'), 'servidores', 'esq', 180, 420);
  await Srv.carregar();
  Srv.render(); renderStatus();
  api.app.atualizacao().then(mostrarAtualizacao);
})();
