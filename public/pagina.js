import {
    DADOS, DOMINIO_PUBLICO, IDIOMAS, LEGENDAS, darNome, descreverVersao, enderecoDeAddon, enderecoWeb, episodioDe, escolherLegenda,
    explicarRecusadas, faltaNaFicha, fichaDoArquivo, lerRota, linksDoAddon, listarLegendas, montarVideo, motivoParaNaoBaixar,
    nomeSemRepeticao, objetosDe, prepararLegenda, recurso, textoDe,
} from './nucleo.js';

const PROPRIO = 'online.baixar-com-legenda'; // o id que está no manifesto, em api/addon.js
const DE_INICIO = 15; // versões à vista por addon
const ANTES = 'Deixe o Stremio aberto até terminar. Se abrir uma aba em branco, espere: ela some sozinha.';
const DEPOIS = 'Pedido feito. Em torrents, pode levar um minuto para começar. Deixe o Stremio aberto até terminar.';

const $ = (id) => document.getElementById(id);
const escrever = (el, texto) => { if (el.textContent !== texto) el.textContent = texto; };
function criar(tag, texto, classe) {
    const el = document.createElement(tag);
    if (texto) el.textContent = texto;
    if (classe) el.className = classe;
    return el;
}
// Nomes de arquivo quebram de linha depois de um ponto ou traço, não no meio de uma palavra.
function criarQuebravel(tag, texto) {
    const el = criar(tag);
    for (const trecho of texto.split(/([._-]+)/)) {
        el.append(trecho);
        if (/^[._-]/.test(trecho)) el.append(criar('wbr'));
    }
    return el;
}
function botao(texto, aoClicar) {
    const b = criar('button', texto, 'discreto');
    b.type = 'button';
    b.addEventListener('click', aoClicar);
    return b;
}

/* ---- memória deste navegador: conveniência, a página funciona sem ela ---- */
function lembrar(chave) {
    try { return JSON.parse(localStorage.getItem(`baixar.${chave}`)); } catch (e) { return null; }
}
function guardar(chave, valor) {
    try { localStorage.setItem(`baixar.${chave}`, JSON.stringify(valor)); } catch (e) { /* navegação privada */ }
}
function fontesGuardadas() {
    return (Array.isArray(lembrar('fontes')) ? lembrar('fontes') : []).filter((f) => textoDe(f));
}

/* ---- rede ---- */
async function ler(url, como = 'json') {
    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), 20000);
    try {
        const r = await fetch(url, { signal: controle.signal });
        if (!r.ok) throw new Error(`resposta ${r.status}`);
        return await r[como]();
    } finally {
        clearTimeout(relogio);
    }
}

// O que cada addon é e o que oferece, segundo o manifesto dele.
const conhecidos = new Map();
function conhecer(url) {
    if (!conhecidos.has(url)) {
        const pedido = ler(url).then((m) => {
            const recursos = (Array.isArray(m.resources) ? m.resources : []).map((r) => (r && r.name) || r);
            return { id: m.id, nome: textoDe(m.name) || new URL(url).host, videos: recursos.includes('stream'), legendas: recursos.includes('subtitles') };
        });
        pedido.catch(() => conhecidos.delete(url)); // da próxima vez, tenta de novo
        conhecidos.set(url, pedido);
    }
    return conhecidos.get(url);
}

/* ------------------------------------------------- addons da pessoa -- */

let fontes = [];
let endereco = location.origin;
let visita = null; // o título aberto, quando a página está em modo de baixar

function mostrarFontes() {
    $('fontes').replaceChildren(...fontes.map((url) => {
        const li = criar('li');
        const nome = criar('span', new URL(url).host);
        const remover = botao('Remover', () => {
            fontes = fontes.filter((f) => f !== url);
            guardar('fontes', fontes);
            mostrarFontes();
        });
        conhecer(url).then((info) => {
            escrever(nome, info.nome);
            remover.setAttribute('aria-label', `Remover ${info.nome}`);
        }, () => {});
        li.append(nome, remover);
        return li;
    }));
    const { https, stremio } = linksDoAddon(endereco, fontes);
    escrever($('link'), https);
    $('instalar').href = stremio;
    $('aviso-chave').hidden = !fontes.length;
}

$('form-fonte').addEventListener('submit', async (e) => {
    e.preventDefault();
    const resposta = $('resposta-fonte');
    const responder = (texto, classe = '') => { resposta.className = `resposta ${classe}`; resposta.textContent = texto; };
    responder('Abrindo o addon…');
    $('adicionar').disabled = true;
    try {
        const url = enderecoDeAddon($('fonte').value);
        const info = await conhecer(url).catch(() => { throw new Error('Esse addon não respondeu. Confira se o link veio inteiro.'); });
        if (info.id === PROPRIO) throw new Error('Esse é o próprio Baixar. Cole o link do addon de onde vêm seus vídeos.');
        if (!info.videos && !info.legendas) throw new Error(`${info.nome} não oferece vídeos nem legendas.`);
        const nova = !fontes.includes(url);
        if (nova) fontes = [...fontes, url];
        guardar('fontes', fontes);
        mostrarFontes();
        $('fonte').value = '';
        responder(`${info.nome} adicionado.`);
        if (visita && nova) visita.incluir(url);
    } catch (erro) {
        responder(erro.message, 'erro');
    }
    $('adicionar').disabled = false;
});

$('copiar').addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText($('link').textContent);
        escrever($('copiar'), 'Copiado');
        setTimeout(() => escrever($('copiar'), 'Copiar link'), 2000);
    } catch (e) {
        getSelection().selectAllChildren($('link')); // sem permissão para copiar: deixa selecionado
    }
});

/* ------------------------------------------------------ baixar título -- */

function abrirTitulo({ tipo, id, fontes: doLink }) {
    const episodio = episodioDe(id);
    const consultadas = new Set();
    const recusadas = [];
    const buscasDeLegenda = new Map();
    let pendentes = 0;
    let meta = null;
    let stream = null; // versão escolhida
    let video = null; // { href, arquivo, base, alternativa }
    let legendas = [];
    let posicao = -1; // legenda escolhida
    let listagem = Promise.resolve();
    let arquivo = Promise.resolve(null); // a legenda escolhida, já convertida

    const atual = () => visita === esta;
    const nomeDaVersao = () => textoDe((stream.behaviorHints || {}).filename) || descreverVersao(stream).texto.split('\n')[0];

    /* ---- o que é ---- */
    async function identificar() {
        const serie = episodio ? episodio.serie : id;
        if (/^tt\d+$/.test(serie)) meta = await ler(recurso(DADOS, 'meta', episodio ? 'series' : tipo, serie)).then((r) => r.meta, () => null);
        if (!atual()) return;
        const { titulo, detalhe } = darNome(id, meta);
        const conhecido = Boolean(meta && textoDe(meta.name));
        escrever($('titulo'), conhecido ? titulo : 'Baixar vídeo');
        escrever($('detalhe'), detalhe);
        document.title = conhecido ? `Baixar ${titulo}` : 'Baixar vídeo';
        const fundo = conhecido && enderecoWeb(meta.background);
        if (fundo) $('tela').style.setProperty('--fundo', `url(${JSON.stringify(fundo.href)})`);
        if (stream) montar();
    }

    /* ---- versões ---- */
    function mostrarProcura() {
        const achou = $('versoes').querySelector('li');
        const minhas = [...consultadas].filter((f) => f !== DOMINIO_PUBLICO);
        let texto = '';
        if (!achou) {
            if (!minhas.length) texto = 'Falta dizer de onde vêm seus vídeos.';
            else if (pendentes) texto = 'Procurando nos seus addons…';
            else if (!$('versoes').querySelector('.falha')) texto = 'Nenhuma versão encontrada nos seus addons.';
        }
        escrever($('procura'), texto);
        $('titulo-versoes').hidden = !achou;
        escrever($('titulo-fontes'), minhas.length ? 'Faltou algum addon?' : 'Adicione o addon que você usa para assistir');
        escrever($('recusadas'), explicarRecusadas(recusadas));
        $('versoes').classList.toggle('varias', $('versoes').querySelectorAll('ul').length > 1);
    }

    // Em destaque, o que ajuda a escolher: resolução, tamanho e extensão. Embaixo, o texto do addon.
    function linhaDaVersao(s, addon) {
        const li = criar('li');
        const rotulo = criar('label');
        const marca = criar('input');
        marca.type = 'radio';
        marca.name = 'versao';
        marca.addEventListener('change', () => escolher(s));
        const { nome, texto } = descreverVersao(s);
        const dados = fichaDoArquivo(s);
        const ficha = criar('span', '', 'ficha');
        for (const campo of ['resolucao', 'tamanho', 'extensao']) if (dados[campo]) ficha.append(criar('b', dados[campo], campo));
        const temFicha = ficha.childElementCount > 0;
        if (!temFicha) ficha.append(criar('b', nome || 'Vídeo'));
        const falta = faltaNaFicha(dados);
        if (falta) ficha.append(criar('span', falta, 'falta'));
        const resto = [temFicha ? nomeSemRepeticao(nome, addon) : '', texto].filter(Boolean).join('\n');
        const corpo = criar('span', '', 'corpo');
        corpo.append(ficha);
        if (resto) corpo.append(criarQuebravel('small', resto));
        rotulo.append(marca, corpo);
        li.append(rotulo);
        return li;
    }

    async function consultar(url, grupo) {
        pendentes += 1;
        grupo.replaceChildren();
        mostrarProcura();
        const [manifesto, resposta] = await Promise.allSettled([conhecer(url), ler(recurso(url, 'stream', tipo, id))]);
        if (!atual()) return;
        pendentes -= 1;
        const info = manifesto.value;
        const nome = info ? info.nome : new URL(url).host;
        if (resposta.status === 'fulfilled') {
            const streams = objetosDe((resposta.value || {}).streams);
            const boas = streams.filter((s) => !motivoParaNaoBaixar(s));
            if (url !== DOMINIO_PUBLICO) recusadas.push(...streams.filter(motivoParaNaoBaixar));
            if (boas.length) mostrarVersoes(grupo, nome, boas);
        } else if (url !== DOMINIO_PUBLICO && (!info || info.videos)) {
            const aviso = criar('p', `${nome} não respondeu. `, 'falha');
            aviso.append(botao('Tentar de novo', () => consultar(url, grupo)));
            grupo.append(aviso);
        }
        mostrarProcura();
    }

    function mostrarVersoes(grupo, nome, streams) {
        const ul = criar('ul');
        ul.append(...streams.map((s) => linhaDaVersao(s, nome)));
        const resto = [...ul.children].slice(DE_INICIO);
        resto.forEach((li) => { li.hidden = true; });
        grupo.append(criar('h3', nome), ul);
        if (resto.length) {
            const mais = botao(`Mostrar mais ${resto.length}`, () => {
                resto.forEach((li) => { li.hidden = false; });
                mais.remove();
                resto[0].querySelector('input').focus();
            });
            grupo.append(mais);
        }
        if (!stream) {
            ul.querySelector('input').checked = true;
            escolher(streams[0]);
        }
    }

    function incluir(url) {
        if (consultadas.has(url)) return;
        consultadas.add(url);
        buscasDeLegenda.clear();
        const grupo = criar('div');
        $('versoes').append(grupo);
        consultar(url, grupo);
        if (stream) procurarLegendas();
    }

    function escolher(s) {
        stream = s;
        $('barra').hidden = false;
        escrever($('andamento'), ANTES);
        $('ajuda').hidden = true;
        montar();
        procurarLegendas();
    }

    function montar() {
        const { base } = darNome(id, meta, nomeDaVersao());
        video = montarVideo(stream, base, episodio);
        $('baixar').href = video.href;
        $('alternativa').href = video.alternativa;
        escrever($('arquivo'), video.arquivo);
        escrever($('tamanho'), fichaDoArquivo(stream).tamanho);
    }

    /* ---- legendas ---- */
    function buscarLegendas() {
        // Quando o addon informa a "impressão digital" do vídeo, a busca acha legendas já sincronizadas.
        const { videoHash, videoSize, filename } = stream.behaviorHints || {};
        const extra = textoDe(videoHash) ? { videoHash, videoSize, filename } : {};
        const chave = JSON.stringify(extra);
        if (!buscasDeLegenda.has(chave)) {
            buscasDeLegenda.set(chave, Promise.all([LEGENDAS, ...consultadas].map(async (url) => {
                try {
                    if (url !== LEGENDAS && !(await conhecer(url)).legendas) return [];
                    return objetosDe((await ler(recurso(url, 'subtitles', tipo, id, extra))).subtitles);
                } catch (e) {
                    return []; // um addon de legendas fora do ar não impede os outros
                }
            })).then((listas) => listas.flat()));
        }
        return buscasDeLegenda.get(chave);
    }

    const preferido = () => textoDe(lembrar('idioma')) || 'pt-BR';

    function procurarLegendas() {
        const s = stream;
        const desligada = preferido() === 'nenhuma';
        legendas = [];
        posicao = -1;
        arquivo = Promise.resolve(null);
        $('legenda').replaceChildren(new Option('Procurando…', ''));
        $('legenda').disabled = true;
        $('so-legenda').hidden = true;
        escrever($('aviso-legenda'), '');
        escrever($('baixar'), desligada ? 'Baixar só o vídeo' : 'Baixar vídeo e legenda');
        listagem = buscarLegendas().then((entradas) => {
            if (!atual() || stream !== s) return;
            const proprias = objetosDe(s.subtitles).map((l) => ({ ...l, propria: true }));
            legendas = listarLegendas([...proprias, ...entradas], nomeDaVersao());
            $('legenda').replaceChildren(new Option('Sem legenda', ''), ...legendas.map((l, i) => new Option(l.rotulo, String(i))));
            $('legenda').disabled = false;
            usarLegenda(escolherLegenda(legendas, preferido()));
            if (posicao < 0 && !desligada) avisarFalta(preferido());
        });
    }

    function avisarFalta(idioma) {
        const nome = idioma.startsWith('pt') ? 'português' : (IDIOMAS[idioma] || { nome: 'seu idioma' }).nome.toLowerCase();
        escrever($('aviso-legenda'), `Não achei legenda em ${nome}.${legendas.length ? ' Há em outros idiomas.' : ''}`);
    }

    function usarLegenda(i) {
        posicao = i;
        $('legenda').value = i < 0 ? '' : String(i);
        $('so-legenda').hidden = i < 0;
        escrever($('aviso-legenda'), '');
        escrever($('baixar'), i < 0 ? 'Baixar só o vídeo' : 'Baixar vídeo e legenda');
        arquivo = i < 0 ? Promise.resolve(null) : obterLegenda(legendas[i]);
    }

    // Já traz o arquivo escolhido, para o toque salvar na hora. Se vier quebrado, usa o próximo do mesmo idioma.
    async function obterLegenda(l) {
        const pronta = await ler(l.url, 'arrayBuffer').then((b) => prepararLegenda(new Uint8Array(b)), () => null);
        if (pronta || legendas[posicao] !== l) return pronta;
        l.quebrada = true;
        $('legenda').options[posicao + 1].disabled = true;
        usarLegenda(legendas.findIndex((x) => x.idioma === l.idioma && !x.quebrada));
        if (posicao < 0) escrever($('aviso-legenda'), 'As legendas desse idioma não abriram. Escolha outra.');
        return arquivo;
    }

    async function salvarLegenda() {
        const { base } = video; // o nome que o vídeo está recebendo agora
        await listagem;
        const pronta = await arquivo;
        if (!pronta) return;
        const a = criar('a');
        a.href = URL.createObjectURL(new Blob([pronta.texto], { type: pronta.ext === '.srt' ? 'application/x-subrip' : 'application/octet-stream' }));
        a.download = base + pronta.ext;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }

    const esta = {
        incluir,
        salvarLegenda,
        usarLegenda(i) {
            guardar('idioma', i < 0 ? 'nenhuma' : legendas[i].idioma);
            usarLegenda(i);
        },
        iniciar() {
            identificar();
            [...doLink, ...fontes, DOMINIO_PUBLICO].forEach(incluir);
        },
    };
    return esta;
}

// O link abre em outra aba, que o navegador fecha quando o download começa. Assim o vídeo e a
// legenda são o primeiro download de cada aba, e ele não pergunta se pode baixar vários arquivos.
$('baixar').addEventListener('click', () => {
    visita.salvarLegenda();
    escrever($('andamento'), DEPOIS);
    $('ajuda').hidden = false;
});
$('so-legenda').addEventListener('click', () => visita.salvarLegenda());
$('legenda').addEventListener('change', () => visita.usarLegenda($('legenda').value === '' ? -1 : Number($('legenda').value)));

/* ------------------------------------------------------------- início -- */

function iniciar() {
    const rota = lerRota(location);
    const baixando = rota.tela === 'baixar';
    fontes = !baixando && rota.fontes.length ? rota.fontes : fontesGuardadas();
    $('versoes').replaceChildren();
    $('tela').classList.toggle('barras', !baixando);
    $('tela').style.removeProperty('--fundo');
    for (const [id, visivel] of [['passo-versoes', baixando], ['passo-instalar', !baixando], ['passo-usar', !baixando], ['barra', false], ['reinstalar', !baixando && /\/configure$/.test(location.pathname)]]) $(id).hidden = !visivel;
    escrever($('titulo'), baixando ? '' : 'Baixe do Stremio com a legenda junto');
    escrever($('detalhe'), '');
    escrever($('titulo-fontes'), '1. Diga de onde vêm seus vídeos');
    document.title = 'Baixar no Stremio';
    mostrarFontes();
    visita = baixando ? abrirTitulo(rota) : null;
    if (visita) visita.iniciar();
}

addEventListener('hashchange', () => { scrollTo(0, 0); iniciar(); });
iniciar();
ler('/endereco.json').then((r) => {
    endereco = r.endereco;
    mostrarFontes();
}, () => {});
