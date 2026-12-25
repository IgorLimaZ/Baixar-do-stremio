import test from 'node:test';
import assert from 'node:assert/strict';
import querystring from 'node:querystring';
import {
    enderecoDeAddon, recurso, empacotar, desempacotar, lerRota, linksDoAddon, episodioDe, darNome,
    motivoParaNaoBaixar, explicarRecusadas, descreverVersao, fichaDoArquivo, faltaNaFicha, nomeSemRepeticao, montarVideo, listarLegendas, escolherLegenda, prepararLegenda,
} from '../public/nucleo.js';

const IH = '8717ef6a5b5c02c43624fff2cf6d0b0d241eedeb';
const bytes = (texto, codificacao = 'utf8') => new Uint8Array(Buffer.from(texto, codificacao));

// Lê o link do jeito que o servidor oficial do Stremio lê: o trecho das opções é decodificado
// pelo Express e depois pelo querystring; o caminho, só pelo Express.
function comoOStremioLe(href) {
    const u = new URL(href);
    assert.equal(u.origin, 'http://127.0.0.1:11470');
    const m = /^\/proxy\/([^/]+)(\/.*)$/.exec(u.pathname);
    assert.ok(m, `não passa pelo servidor do Stremio: ${href}`);
    const op = querystring.parse(decodeURIComponent(m[1]));
    const resposta = String(op.r);
    assert.match(resposta, /^Content-Disposition:attachment(;|$)/);
    return {
        destino: op.d,
        cabecalhos: [].concat(op.h || []),
        // sem nome no cabeçalho, o navegador usa o fim do endereço e completa a extensão pelo tipo do vídeo
        nome: decodeURIComponent((/filename\*=UTF-8''([^;]+)/.exec(resposta) || [, decodeURIComponent(m[2]).split('/').pop()])[1]),
        completaExtensao: !/filename/.test(resposta),
        reserva: (/filename="([^"]*)"/.exec(resposta) || [])[1],
        caminho: decodeURIComponent(m[2]),
        consulta: u.searchParams,
        busca: u.search,
        resposta,
    };
}

/* ------------------------------------------------------ links de addons -- */

test('aceita o link do addon do jeito que a pessoa tiver copiado', () => {
    const certo = 'https://addon.exemplo/opcoes=a|b/manifest.json';
    for (const texto of [
        certo,
        `  ${certo}\n`,
        'stremio://addon.exemplo/opcoes=a|b/manifest.json',
        'https://addon.exemplo/opcoes=a|b/configure',
        'https://addon.exemplo/opcoes=a|b/',
        'http://addon.exemplo/opcoes=a|b/manifest.json',
        `Instale este addon no Stremio: ${certo}`,
    ]) assert.equal(enderecoDeAddon(texto), certo, texto);
    assert.equal(enderecoDeAddon('https://addon.exemplo'), 'https://addon.exemplo/manifest.json');
    assert.equal(enderecoDeAddon('https://addon.exemplo/manifest.json?chave=1'), 'https://addon.exemplo/manifest.json?chave=1');
});

test('um addon que roda no próprio aparelho continua em http', () => {
    assert.equal(enderecoDeAddon('http://127.0.0.1:7000/manifest.json'), 'http://127.0.0.1:7000/manifest.json');
    assert.equal(enderecoDeAddon('stremio://localhost:7000/manifest.json'), 'http://localhost:7000/manifest.json');
});

test('o que não é link recebe uma explicação', () => {
    for (const texto of ['', '   ', 'torrent', 'javascript:alert(1)', 'https://', null, undefined]) {
        assert.throws(() => enderecoDeAddon(texto), /link do addon/i, String(texto));
    }
});

test('monta o pedido ao addon sem estragar o endereço', () => {
    assert.equal(recurso('https://a.exemplo/x=$&/manifest.json', 'stream', 'series', 'tt1:2:3'), 'https://a.exemplo/x=$&/stream/series/tt1%3A2%3A3.json');
    assert.equal(recurso('https://a.exemplo/manifest.json?k=1', 'stream', 'movie', 'tt1'), 'https://a.exemplo/stream/movie/tt1.json?k=1');
    assert.equal(recurso('https://a.exemplo/manifest.json', 'subtitles', 'movie', 'tt1', { filename: 'Ação & Cia.mkv', videoSize: 10, videoHash: undefined }), 'https://a.exemplo/subtitles/movie/tt1/filename=A%C3%A7%C3%A3o%20%26%20Cia.mkv&videoSize=10.json');
    assert.equal(recurso('https://a.exemplo/manifest.json', 'subtitles', 'movie', 'tt1', {}), 'https://a.exemplo/subtitles/movie/tt1.json');
});

/* ------------------------------------------------- link com os addons -- */

test('os addons da pessoa viajam dentro do link e voltam iguais', () => {
    const fontes = ['https://um.exemplo/manifest.json', 'https://dois.exemplo/lang=português|q=1080p,720p/manifest.json', 'https://tres.exemplo/manifest.json?k=á&b=1', 'http://127.0.0.1:7000/manifest.json'];
    const config = empacotar(fontes);
    assert.match(config, /^[\w-]+$/); // cabe no endereço sem precisar de escape
    assert.deepEqual(desempacotar(config), fontes);
});

test('sem addons, o link fica limpo', () => {
    assert.equal(empacotar([]), '');
    assert.deepEqual(desempacotar(''), []);
    assert.deepEqual(desempacotar(undefined), []);
});

test('link adulterado não quebra a página nem traz endereço perigoso', () => {
    for (const ruim of ['%%%', 'a', '____', 'ç', Buffer.from([0xff, 0xfe, 0x80]).toString('base64url')]) assert.deepEqual(desempacotar(ruim), [], ruim);
    const mistura = Buffer.from('javascript:alert(1)\nfile:///etc/passwd\num.exemplo').toString('base64url');
    assert.deepEqual(desempacotar(mistura), ['https://um.exemplo/manifest.json']);
    const muitos = Array.from({ length: 200 }, (_, i) => `https://a${i}.exemplo/manifest.json`);
    assert.ok(desempacotar(empacotar(muitos)).length <= 20);
});

test('o endereço da página diz o que mostrar', () => {
    const config = empacotar(['https://um.exemplo/manifest.json']);
    assert.deepEqual(lerRota({ pathname: '/', hash: '' }), { tela: 'ajustes', fontes: [] });
    assert.deepEqual(lerRota({ pathname: `/${config}/configure`, hash: '' }), { tela: 'ajustes', fontes: ['https://um.exemplo/manifest.json'] });
    assert.deepEqual(lerRota({ pathname: '/', hash: '#/movie/tt0063350' }), { tela: 'baixar', tipo: 'movie', id: 'tt0063350', fontes: [] });
    assert.deepEqual(lerRota({ pathname: '/', hash: `#/series/tt0944947%3A1%3A2/${config}` }), { tela: 'baixar', tipo: 'series', id: 'tt0944947:1:2', fontes: ['https://um.exemplo/manifest.json'] });
    assert.equal(lerRota({ pathname: '/', hash: '#/movie/%E0%A4%A' }).tela, 'ajustes');
    assert.equal(lerRota({ pathname: '/', hash: '#/movie' }).tela, 'ajustes');
});

test('o link para instalar leva os addons escolhidos', () => {
    const { https, stremio } = linksDoAddon('https://baixar.exemplo', ['https://um.exemplo/manifest.json']);
    assert.match(https, /^https:\/\/baixar\.exemplo\/[\w-]+\/manifest\.json$/);
    assert.equal(stremio, https.replace('https:', 'stremio:'));
    assert.deepEqual(desempacotar(https.split('/')[3]), ['https://um.exemplo/manifest.json']);
    assert.equal(linksDoAddon('https://baixar.exemplo', []).https, 'https://baixar.exemplo/manifest.json');
});

/* -------------------------------------------------------------- nomes -- */

const FILME = { name: 'Filme de Teste', year: '2024' };
const SERIE = { name: 'Série: a volta', year: '2011–2019', videos: [{ season: 1, episode: 1, name: 'Um' }, { season: 1, number: 2, title: 'O que? / Parte 2' }] };

test('filme leva o nome e o ano', () => {
    assert.deepEqual(darNome('tt1', FILME), { titulo: 'Filme de Teste (2024)', detalhe: '', base: 'Filme de Teste (2024)' });
});

test('episódio leva a série, a temporada, o número e o título, sem caracteres que o celular recusa', () => {
    assert.deepEqual(darNome('tt9:1:2', SERIE), { titulo: 'Série: a volta', detalhe: 'Temporada 1, episódio 2: O que? / Parte 2', base: 'Série - a volta - S01E02 - O que - Parte 2' });
    assert.equal(darNome('tt9:3:14', SERIE).base, 'Série - a volta - S03E14');
    assert.equal(darNome('tt9:3:14', SERIE).detalhe, 'Temporada 3, episódio 14');
});

test('ids de outros catálogos também dizem o episódio', () => {
    assert.deepEqual(episodioDe('tt1:2:3'), { serie: 'tt1', temporada: 2, episodio: 3 });
    assert.deepEqual(episodioDe('kitsu:7442:3'), { serie: 'kitsu:7442', temporada: 1, episodio: 3 });
    assert.equal(episodioDe('kitsu:7442'), null);
    assert.equal(episodioDe('tt0063350'), null);
    assert.equal(episodioDe('tmdb:603'), null);
});

test('sem os dados do filme, usa o nome do arquivo; sem ele, o id', () => {
    assert.equal(darNome('tt1', null, 'Filme.Bom.2020.mkv').base, 'Filme.Bom.2020');
    assert.equal(darNome('kitsu:12:3', null).base, 'kitsu - 12 - 3');
    assert.equal(darNome('tt1', { name: 42, videos: 'x' }).base, 'tt1');
    assert.equal(darNome('tt9:1:2', { name: 'Só nome' }).base, 'Só nome - S01E02');
});

test('nome comprido em japonês cabe no limite do sistema de arquivos', () => {
    const { base } = darNome('tt1', { name: '映画'.repeat(150), year: '2020' });
    assert.ok(Buffer.byteLength(`${base}.webm`) <= 255, `${Buffer.byteLength(base)} bytes`);
    assert.ok(base.length > 20);
});

/* ------------------------------------------------------------ versões -- */

test('separa o que o navegador consegue salvar do que não consegue', () => {
    for (const bom of [{ infoHash: IH }, { url: 'https://a.exemplo/f.mp4' }, { url: 'http://a.exemplo/f' }, { url: `magnet:?xt=urn:btih:${IH}` }]) assert.equal(motivoParaNaoBaixar(bom), null, JSON.stringify(bom));
    assert.match(motivoParaNaoBaixar({ url: 'https://a.exemplo/lista.m3u8?x=1' }), /partes/);
    assert.match(motivoParaNaoBaixar({ url: 'https://a.exemplo/lista.mpd' }), /partes/);
    assert.match(motivoParaNaoBaixar({ ytId: 'abc' }), /YouTube/);
    assert.match(motivoParaNaoBaixar({ externalUrl: 'https://loja.exemplo' }), /outro site/);
    assert.ok(motivoParaNaoBaixar({ nzbUrl: 'https://a.exemplo/x.nzb' }));
    for (const ruim of [{}, { url: 'javascript:alert(1)' }, { url: 'ftp://a/b' }, { url: 42 }, { infoHash: 'xyz' }, { url: 'nada' }]) assert.ok(motivoParaNaoBaixar(ruim), JSON.stringify(ruim));
});

test('conta, numa frase, por que algumas versões não aparecem', () => {
    const hls = { url: 'https://a.exemplo/x.m3u8' };
    assert.equal(explicarRecusadas([{ infoHash: IH }]), '');
    assert.equal(explicarRecusadas([hls, { infoHash: IH }]), 'Uma versão ficou de fora porque vem em partes, e o navegador não consegue salvar.');
    assert.equal(explicarRecusadas([hls, { ytId: 'a' }, hls]), '3 versões ficaram de fora porque o navegador não consegue salvar: 2 vêm em partes e 1 está no YouTube.');
});

test('descreve a versão com o texto do addon, sem repetir linhas vazias', () => {
    assert.deepEqual(descreverVersao({ name: 'Fonte\n1080p', title: 'Filme.2024.1080p.mkv\n\n 💾 2.1 GB ' }), { nome: 'Fonte 1080p', texto: 'Filme.2024.1080p.mkv\n💾 2.1 GB' });
    assert.deepEqual(descreverVersao({ description: 'só isto' }), { nome: '', texto: 'só isto' });
    assert.deepEqual(descreverVersao({ name: 7, description: { a: 1 } }), { nome: 'Vídeo sem descrição', texto: '' });
});

/* ------------------------------------------------- ficha do arquivo -- */

const ficha = (s) => { const { resolucao, tamanho, extensao } = fichaDoArquivo(s); return [resolucao, tamanho, extensao]; };

test('mostra resolução, tamanho e extensão, venham de onde vierem', () => {
    assert.deepEqual(ficha({ infoHash: IH, name: 'Fonte\n1080p', title: 'Filme.2024.1080p.BluRay.mkv\n👤 48 💾 2.19 GB ⚙️ Site' }), ['1080p', '2,19 GB', 'MKV']);
    assert.deepEqual(ficha({ url: 'https://a.exemplo/x', name: 'Fonte 4k', behaviorHints: { filename: 'Filme.2160p.mp4', videoSize: 8589934592 } }), ['4K', '8 GB', 'MP4']);
    assert.deepEqual(ficha({ url: 'https://a.exemplo/pasta/Filme.720p.avi?sig=1' }), ['720p', '', 'AVI']);
    assert.deepEqual(ficha({ infoHash: IH, name: '1080p', title: '💾 1.51 GB', fileIdx: 0 }), ['1080p', '1,51 GB', '']); // Public Domain Movies, addon oficial
    assert.deepEqual(ficha({ url: `magnet:?xt=urn:btih:${IH}&dn=Filme.480p.mkv` }), ['480p', '', 'MKV']);
    assert.deepEqual(ficha({ infoHash: IH }), ['', '', '']);
    assert.deepEqual(ficha({ infoHash: IH, name: 5, title: {}, behaviorHints: { videoSize: 'x', filename: 7 } }), ['', '', '']);
});

test('reconhece os vários jeitos de escrever a resolução', () => {
    const resolucao = (name) => fichaDoArquivo({ infoHash: IH, name }).resolucao;
    for (const [texto, certo] of [['2160p', '4K'], ['UHD BluRay', '4K'], ['4K HDR', '4K'], ['4320p', '8K'], ['1440p', '1440p'], ['2K', '1440p'], ['1080i', '1080p'], ['1080P', '1080p'], ['Full HD', '1080p'], ['FHD', '1080p'], ['1920x800', '1080p'], ['1280×720', '720p'], ['3840x1600', '4K'], ['720x480', '480p'], ['576p', '576p'], ['Fonte\nSD', 'SD'], ['Fonte\nHD', 'HD']]) assert.equal(resolucao(texto), certo, texto);
    for (const texto of ['x264', '1080 minutos', 'HDR', '4Kids', 'DTS-HD MA 5.1', 'Filme 2024 x264', 'Temporada 1x02']) assert.equal(resolucao(texto), '', texto);
});

test('a resolução do nome da versão vale mais que a do nome do arquivo', () => {
    assert.equal(fichaDoArquivo({ infoHash: IH, name: 'Fonte 720p', title: 'Filme.1080p.mkv' }).resolucao, '720p');
    assert.equal(fichaDoArquivo({ infoHash: IH, name: 'Fonte', title: 'texto qualquer', behaviorHints: { filename: 'Filme.1080p.mkv' } }).resolucao, '1080p');
});

test('o tamanho é o do arquivo, e não o do pacote ou a velocidade', () => {
    const tamanho = (title, videoSize) => fichaDoArquivo({ infoHash: IH, title, behaviorHints: { videoSize } }).tamanho;
    for (const [texto, certo] of [['📦 45.3 GB 💾 2.19 GB', '2,19 GB'], ['Bitrate 12.5 MB/s, 1,4 GB', '1,4 GB'], ['700MB', '700 MB'], ['1.5GiB', '1,5 GB'], ['850 mb', '850 MB'], ['45.28 GB', '45,3 GB'], ['1.02 TB', '1,02 TB'], ['10 Mbps', ''], ['12.5 MB/s', ''], ['GB', '']]) assert.equal(tamanho(texto), certo, texto);
    assert.equal(tamanho('💾 9 GB', 11106819), '10,6 MB'); // o número exato vale mais; é o mesmo que o Chrome mostra
    for (const ruim of [0, -5, NaN, '11106819', null]) assert.equal(tamanho('💾 9 GB', ruim), '9 GB', String(ruim));
});

test('diz com clareza o que o addon não informou', () => {
    const falta = (resolucao, tamanho, extensao) => faltaNaFicha({ resolucao, tamanho, extensao });
    assert.equal(falta('1080p', '2 GB', 'MKV'), '');
    assert.equal(falta('1080p', '', 'MKV'), 'tamanho não informado');
    assert.equal(falta('1080p', '2 GB', ''), 'extensão não informada');
    assert.equal(falta('', '2 GB', 'MKV'), 'resolução não informada');
    assert.equal(falta('1080p', '', ''), 'tamanho e extensão não informados');
    assert.equal(falta('', '2 GB', ''), 'resolução e extensão não informadas');
    assert.equal(falta('', '', ''), 'resolução, tamanho e extensão não informados');
});

test('não repete, embaixo, o nome do addon e a resolução que já estão à vista', () => {
    assert.equal(nomeSemRepeticao('Fonte Um 1080p', 'Fonte Um'), '');
    assert.equal(nomeSemRepeticao('1080p', 'Fonte Um'), '');
    assert.equal(nomeSemRepeticao('fonte um 4k', 'Fonte Um'), '');
    assert.equal(nomeSemRepeticao('[RD+] Fonte Um 4k', 'Fonte Um'), '[RD+] Fonte Um 4k');
    assert.equal(nomeSemRepeticao('Dublado 1080p', 'Fonte Um'), 'Dublado 1080p');
    assert.equal(nomeSemRepeticao('', 'Fonte Um'), '');
});

/* ------------------------------------------------------ link do vídeo -- */

test('torrent: o servidor do Stremio entrega o arquivo já com o nome do filme', () => {
    const v = montarVideo({ infoHash: IH.toUpperCase(), fileIdx: 3, sources: ['tracker:udp://um.exemplo:80/announce', 'dht:abc'], behaviorHints: { filename: 'Filme.2024.mkv' } }, 'Filme de Teste (2024)');
    const s = comoOStremioLe(v.href);
    assert.equal(s.destino, 'http://127.0.0.1:11470');
    assert.equal(s.caminho, `/${IH}/3`);
    assert.deepEqual(s.consulta.getAll('tr'), ['tracker:udp://um.exemplo:80/announce', 'dht:abc']);
    assert.equal(s.nome, 'Filme de Teste (2024).mkv');
    assert.equal(v.base, 'Filme de Teste (2024)');
    assert.equal(v.arquivo, 'Filme de Teste (2024).mkv'); // o nome que a página mostra antes de baixar
});

test('nome com acento, aspas, ponto e vírgula e travessão chega inteiro', () => {
    const base = 'Ação & Cia; "o fim" (2024) – título 100%';
    const s = comoOStremioLe(montarVideo({ infoHash: IH, fileIdx: 0, behaviorHints: { filename: 'a.mp4' } }, base).href);
    assert.equal(s.nome, `${base}.mp4`);
    assert.match(s.resposta, /^[\x20-\x7e]+$/); // cabeçalho HTTP só aceita ASCII
    assert.doesNotMatch(s.reserva, /["\\]/);
    assert.match(s.reserva, /\.mp4$/);
});

test('descobre o tipo do vídeo pelo nome, pelo endereço ou pela descrição', () => {
    const nome = (stream) => comoOStremioLe(montarVideo(stream, 'Filme').href).nome;
    assert.equal(nome({ url: 'https://a.exemplo/pasta/Filme.AVI?sig=1' }), 'Filme.avi');
    assert.equal(nome({ infoHash: IH, title: 'Pacote completo\nFilme.2024.1080p.mp4\n👤 4 💾 2 GB' }), 'Filme.mp4');
    assert.equal(nome({ infoHash: IH, fileIdx: 0, behaviorHints: { filename: 'x.webm' }, title: 'y.mkv' }), 'Filme.webm');
});

test('torrent de tipo desconhecido: o navegador completa a extensão, e nenhum ponto do título vira extensão', () => {
    const v = montarVideo({ infoHash: IH, fileIdx: 0, title: '👤 4 💾 2 GB' }, 'Dr. Fulano & S.H.O.W. (2024) 100%');
    const s = comoOStremioLe(v.href);
    assert.ok(s.completaExtensao);
    assert.equal(s.nome, 'Dr Fulano & S H O W (2024) 100');
    assert.equal(s.caminho.split('/').slice(0, 3).join('/'), `/${IH}/0`);
    assert.equal(v.base, s.nome); // a legenda usa o mesmo nome
    assert.equal(decodeURIComponent(new URL(v.href).pathname.split('/').pop()), s.nome); // é daqui que o navegador tira o nome
});

test('link direto de tipo desconhecido sai como mp4, porque arquivo sem extensão o celular não abre', () => {
    const v = montarVideo({ url: 'https://a.exemplo/baixar?id=5' }, 'Dr. Fulano (2024)');
    assert.equal(comoOStremioLe(v.href).nome, 'Dr. Fulano (2024).mp4');
    assert.equal(v.base, 'Dr. Fulano (2024)');
    assert.equal(v.arquivo, 'Dr. Fulano (2024).mp4');
});

test('episódio dentro de um pacote sem número de arquivo: pede só o episódio certo', () => {
    const v = montarVideo({ infoHash: IH, sources: [] }, 'Série', { temporada: 1, episodio: 2 });
    const s = comoOStremioLe(v.href);
    assert.match(s.caminho, new RegExp(`^/${IH}/-1/`));
    const regras = s.consulta.getAll('f').map((f) => { const m = /^\/(.*)\/(.*)$/.exec(f); return new RegExp(m[1], m[2]); });
    const serve = (nome) => regras.some((r) => r.test(nome));
    for (const certo of ['Serie.S01E02.1080p.mkv', 'serie s01 e02 720p.mp4', 'Serie.1x02.avi', 'Serie - S1E2 - Nome.mkv', 'Serie.S01.E02.mkv']) assert.ok(serve(certo), certo);
    for (const errado of ['Serie.S01E20.mkv', 'Serie.S01E12.mkv', 'Serie.S11E02.mkv', 'Serie.S01E02.srt', 'Serie.S01E02.nfo', 'Serie.11x02.mkv', 'Serie.1x021.mkv']) assert.ok(!serve(errado), errado);
});

test('quando o addon informa o arquivo ou é filme, não inventa filtro', () => {
    assert.deepEqual(comoOStremioLe(montarVideo({ infoHash: IH, fileIdx: 0 }, 'x', { temporada: 1, episodio: 2 }).href).consulta.getAll('f'), []);
    assert.deepEqual(comoOStremioLe(montarVideo({ infoHash: IH }, 'x').href).consulta.getAll('f'), []);
    assert.deepEqual(comoOStremioLe(montarVideo({ infoHash: IH, fileMustInclude: ['/legal/i'] }, 'x').href).consulta.getAll('f'), ['/legal/i']);
});

test('link magnet vira torrent, com os rastreadores', () => {
    const s = comoOStremioLe(montarVideo({ url: `magnet:?xt=urn:btih:${IH}&dn=Filme.mkv&tr=udp%3A%2F%2Fum.exemplo%3A80` }, 'Filme').href);
    assert.equal(s.caminho, `/${IH}/-1`);
    assert.deepEqual(s.consulta.getAll('tr'), ['tracker:udp://um.exemplo:80']);
    assert.equal(s.nome, 'Filme.mkv');
});

test('link direto: endereço, assinatura e cabeçalhos chegam intactos ao site do vídeo', () => {
    const url = 'https://user:senha@cdn.exemplo:8443/v/https%3A%2F%2Fx%2Ff%C3%A9.mp4?sig=a%2Bb%3D&exp=1';
    const s = comoOStremioLe(montarVideo({ url, behaviorHints: { proxyHeaders: { request: { Referer: 'https://site.exemplo/a?b=c', 'User-Agent': 'X/1 (y; z)' }, response: { 'content-type': 'video/mp4' } } } }, 'Filme').href);
    assert.equal(s.destino, 'https://user:senha@cdn.exemplo:8443');
    assert.equal(s.caminho, '/v/https%3A%2F%2Fx%2Ff%C3%A9.mp4');
    assert.equal(s.busca, '?sig=a%2Bb%3D&exp=1');
    assert.deepEqual(s.cabecalhos, ['Referer:https://site.exemplo/a?b=c', 'User-Agent:X/1 (y; z)']);
});

test('oferece um segundo caminho, sem passar pelo nome escolhido', () => {
    const torrent = new URL(montarVideo({ infoHash: IH, fileIdx: 1, sources: ['tracker:http://t.exemplo'] }, 'Filme').alternativa);
    assert.equal(torrent.origin + torrent.pathname, `http://127.0.0.1:11470/${IH}/1`);
    assert.equal(torrent.searchParams.get('download'), '1');
    assert.equal(torrent.searchParams.get('tr'), 'tracker:http://t.exemplo');
    assert.equal(montarVideo({ url: 'https://a.exemplo/f.mp4?x=1' }, 'Filme').alternativa, 'https://a.exemplo/f.mp4?x=1');
});

test('dados estranhos do addon não quebram o link', () => {
    for (const stream of [{ infoHash: IH, fileIdx: 'x', sources: 'nada', behaviorHints: null }, { infoHash: IH, fileIdx: null, sources: [1, null, 'tracker:a'], title: 5 }, { url: 'https://a.exemplo', behaviorHints: { proxyHeaders: { request: 'x' }, filename: 9 } }]) {
        assert.ok(comoOStremioLe(montarVideo(stream, 'Filme').href).nome.startsWith('Filme'));
    }
    assert.match(comoOStremioLe(montarVideo({ infoHash: IH, fileIdx: 'x' }, 'Filme').href).caminho, new RegExp(`^/${IH}/-1/`));
});

/* ----------------------------------------------------------- legendas -- */

const L = (lang, url, movieReleaseName) => ({ id: url, lang, url: `https://l.exemplo/${url}`, movieReleaseName });

test('a legenda brasileira vem escolhida, e a mais parecida com a versão vem antes', () => {
    const lista = listarLegendas([L('eng', 'en'), L('pob', 'b1', 'Filme.2024.BluRay-OUTRO'), L('por', 'p1'), L('pob', 'b2', 'Filme.2024.1080p.WEB-GRUPO')], 'Filme.2024.1080p.WEB-GRUPO.mkv');
    const i = escolherLegenda(lista, 'pt-BR');
    assert.equal(lista[i].url, 'https://l.exemplo/b2');
    assert.equal(lista[i].rotulo, 'Português (Brasil)');
    assert.deepEqual(lista.map((l) => l.rotulo), ['Português (Brasil)', 'Português (Brasil), opção 2', 'Português (Portugal)', 'Inglês']);
});

test('sem a brasileira usa a de Portugal, e vice-versa; sem português não escolhe outro idioma', () => {
    const portugal = listarLegendas([L('por', 'p1'), L('eng', 'en')]);
    assert.equal(portugal[escolherLegenda(portugal, 'pt-BR')].idioma, 'pt-PT');
    const brasil = listarLegendas([L('Portuguese (Brazil)', 'b1'), L('eng', 'en')]);
    assert.equal(brasil[escolherLegenda(brasil, 'pt-PT')].idioma, 'pt-BR');
    const ingles = listarLegendas([L('eng', 'en')]);
    assert.equal(escolherLegenda(ingles, 'pt-BR'), -1);
    assert.equal(ingles[escolherLegenda(ingles, 'en')].idioma, 'en');
    assert.equal(escolherLegenda(ingles, 'nenhuma'), -1);
});

test('a legenda que veio com o próprio vídeo tem preferência sobre a dos sites', () => {
    const lista = listarLegendas([L('pob', 'site', 'Filme.mkv'), { ...L('pt-BR', 'do-video'), propria: true }], 'Filme.mkv');
    assert.equal(lista[escolherLegenda(lista, 'pt-BR')].url, 'https://l.exemplo/do-video');
});

test('repetidas, sem endereço ou de origem estranha ficam de fora, e a lista não vira um rolo sem fim', () => {
    const lista = listarLegendas([L('pob', 'a'), L('pob', 'a'), { lang: 'pob' }, { lang: 'pob', url: 'javascript:alert(1)' }, null, 5, { url: 'https://l.exemplo/z' }, ...Array.from({ length: 40 }, (_, i) => L('eng', `e${i}`))]);
    assert.equal(lista.filter((l) => l.idioma === 'pt-BR').length, 1);
    assert.ok(lista.filter((l) => l.idioma === 'en').length <= 8);
    assert.deepEqual(listarLegendas(undefined), []);
});

test('legenda antiga em Windows-1252 sai com os acentos certos', () => {
    const { ext, texto } = prepararLegenda(bytes('1\r\n00:00:01,000 --> 00:00:02,000\r\nNão é você?\r\n', 'latin1'));
    assert.equal(ext, '.srt');
    assert.equal(texto, '1\n00:00:01,000 --> 00:00:02,000\nNão é você?\n');
    assert.match(prepararLegenda(new Uint8Array([...bytes('1\n00:00:01,000 --> 00:00:02,000\n'), 0x93, 0x6f, 0x69, 0x94, 0x85])).texto, /“oi”…/);
});

test('UTF-8 e UTF-16 também', () => {
    const srt = '1\n00:00:01,000 --> 00:00:02,000\nAção\n';
    assert.equal(prepararLegenda(bytes(`\ufeff${srt}`)).texto, srt);
    assert.equal(prepararLegenda(bytes(`\ufeff${srt}`, 'utf16le')).texto, srt);
    assert.equal(prepararLegenda(new Uint8Array(Buffer.from(`\ufeff${srt}`, 'utf16le').swap16())).texto, srt);
});

test('WebVTT vira SRT, que as TVs e os players entendem', () => {
    const vtt = 'WEBVTT\n\nNOTE oi\n\n00:01.500 --> 00:03.000 line:90%\n<v Ana>Oi &amp; <i>tchau</i></v>\n\nid\n01:00:00.000 --> 01:00:01.000\nFim\n';
    assert.deepEqual(prepararLegenda(bytes(vtt)), { ext: '.srt', texto: '1\n00:00:01,500 --> 00:00:03,000\nOi & <i>tchau</i>\n\n2\n01:00:00,000 --> 01:00:01,000\nFim\n' });
});

test('ASS mantém o formato, e página de erro não vira legenda', () => {
    assert.equal(prepararLegenda(bytes('[Script Info]\nTitle: x\n')).ext, '.ass');
    assert.equal(prepararLegenda(bytes('<html>erro 503</html>')), null);
    assert.equal(prepararLegenda(bytes('')), null);
    assert.equal(prepararLegenda(bytes('WEBVTT\n\n')), null);
});
