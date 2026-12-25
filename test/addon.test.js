import test from 'node:test';
import assert from 'node:assert/strict';
import addon from '../api/addon.js';

const pedir = async (caminho, host = 'baixar.exemplo') => {
    const r = await addon.fetch(new Request(`https://${host}${caminho}`));
    return { status: r.status, cabecalhos: r.headers, corpo: await r.json() };
};

test('o manifesto tem o que o Stremio exige para instalar', async () => {
    const { status, cabecalhos, corpo } = await pedir('/manifest.json');
    assert.equal(status, 200);
    assert.match(cabecalhos.get('content-type'), /application\/json/);
    assert.equal(cabecalhos.get('access-control-allow-origin'), '*');
    for (const campo of ['id', 'name', 'description']) assert.ok(corpo[campo], campo);
    assert.match(corpo.version, /^\d+\.\d+\.\d+$/);
    assert.deepEqual(corpo.resources, ['stream']);
    assert.deepEqual(corpo.catalogs, []);
    assert.ok(corpo.types.includes('movie') && corpo.types.includes('series'));
});

test('o manifesto não limita o tipo de id, para valer também em catálogos que não usam o IMDb', async () => {
    const { corpo } = await pedir('/manifest.json');
    assert.equal(corpo.idPrefixes, undefined);
});

test('o manifesto aponta o ícone no mesmo endereço e avisa que dá para configurar', async () => {
    const { corpo } = await pedir('/manifest.json', 'outro.exemplo');
    assert.equal(corpo.logo, 'https://outro.exemplo/icone.png');
    assert.equal(corpo.behaviorHints.configurable, true);
});

test('o mesmo manifesto responde no link com os addons da pessoa', async () => {
    const simples = await pedir('/manifest.json');
    const comConfig = await pedir('/WyJodHRwcyJd_-0/manifest.json');
    assert.equal(comConfig.status, 200);
    assert.deepEqual(comConfig.corpo, simples.corpo);
});

test('cada filme ganha uma opção que abre a página já no filme', async () => {
    const { status, cabecalhos, corpo } = await pedir('/stream/movie/tt0063350.json');
    assert.equal(status, 200);
    assert.equal(cabecalhos.get('access-control-allow-origin'), '*');
    assert.equal(corpo.streams.length, 1);
    assert.match(corpo.streams[0].name, /Baixar/);
    assert.equal(corpo.streams[0].externalUrl, 'https://baixar.exemplo/#/movie/tt0063350');
});

test('a opção leva junto os addons da pessoa', async () => {
    const { corpo } = await pedir('/WyJodHRwcyJd_-0/stream/movie/tt0063350.json');
    assert.equal(corpo.streams[0].externalUrl, 'https://baixar.exemplo/#/movie/tt0063350/WyJodHRwcyJd_-0');
});

test('episódios e ids de outros catálogos chegam inteiros à página', async () => {
    const episodio = await pedir('/stream/series/tt0944947%3A1%3A2.json');
    assert.equal(episodio.corpo.streams[0].externalUrl, 'https://baixar.exemplo/#/series/tt0944947%3A1%3A2');
    const semEscape = await pedir('/stream/series/kitsu:7442:3.json');
    assert.equal(semEscape.corpo.streams[0].externalUrl, 'https://baixar.exemplo/#/series/kitsu%3A7442%3A3');
    const comBarra = await pedir('/stream/movie/loja%2F12%20a.json');
    assert.equal(comBarra.corpo.streams[0].externalUrl, 'https://baixar.exemplo/#/movie/loja%2F12%20a');
});

test('pedidos com dados extras no caminho funcionam igual', async () => {
    const { corpo } = await pedir('/stream/movie/tt0063350/genre=x.json');
    assert.equal(corpo.streams[0].externalUrl, 'https://baixar.exemplo/#/movie/tt0063350');
});

test('caminhos desconhecidos ou quebrados viram 404, nunca erro interno', async () => {
    for (const caminho of ['/', '/x', '/stream', '/stream/movie', '/stream/movie/%E0%A4%A.json', '/<ruim>/manifest.json', '/a/b/manifest.json', '/api/addon', '/catalog/movie/top.json']) {
        const { status, cabecalhos } = await pedir(caminho);
        assert.equal(status, 404, caminho);
        assert.equal(cabecalhos.get('access-control-allow-origin'), '*', caminho);
    }
});

test('as respostas ficam guardadas na rede da hospedagem, para gastar pouco do plano gratuito', async () => {
    for (const caminho of ['/manifest.json', '/stream/movie/tt0063350.json']) {
        const { cabecalhos } = await pedir(caminho);
        assert.match(cabecalhos.get('cache-control'), /s-maxage=\d{4,}/, caminho);
    }
});

test('informa o endereço público do projeto, e não o de uma publicação avulsa', async (t) => {
    t.after(() => { delete process.env.VERCEL_PROJECT_PRODUCTION_URL; });
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'stremio-baixar.vercel.app';
    const r = await pedir('/endereco.json', 'stremio-baixar-a1b2c3.vercel.app');
    assert.deepEqual(r.corpo, { endereco: 'https://stremio-baixar.vercel.app' });
    assert.match(r.cabecalhos.get('cache-control'), /no-store/);
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    assert.deepEqual((await pedir('/endereco.json')).corpo, { endereco: 'https://baixar.exemplo' });
});
