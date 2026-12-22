import type { Langs } from '@cinefinn/types/models/media';
import type { AniWorldAdditionalSeriesInformations, AniWorldEntity, AniWorldSeriesInformations } from '@cinefinn/types/scrapers';
import axios from 'axios';
import { JSDOM } from 'jsdom';

const timing = false;

function parsePage<T>(html: string, parse: (document: Document) => T): T {
    const { window } = new JSDOM(html);
    try {
        return parse(window.document);
    } finally {
        window.close();
    }
}

function getText(document: Document, selector: string): string {
    return Array.from(document.querySelectorAll(selector), element => element.textContent).join('');
}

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

    private parseAbstractAdditionalInformations(document: Document): AniWorldAdditionalSeriesInformations {
        if (this.isv2) {
            return this.parseAdditionalInformationsV2(document);
        } else if (this.isAniworldv2) {
            return this.parseAdditionalInformationsAniworldV2(document);
        }
        return this.parseAdditionalInformations(document);
    }

    private parseSeriesPage(document: Document) {
        const marker = getText(document, 'nav.navbar span.logo-summary');
        const isV2 = marker === 'UPDATE' || marker === 'Version 2';
        const isAniworld = this.url.includes('aniworld') || this.url.includes('anicloud');
        this.isv2 = isV2 && !isAniworld;
        this.isAniworldv2 = isV2 && isAniworld;

        const seasons = isV2 ? this.parseEntityInformationsV2(document) : this.parseEntityInformations(document);
        return {
            ...seasons,
            informations: this.parseAbstractAdditionalInformations(document),
            firstSeason: this.getAbstractListInformations(document),
        };
    }

    private getAbstractListInformations(document: Document): AniWorldEntity[] {
        if (this.isv2) {
            return this.getListInformationsV2(document);
        } else if (this.isAniworldv2) {
            return this.getListInformationsAniworldV2(document);
        }
        return this.getListInformations(document);
    }

    private async fetchList(url: string): Promise<AniWorldEntity[]> {
        const response = await axios.get<string>(url);
        return parsePage(response.data, document => this.getAbstractListInformations(document));
    }

    async parseInformations(): Promise<void | AniWorldSeriesInformations> {
        try {
            timing && console.time('parseInformations');
            timing && console.time('firstRequest');
            const response = await axios.get<string>(this.url, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/107.0.0.0 Safari/537.36' },
            });
            timing && console.timeEnd('firstRequest');

            timing && console.time('firstParse');
            const { informations, numberOfSeasons, hasMovies, firstSeason } = parsePage(
                response.data, document => this.parseSeriesPage(document)
            );
            timing && console.timeEnd('firstParse');

            const output: AniWorldSeriesInformations = { url: this.url, informations, hasMovies, seasons: [firstSeason] };

            console.log('Parsed: ');
            console.log(' ' + this.url);
            console.log(`   => Seasons: ${numberOfSeasons} - Movies: ${hasMovies}`);

            if (hasMovies) {
                const url = this.isv2 || this.isAniworldv2 ? `${this.url}/staffel-0` : `${this.url}/filme`;
                output.movies = await this.fetchList(url);
                console.log(`    => Got ${output.movies.length} Movies`);
            }

            console.log(`    => Got Season 0 with ${firstSeason.length} Episodes`);
            for (let i = 1; i < numberOfSeasons; i++) {
                const url = `${this.url}/staffel-${i + 1}`;
                output.seasons[i] = await this.fetchList(url);
                console.log(`    => Got Season ${i} with ${output.seasons[i].length} Episodes`);
            }
            timing && console.timeEnd('parseInformations');
            return output;
        } catch (error) {
            return;
        }
    }

    private parseEntityInformations(document: Document): { numberOfSeasons: number; hasMovies: boolean; } {
        const seasonsUl = [...document.querySelectorAll('span')].find((e) => e.textContent!.includes('Staffeln:'))!.parentElement!.parentElement;
        const seasonsTab = [...seasonsUl!.querySelectorAll('li')].map((e) => e.querySelector('a')?.title).filter((e) => e != undefined);

        const numberOfSeasons = seasonsTab.filter((e) => e!.includes('Staffel')).length;
        const hasMovies = seasonsTab.find((e) => e!.includes('Film')) != null;

        return {
            numberOfSeasons,
            hasMovies,
        };
    }
    private parseEntityInformationsV2(document: Document): { numberOfSeasons: number; hasMovies: boolean; } {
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

    private parseAdditionalInformations(document: Document): AniWorldAdditionalSeriesInformations {
        const infos = getText(document, 'h1[itemprop="name"] > span');
        const description = getText(document, 'p.seri_des');
        const startDate = getText(document, 'span[itemprop="startDate"]');
        const endDate = getText(document, 'span[itemprop="endDate"]');
        const imageSRC = document.querySelector('img[itemprop="image"]')?.getAttribute('data-src') ?? '';

        if (infos == '') {
            console.log('Not Found!!!!!!', this.url, this.imageSRCPrefix);
        }

        return { infos, startDate, endDate, description, image: `${this.imageSRCPrefix}${imageSRC}` };
    }
    private parseAdditionalInformationsV2(document: Document): AniWorldAdditionalSeriesInformations {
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
    private parseAdditionalInformationsAniworldV2(document: Document): AniWorldAdditionalSeriesInformations {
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

    private getListInformations(document: Document): AniWorldEntity[] {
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
    private getListInformationsV2(document: Document): AniWorldEntity[] {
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
    private getListInformationsAniworldV2(document: Document): AniWorldEntity[] {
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
