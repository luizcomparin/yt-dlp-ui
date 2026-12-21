# Módulo: aviso de versão nova

> Arquivos: `src/main/update/index.ts`, `src/shared/version.ts`, `src/renderer/src/components/UpdateNotice.tsx`
> Fase: pós-8 (A5) · Decisão: [ADR 0005](../decisoes/0005-aviso-versao-nova.md)

## Responsabilidade
Avisa no rodapé da janela quando existe um release mais novo no GitHub e abre o download no navegador. **Não** baixa nem instala nada: o usuário roda o instalador novo por cima. As dependências (yt-dlp etc.) continuam no módulo [deps](deps.md).

## Fluxo
1. O `UpdateNotice` (no rodapé) chama `window.api.update.check()`: 5 s após abrir, depois a cada 6 h, ou ao clicar em "verificar atualizações".
2. O main consulta `GET api.github.com/repos/luizcomparin/yt-dlp-ui/releases/latest` (sem token, timeout de 10 s). Esse endpoint ignora rascunhos e pré-releases.
3. `isNewer(tag, app.getVersion())` (em `shared/version.ts`) compara numericamente. O "v" da tag é ignorado, e uma pré-versão conta como mais antiga que a final.
4. Se houver versão nova, o main guarda dois links: o do arquivo (`yt-dlp-ui-setup.exe`, ou `yt-dlp-ui-portable.exe` se `PORTABLE_EXECUTABLE_FILE` estiver definido) e o da página do release.
5. O rodapé mostra "● vX disponível (data)" com:
   - **baixar** → `update.open('download')`, que abre o arquivo no navegador;
   - **ver release** → `update.open('page')`, que abre a página do release;
   - **ignorar esta versão** → guarda a versão em `localStorage` (`update.ignoredVersion`). O aviso volta na próxima versão, ou se o usuário clicar em "verificar atualizações".

```
UpdateNotice ─invoke update:check─▶ main/update ─fetch─▶ GitHub API (releases/latest)
             ◀── UpdateCheck ───────┘  guarda links
             ─invoke update:open('download'|'page')─▶ shell.openExternal (só github.com/<repo>/)
```

## Interface
| Função / evento IPC | Parâmetros | Retorno / payload |
|---|---|---|
| `update:check` → `window.api.update.check()` | — | `UpdateCheck`: `up-to-date` \| `available` (latest, publishedAt) \| `error` (message) |
| `update:open` → `window.api.update.open(target)` | `'download'` \| `'page'` | — |
| `compareVersions(a, b)`, `isNewer(latest, current)` (shared) | versões (`v1.2.3`, `1.2.3-beta.1`) | número / boolean |

## Dependências
| Biblioteca / ferramenta | Para quê |
|---|---|
| API REST do GitHub (sem token) | Último release. Limite de 60 req/h por IP, folgado para uma consulta a cada 6 h |
| `fetch` (Node do Electron) | Consulta HTTP. Nenhum pacote novo |

## Erros e casos de borda
- **Sem internet, timeout ou HTTP de erro:** na verificação automática o rodapé não mostra nada. Na manual, mostra "Não foi possível verificar: …" por 8 s.
- **Limite da API (403/429):** mensagem "limite de consultas do GitHub atingido".
- **Nenhum release (404):** tratado como "já está na mais recente".
- **Arquivo não encontrado no release** (nome mudou): "Baixar" abre a página do release.
- **Segurança:** o renderer não passa URL. O main só abre links que começam com `https://github.com/luizcomparin/yt-dlp-ui/`.
- **Em `npm run dev`:** a versão é a do `package.json`, então o aviso aparece se o `package.json` estiver atrás do último release.

## Notas
- Atualizar = rodar o `yt-dlp-ui-setup.exe` novo. O NSIS remove a versão anterior e instala a nova, mantendo `%APPDATA%\yt-dlp UI\`. No portátil, basta trocar o arquivo.
- Para testar o aviso: baixar `package.json` → `"version": "0.0.1"` e rodar `npm run dev`.
