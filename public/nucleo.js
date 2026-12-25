/*
 * As regras da página, sem nada de tela: entender links, dar nome aos arquivos e
 * montar o endereço de download. Os testes em test/nucleo.test.js usam este arquivo.
 */

// Servidor que o próprio Stremio mantém ligado no aparelho. É ele que busca o vídeo.
export const SERVIDOR = 'http://127.0.0.1:11470';

// Serviços oficiais do Stremio.
export const DADOS = 'https://v3-cinemeta.strem.io/manifest.json';
export const LEGENDAS = 'https://opensubtitles-v3.strem.io/manifest.json';
export const DOMINIO_PUBLICO = 'https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json';

export const textoDe = (x) => (typeof x === 'string' ? x : '');
export const objetosDe = (lista) => (Array.isArray(lista) ? lista.filter((x) => x && typeof x === 'object') : []);
const textosDe = (lista) => (Array.isArray(lista) ? lista.filter((x) => typeof x === 'string') : []);
const lerUrl = (texto) => { try { return new URL(texto); } catch (e) { return null; } };

/* ------------------------------------------------------ links de addons -- */

// Aceita o que a pessoa tiver copiado: manifesto, link stremio://, página de configuração.
export function enderecoDeAddon(texto) {
    const achado = /(https?|stremio):\/\/([^\s"'<>#]+)/i.exec(textoDe(texto));
    if (achado) {
        const [, esquema, resto] = achado;
        const [caminho, ...consulta] = resto.split('?');
        const noAparelho = /^(127\.0\.0\.1|localhost|\[::1\])(?=[:/]|$)/i.test(resto) && !/^https$/i.test(esquema);
        const base = caminho.replace(/(\/(manifest\.json|configure))?\/*$/i, '');
        const url = `${noAparelho ? 'http' : 'https'}://${base}/manifest.json${consulta.length ? `?${consulta.join('?')}` : ''}`;
        if (lerUrl(url)) return url;
    }
    throw new Error('Isso não parece o link do addon. Ele começa com https:// ou stremio://');
}

// recurso(manifesto, 'stream', 'movie', 'tt1') ou, com dados extras no fim, { filename: 'x' }
export function recurso(manifesto, ...trechos) {
    const extra = typeof trechos[trechos.length - 1] === 'object' ? Object.entries(trechos.pop()).filter(([, v]) => v) : [];
    const caminho = trechos.map(encodeURIComponent);
    if (extra.length) caminho.push(extra.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'));
    return manifesto.replace('/manifest.json', () => `/${caminho.join('/')}.json`);
}

/* ------------------------------------------------- link com os addons -- */

// Os endereços dos addons viajam dentro do link instalado no Stremio. Assim valem em
// todos os aparelhos da conta, sem que este site precise guardar nada.
export function empacotar(fontes) {
    if (!fontes.length) return '';
    const curtos = fontes.map((f) => f.replace(/^https:\/\//, '').replace(/\/manifest\.json$/, ''));
    const binario = Array.from(new TextEncoder().encode(curtos.join('\n')), (b) => String.fromCharCode(b)).join('');
    return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function desempacotar(config) {
    let linhas;
    try {
        const binario = atob(String(config || '').replace(/-/g, '+').replace(/_/g, '/'));
        linhas = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binario, (c) => c.charCodeAt(0))).split('\n');
    } catch (e) {
        return [];
    }
    const fontes = [];
    for (const linha of linhas.filter(Boolean)) {
        const comEsquema = /^[a-z][\w+.-]*:\/\//i.test(linha);
        if (comEsquema && !/^https?:/i.test(linha)) continue;
        try {
            fontes.push(enderecoDeAddon(comEsquema ? linha : `https://${linha}`));
        } catch (e) { /* endereço que não existe */ }
    }
    return [...new Set(fontes)].slice(0, 20);
}

// O que o endereço da página pede: ajustar o addon ou baixar um título.
export function lerRota({ pathname, hash }) {
    const [inicio, tipo, id, config] = hash.split('/');
    try {
        if (inicio === '#' && tipo && id) return { tela: 'baixar', tipo: decodeURIComponent(tipo), id: decodeURIComponent(id), fontes: desempacotar(config) };
    } catch (e) { /* endereço com codificação quebrada: mostra os ajustes */ }
    const m = /^\/([\w-]+)\/configure$/.exec(pathname);
    return { tela: 'ajustes', fontes: desempacotar(m && m[1]) };
}

export function linksDoAddon(endereco, fontes) {
    const config = empacotar(fontes);
    const https = `${endereco}${config && `/${config}`}/manifest.json`;
    return { https, stremio: https.replace(/^https?:/, 'stremio:') };
}

/* -------------------------------------------------------------- nomes -- */

const VIDEO = 'mkv|mp4|m4v|webm|avi|mov|wmv|flv|m2ts|ts|mpe?g|ogv|3gp';
const VIDEO_NO_FIM = new RegExp(`\\.(${VIDEO})$`, 'i');
const VIDEO_NO_TEXTO = new RegExp(`\\.(${VIDEO})(?![\\w.])`, 'i');

const doisDigitos = (n) => String(n).padStart(2, '0');
const tamanhoEmBytes = (texto) => new TextEncoder().encode(texto).length;

// Vira nome válido em Android, Windows, Mac e Linux, sem separadores de pasta.
function nomeSeguro(texto) {
    const limpo = String(texto)
        .replace(/\s*:\s*/g, ' - ')
        .replace(/[/\\|]/g, '-')
        .replace(/[<>"?*\u0000-\u001f\u007f]/g, '')
        .replace(/\.{2,}/g, '.')
        .replace(/\s+/g, ' ')
        .replace(/^[\s.-]+/, '');
    const letras = Array.from(limpo).slice(0, 120);
    while (tamanhoEmBytes(letras.join('')) > 200) letras.pop(); // os sistemas aceitam até 255 bytes por nome
    return letras.join('').replace(/[\s.]+$/, '') || 'video';
}

// "tt1:2:3" (temporada e episódio) ou "kitsu:7442:3" (só o episódio)
export function episodioDe(id) {
    const m = /^(tt\d+|[a-z_-]+:[^:]+)((?::\d+){1,2})$/i.exec(id);
    if (!m) return null;
    const numeros = m[2].slice(1).split(':').map(Number);
    return { serie: m[1], temporada: numeros.length > 1 ? numeros[0] : 1, episodio: numeros[numeros.length - 1] };
}

// { titulo e detalhe: o que a pessoa lê; base: nome do arquivo, sem extensão }
export function darNome(id, meta, arquivo) {
    const nome = textoDe(meta && meta.name);
    if (!nome) {
        const titulo = textoDe(arquivo).replace(VIDEO_NO_FIM, '') || id;
        return { titulo, detalhe: '', base: nomeSeguro(titulo) };
    }
    const ep = episodioDe(id);
    if (!ep) {
        const ano = /\d{4}/.exec(meta.year || meta.releaseInfo);
        const titulo = `${nome}${ano ? ` (${ano[0]})` : ''}`;
        return { titulo, detalhe: '', base: nomeSeguro(titulo) };
    }
    const dados = objetosDe(meta.videos).find((v) => v.id === id || (v.season === ep.temporada && (v.episode || v.number) === ep.episodio)) || {};
    const doEpisodio = textoDe(dados.name) || textoDe(dados.title);
    return {
        titulo: nome,
        detalhe: `Temporada ${ep.temporada}, episódio ${ep.episodio}${doEpisodio && `: ${doEpisodio}`}`,
        base: nomeSeguro(`${nome} - S${doisDigitos(ep.temporada)}E${doisDigitos(ep.episodio)}${doEpisodio && ` - ${doEpisodio}`}`),
    };
}

/* ------------------------------------------------------------ versões -- */

const MOTIVOS = {
    partes: ['vem em partes', 'vêm em partes'],
    youtube: ['está no YouTube', 'estão no YouTube'],
    site: ['abre em outro site', 'abrem em outro site'],
    compactado: ['vem compactada', 'vêm compactadas'],
    vazio: ['veio sem endereço', 'vieram sem endereço'],
};

export const enderecoWeb = (texto) => {
    const u = lerUrl(textoDe(texto));
    return u && /^https?:$/.test(u.protocol) ? u : null;
};

// Torrents chegam prontos ou como link magnet.
function torrentDe(stream) {
    let { infoHash, fileIdx } = stream;
    let fontes = textosDe(stream.sources);
    let nome = '';
    if (/^magnet:/i.test(textoDe(stream.url))) {
        const dados = lerUrl(stream.url).searchParams;
        infoHash = (/^urn:btih:(.+)$/i.exec(dados.get('xt')) || [])[1];
        fontes = fontes.concat(dados.getAll('tr').map((t) => `tracker:${t}`));
        nome = dados.get('dn') || '';
    }
    if (!/^[0-9a-f]{40}$/i.test(textoDe(infoHash))) return null;
    return { infoHash: infoHash.toLowerCase(), fileIdx: Number.isInteger(fileIdx) && fileIdx >= 0 ? fileIdx : -1, fontes, nome };
}

function tipoDeRecusa(stream) {
    if (torrentDe(stream)) return null;
    const u = enderecoWeb(stream.url);
    if (u) return /\.(m3u8?|mpd)$/i.test(u.pathname) ? 'partes' : null;
    if (stream.ytId) return 'youtube';
    if (stream.externalUrl || stream.playerFrameUrl) return 'site';
    return Object.keys(stream).some((k) => /^(rar|zip|7zip|tgz|tar|nzb)Urls?$/.test(k)) ? 'compactado' : 'vazio';
}

export function motivoParaNaoBaixar(stream) {
    const tipo = tipoDeRecusa(stream);
    return tipo && MOTIVOS[tipo][0];
}

const listar = (itens) => (itens.length > 1 ? `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}` : itens.join(''));

// Uma frase sobre as versões que não aparecem na lista, ou '' se todas servem.
export function explicarRecusadas(streams) {
    const contagem = {};
    for (const tipo of streams.map(tipoDeRecusa).filter(Boolean)) contagem[tipo] = (contagem[tipo] || 0) + 1;
    const partes = Object.entries(contagem).map(([tipo, n]) => `${n} ${MOTIVOS[tipo][n > 1 ? 1 : 0]}`);
    const total = Object.values(contagem).reduce((a, b) => a + b, 0);
    if (!total) return '';
    return total === 1
        ? `Uma versão ficou de fora porque ${partes[0].slice(2)}, e o navegador não consegue salvar.`
        : `${total} versões ficaram de fora porque o navegador não consegue salvar: ${listar(partes)}.`;
}

export function descreverVersao(stream) {
    const linhas = (t) => textoDe(t).split('\n').map((l) => l.trim()).filter(Boolean);
    const nome = linhas(stream.name).join(' ');
    const texto = linhas(stream.description || stream.title).join('\n');
    return { nome: nome || (texto ? '' : 'Vídeo sem descrição'), texto };
}

/* ------------------------------------------------- ficha do arquivo -- */

const decodificarTrecho = (t) => { try { return decodeURIComponent(t); } catch (e) { return t; } };

// ".mkv", ou '' se nada disser o tipo do vídeo.
function extensaoDe(stream, medida) {
    const torrent = torrentDe(stream);
    const u = enderecoWeb(stream.url);
    for (const nome of [(stream.behaviorHints || {}).filename, torrent && torrent.nome, u && decodificarTrecho(u.pathname)]) {
        const m = VIDEO_NO_FIM.exec(textoDe(nome));
        if (m) return m[0].toLowerCase();
    }
    const m = VIDEO_NO_TEXTO.exec(textoDe(stream.description) || textoDe(stream.title));
    if (m) return m[0].toLowerCase();
    return medida && medida.extensao ? `.${medida.extensao}` : '';
}

const APELIDOS = { '8k': '8K', '4k': '4K', uhd: '4K', '2k': '1440p', qhd: '1440p', fhd: '1080p', fullhd: '1080p' };
const LARGURAS = [[7000, '8K'], [3200, '4K'], [2300, '1440p'], [1700, '1080p'], [1100, '720p'], [600, '480p']];

function resolucaoEm(texto) {
    const linhas = /(?:^|\D)(\d{3,4})[pi](?![a-z0-9])/i.exec(texto);
    if (linhas && linhas[1] >= 144 && linhas[1] <= 4320) return { 4320: '8K', 2160: '4K' }[linhas[1]] || `${linhas[1]}p`;
    const medida = /(?:^|\D)(\d{3,4})\s?[x×]\s?(\d{3,4})(?!\d)/i.exec(texto);
    if (medida && medida[1] / medida[2] >= 1 && medida[1] / medida[2] < 3) { // "2024 x264" não é medida de tela
        const faixa = LARGURAS.find(([minimo]) => medida[1] >= minimo);
        if (faixa) return faixa[1];
    }
    const apelido = /(?:^|[^a-z0-9])(8k|4k|uhd|2k|qhd|fhd|full\s?hd)(?![a-z0-9])/i.exec(texto);
    return apelido ? APELIDOS[apelido[1].toLowerCase().replace(/\s/, '')] : '';
}

function escreverTamanho(numero, unidade) {
    const casas = numero >= 100 ? 0 : numero >= 10 ? 1 : 2;
    return `${numero.toLocaleString('pt-BR', { maximumFractionDigits: casas })} ${unidade}`;
}

// O disquete é como os addons marcam o tamanho do arquivo; sem ele, vale o primeiro tamanho que aparecer.
function tamanhoEm(texto) {
    const numero = '(\\d+(?:[.,]\\d+)?)\\s?([KMGT])i?B(?![a-z]|\\s?/)';
    const m = new RegExp(`💾\\s*${numero}`, 'iu').exec(texto) || new RegExp(numero, 'iu').exec(texto);
    return m ? escreverTamanho(Number(m[1].replace(',', '.')), `${m[2].toUpperCase()}B`) : '';
}

function tamanhoDeBytes(bytes) {
    const unidades = ['KB', 'MB', 'GB', 'TB']; // de 1024 em 1024, como o Chrome mostra os downloads
    let valor = bytes / 1024;
    while (valor >= 1024 && unidades.length > 1) {
        valor /= 1024;
        unidades.shift();
    }
    return escreverTamanho(valor, unidades[0]);
}

// { resolucao, tamanho, extensao } prontos para mostrar; '' no que não se sabe.
// `medida` é o que o próprio site do vídeo respondeu (ver api/medir.js), quando o addon não informou.
export function fichaDoArquivo(stream, medida) {
    const dicas = stream.behaviorHints || {};
    const nome = textoDe(stream.name);
    const u = enderecoWeb(stream.url);
    const torrent = torrentDe(stream);
    const textos = [nome, textoDe(dicas.filename), textoDe(stream.description) || textoDe(stream.title), torrent ? torrent.nome : u ? decodificarTrecho(u.pathname) : ''];
    const primeiro = (achar) => textos.reduce((achado, texto) => achado || achar(texto), '');
    const generica = /(?:^|\s)([HS]D)(?=\s|$)/i.exec(nome); // só no nome: "DTS-HD" no texto é áudio
    const bytes = (medida && medida.tamanho) || (Number.isInteger(dicas.videoSize) ? dicas.videoSize : 0);
    return {
        resolucao: primeiro(resolucaoEm) || (generica ? generica[1].toUpperCase() : ''),
        tamanho: bytes > 0 ? tamanhoDeBytes(bytes) : tamanhoEm(textos[2]) || primeiro(tamanhoEm),
        extensao: extensaoDe(stream, medida).slice(1).toUpperCase(),
    };
}

// Só link direto dá para medir de longe. O tamanho de um torrent aparece quando o download começa.
export function daParaMedir(stream) {
    if (torrentDe(stream) || !enderecoWeb(stream.url)) return false;
    const { tamanho, extensao } = fichaDoArquivo(stream);
    return !tamanho || !extensao;
}

const naoInformados = (falta) => `${listar(falta)} não informad${falta.includes('tamanho') ? 'o' : 'a'}${falta.length > 1 ? 's' : ''}`;

export function faltaNaFicha({ resolucao, tamanho, extensao }, stream = {}) {
    const doVideo = resolucao ? [] : ['resolução'];
    const doArquivo = [[tamanho, 'tamanho'], [extensao, 'extensão']].filter(([valor]) => !valor).map(([, rotulo]) => rotulo);
    if (torrentDe(stream) && doArquivo.length) {
        const depois = `${listar(doArquivo)} aparece${doArquivo.length > 1 ? 'm' : ''} ao começar a baixar`;
        return doVideo.length ? `${naoInformados(doVideo)}; ${depois}` : depois;
    }
    const falta = [...doVideo, ...doArquivo];
    return falta.length ? naoInformados(falta) : '';
}

// O nome da versão costuma ser só "Addon 1080p", o que a página já mostra em outro lugar.
export function nomeSemRepeticao(nome, addon) {
    const resto = nome.toLowerCase().replace(addon.toLowerCase(), '').trim();
    return /[\p{L}\p{N}]/u.test(resto.replace(/^(\d{3,4}[pi]|[248]k|uhd|fhd|full\s?hd|[hs]d)$/, '')) ? nome : '';
}

/* ------------------------------------------------------ link do vídeo -- */

const cinco987 = (texto) => encodeURIComponent(texto).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// O cabeçalho que faz o navegador salvar com o nome escolhido, em vez de tocar o vídeo.
function salvarComo(nome) {
    const simples = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]|["\\%]/g, '_');
    return `Content-Disposition:attachment; filename="${simples}"; filename*=UTF-8''${cinco987(nome)}`;
}

// O servidor do Stremio busca `destino` + `caminho` e devolve com os cabeçalhos pedidos.
// Ele decodifica as opções duas vezes. Antes da versão 4.24.0, só aceitava destinos https.
function peloServidor({ destino, caminho, busca = '', cabecalhos = [], nome }) {
    const opcoes = [['d', destino], ...cabecalhos.map((c) => ['h', c]), ['r', salvarComo(nome)]];
    const trecho = encodeURIComponent(opcoes.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'));
    return `${SERVIDOR}/proxy/${trecho}${caminho}${busca}`;
}

// Num pacote de temporada em que o addon não disse qual é o arquivo, o servidor pegaria o maior.
function regrasDoEpisodio({ temporada, episodio }) {
    const fim = `0*${episodio}(?!\\d).*\\.(?:${VIDEO})$`;
    return [`/(?:^|[^a-z0-9])s0*${temporada}[\\s._-]*e${fim}/i`, `/(?:^|[^a-z0-9])0*${temporada}x${fim}/i`];
}

// O nome do arquivo dentro do torrent, se o addon o informar.
function nomeNoTorrent(stream, torrent) {
    const linhas = (textoDe(stream.description) || textoDe(stream.title)).split('\n');
    const candidatos = [textoDe((stream.behaviorHints || {}).filename), ...linhas, torrent.nome];
    const nomes = candidatos.map((t) => t.trim().split(/[\\/]/).pop().replace(/^[^\p{L}\p{N}[(]+/u, ''));
    return nomes.find((n) => VIDEO_NO_FIM.test(n)) || '';
}

/*
 * { href: link que faz o navegador salvar o vídeo,
 *   arquivo: o nome com que ele vai chegar, ou '' se só o torrent sabe,
 *   base: esse nome sem extensão, para a legenda ficar igual,
 *   alternativa: o endereço do próprio site do vídeo, para quando o Stremio não conseguir buscar }
 */
export function montarVideo(stream, nomeBase, episodio, medida) {
    const dicas = stream.behaviorHints || {};
    const torrent = torrentDe(stream);

    if (torrent) {
        // Endereço simples: o repasse deixaria escolher o nome, mas só funciona da 4.24.0 em diante.
        const consulta = [['download', '1'], ...torrent.fontes.map((t) => ['tr', t])];
        const filtros = textosDe(stream.fileMustInclude);
        for (const f of filtros.length || torrent.fileIdx >= 0 || !episodio ? filtros : regrasDoEpisodio(episodio)) consulta.push(['f', f]);
        const arquivo = nomeNoTorrent(stream, torrent);
        return {
            arquivo,
            base: arquivo.replace(VIDEO_NO_FIM, '') || nomeBase,
            href: `${SERVIDOR}/${torrent.infoHash}/${torrent.fileIdx}?${consulta.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`,
            alternativa: '',
        };
    }

    const u = new URL(stream.url);
    const { request } = dicas.proxyHeaders || {};
    const cabecalhos = request && typeof request === 'object' ? Object.entries(request).map(([k, v]) => `${k}:${v}`) : [];
    const senha = u.username && `${u.username}${u.password && `:${u.password}`}@`;
    const arquivo = nomeBase + (extensaoDe(stream, medida) || '.mp4');
    return {
        arquivo,
        base: nomeBase,
        href: peloServidor({
            destino: `${u.protocol}//${senha}${u.host}`,
            caminho: u.pathname.replace(/%/g, '%25'), // o servidor decodifica o caminho uma vez; assim ele chega igual ao site
            busca: u.search,
            cabecalhos,
            nome: arquivo,
        }),
        alternativa: u.href,
    };
}

/* ----------------------------------------------------------- legendas -- */

export const IDIOMAS = {
    'pt-BR': { nome: 'Português (Brasil)', codigos: ['pob', 'pb', 'ptbr', 'portuguesebr', 'portuguesebrazil', 'portuguesebrazilian', 'brazilianportuguese', 'brazilian', 'portuguesbrasil'] },
    'pt-PT': { nome: 'Português (Portugal)', codigos: ['por', 'pt', 'ptpt', 'portuguese', 'portugues', 'portugueseportugal', 'europeanportuguese'] },
    en: { nome: 'Inglês', codigos: ['eng', 'en', 'enus', 'engb', 'english'] },
    es: { nome: 'Espanhol', codigos: ['spa', 'spl', 'spn', 'es', 'esla', 'esmx', 'eses', 'spanish', 'latinspanish', 'espanol'] },
    fr: { nome: 'Francês', codigos: ['fre', 'fra', 'fr', 'french', 'francais'] },
    it: { nome: 'Italiano', codigos: ['ita', 'it', 'italian', 'italiano'] },
    de: { nome: 'Alemão', codigos: ['ger', 'deu', 'de', 'german', 'deutsch'] },
    ja: { nome: 'Japonês', codigos: ['jpn', 'ja', 'japanese'] },
};
const ORDEM = Object.keys(IDIOMAS);

function idiomaDe(escrito) {
    const codigo = textoDe(escrito).normalize('NFD').toLowerCase().replace(/[^a-z]/g, '');
    return ORDEM.find((i) => IDIOMAS[i].codigos.includes(codigo));
}

// De 0 a 1: quanto dois nomes de versão ("Filme.2020.BluRay-GRUPO") têm em comum.
function semelhanca(a, b) {
    const [pa, pb] = [a, b].map((t) => new Set(textoDe(t).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)));
    const iguais = [...pa].filter((p) => pb.has(p)).length;
    return iguais / (pa.size + pb.size - iguais || 1);
}

// Opções para o menu, agrupadas por idioma; em cada um, a que mais combina com a versão vem antes.
export function listarLegendas(entradas, arquivo) {
    const vistas = new Set();
    const legendas = [];
    for (const l of objetosDe(entradas)) {
        const idioma = idiomaDe(l.lang);
        if (!idioma || !enderecoWeb(l.url) || vistas.has(l.url)) continue;
        vistas.add(l.url);
        const versao = [l.movieReleaseName, l.subtitleFileName, l.label].find((t) => textoDe(t));
        legendas.push({ idioma, url: l.url, propria: Boolean(l.propria), parecida: semelhanca(versao, arquivo) });
    }
    legendas.sort((a, b) => ORDEM.indexOf(a.idioma) - ORDEM.indexOf(b.idioma) || b.propria - a.propria || b.parecida - a.parecida);
    const contagem = {};
    for (const l of legendas) {
        l.numero = contagem[l.idioma] = (contagem[l.idioma] || 0) + 1;
        l.rotulo = IDIOMAS[l.idioma].nome + (l.numero > 1 ? `, opção ${l.numero}` : '');
    }
    return legendas.filter((l) => l.numero <= 8);
}

// Posição da legenda que já vem escolhida; -1 é "sem legenda".
export function escolherLegenda(lista, preferido) {
    const aceitos = { 'pt-BR': ['pt-BR', 'pt-PT'], 'pt-PT': ['pt-PT', 'pt-BR'] }[preferido] || [preferido];
    for (const idioma of aceitos) {
        const i = lista.findIndex((l) => l.idioma === idioma);
        if (i >= 0) return i;
    }
    return -1;
}

function decodificar(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
        return new TextDecoder('windows-1252').decode(bytes);
    }
}

function vttParaSrt(vtt) {
    const tempo = (t) => (t.split(':').length < 3 ? `00:${t}` : t).split(':').map((p) => p.padStart(2, '0')).join(':').replace('.', ',');
    const blocos = [];
    for (const bloco of vtt.split(/\n{2,}/)) {
        const linhas = bloco.split('\n');
        const i = linhas.findIndex((l) => l.includes('-->'));
        const m = i >= 0 && /^\s*([\d:.]+)\s+-->\s+([\d:.]+)/.exec(linhas[i]);
        if (!m) continue;
        const fala = linhas.slice(i + 1).join('\n')
            .replace(/<(?!\/?[biu]>)[^>]*>/gi, '')
            .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
            .trim();
        if (fala) blocos.push(`${blocos.length + 1}\n${tempo(m[1])} --> ${tempo(m[2])}\n${fala}\n`);
    }
    return blocos.join('\n');
}

// { ext, texto } pronto para salvar em UTF-8, ou null se o conteúdo não for uma legenda.
export function prepararLegenda(bytes) {
    const texto = decodificar(bytes).replace(/\r\n?/g, '\n');
    if (/^\s*WEBVTT/.test(texto)) {
        const srt = vttParaSrt(texto);
        return srt ? { ext: '.srt', texto: srt } : null;
    }
    if (/^\s*\[Script Info\]/i.test(texto)) return { ext: '.ass', texto };
    if (/^\s*\d+:\d{2}:\d{2}[,.]\d{1,3}\s*-->/m.test(texto)) return { ext: '.srt', texto };
    return null;
}
