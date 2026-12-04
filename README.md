# GiraXterm

Painel dos servidores Linux da equipe de TI: **terminal SSH**, **arquivos (SFTP)**, **monitoramento sem agente** e **alertas** no Windows, numa janela só. Nasceu da aba "servidores" do Devbox.

> Versão atual: 1.1.0. Manual dentro do app: botão **?** ou **F1**.

## O que faz

- **Cadastro de servidores** com grupos, senha / chave SSH / Pageant e servidor de salto (jump host). Credenciais cifradas pelo Windows (DPAPI), só abrem na conta de quem cadastrou.
- **Terminal SSH** com várias sessões por servidor, comandos rápidos (disco, memória, processos, falhas, logs) e **meus comandos** (salvos, com parâmetros `{{serviço:nginx}}`).
- **Arquivos (SFTP)**: navegar, editar texto no servidor, enviar arrastando, baixar, renomear, excluir. Modo lado a lado com o terminal.
- **Monitoramento sem agente**: CPU, memória, swap, partições, rede, load, serviços vigiados (com reiniciar), portas e processos, lidos pelo SSH a cada 30 s.
- **Alertas**: fora do ar, CPU, memória, disco, serviço parado e latência, com limite, duração e nível; silêncio das 22h às 7h para o que não é crítico; incidentes em `incidentes.csv`.
- **Grupos**: arrastar servidores entre grupos, botão direito para renomear/criar/excluir, grupo escolhido numa lista no cadastro.
- **Envio de arquivos e pastas** pelo SFTP (botão ou arrastar do Windows, inclusive para dentro de uma pasta), com progresso.
- **Passbolt**: autenticação "Passbolt" busca a senha no cofre a cada conexão (nada fica salvo no app); importar servidores a partir das senhas com URI. Conexão pelo kit de conta do Passbolt.
- **Gerar e instalar chave SSH** em um clique.
- **Compartilhar com a equipe**: exportar a lista de servidores (sem senhas nem chaves privadas) e importar de arquivo, do PuTTY, do `~/.ssh/config` e do Devbox.
- **Bandeja**: continua monitorando com a janela fechada; abre qualquer servidor pelo menu.

## Segurança

- Senhas e frases: cifradas com DPAPI (Windows), por usuário. Não vão em exportações.
- Identidade dos servidores (impressão digital) guardada na primeira conexão; conexão bloqueada se mudar.
- Dados em `%APPDATA%\GiraXterm`: `servidores.json`, `known_hosts.json`, alertas, métricas, `incidentes.csv`.

## Instalação

Rode `GiraXterm-Setup-<versão>.exe` (instala para o usuário, sem precisar de administrador). O Windows SmartScreen pode avisar por não ser assinado: **Mais informações › Executar assim mesmo**.

## Desenvolvimento

```bash
npm install
npm start           # roda em modo desenvolvimento
npm run dist        # instalador (no Windows)
npm run dist:local  # instalador sem wine (Linux com makensis)
```

Electron 45 · xterm.js · ssh2 (JavaScript puro, sem binários nativos).

## Publicar uma versão

Repositório: https://github.com/girassolagricola/giraxterm. Para publicar, envie uma tag (o publicar-versao.bat faz isso):

```bash
git tag v1.0.1 && git push origin v1.0.1
```

O GitHub Actions gera o instalador em Releases e o GiraXterm instalado se atualiza sozinho.
