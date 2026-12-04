// Aplica ícone e informações de versão no GiraXterm.exe sem precisar de wine (build no Linux/CI).
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const PE = await import('pe-library');
  const pkg = ctx.packager.appInfo;
  const exe = path.join(ctx.appOutDir, `${pkg.productFilename}.exe`);
  const ico = path.join(ctx.packager.projectDir, 'assets', 'icon.ico');
  const e = PE.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const res = PE.NtExecutableResource.from(e);
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(ico));
  const grupos = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const gid = grupos.length ? grupos[0].id : 1, lang = grupos.length ? grupos[0].lang : 1033;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, lang, iconFile.icons.map(i => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  const [a, b, c] = pkg.version.split('.').map(n => parseInt(n, 10) || 0);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    ProductName: pkg.productName, FileDescription: pkg.productName, CompanyName: pkg.companyName || '',
    OriginalFilename: `${pkg.productFilename}.exe`, InternalName: pkg.productName, LegalCopyright: pkg.copyright || '',
  });
  vi.setFileVersion(a, b, c, 0, 1033); vi.setProductVersion(a, b, c, 0, 1033);
  vi.outputToResourceEntries(res.entries);
  res.outputResource(e);
  fs.writeFileSync(exe, Buffer.from(e.generate()));
  // build local (alvo "dir"): o electron-builder não grava o app-update.yml; sem ele o app não procura atualizações
  const yml = path.join(ctx.appOutDir, 'resources', 'app-update.yml');
  const pub = ((ctx.packager.config.publish || [])[0]) || {};
  if (!fs.existsSync(yml) && pub.provider === 'github' && pub.owner && !/SEU-USUARIO/.test(pub.owner)) {
    fs.writeFileSync(yml, `owner: ${pub.owner}\nrepo: ${pub.repo}\nprovider: github\nupdaterCacheDirName: ${pkg.name}-updater\n`);
  }
  // remove binários do node-pty de outras plataformas
  const lydell = path.join(ctx.appOutDir, 'resources', 'app', 'node_modules', '@lydell');
  if (fs.existsSync(lydell)) for (const d of fs.readdirSync(lydell)) if (/^node-pty-(?!win32-x64)/.test(d)) fs.rmSync(path.join(lydell, d), { recursive: true, force: true });
};
