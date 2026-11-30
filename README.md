# QuadraJelly

Jogo de peças de gelatina que caem, **amassam, tombam e se encaixam** com física de corpo mole de verdade. Web app (PWA): instala no celular pelo navegador (iPhone: Safari → Compartilhar → **Adicionar à Tela de Início**), abre em tela cheia e funciona offline.

**Jogar:** https://hdbjogo.github.io/quadrajelly/

- Você controla a peça enquanto ela cai: **arraste** para os lados, **toque** para girar, **deslize para baixo** para soltar (ou use os botões)
- Quando a peça encosta em algo, a física assume: ela amassa, balança, tomba e se espreme nos vãos
- Faixa horizontal 93% cheia → os blocos dela estouram; o que sobra das peças se parte e desaba
- Várias linhas de uma vez valem mais (100 / 300 / 500 / 800 × nível); a cada 8 linhas sobe o nível e as peças caem mais rápido
- Gelatinas com as cores das gemas e carinhas que piscam, olham para a peça que cai, se assustam no impacto, ficam felizes quando uma linha some e contrariadas quando estão espremidas
- Sons sintetizados, vibração (Android), recorde salvo no aparelho

Arquivos: `index.html` (visual), `app.js` (desenho, controles, sons), `jelly-core.js` (física e regras — roda também no Node para testes), `sw.js` (offline — mude `CACHE` ao publicar mudanças), `manifest.webmanifest` + ícones (`icon.svg` é a fonte).

**Física:** cada peça é uma malha de pontos espaçados de meio bloco. A cada passo (120 por segundo) os pontos sofrem gravidade, são puxados de volta ao formato original da peça (*shape matching*, o que dá o efeito gelatina) e, quando um ponto do contorno entra em outra peça, os dois cedem até ele sair pela borda mais próxima, com atrito. Os parâmetros ficam no objeto `P` em `jelly-core.js`.
