# Fluxo de trabalho

Padrão de desenvolvimento para qualquer task (feature, correção ou refatoração).

## Etapas

```
nova branch → investigação → explicação do plano → execução (com OK) → revisão final → teste manual leve → push, merge e versão
```

1. **Nova branch**: começar a task numa branch nova, criada a partir da `main` atualizada (`git pull` antes).
2. **Investigação**: entender o código e o problema antes de propor qualquer mudança.
3. **Explicação do plano**: apresentar o plano e **esperar a confirmação** antes de alterar código. O plano deve trazer:
   - **Problema**: como está agora.
   - **Solução**: o plano em si.
   - **Por que essa solução** e não outras (alternativas consideradas).
   - **Peso/tamanho/impacto** da mudança (arquivos afetados, risco, o que pode quebrar).
   - Outras informações relevantes, se houver.
4. **Execução**: só depois do OK. Commits bem descritos e contextualizados, para que o histórico do git sirva como registro legível das modificações (o que mudou e por quê). A documentação segue a [regra do README](README.md#regra).
5. **Revisão final**: revisar o próprio diff procurando buracos, complexidade desnecessária e erros em geral.
6. **Teste manual leve**: rodar `npm test`, `npm run typecheck` e o que for barato de verificar. Testes que exijam esforço demais do agente (ex.: interação longa com a UI, downloads reais) viram **instruções para o humano** executar, para poupar tokens.
7. **Finalização**: quando for seguro, commit, push, merge na `main` e atualização da versão (`package.json`).

## Resumo final da task

Ao terminar, o resumo deve incluir:

- **Próximo passo** sugerido.
- **Mensagem curta** pronta para colar num novo chat e iniciar a investigação da próxima task.
