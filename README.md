# QuadraJelly

Jogo de peças de gelatina que caem, **amassam, tombam e se encaixam** com física de corpo mole de verdade. Web app (PWA): instala no celular pelo navegador (iPhone: Safari → Compartilhar → **Adicionar à Tela de Início**), abre em tela cheia e funciona offline.

**Jogar:** https://hdbjogo.github.io/quadrajelly/

- Você controla a peça enquanto ela cai: **arraste** para os lados, **toque** para girar, **deslize para baixo** para soltar (ou use os botões). O movimento é suave, mas a peça sempre para numa coluna do grid
- Quando a peça encosta em algo, a física assume: ela amassa, balança e tomba; depois de parada, se estiver encostada em outra peça, vai se endireitando e deslizando devagar até encaixar no grid, com esforço que cresce com o tempo (peça sozinha fica onde parou, mesmo torta)
- A física é exagerada de propósito: peça jogada forte (soltar rápido) **quica** ao bater e dá um bom empurrão nas peças em que bate; peça que só pousa quase não empurra, e peças assentadas são mais pesadas. A gelatina é escorregadia e desliza bastante antes de se acomodar. Peça que cai num vão entre duas outras não quica na borda: encosta de lado e escorrega para dentro
- Faixa horizontal 93% cheia → os blocos dela estouram; o que sobra das peças se parte e tudo que estiver em cima e puder descer, desce
- Várias linhas de uma vez valem mais (100 / 300 / 500 / 800 × nível); a cada 8 linhas sobe o nível e as peças caem mais rápido
- **Modo VS** (menu → *Modo VS · 2 jogadores*): os dois digitam o mesmo **número de sala** e tocam em Entrar (ou, opcionalmente, procuram quem está na mesma Wi-Fi); um aparece para o outro, toque em **Desafiar**, o outro aceita e começa a contagem. Os dois recebem as mesmas peças. Fazer 2 linhas de uma vez manda 1 linha de lixo para o adversário, 3 mandam 2 e 4 mandam 4 (e primeiro cancelam o lixo que estiver vindo para você). O lixo sobe por baixo, cinza e com um buraco: tape o buraco para limpar. Perde quem chegar no topo primeiro.
- Aparência no menu: peças **lisas** (foscas, com relevo suave) ou **gelatina fofa** (brilhantes, com carinhas); fundo **noite** ou **céu**; **quadros por segundo** 30, 60 (padrão) ou 120 (120 só faz diferença em telas de 120 Hz; 30 economiza bateria)
- Gelatinas fofas com as cores das gemas e carinhas que piscam, olham para a peça que cai, se assustam no impacto, ficam felizes quando uma linha some e contrariadas quando estão espremidas
- Sons sintetizados, vibração (Android), recorde salvo no aparelho

Arquivos: `index.html` (visual), `app.js` (desenho, controles, sons, modo VS), `jelly-core.js` (física e regras — roda também no Node para testes), `net.js` (rede do modo VS), `sw.js` (offline — mude `CACHE` ao publicar mudanças), `manifest.webmanifest` + ícones (`icon.svg` é a fonte).

**Física:** cada peça é uma malha de pontos espaçados de meio bloco. A cada passo (120 por segundo) os pontos sofrem gravidade, são puxados de volta ao formato original da peça (*shape matching*, o que dá o efeito gelatina) e, quando um ponto do contorno entra em outra peça, os dois cedem até ele sair pela borda mais próxima, com atrito. Os parâmetros ficam no objeto `P` em `jelly-core.js`.

**Modo VS / rede:** a sala é um resumo (SHA-256) do número digitado, em servidores MQTT públicos e gratuitos (EMQX, HiveMQ e Mosquitto, todos ao mesmo tempo, para funcionar se algum estiver fora). As mensagens são o apelido e o estado do jogo; como os servidores são públicos, não ponha nada pessoal no apelido e prefira números de sala maiores (difíceis de adivinhar). Só se a pessoa tocar em *procurar na mesma Wi-Fi* o jogo descobre o endereço público da rede (servidores STUN do Google/Cloudflare ou api.ipify.org) e usa o resumo dele como sala — todo mundo na mesma Wi-Fi cai na mesma. Precisa de internet.
