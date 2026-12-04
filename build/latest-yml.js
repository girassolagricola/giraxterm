// Garante o dist/latest.yml usado pela atualização automática (electron-updater).
// Se o electron-builder já gerou, confere; se não gerou, cria a partir do instalador.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dist = path.join(__dirname, '..', 'dist');
const versao = require('../package.json').version;
const exe = fs.readdirSync(dist).find(f => /-Setup-.*\.exe$/i.test(f) && f.includes(versao));
if (!exe) { console.error('instalador da versão ' + versao + ' não encontrado em dist/'); process.exit(1); }
const buf = fs.readFileSync(path.join(dist, exe));
const sha512 = crypto.createHash('sha512').update(buf).digest('base64');
const arq = path.join(dist, 'latest.yml');
if (fs.existsSync(arq) && fs.readFileSync(arq, 'utf8').includes(sha512)) { console.log('latest.yml ok'); process.exit(0); }
const yml = [
  `version: ${versao}`,
  'files:',
  `  - url: ${exe}`,
  `    sha512: ${sha512}`,
  `    size: ${buf.length}`,
  `path: ${exe}`,
  `sha512: ${sha512}`,
  `releaseDate: '${new Date().toISOString()}'`,
  '',
].join('\n');
fs.writeFileSync(arq, yml);
console.log('latest.yml gerado para', exe);
