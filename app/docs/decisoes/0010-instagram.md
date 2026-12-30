# ADR 0010: posts e reels do Instagram, com um módulo de sites

- **Status:** aceita
- **Data:** 2026-12-29

## Contexto
O app supunha YouTube em todo lugar: o link era remontado a partir do id (`watch?v=…`), a miniatura tinha endereço fixo e o archive só reconhecia linhas `youtube`. O yt-dlp já baixa posts e reels públicos do Instagram sem login, mas o app não conseguia usá-lo. O pedido: baixar vídeos de links como `instagram.com/p/<código>/`.

Diferenças do Instagram, verificadas com o yt-dlp 2026.12.12:
- o código do post também pode ter 11 caracteres, como o id do YouTube;
- não há listagem rápida: a primeira chamada já faz a extração completa;
- o título é sempre "Video by autor", e a duração e o tamanho não vêm;
- o endereço da miniatura é assinado e expira em dias;
- os vídeos costumam ser verticais; o 1080p é VP9, e o H.264 vem num mp4 pronto de 720p sem codec nem tamanho informados;
- num carrossel, todos os vídeos têm o mesmo link;
- o extrator de perfis está marcado como quebrado no yt-dlp.

## Opções

**Como encaixar outro site**
| Opção | Prós | Contras |
|---|---|---|
| **Id com prefixo (`ig:<código>`) e módulo de sites** | O id já identifica o vídeo no app todo; o link sai dele; nada muda para o YouTube | Quem usa o id do site precisa tirar o prefixo |
| Coluna `site` em todas as tabelas | Modelo mais explícito | Recriar chaves de 5 tabelas e mudar todas as marcas |
| Aba separada para o Instagram | Não toca no fluxo do YouTube | Duplica fila, histórico e erros |
| Aceitar qualquer site do yt-dlp | Mais alcance | Cada site tem particularidades como as acima |

**Miniatura**
| Opção | Prós | Contras |
|---|---|---|
| **Reduzida, no banco, como `data:`** | Não expira; não abre a CSP; ~15 KB cada | Banco um pouco maior |
| Endereço original | Nada a guardar | Expira, e a CSP teria de liberar os servidores do Instagram |

## Decisão
- **Escopo:** posts e reels com **um** vídeo. Carrossel, perfil e stories são recusados com uma mensagem clara.
- **`shared/sites.ts`** concentra o que muda entre sites: reconhecer o link, id, link, título e nome do arquivo.
- **Tipo padrão: vídeo**, mesmo com o app em Áudio. A escolha na linha ou aplicada à seleção continua valendo. Decidido com o usuário.
- **Qualidade:** a mesma regra do YouTube, a maior até o teto (1080p em VP9). Decidido com o usuário; o H.264 de 720p abre em mais aparelhos, mas perde resolução.
- **Título:** "autor - 1ª linha da legenda" (até 80 caracteres), gravado também nas tags do arquivo.
- **Nome do arquivo:** leva o código do post (`… [DhYKiFOIybs].mp4`). Sem isso, duas legendas iguais do mesmo autor dariam o mesmo nome, e o segundo vídeo seria pulado.

## Consequências
- Migração 7: `videos.thumbnail`. O cache existente continua válido.
- O tamanho e a duração ficam vazios na tabela para o Instagram.
- O Instagram muda com frequência e pode passar a exigir login. "Requer login" é um tipo de erro próprio (`login`), sem nova tentativa, que orienta a configurar cookies.
- Um bloqueio (429) do Instagram pausa a fila toda, como o do YouTube.
- Em vídeo vertical, o seletor de reserva passou a limitar pela largura. Vale também para os Shorts do YouTube, que antes podiam cair numa qualidade menor.
- Para aceitar carrossel depois, cada item precisará de um id próprio e de `--playlist-items`.
