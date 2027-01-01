# Módulo: settings (configurações, presets e cookies)

> Arquivos:
> - main: `src/main/settings/store.ts`, `ytdlp/args.ts` (`cookieArgs`), `console/index.ts` (`testCookies`), `cookies/` (cookies colados)
> - compartilhado: `src/shared/presets.ts` (+ teste), tipos `Settings`, `Preset`, `PRESET_KEYS` em `ipc.ts`
> - UI: `store/settings.ts`, `components/SettingsDialog.tsx` (modal com abas), `components/Sidebar.tsx` (atalhos na coluna lateral), `store/cookies.ts` e `components/CookiesNotice.tsx` (login vencido)
>
> Fases: 1 (base), 6 (presets, cookies, evento de mudança) · Requisitos: R12 (cookies)

## Configurações (`%APPDATA%\yt-dlp UI\settings.json`)
| Campo | Padrão | Uso |
|---|---|---|
| `outputDir` | `Música\yt-dlp-ui` | Pasta de destino (e do archive) |
| `outputTemplate` | `%(title)s.%(ext)s` | Nome do arquivo |
| `cropThumbnail` | `true` | Capa quadrada |
| `audioFormat` | `best` | `best` / `opus` / `m4a` |
| `mediaType` | `audio` | Tipo padrão: `audio` / `video` ([media](media.md)) |
| `videoQuality` | `1080` | Teto do vídeo: `best` / `2160` / `1440` / `1080` / `720` / `480` / `360` |
| `videoContainer` | `mp4` | `mp4` / `mkv` (`--merge-output-format`) |
| `numberFiles` | `false` | Prefixo `001 - ` |
| `numberMode` | `batch` | `batch` = 01… em cada lote baixado; `position` = posição na playlist (coluna #) |
| `antiBlock` | `safe` | Perfil anti-bloqueio |
| `limitRate` | `""` | `--limit-rate` |
| `extraArgs` | `""` | Argumentos extras do yt-dlp |
| `cookiesBrowser` | `""` | Navegador para `--cookies-from-browser` |
| `cookiesProfile` | `""` | Perfil do navegador (opcional) |
| `cookiesFile` | `""` | Arquivo `cookies.txt` (usado se não houver navegador): o dos cookies colados ou um escolhido pelo usuário |
| `cookiesLogins` | `[]` | Sites com login colado, mantido pelo app para perceber sessões encerradas |
| `presets` | `[]` | Presets salvos |
| `autoM3u` | `true` | Gerar `.m3u8` ao terminar a fila |
| `orderFileDates` | `true` | Ao gerar o M3U, datas dos arquivos na ordem da playlist |
| `clipboardWatch` | `true` | Avisar ao copiar um link suportado |
| `clipboardAutoLoad` | `false` | Adicionar o link copiado à lista sem perguntar (também na coluna lateral) |
| `notifyOnFinish` | `true` | Notificações do sistema |
| `ffmpegPath` | `null` | ffmpeg customizado |
| `ytdlpChannel` | `stable` | Canal de atualização do yt-dlp |

**Fluxo de alteração:**
- **Leitura:** `getSettings()` lê uma vez e completa com os padrões. Assim, campos novos de versões futuras aparecem sozinhos.
- **Gravação:** `updateSettings(patch)` grava o arquivo **e emite `settings:changed`** para todas as janelas. O store da UI sempre reflete o arquivo, qualquer que seja a origem da mudança. Esse evento foi criado depois que um teste mostrou a UI desatualizada quando a mudança vinha de fora dela.
- **Onde cada opção aparece na UI** ([ADR 0007](../decisoes/0007-visual-coluna-enxuta-e-modal.md)):
  - **Coluna lateral** (`Sidebar`): preset, pasta de destino, formato padrão, proteção contra bloqueio, numeração e adicionar links copiados. São as opções que se mexem toda hora.
  - **Modal Configurações** (`SettingsDialog`, aberto pela engrenagem do cabeçalho ou por "Todas as configurações"): preset no topo (escolher, "Salvar como…", excluir) e abas **Arquivos** (pasta, template com variáveis clicáveis e exemplo, formato, numeração, capa), **Rede e proteção** (proteção, limite, cookies), **Automação** (M3U, datas, clipboard, notificações), **Avançado** (argumentos extras, canal do yt-dlp) e **Dependências** ([deps](deps.md)).
  - Cada opção segue o mesmo padrão: título, descrição embaixo e controle (interruptor, botões lado a lado ou campo) à direita. Tudo é salvo na hora, sem botão "salvar".
- **Campos de texto da UI:** são não controlados (salvam ao sair do campo). Eles têm `key` com o valor atual, para serem recriados quando um preset ou outra origem muda o valor.

## Presets
- **O que guardam** (`PRESET_KEYS`): formato, capa, nome do arquivo, numeração, perfil anti-bloqueio, limite e argumentos extras.
- **O que fica de fora:** pasta de destino, cookies e caminhos de ferramentas. Um preset muda **como** baixar, não **onde**, nem com qual conta.
- **"salvar…":** pede um nome. Se o nome já existir (ignorando maiúsculas), o preset é sobrescrito.
- **Seletor:** mostra o preset cujos valores batem com a configuração atual (`matchingPreset`), ou "(configuração personalizada)".
- **Aplicar:** grava os valores do preset nas configurações. "excluir" remove o preset ativo.

## Cookies (R12)
- **Para que servem:** vídeos com restrição de idade, conteúdo sensível do X, privados da própria conta e conteúdo de membros.
- **Opções:**
  - **Colados** → `--cookies %APPDATA%\yt-dlp UI\cookies.txt`, montado pelo app (ver abaixo);
  - **Navegador** → `--cookies-from-browser <nav>[:<perfil>]`;
  - **Arquivo** → `--cookies <arquivo>`. O navegador tem prioridade.
- **Onde são aplicados:** listagem, enriquecimento, downloads e console (com "usar config. do app").
- **"testar"** (`cookies:test`; só com navegador ou arquivo escolhido): roda `yt-dlp --simulate --print "ok %(id)s"` num vídeo público com os cookies e traduz as falhas comuns:

| Erro | Dica mostrada |
|---|---|
| `could not copy`, `database is locked` | Feche o navegador |
| `decrypt`, `DPAPI`, `app-bound` | Chrome/Edge recentes criptografam os cookies de um jeito que o yt-dlp não lê. Cole os cookies ou use o Firefox |
| `could not find …` | Navegador ou perfil não encontrado |

**Avisos na UI:**
- Para Chrome/Edge: podem falhar, sendo o Firefox o recomendado.
- Para todos: muitas requisições com a própria conta podem levar a bloqueio da conta.

### Cookies colados (`src/main/cookies/`)
Um arquivo só para todos os sites: no formato Netscape, cada linha traz o domínio, e cada site recebe apenas os próprios cookies.

- **Colar** (`cookies:paste`): o processo principal lê a área de transferência; o conteúdo não passa pela janela nem vai para logs.
  - Cada site colado **com login** substitui os cookies dele; os outros sites não mudam.
  - Sem o cookie de login (`auth_token` no X, `sessionid` no Instagram, `xs` no Facebook, `SAPISID` ou `__Secure-3PAPISID` no YouTube) ou com ele vencido, o site é ignorado, com aviso.
  - Cookies de sites não suportados não são guardados.
- **Lista:** site, validade do login e "Remover". A validade é a do cookie: o site pode encerrar a sessão antes.
- **Extensão recomendada:** a UI indica a "Get cookies.txt LOCALLY" (código aberto, exporta no formato Netscape sem enviar nada para fora), com links para a [Chrome Web Store](https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc) e o [Firefox](https://addons.mozilla.org/firefox/addon/get-cookies-txt-locally/).
- **Aviso de login vencido:** faixa abaixo do cabeçalho, com "Atualizar cookies" (abre a aba), e "vencido" na aba Rede e proteção. Conferido ao abrir, a cada 5 min e ao focar a janela. Dispensar vale até reabrir o app.
  - **Data vencida:** o cookie de login continua no arquivo, com a validade no passado.
  - **Sessão encerrada pelo site:** se o site manda apagar o cookie, o yt-dlp o tira do arquivo. O app percebe porque guarda em `cookiesLogins` os sites colados. Só olhar o arquivo não basta: o yt-dlp também grava cookies de visitante de sites nunca colados.
  - **Não detecta:** sessão recusada sem o site apagar o cookie (o erro aparece só no download), nem logins vencidos no navegador ou num arquivo escolhido pelo usuário.
  - Com um yt-dlp usando os cookies, vale a última leitura: o arquivo pode estar sendo regravado.
- **Em uso:** o yt-dlp regrava o arquivo ao terminar, o que desfaria a mudança. Colar e remover são recusados enquanto houver um processo com `--cookies` (`cookiesInUse`, no runner).
- **Segurança:** o arquivo fica em texto puro, na pasta de dados do usuário. Quem o copiar entra nas contas. Não é criptografado porque o yt-dlp precisa lê-lo.

**Validado (2026-12-31), com cookies fictícios e área de transferência simulada:** texto qualquer, X, Instagram somado ao X, Facebook sem login, site não suportado, remover até esvaziar (apaga o arquivo) e alternar com um arquivo externo. O yt-dlp leu e regravou o arquivo sem erro. Não testado com contas reais.

## Validação (2026-11-11)
| Caso | Resultado |
|---|---|
| Sem cookies → testar | "Nenhum navegador ou arquivo de cookies configurado." |
| Firefox (não instalado) | "could not find firefox cookies database in … — Navegador ou perfil não encontrado." |
| Arquivo `cookies.txt` (fictício) | "Cookies funcionando." O console passou a incluir `--cookies` |
| Preset salvo pela UI (m4a, capa original, numeração) → mudar config. → aplicar | Valores restaurados; seletor mostra o preset ativo |

**Não testado com os cookies reais dos navegadores do usuário** (Chrome, Edge e Brave estão instalados). Isso enviaria a sessão da conta dele ao YouTube sem pedido explícito. O teste fica a cargo do usuário, pelo botão "testar".
