// Passbolt: login por JWT (desafio OpenPGP), lista de senhas e leitura de segredos sob demanda.
// A chave privada e a frase ficam cifradas pelo Windows (DPAPI). As senhas dos servidores não são
// copiadas para o app: são buscadas no Passbolt na hora de conectar e ficam só na memória por alguns minutos.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let pgp = null;
const openpgp = () => pgp || (pgp = require('openpgp'));
const limparUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
const CACHE_SEGREDO = 10 * 60 * 1000;

class Passbolt {
  constructor({ arquivo, cifrar, decifrar, fetch, aoMudar }) {
    this.arquivo = arquivo; this.cifrar = cifrar; this.decifrar = decifrar; this.fetchFn = fetch; this.aoMudar = aoMudar || (() => {});
    this.cfg = {};
    try { this.cfg = JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch {}
    this.chave = null;          // chave privada já aberta (memória)
    this.chaveServidor = null;
    this.tokens = null;         // { access, refresh, expira }
    this.segredos = new Map();  // id -> { valor, quando }
    this.cacheRecursos = null;
    this.metadados = null;      // chaves de metadados (Passbolt 5)
    if (this.cfg.frase) this.desbloquear(this.decifrar(this.cfg.frase), true).catch(() => {});
  }
  salvar() { fs.mkdirSync(path.dirname(this.arquivo), { recursive: true }); fs.writeFileSync(this.arquivo, JSON.stringify(this.cfg, null, 2)); }
  estado() {
    return { configurado: !!(this.cfg.url && this.cfg.userId && this.cfg.chave), url: this.cfg.url || '', usuario: this.cfg.usuario || '', nome: this.cfg.nome || '',
      desbloqueado: !!this.chave, lembrar: !!this.cfg.frase, inseguro: !!this.cfg.inseguro };
  }

  // ---------- configuração ----------
  // kit de conta do Passbolt (Gerenciar conta › Configuração do app desktop › baixar kit) ou JSON equivalente
  async lerKit(conteudo) {
    const O = openpgp();
    let txt = String(conteudo || '').trim();
    if (!/^[{-]/.test(txt)) { try { const d = Buffer.from(txt.replace(/\s+/g, ''), 'base64').toString('utf8'); if (/^[{-]/.test(d.trim())) txt = d.trim(); } catch {} }
    let json = null;
    if (txt.startsWith('{')) json = JSON.parse(txt);
    else if (txt.includes('BEGIN PGP SIGNED MESSAGE')) json = JSON.parse((await O.readCleartextMessage({ cleartextMessage: txt })).getText());
    else if (txt.includes('BEGIN PGP MESSAGE')) {
      const msg = await O.readMessage({ armoredMessage: txt });
      const r = await O.verify({ message: msg, verificationKeys: [], expectSigned: false });
      json = JSON.parse(r.data);
    }
    if (!json || !json.domain || !json.user_id || !json.user_private_armored_key) throw new Error('não reconheci o kit de conta do Passbolt');
    return json;
  }
  async configurarKit(conteudo) {
    const k = await this.lerKit(conteudo);
    await this.configurar({ url: k.domain, userId: k.user_id, chavePrivada: k.user_private_armored_key, chaveServidor: k.server_public_armored_key, usuario: k.username, nome: [k.first_name, k.last_name].filter(Boolean).join(' ') });
    return this.estado();
  }
  async configurar({ url, userId, chavePrivada, chaveServidor, usuario, nome, inseguro }) {
    const O = openpgp();
    url = limparUrl(url);
    if (!/^https?:\/\//i.test(url)) throw new Error('informe o endereço do Passbolt (https://…)');
    if (!/^[0-9a-f-]{36}$/i.test(String(userId || '').trim())) throw new Error('ID de usuário inválido (é um código como 8e3874ae-4b40-590b-968a-418f704b9d9a)');
    const k = await O.readPrivateKey({ armoredKey: String(chavePrivada || '').trim() }).catch(() => { throw new Error('a chave privada não é válida (arquivo .asc do kit de recuperação)'); });
    this.cfg = { ...this.cfg, url, userId: userId.trim(), chave: this.cifrar(k.armor()), chaveServidor: chaveServidor || this.cfg.chaveServidor || null, usuario: usuario || this.cfg.usuario || '', nome: nome || this.cfg.nome || '', frase: null, inseguro: inseguro ?? this.cfg.inseguro ?? false };
    this.bloquear(); this.salvar(); this.aoMudar();
  }
  definir(p) { this.cfg = { ...this.cfg, ...p }; this.salvar(); this.aoMudar(); }
  esquecer() { this.cfg = {}; this.bloquear(); this.salvar(); this.aoMudar(); }

  async desbloquear(frase, lembrar) {
    if (!this.cfg.chave) throw new Error('Passbolt não configurado');
    const O = openpgp();
    const k = await O.readPrivateKey({ armoredKey: this.decifrar(this.cfg.chave) });
    try { this.chave = k.isDecrypted() ? k : await O.decryptKey({ privateKey: k, passphrase: frase }); }
    catch { throw new Error('frase secreta incorreta'); }
    if (lembrar !== undefined) { this.cfg.frase = lembrar ? this.cifrar(frase) : null; this.salvar(); }
    this.aoMudar();
    return this.estado();
  }
  bloquear() { this.chave = null; this.tokens = null; this.segredos.clear(); this.cacheRecursos = null; this.metadados = null; this.aoMudar(); }

  // ---------- HTTP ----------
  async req(metodo, caminho, corpo, auth = true) {
    const url = `${this.cfg.url}${caminho}${caminho.includes('?') ? '&' : '?'}api-version=v2`;
    const h = { Accept: 'application/json' };
    if (corpo) h['Content-Type'] = 'application/json';
    if (auth) { await this.garantirLogin(); h.Authorization = 'Bearer ' + this.tokens.access; }
    let r;
    try { r = await this.fetchFn(url, { method: metodo, headers: h, body: corpo ? JSON.stringify(corpo) : undefined }); }
    catch (e) { throw new Error('não consegui falar com o Passbolt: ' + (e.message || e)); }
    const txt = await r.text();
    let j = null; try { j = JSON.parse(txt); } catch {}
    if (r.status === 401 && auth && !this._repetindo) { this.tokens = null; this._repetindo = true; try { return await this.req(metodo, caminho, corpo, auth); } finally { this._repetindo = false; } }
    if (r.status === 403 && j && /mfa/i.test(JSON.stringify(j.header || {}))) throw new Error('sua conta do Passbolt pede MFA (2 fatores); acesso por aplicativo não suportado com MFA ativo');
    if (!r.ok) throw new Error(`Passbolt respondeu ${r.status}${j && j.header && j.header.message ? ': ' + j.header.message : ''}`);
    return j ? j.body : txt;
  }

  async garantirLogin() {
    if (this.tokens && Date.now() < this.tokens.expira) return;
    if (!this.chave) throw new Error('Passbolt bloqueado: informe a frase secreta');
    if (this.tokens && this.tokens.refresh) {
      try {
        const b = await this.req('POST', '/auth/jwt/refresh.json', { user_id: this.cfg.userId, refresh_token: this.tokens.refresh }, false);
        if (b && b.access_token) { this.tokens = { ...this.tokens, access: b.access_token, refresh: b.refresh_token || this.tokens.refresh, expira: Date.now() + 4 * 60 * 1000 }; return; }
      } catch {}
    }
    await this.login();
  }
  async login() {
    const O = openpgp();
    if (!this.chaveServidor) {
      let arm = this.cfg.chaveServidor;
      if (!arm) { const v = await this.req('GET', '/auth/verify.json', null, false); arm = v.keydata; this.cfg.chaveServidor = arm; this.salvar(); }
      this.chaveServidor = await O.readKey({ armoredKey: arm });
    }
    const verify = crypto.randomUUID();
    const desafio = JSON.stringify({ version: '1.0.0', domain: this.cfg.url, verify_token: verify, verify_token_expiry: Math.floor(Date.now() / 1000) + 120 });
    const challenge = await O.encrypt({ message: await O.createMessage({ text: desafio }), encryptionKeys: this.chaveServidor, signingKeys: this.chave });
    const b = await this.req('POST', '/auth/jwt/login.json', { user_id: this.cfg.userId, challenge }, false);
    const { data } = await O.decrypt({ message: await O.readMessage({ armoredMessage: b.challenge }), decryptionKeys: this.chave });
    const r = JSON.parse(data);
    if (r.verify_token !== verify) throw new Error('resposta do Passbolt não confere (verify_token)');
    this.tokens = { access: r.access_token, refresh: r.refresh_token, expira: Date.now() + 4 * 60 * 1000 };
  }
  async testar() {
    await this.login();
    const eu = await this.req('GET', '/users/me.json').catch(() => null);
    if (eu && eu.username) { this.cfg.usuario = eu.username; this.cfg.nome = [eu.profile && eu.profile.first_name, eu.profile && eu.profile.last_name].filter(Boolean).join(' '); this.salvar(); }
    const rs = await this.recursos(true);
    return { ok: true, usuario: this.cfg.usuario, senhas: rs.length };
  }

  // ---------- recursos e segredos ----------
  async decifrarTexto(armado, chaves) {
    const O = openpgp();
    const { data } = await O.decrypt({ message: await O.readMessage({ armoredMessage: armado }), decryptionKeys: chaves || this.chave });
    return data;
  }
  async chavesMetadados() {
    if (this.metadados) return this.metadados;
    const O = openpgp();
    const lista = [];
    try {
      const ks = await this.req('GET', '/metadata/keys.json?contain[metadata_private_keys]=1');
      for (const k of ks || []) for (const pk of k.metadata_private_keys || []) {
        try { const d = JSON.parse(await this.decifrarTexto(pk.data)); lista.push(await O.readPrivateKey({ armoredKey: d.armored_key })); } catch {}
      }
    } catch {}
    return (this.metadados = lista);
  }
  async metadado(r) {
    // Passbolt 5: nome, usuário e endereço podem vir cifrados em "metadata"
    if (typeof r.metadata !== 'string' || !r.metadata.includes('BEGIN PGP MESSAGE')) return { name: r.name, username: r.username, uri: r.uri, description: r.description };
    for (const chaves of [this.chave, ...(await this.chavesMetadados())]) {
      try { const m = JSON.parse(await this.decifrarTexto(r.metadata, chaves)); return { name: m.name, username: m.username, uri: (m.uris && m.uris[0]) || m.uri || '', description: m.description }; } catch {}
    }
    return { name: '(cifrado)', username: '', uri: '' };
  }
  async recursos(forcar) {
    if (!forcar && this.cacheRecursos && Date.now() - this.cacheRecursos.t < 60000) return this.cacheRecursos.lista;
    const rs = await this.req('GET', '/resources.json');
    const lista = [];
    for (const r of rs || []) { const m = await this.metadado(r); lista.push({ id: r.id, nome: m.name || '', usuario: m.username || '', uri: m.uri || '', modificado: r.modified }); }
    this.cacheRecursos = { t: Date.now(), lista };
    return lista;
  }
  async segredo(id) {
    const c = this.segredos.get(id);
    if (c && Date.now() - c.quando < CACHE_SEGREDO) return c.valor;
    const s = await this.req('GET', `/secrets/resource/${encodeURIComponent(id)}.json`);
    const txt = await this.decifrarTexto(s.data);
    let valor = txt;
    if (/^\s*\{/.test(txt)) { try { const j = JSON.parse(txt); valor = j.password ?? j.secret ?? txt; } catch {} }
    this.segredos.set(id, { valor, quando: Date.now() });
    return valor;
  }
}

// "ssh://usuario@host:porta", "usuario@host", "host:porta" ou "https://host" -> { host, porta, usuario }
function lerEndereco(uri, usuarioPadrao) {
  let u = String(uri || '').trim();
  if (!u) return null;
  let usuario = usuarioPadrao || '', porta = 22;
  const m = /^([a-z][\w+.-]*):\/\/(.*)$/i.exec(u);
  if (m) u = m[2]; // ssh://, sftp://, https://… : o que importa é o host
  u = u.replace(/[/?#].*$/, '');
  const at = u.lastIndexOf('@'); if (at > 0) { usuario = u.slice(0, at); u = u.slice(at + 1); }
  const pm = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(u); if (!pm) return null;
  const host = pm[1].replace(/^\[|\]$/g, '');
  if (pm[2] && !(m && /^https?$/i.test(m[1]))) porta = +pm[2];
  if (!/^[\w.-]+$|^[0-9a-f:]+$/i.test(host)) return null;
  return { host, porta, usuario };
}

module.exports = { Passbolt, lerEndereco };
