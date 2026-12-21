import axios from 'axios';
import jsdom from 'jsdom';
import fs from 'fs';
import path from 'path';
import type { AniworldReleaseEntry, Releases } from '@cinefinn/types';


async function getAniworldRelease(): Promise<AniworldReleaseEntry[]> {
    const response = await axios.get('https://aniworld.to/');
    const { document } = new jsdom.JSDOM(response.data).window;

    const latestEpisodes = document.querySelector('section#latest-episodes');

    const newEpisodes = [...latestEpisodes!.querySelectorAll('a.le2__row')].map(x => {
        const href = x.getAttribute('href');
        const title = x.querySelector('span.le2__name-text')?.textContent.trim();
        if (href == undefined || title == undefined) {
            console.log('No href or title found', { href, title });
            return null;
        }

        const season = href.split('/staffel-')[1].split('/episode-')[0];
        const episode = href.split('/episode-')[1];


        const serieSlug = href.split('/')[2];

        const filmID = season === '0' ? episode : null;

        return {
            type: 'aniworld',
            href,
            title,
            parsed: {
                filmID,
                season: filmID == null ? season : null,
                episode: filmID == null ? episode : null,
                serieSlug
            }
        } satisfies AniworldReleaseEntry;
    }).filter(x => x != null);

    return newEpisodes;

}

const filePath = path.join(process.cwd(), 'aniworldReleases.json');

export async function storeAniworldRelease() {
    const newEpisodes = await getAniworldRelease();
    const releases = await getAniworldReleaseFromFile();
    releases[new Date().getTime()] = newEpisodes;
    await fs.promises.writeFile(filePath, JSON.stringify(releases, null, 2));
    return releases;
}

export async function getAniworldReleaseFromFile() {
    if (fs.existsSync(filePath) == false) {
        await fs.promises.writeFile(filePath, JSON.stringify({}, null, 2));
    }
    const fileData = await fs.promises.readFile(filePath, 'utf-8');
    const releases = JSON.parse(fileData) as Releases<AniworldReleaseEntry>;
    return releases;
}