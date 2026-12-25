# Baixar no Stremio

Addon que baixa o filme ou o episódio junto com a legenda.

Na lista de versões do Stremio aparece a opção **⬇ Baixar**. Ela abre uma página no navegador, onde você escolhe a versão e a legenda. O navegador salva os dois arquivos.

## Publicar

1. Entre em [vercel.com/new](https://vercel.com/new) com a sua conta do GitHub.
2. Quando o GitHub perguntar a que repositórios a Vercel terá acesso, escolha só este.
3. Toque em **Import** ao lado dele e depois em **Deploy**, sem mudar nada.
4. Abra o endereço que termina em `.vercel.app` e siga os passos da página.

Cada mudança enviada para este repositório é publicada sozinha.

## O que saber

- As versões ficam separadas por addon, como no Stremio: a fileira no alto da lista mostra todos ou só o que você tocar. Nela entram os addons que você adicionou na página.
- Cada versão mostra a resolução, o tamanho e a extensão do arquivo. Quando o addon de conteúdo não envia o tamanho de um link direto, a página pergunta ao site do vídeo. O tamanho de um torrent aparece quando o download começa.
- Links diretos são salvos com o nome do filme. Torrents vêm com o nome original, e a legenda usa esse mesmo nome quando o addon o informa.
- O Stremio precisa estar aberto no mesmo aparelho até o download terminar. É ele que busca o vídeo; o navegador só salva.
- No Android, abra as configurações do Stremio e ligue **Executar em segundo plano** ou **Executar como serviço em primeiro plano**, a que aparecer. Sem isso, o celular pode desligar o Stremio enquanto o navegador está na frente.
- Vídeos transmitidos em partes (HLS), do YouTube ou que abrem em outro site não podem ser salvos assim. A página avisa quando for o caso.
- Não funciona em TVs.
- O vídeo não passa pela Vercel. Ela só entrega a página, responde ao Stremio e pergunta o tamanho dos links diretos.

## Por dentro

| Arquivo | O que faz |
| --- | --- |
| `api/addon.js` | Responde ao Stremio: o manifesto e a opção ⬇ Baixar de cada título. |
| `api/medir.js` e `lib/medidor.js` | Perguntam o tamanho de um link direto ao site do vídeo. |
| `public/pagina.js` | A página: ajustes, lista de versões e legendas. |
| `public/nucleo.js` | As regras: links, nomes de arquivo, download e legendas. |
| `vercel.json` | Endereços do addon e cabeçalhos de segurança. |

Não há dependências. Para rodar os testes, use `npm test` com o Node 20 ou mais novo.
