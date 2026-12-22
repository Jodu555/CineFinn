import assert from 'node:assert/strict';
import { test } from 'node:test';
import axios from 'axios';
import Aniworld from '../src/class/Aniworld.js';

test('legacy series combine matching text and load movies and additional seasons', async (t) => {
    const url = 'https://example.test/series/demo';
    const episode = (name: string) => `
        <table><tr itemprop="episode">
            <td class="seasonEpisodeTitle"><strong>${name}</strong><span>English</span></td>
            <td class="editFunctions"><img src="/public/img/german.svg"><img src="/public/img/japanese-english.svg"></td>
        </tr></table>`;
    const pages = new Map([
        [url, `
            <h1 itemprop="name"><span>One &amp; </span><span>Two</span></h1>
            <p class="seri_des">A <b>short</b> </p><p class="seri_des">description</p>
            <span itemprop="startDate">2024</span>
            <img itemprop="image" data-src="/poster.jpg">
            <ul><li><span>Staffeln:</span></li><li><a title="Staffel 1"></a></li>
                <li><a title="Staffel 2"></a></li><li><a title="Filme"></a></li></ul>
            ${episode('First')}`],
        [`${url}/filme`, episode('Movie')],
        [`${url}/staffel-2`, episode('Second')],
    ]);
    const get = t.mock.method(axios, 'get', async (address: string) => ({ data: pages.get(address) }));

    const result = await new Aniworld(`${url}/`).parseInformations();
    const expected = (mainName: string) => [{ mainName, secondName: 'English', langs: ['GerDub', 'EngSub'] }];
    assert.deepEqual(result, {
        url,
        informations: {
            infos: 'One & Two', description: 'A short description', startDate: '2024', endDate: '',
            image: 'https://example.test/poster.jpg',
        },
        hasMovies: true,
        movies: expected('Movie'),
        seasons: [expected('First'), expected('Second')],
    });
    assert.equal(get.mock.callCount(), 3);
});

for (const provider of ['sto', 'aniworld', 'anicloud']) {
    test(`${provider} v2 selects the right metadata and languages and skips upcoming episodes`, async (t) => {
        const url = `https://${provider}.example.test/series/demo`;
        const sto = provider === 'sto';
        const header = `
            <nav class="navbar"><span class="logo-summary">${sto ? 'UPDATE' : 'Version 2'}</span></nav>
            <div class="container-fluid"><h1 class="h2">STO title</h1></div>
            <div class="series-hero__head"><h1 class="series-hero__title">AniWorld title</h1></div>
            <nav id="season-nav"><ul class="nav"><li class="nav-item">
                <a data-season-pill="0"></a><a data-season-pill="1"></a>
            </li></ul></nav>`;
        const episodes = `
            <section class="episode-section"><table class="episode-table"><tbody>
                <tr class="episode-row upcoming"></tr>
                <tr class="episode-row">
                    <td><strong class="episode-title-ger" title="Title"></strong></td><td></td>
                    <td><span class="lang-chip lang-chip--sub"><svg class="watch-language svg-flag-english">
                        <use href="#icon-flag-english"></use>
                    </svg></span></td>
                </tr>
            </tbody></table></section>`;
        const get = t.mock.method(axios, 'get', async (address: string) => ({
            data: address === url ? header + episodes : episodes,
        }));

        const result = await new Aniworld(url).parseInformations();
        assert.ok(result);
        assert.equal(result.informations.infos, sto ? 'STO title' : 'AniWorld title');
        const expected = [{ mainName: 'Title', secondName: '', langs: [sto ? 'EngDub' : 'EngSub'] }];
        assert.deepEqual(result.seasons, [expected]);
        assert.deepEqual(result.movies, expected);
        assert.deepEqual(get.mock.calls.map(call => call.arguments[0]), [url, `${url}/staffel-0`]);
    });
}
