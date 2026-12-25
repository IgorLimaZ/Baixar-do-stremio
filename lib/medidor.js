/*
 * Descobre o tamanho e o tipo de um vídeo de link direto, perguntando ao site onde ele
 * está. Pede só o primeiro byte: o vídeo não passa por aqui.
 */
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const NADA = { tamanho: null, extensao: null };
const MENOR_VIDEO = 1e6; // abaixo disso é aviso de erro, não filme

const EXTENSOES = {
    'video/mp4': 'mp4', 'video/x-m4v': 'm4v', 'video/x-matroska': 'mkv', 'video/webm': 'webm', 'video/x-msvideo': 'avi', 'video/avi': 'avi',
    'video/quicktime': 'mov', 'video/mp2t': 'ts', 'video/mpeg': 'mpg', 'video/x-flv': 'flv', 'video/x-ms-wmv': 'wmv', 'video/ogg': 'ogv', 'video/3gpp': '3gp',
};
const NAO_E_VIDEO = /^(text|image)\/|json|xml|mpegurl/;
const NOME_DE_VIDEO = /\.(mkv|mp4|m4v|webm|avi|mov|wmv|flv|m2ts|ts|mpe?g|ogv|3gp)$/i;

// Redes internas: a função só pode perguntar a sites da internet.
const internas = new BlockList();
for (const [rede, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) internas.addSubnet(rede, bits, 'ipv4');
for (const [rede, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) internas.addSubnet(rede, bits, 'ipv6');

export async function naInternet(host) {
    const nome = host.replace(/^\[|\]$/g, '');
    const enderecos = isIP(nome) ? [nome] : (await lookup(nome, { all: true }).catch(() => [])).map((r) => r.address);
    return enderecos.length > 0 && !enderecos.some((ip) => internas.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4'));
}

// Segue os redirecionamentos conferindo cada parada. A senha não acompanha para outro site.
async function pedirPrimeiroByte(url, cabecalhos, sinal, conferir) {
    let u = new URL(url);
    const h = new Headers(cabecalhos);
    if (u.username && !h.has('authorization')) h.set('authorization', `Basic ${Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64')}`);
    h.set('range', 'bytes=0-0');
    h.set('accept', '*/*');
    h.set('accept-encoding', 'identity');
    for (let paradas = 0; paradas < 6; paradas += 1) {
        if (!/^https?:$/.test(u.protocol) || !(await conferir(u.hostname, u.port))) throw new Error('endereço recusado');
        u.username = '';
        u.password = '';
        const r = await fetch(u, { headers: h, signal: sinal, redirect: 'manual' });
        const destino = r.status >= 300 && r.status < 400 && r.headers.get('location');
        if (!destino) return r;
        await soltar(r);
        const proximo = new URL(destino, u);
        if (proximo.origin !== u.origin) h.delete('authorization');
        u = proximo;
    }
    throw new Error('redirecionamentos demais');
}

// Encerra a conexão sem esperar o resto do vídeo.
const soltar = (r) => (r.body ? r.body.cancel().catch(() => {}) : undefined);

function nomeNaResposta(r) {
    const texto = r.headers.get('content-disposition') || '';
    const nome = (/filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(texto) || /filename\s*=\s*"?([^";]+)/i.exec(texto) || [])[1] || '';
    try { return decodeURIComponent(nome.trim()); } catch (e) { return nome.trim(); }
}

export async function medir(url, cabecalhos = {}, { conferir = naInternet, espera = 7000 } = {}) {
    try {
        const r = await pedirPrimeiroByte(url, cabecalhos, AbortSignal.timeout(espera), conferir);
        await soltar(r);
        const tipo = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!r.ok || NAO_E_VIDEO.test(tipo)) return NADA;
        const total = /\/(\d+)$/.exec(r.headers.get('content-range') || '');
        const tamanho = Number(total ? total[1] : r.status === 200 && r.headers.get('content-length'));
        const peloNome = NOME_DE_VIDEO.exec(nomeNaResposta(r));
        return { tamanho: tamanho >= MENOR_VIDEO ? tamanho : null, extensao: peloNome ? peloNome[1].toLowerCase() : EXTENSOES[tipo] || null };
    } catch (e) {
        return NADA; // fora do ar, bloqueado ou lento demais: a página diz que não sabe
    }
}
