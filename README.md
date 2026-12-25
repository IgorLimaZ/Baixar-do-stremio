# Baixar no Stremio

Addon que baixa o filme ou o episódio junto com a legenda.

Na lista de versões do Stremio aparece a opção **⬇ Baixar**. Ela abre uma página no navegador, onde você escolhe a versão e a legenda. O navegador salva os dois arquivos com o mesmo nome, para o player juntar um ao outro.

## Publicar

1. Entre em [vercel.com/new](https://vercel.com/new) com a sua conta do GitHub.
2. Quando o GitHub perguntar a que repositórios a Vercel terá acesso, escolha só este.
3. Toque em **Import** ao lado dele e depois em **Deploy**, sem mudar nada.
4. Abra o endereço que termina em `.vercel.app` e siga os passos da página.

Cada mudança enviada para este repositório é publicada sozinha.

## O que saber

- Cada versão mostra a resolução, o tamanho e a extensão do arquivo. Essas informações vêm do addon de conteúdo; quando ele não envia alguma, a página diz.
- O Stremio precisa ficar aberto até o download terminar. É ele que busca o vídeo; o navegador só salva.
- No Android, abra as configurações do Stremio e ligue **Executar em segundo plano** ou **Executar como serviço em primeiro plano**, a que aparecer. Sem isso, o celular pode desligar o Stremio enquanto o navegador está na frente.
- Vídeos transmitidos em partes (HLS), do YouTube ou que abrem em outro site não podem ser salvos assim. A página avisa quando for o caso.
- Não funciona em TVs.
- O vídeo não passa pela Vercel. Ela só entrega a página e a opção que aparece no Stremio.

## Por dentro

| Arquivo | O que faz |
| --- | --- |
| `api/addon.js` | Responde ao Stremio: o manifesto e a opção ⬇ Baixar de cada título. |
| `public/pagina.js` | A página: ajustes, lista de versões e legendas. |
| `public/nucleo.js` | As regras: links, nomes de arquivo, download e legendas. |
| `vercel.json` | Endereços do addon e cabeçalhos de segurança. |

Não há dependências. Para rodar os testes, use `npm test` com o Node 20 ou mais novo.
