// Atualização automática pelos Releases do GitHub (electron-updater).
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

class Atualizador {
  constructor({ aoMudar, notificar }) {
    this.aoMudar = aoMudar;
    this.notificar = notificar;
    this.estado = { status: 'inativo', versao: app.getVersion(), nova: null, progresso: 0, erro: null };
    this.updater = null;
    const yml = path.join(process.resourcesPath || '', 'app-update.yml');
    this.configurado = app.isPackaged && fs.existsSync(yml) && !/SEU-USUARIO/.test(fs.readFileSync(yml, 'utf8'));
    if (!this.configurado) { this.estado.status = app.isPackaged ? 'sem-repositorio' : 'desenvolvimento'; return; }
    try {
      const { autoUpdater } = require('electron-updater');
      this.updater = autoUpdater;
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on('checking-for-update', () => this.set({ status: 'verificando', erro: null }));
      autoUpdater.on('update-not-available', () => this.set({ status: 'atualizado' }));
      autoUpdater.on('update-available', (i) => this.set({ status: 'baixando', nova: i.version }));
      autoUpdater.on('download-progress', (p) => this.set({ status: 'baixando', progresso: Math.round(p.percent) }));
      autoUpdater.on('update-downloaded', (i) => {
        this.set({ status: 'pronto', nova: i.version, progresso: 100 });
        this.notificar('Atualização do GiraXterm pronta', `Versão ${i.version} será instalada ao reiniciar.`);
      });
      autoUpdater.on('error', (e) => this.set({ status: 'erro', erro: String(e && e.message || e).split('\n')[0] }));
    } catch (e) { this.estado.status = 'erro'; this.estado.erro = String(e.message || e); }
  }

  set(p) { this.estado = { ...this.estado, ...p }; this.aoMudar(this.estado); }

  iniciar() {
    if (!this.updater) return;
    setTimeout(() => this.verificar(), 30 * 1000);
    setInterval(() => this.verificar(), 6 * 60 * 60 * 1000);
  }

  verificar() {
    if (!this.updater) return this.estado;
    this.updater.checkForUpdates().catch(e => this.set({ status: 'erro', erro: String(e.message || e).split('\n')[0] }));
    return this.estado;
  }

  instalarAgora() { if (this.updater && this.estado.status === 'pronto') { app.isQuitting = true; this.updater.quitAndInstall(false, true); } }
}

module.exports = { Atualizador };
