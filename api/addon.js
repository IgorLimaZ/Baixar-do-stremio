/*
 * A parte que conversa com o Stremio.
 *
 * Para cada filme ou episódio, responde com uma única opção: "⬇ Baixar", que abre
 * a página deste mesmo site. Quem procura e salva os arquivos é a página, no
 * navegador da pessoa. Nenhum vídeo passa por aqui.
 */

const MANIFESTO = {
    id: 'online.baixar-com-legenda',
    version: '1.0.0',
    name: 'Baixar',
    description: 'Baixa o filme ou o episódio junto com a legenda. Na lista de versões, toque em ⬇ Baixar.',
    types: ['movie', 'series', 'anime', 'other'],
    resources: ['stream'],
    catalogs: [],
    behaviorHints: { configurable: true },
};

// O link instalado pode trazer, no começo, os addons de conteúdo da pessoa: /{config}/manifest.json
const DO_MANIFESTO = /^(?:\/[\w-]+)?\/manifest\.json$/;
const DE_VERSOES = /^(?:\/([\w-]+))?\/stream\/([^/]+)\/([^/]+?)(?:\/[^/]*)?\.json$/;

const UM_DIA = 'public, max-age=3600, s-maxage=86400';

function responder(dados, { status = 200, guardar = UM_DIA } = {}) {
    return Response.json(dados, { status, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': guardar } });
}

function opcaoDeBaixar(origem, [, config, tipo, id]) {
    const trechos = [tipo, id].map((t) => encodeURIComponent(decodeURIComponent(t)));
    if (config) trechos.push(config);
    return { name: '⬇ Baixar', description: 'Vídeo e legenda', externalUrl: `${origem}/#/${trechos.join('/')}` };
}

export default {
    fetch(pedido) {
        const { pathname, origin } = new URL(pedido.url);
        if (DO_MANIFESTO.test(pathname)) return responder({ ...MANIFESTO, logo: `${origin}/icone.png` });

        // Cada publicação ganha também um endereço avulso, que pede login. O Stremio precisa do público.
        if (pathname === '/endereco.json') {
            const publico = process.env.VERCEL_PROJECT_PRODUCTION_URL;
            return responder({ endereco: publico ? `https://${publico}` : origin }, { guardar: 'no-store' });
        }

        const versoes = DE_VERSOES.exec(pathname);
        try {
            if (versoes) return responder({ streams: [opcaoDeBaixar(origin, versoes)] });
        } catch (e) { /* endereço com codificação quebrada: cai no 404 */ }
        return responder({ erro: 'Endereço não encontrado.' }, { status: 404, guardar: 'no-store' });
    },
};
