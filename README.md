# Battle Royale 2D: navegador + celular + QR Code

Multiplayer para cerca de 30 pessoas (limite configurável: 40). O servidor Node.js controla a partida
(é autoritativo), então ninguém trapaceia mexendo no navegador.

## Rodar na rede local (Wi-Fi)

```bash
npm install
npm start
```

1. Abra `http://localhost:3000` no PC ligado ao telão/projetor (tela do **host**).
2. Os jogadores escaneiam o **QR Code**. Ele já aponta para o IP do PC na rede (`http://192.168.x.x:3000/play`).
3. Com 2 ou mais jogadores, clique em **Iniciar partida**.

> Todos os celulares precisam estar no mesmo Wi-Fi que o PC. Se o firewall do Windows perguntar, libere a porta 3000.

## Publicar na internet (ex.: Render)

- O repositório tem um `render.yaml`: no Render, use **New → Blueprint** e aponte para este repositório.
  Ele cria um Web Service (Node 20, `npm ci` / `npm start`, health check em `/healthz`) e gera um `HOST_KEY` aleatório
  (veja o valor em **Environment** no painel do Render).
- Ou crie manualmente um **Web Service**: Build `npm ci` · Start `npm start`.
- Defina `PUBLIC_URL=https://seu-app.onrender.com` (opcional, já que o QR usa o domínio acessado).
- Defina `HOST_KEY=algumasenha` e abra o host em `https://seu-app.onrender.com/?key=algumasenha`,
  para que só você consiga iniciar partidas.
- O serviço precisa aceitar WebSocket (o Render aceita).

## Controles

- **Celular** (de preferência na horizontal): o lado esquerdo da tela é o joystick de movimento. O personagem **fica virado
  para onde anda**. Tocar no lado direito (botão ⚔️) dá um golpe de espada **para o lado em que o personagem está virado**.
  Um triângulo claro no chão mostra a área do seu golpe.
- **PC** (para testar): WASD/setas para mover; Espaço, J ou clique para golpear. Use `/play`.

## Personagens

Antes de entrar, cada jogador monta o próprio boneco em pixel art: chapéu (bandana, boné, cowboy, gorro, capacete,
coroa, cartola, fones, viking), cabelo e cor do cabelo, tom de pele, camisa, calça, calçado, acessório de rosto e costas
(mochila ou capa). Quase tudo tem 16 cores. A escolha fica salva no celular. No lobby e entre partidas, o botão
**👕 Personalizar** permite trocar o visual.

Para identificar cada jogador: anel colorido nos pés, etiqueta com o nome na cor dele, avatar na lista do telão e nomes
coloridos no feed de abates. Nomes repetidos ganham número (`Ana`, `Ana 2`…). O seu boneco tem um anel branco e uma seta.

## Mapas

O host escolhe o mapa na tela do telão (ou deixa em **Aleatório**). O lobby já mostra uma prévia.

| Mapa | Destaques |
|---|---|
| 🌲 Floresta | árvores, pedras, ruínas, lagos (água deixa mais lento) |
| 🏜️ Deserto | rochas, cactos, caixotes, oásis |
| ❄️ Neve | pinheiros, blocos de gelo, lagos congelados |
| 🏙️ Cidade | quarteirões com prédios, becos, carros, parques e praça central |
| 🌋 Vulcão | rochas de basalto e poças de **lava (causam dano)** |

## Regras

- Combate corpo a corpo com espada: o golpe acerta todos num arco de 120° à frente de onde o personagem está virado
  (alcance curto) e **mata com um único golpe**. Paredes e obstáculos bloqueiam o golpe.
- **Choque de espadas:** se dois jogadores virados um para o outro golpeiam quase ao mesmo tempo, as espadas se cruzam
  ("CLANG!"): ninguém perde vida e os dois são jogados para trás, com uma pequena pausa antes do próximo golpe.
- Não existe cura. A vida (100) só cai fora da zona ou na lava; a espada derruba de uma vez.
- A zona roxa fecha em 5 fases. O círculo tracejado branco mostra onde ela vai fechar. Quem fica fora toma dano crescente.
- Quem é eliminado assiste à partida. Quem entra no meio de uma partida joga na próxima.
- **Rounds:** antes de iniciar, o host escolhe quantos rounds a partida terá (1 a 10) e a duração de cada um (1 a 5 min).
  Um round acaba quando o tempo esgota ou quando sobra só um vivo. A zona fecha no ritmo da duração escolhida. Cada round
  começa com todo mundo vivo, e quem entrou no meio joga a partir do round seguinte. Entre os rounds há 8 s de placar.
- **Pontuação = soma dos abates de todos os rounds.** Quem somar mais vence.
- **Desempate:** se houver empate em 1º lugar no fim, acontece um round extra (até 1 min) só com os empatados. Os outros
  assistem. Vence quem fizer mais abates nele; se ninguém matar, vence quem sobreviver. Se continuar empatado, há outro
  desempate (no máximo 3; depois disso, decide a colocação média nos rounds).
- O telão mostra o round, o cronômetro e o placar ao vivo (total · neste round). No celular aparecem os abates no round,
  o total e a sua posição. O host pode **encerrar a partida** antes da hora; o round em andamento conta.

## Ajustes rápidos (topo do `server.js`)

`MAP`, `SPEED`, `P_R` (tamanho do jogador), `INTERMISSION_MS`, `TIEBREAK_MAX_S`, `MAX_TIEBREAKS`, `SWORD_RANGE`, `SWORD_ARC`, `SWORD_DMG` (100 = um golpe mata), `SWING_CD`, `HIT_DELAY`, `SWING_ACTIVE`, `KNOCKBACK`, `CLASH_PUSH`, `CLASH_STUN`, `WATER_SLOW`, `LAVA_DPS`, `PHASES` (tempo e dano da zona), `MAX_PLAYERS`.
A geração de cada mapa fica no objeto `GEN` do `server.js`, e o visual (cores, decoração, obstáculos) fica em `THEMES`/`OBST` no `common.js`.

## Estrutura

```
server.js          servidor (Express + Socket.IO + geração do QR Code)
public/index.html  tela do host (QR, jogadores, mapa inteiro)
public/host.js
public/play.html   tela do jogador (celular)
public/play.js     editor de personagem, joysticks, câmera, HUD, minimapa
public/common.js   bonecos em pixel art, mapas temáticos e desenho do mundo (host e jogador)
```
