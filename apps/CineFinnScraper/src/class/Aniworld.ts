import * as cheerio from 'cheerio';
import type { Langs } from '@cinefinn/types/models/media';
import type { AniWorldAdditionalSeriesInformations, AniWorldEntity, AniWorldSeriesInformations } from '@cinefinn/types/scrapers';
import axios from 'axios';
import jsdom from 'jsdom';

const timing = false;
class Aniworld {
    url: string;
    imageSRCPrefix: string;
    isv2: boolean;
    isAniworldv2: boolean;
    constructor(url: string) {
        this.url = url;
        this.imageSRCPrefix = new URL(url).origin;
        this.isv2 = false;
        this.isAniworldv2 = false;

        if (this.url.endsWith('/')) {
            this.url = this.url.slice(0, -1);
        }
    }

    private parseAbstractAdditionalInformations(data: string): AniWorldAdditionalSeriesInformations {
        if (this.isv2) {
            return this.parseAdditionalInformationsV2(data);
        } else if (this.isAniworldv2) {
            return this.parseAdditionalInformationsAniworldV2(data);
        }
        return this.parseAdditionalInformations(data);
    }

    private parseAbstractEntityInformations(data: string): { numberOfSeasons: number; hasMovies: boolean; } {
        if (this.isv2) {
            return this.parseEntityInformationsV2(data)
        } else if (this.isAniworldv2) {
            return this.parseEntityInformationsAniworldV2(data);
        }
        return this.parseEntityInformations(data);

    }

    private getAbstractListInformations(data: string): AniWorldEntity[] {
        if (this.isv2) {
            return this.getListInformationsV2(data);
        } else if (this.isAniworldv2) {
            return this.getListInformationsAniworldV2(data);
        }
        return this.getListInformations(data);
    }

    async parseInformations(): Promise<void | AniWorldSeriesInformations> {
        try {
            timing && console.time('parseInformations');
            timing && console.time('firstRequest');
            const response = await axios.get(this.url, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/107.0.0.0 Safari/537.36' },
            });
            timing && console.timeEnd('firstRequest');

            timing && console.time('firstParse');
            if (this.url.includes("aniworld") || this.url.includes("anicloud")) {
                this.checkAniWorldV2(response.data);
            } else {
                this.checkV2(response.data);
            }

            console.log(this)

            const additional = this.parseAbstractAdditionalInformations(response.data);

            const { numberOfSeasons, hasMovies } = this.parseAbstractEntityInformations(response.data);
            timing && console.timeEnd('firstParse');

            const output: AniWorldSeriesInformations = { url: this.url, informations: additional, hasMovies, seasons: new Array(numberOfSeasons) };

            console.log('Parsed: ');
            console.log(' ' + this.url);
            console.log(`   => Seasons: ${numberOfSeasons} - Movies: ${hasMovies}`);

            if (hasMovies) {
                const url = this.isv2 || this.isAniworldv2 ? `${this.url}/staffel-0` : `${this.url}/filme`;
                const movResponse = await axios.get(url);
                output.movies = this.getAbstractListInformations(movResponse.data);
                console.log(`    => Got ${output.movies.length} Movies`);
            }

            timing && console.time('getListInformations');
            output.seasons[0] = this.getAbstractListInformations(response.data);
            timing && console.timeEnd('getListInformations');
            console.log(`    => Got Season ${0} with ${output.seasons[0].length} Episodes`);
            for (let i = 1; i < numberOfSeasons; i++) {
                const url = `${this.url}/staffel-${i + 1}`;
                const seaResponse = await axios.get(url);
                output.seasons[i] = this.getAbstractListInformations(seaResponse.data);
                console.log(`    => Got Season ${i} with ${output.seasons[i].length} Episodes`);
            }
            timing && console.timeEnd('parseInformations');
            return output;
        } catch (error) {
            return;
        }
    }

    private checkV2(data: string) {
        const $ = cheerio.load(data);
        const isV2 = $('nav.navbar span.logo-summary').text();
        this.isv2 = isV2 === 'UPDATE' || isV2 === 'Version 2';
    }

    private checkAniWorldV2(data: string) {
        const $ = cheerio.load(data);
        const isAniworldv2 = $('nav.navbar span.logo-summary').text();
        this.isAniworldv2 = isAniworldv2 === 'UPDATE' || isAniworldv2 === 'Version 2';
    }

    private parseEntityInformations(data: string): { numberOfSeasons: number; hasMovies: boolean; } {
        const { document } = new jsdom.JSDOM(data).window;
        const seasonsUl = [...document.querySelectorAll('span')].find((e) => e.textContent!.includes('Staffeln:'))!.parentElement!.parentElement;
        const seasonsTab = [...seasonsUl!.querySelectorAll('li')].map((e) => e.querySelector('a')?.title).filter((e) => e != undefined);

        const numberOfSeasons = seasonsTab.filter((e) => e!.includes('Staffel')).length;
        const hasMovies = seasonsTab.find((e) => e!.includes('Film')) != null;

        return {
            numberOfSeasons,
            hasMovies,
        };
    }
    private parseEntityInformationsV2(data: string): { numberOfSeasons: number; hasMovies: boolean; } {
        const { document } = new jsdom.JSDOM(data).window;

        const seasonList = document.querySelector('nav#season-nav ul.nav');

        if (seasonList == null) {
            console.log('No Season List found');
            return { numberOfSeasons: 0, hasMovies: false };
        }

        const seasonsAndMovies = [...seasonList.querySelectorAll('li.nav-item a[data-season-pill]')];


        let numberOfSeasons = 0;
        let hasMovies = false;
        for (const seasonOrMovie of seasonsAndMovies) {
            if (seasonOrMovie.getAttribute('data-season-pill') !== '0') {
                numberOfSeasons++;
            } else if (seasonOrMovie.getAttribute('data-season-pill') == '0') {
                hasMovies = true;
            }
        }

        return {
            numberOfSeasons,
            hasMovies,
        };
    }
    private parseEntityInformationsAniworldV2(data: string): { numberOfSeasons: number; hasMovies: boolean; } {
        const { document } = new jsdom.JSDOM(data).window;

        const seasonList = document.querySelector('nav#season-nav ul.nav');

        if (seasonList == null) {
            console.log('No Season List found');
            return { numberOfSeasons: 0, hasMovies: false };
        }

        const seasonsAndMovies = [...seasonList.querySelectorAll('li.nav-item a[data-season-pill]')];


        let numberOfSeasons = 0;
        let hasMovies = false;
        for (const seasonOrMovie of seasonsAndMovies) {
            if (seasonOrMovie.getAttribute('data-season-pill') !== '0') {
                numberOfSeasons++;
            } else if (seasonOrMovie.getAttribute('data-season-pill') == '0') {
                hasMovies = true;
            }
        }

        return {
            numberOfSeasons,
            hasMovies,
        };
    }

    private parseAdditionalInformations(data: string): AniWorldAdditionalSeriesInformations {
        const $ = cheerio.load(data);
        const infos = $('h1[itemprop="name"] > span').text();
        const description = $('p.seri_des').text();

        const startDate = $('span[itemprop="startDate"]').text();
        const endDate = $('span[itemprop="endDate"]').text();

        const image = $('img[itemprop="image"]');
        const imageSRC = image.attr('data-src');

        if (infos == '') {
            console.log('Not Found!!!!!!', this.url, this.imageSRCPrefix);
        }

        return { infos, startDate, endDate, description, image: `${this.imageSRCPrefix}${imageSRC}` };
    }
    private parseAdditionalInformationsV2(data: string): AniWorldAdditionalSeriesInformations {
        const { document } = new jsdom.JSDOM(data).window;

        const infos = document.querySelector(`div.container-fluid h1.h2`)?.textContent?.trim() || 'NOT FOUND';

        const description = document.querySelector('div.container-fluid div.series-description span.description-text')?.textContent || 'NOT FOUND';

        const dates = [...document.querySelectorAll(`div.container-fluid p.small.text-muted.mb-2 a.small.text-muted`)];
        const startDate = dates[0]?.textContent?.trim() || '';
        const endDate = dates[1]?.textContent?.trim() || '';
        const imdbID = dates[2]?.getAttribute('href') || '';

        const imageSRC = document.querySelector('div.col-3.col-md-3.col-lg-2.d-none.d-md-block picture img')?.getAttribute('data-src') || '';

        if (infos == '') {
            console.log('Not Found!!!!!!', this.url, this.imageSRCPrefix);
        }

        return { infos, startDate, endDate, description, image: `${this.imageSRCPrefix}${imageSRC}` };
    }
    private parseAdditionalInformationsAniworldV2(data: string): AniWorldAdditionalSeriesInformations {
        const { document } = new jsdom.JSDOM(data).window;

        const seriesHeroHead = document.querySelector('div.series-hero__head');

        const infos = seriesHeroHead?.querySelector(`h1.series-hero__title`)?.textContent?.trim() || 'NOT FOUND';

        const description = document.querySelector('div.series-hero__body p.series-desc span[data-desc-body]')?.textContent || 'NOT FOUND';

        const dates = [...document.querySelectorAll(`p.series-hero__meta a`)].filter(e => e.getAttribute('href')?.includes('jahr'));
        const startDate = dates[0]?.textContent?.trim() || '';
        const endDate = dates[1]?.textContent?.trim() || '';
        const imdbID = dates[2]?.getAttribute('href') || '';

        const imageSRC = document.querySelector('div.series-hero__poster picture img')?.getAttribute('data-src') || '';

        if (infos == '') {
            console.log('Not Found!!!!!!', this.url, this.imageSRCPrefix);
        }

        return { infos, startDate, endDate, description, image: `${this.imageSRCPrefix}${imageSRC}` };
    }

    private getListInformations(data: string): AniWorldEntity[] {
        const { document } = new jsdom.JSDOM(data).window;
        const episodes = [...document.querySelectorAll('tr[itemprop="episode"]')];
        const out: AniWorldEntity[] = [];
        episodes.forEach((ep) => {
            let langs: string[] = [];
            [...ep.querySelectorAll<HTMLImageElement>('.editFunctions img')].forEach((lang) => {
                langs.push(lang.src);
            });

            langs = langs
                .map((l) => {
                    switch (l) {
                        case '/public/img/german.svg':
                        case '/public/svg/german.svg':
                            return 'GerDub';
                        case '/public/img/japanese-german.svg':
                            return 'GerSub';
                        case '/public/img/japanese-english.svg':
                            return 'EngSub';
                        case '/public/svg/english.svg':
                        case '/public/img/english.svg':
                            return 'EngDub';
                        default:
                            return null;
                            break;
                    }
                })
                .filter((x) => x != null);

            const mainName = ep.querySelector('.seasonEpisodeTitle strong')?.textContent;
            const secondName = ep.querySelector('.seasonEpisodeTitle span')?.textContent;

            if (mainName == undefined || secondName == undefined) return;

            if (langs.length > 0) out.push({ mainName, secondName, langs: langs as Langs[] });
        });
        return out;
    }
    private getListInformationsV2(data: string): AniWorldEntity[] {
        const { document } = new jsdom.JSDOM(data).window;

        const episodeTable = document.querySelector('section.episode-section table.episode-table tbody');
        const episodes = [...episodeTable!.querySelectorAll('tr.episode-row')].filter(x => !x.classList.contains('upcoming'));

        const out: AniWorldEntity[] = [];
        episodes.forEach((ep) => {

            const rows = [...ep.querySelectorAll('td')];

            const mainName = rows[0]!.querySelector('strong.episode-title-ger')?.getAttribute('title') || '';
            const secondName = rows[0]!.querySelector('span.episode-title-eng')?.getAttribute('title') || '';
            const langs: Langs[] = [];

            const flags = rows[2]!.querySelectorAll('svg.watch-language');

            for (const flag of flags) {
                const flagLangClass = [...flag.classList].find(x => x.includes('svg-flag-'));
                if (flagLangClass == undefined) {
                    console.log('NOT FOUND!!! flagLangClass');
                    continue;
                }

                const language = flagLangClass.split('svg-flag-')[1];

                switch (language) {
                    case 'german':
                        langs.push('GerDub');
                        break;
                    case 'english':
                        langs.push('EngDub');
                        break;
                    case 'japanese':
                        langs.push('JapDub');
                        break;
                }

            }

            out.push({ mainName, secondName, langs: langs as Langs[] });
        });
        return out;
    };
    private getListInformationsAniworldV2(data: string): AniWorldEntity[] {
        const { document } = new jsdom.JSDOM(data).window;

        const episodeTable = document.querySelector('section.episode-section table.episode-table tbody');
        const episodes = [...episodeTable!.querySelectorAll('tr.episode-row')].filter(x => !x.classList.contains('upcoming'));

        const out: AniWorldEntity[] = [];
        episodes.forEach((ep) => {

            const rows = [...ep.querySelectorAll('td')];

            const mainName = rows[0]!.querySelector('strong.episode-title-ger')?.getAttribute('title') || '';
            const secondName = rows[0]!.querySelector('span.episode-title-eng')?.getAttribute('title') || '';
            const langs: Langs[] = [];

            const langChips = rows[2]!.querySelectorAll('span.lang-chip');

            for (const chip of langChips) {
                const flag = chip.querySelector('svg.watch-language');

                const dub_sub_suffix = chip.classList.contains('lang-chip--sub') ? 'Sub' : 'Dub';

                const flagSVGSrc = flag?.querySelector('use')?.getAttribute('href');

                const language = flagSVGSrc?.split('#icon-flag-')[1];

                switch (language) {
                    case 'german':
                        langs.push('Ger' + dub_sub_suffix as Langs);
                        break;
                    case 'english':
                        langs.push('Eng' + dub_sub_suffix as Langs);
                        break;
                    case 'japanese':
                        langs.push('Jap' + dub_sub_suffix as Langs);
                        break;
                }

            }

            out.push({ mainName, secondName, langs: langs as Langs[] });
        });
        return out;
    };
}

export default Aniworld;