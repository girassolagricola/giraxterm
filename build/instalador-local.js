// Gera o instalador com o makensis nativo (sem wine). Uso: npm run dist:local
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const versao = require('../package.json').version;
const nsi = path.join(__dirname, 'instalador.nsi');
execFileSync('makensis', ['-V2', `-DVERSAO=${versao}`, nsi], { stdio: 'inherit' });
const exe = path.join(__dirname, '..', 'dist', `GiraXterm-Setup-${versao}.exe`);
console.log('instalador:', exe, (fs.statSync(exe).size / 1048576).toFixed(1) + ' MB');
