# ADR 0005: aviso de versão nova no app, sem atualização automática

- **Status:** aceita
- **Data:** 2026-12-21
- **Complementa:** [ADR 0003](0003-distribuicao-github.md) ("sem atualização automática do app por enquanto")

## Contexto
Quem instala pelo GitHub Releases não fica sabendo quando sai uma versão nova: o app não avisa. A [ADR 0003](0003-distribuicao-github.md) deixou a atualização automática de fora, e o executável não leva `node_modules` ([empacotamento](../modulos/empacotamento.md)).

## Opções
| Opção | Prós | Contras |
|---|---|---|
| **Aviso + link de download** (consulta `releases/latest` na API do GitHub) | Nenhuma biblioteca nova, `fetch` do Node basta. Funciona no instalador e no portátil. Não muda o workflow de release | O usuário baixa e roda o instalador sozinho |
| `electron-updater` (baixa em segundo plano e "reiniciar para atualizar") | Atualização em um clique | Uma biblioteca a mais no executável, publicar `latest.yml` e `.blockmap` no release, não funciona no portátil. Sem assinatura, o SmartScreen continua avisando |

## Decisão
- **Aviso no rodapé da janela**: "Nova versão vX disponível", com **Baixar**, **novidades** e **ignorar**, e um link manual "verificar atualizações".
- O main consulta a API sem token: na abertura (após 5 s) e a cada 6 h.
- **Baixar** abre no navegador o arquivo do release que corresponde a como o app está rodando: o `yt-dlp-ui-setup.exe`, ou o `yt-dlp-ui-portable.exe` no portátil.
- O renderer nunca passa URL: o main abre só o link que ele mesmo obteve, e só se for do próprio repositório.

## Consequências
- Atualizar = baixar e rodar o instalador novo por cima. O NSIS substitui a versão anterior, e os dados em `%APPDATA%` são mantidos.
- Nenhuma mudança no `release.yml` nem no `electron-builder.yml`.
- Se um dia o `electron-updater` for adotado, esta ADR será substituída por uma nova.
