# yt-dlp UI

Desktop UI wrapper para yt-dlp + ffmpeg para baixar playlists de música do YouTube. Idioma do projeto e da documentação: português.

- Plano e requisitos: [app/docs/plano.md](app/docs/plano.md)
- Convenções de documentação: [app/docs/README.md](app/docs/README.md)

- Stack: Electron + React + TypeScript (electron-vite, Zustand, Tailwind v4). Código em `app/`.
- Comandos (em `app/`): `npm run dev`, `npm test`, `npm run typecheck`, `npm run build`, `npm run dist` (pasta + portable), `npm run dist:installer`, `npm run install:local` (build instalado em `%LOCALAPPDATA%\yt-dlp-ui-dev`, atalho "yt-dlp UI (dev)").
- Não deixe o terminal com o diretório atual dentro de `app/dist` (trava o `npm run dist` com EBUSY).

## Regras
- Seguir o fluxo de trabalho de [app/docs/fluxo-de-trabalho.md](app/docs/fluxo-de-trabalho.md): branch nova a partir da `main` atualizada → investigação → plano (problema, solução, por que essa e não outras, peso/impacto) e **esperar o OK** (só em tasks maiores ou pedidos vagos; pedido que já diz exatamente o que fazer vai direto, parando só em dúvida importante) → execução com commits bem descritos → revisão final → teste manual leve (o que for caro vira instrução para o humano) → push, merge na `main` e versão. No resumo final, incluir o próximo passo e uma mensagem curta para abrir a próxima task em outro chat.
- Toda implementação deve vir acompanhada de documentação em `app/docs/` (módulo em `modulos/`, dependências em `dependencias.md`, ADR para decisões relevantes, status da fase em `plano.md`), conforme `app/docs/README.md`.
- Ao terminar cada implementação (com typecheck e testes passando), rodar `npm run install:local` para atualizar a cópia local do usuário. Se o script avisar que o app está aberto, não forçar: dizer ao usuário para fechar o app e rodar de novo.
