/*
 * A página chama esta função quando o addon não informa o tamanho de um link direto.
 * O navegador não pode fazer essa pergunta sozinho, porque a maioria dos sites não deixa.
 */
import { medir } from '../lib/medidor.js';

const responder = (dados, status = 200) => Response.json(dados, { status, headers: { 'Cache-Control': 'no-store' } });

// Só a própria página pode perguntar; outro site não usa esta função.
function daPropriaPagina(pedido) {
    const de = pedido.headers.get('sec-fetch-site');
    return de ? de === 'same-origin' : pedido.headers.get('origin') === new URL(pedido.url).origin;
}

export default {
    async fetch(pedido) {
        if (pedido.method !== 'POST') return responder({ erro: 'Use POST.' }, 405);
        if (!daPropriaPagina(pedido)) return responder({ erro: 'Só a página do addon pode perguntar.' }, 403);
        const { url, cabecalhos } = (await pedido.json().catch(() => null)) || {};
        const enviados = cabecalhos && typeof cabecalhos === 'object' ? cabecalhos : {};
        return responder(await medir(url, { 'user-agent': pedido.headers.get('user-agent') || 'Mozilla/5.0', ...enviados }));
    },
};
