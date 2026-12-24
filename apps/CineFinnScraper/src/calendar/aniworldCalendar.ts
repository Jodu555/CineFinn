import axios from 'axios';
import jsdom from 'jsdom';
import fs from 'fs';
import path from 'path';


export async function getAniworldCalendar() {
    const response = await axios.get('https://aniworld.to/animekalender');
    const { document } = new jsdom.JSDOM(response.data).window;

    console.log(response.status);

}

const filePath = path.join(process.cwd(), 'aniworldCalendar.json');

export async function storeAniworldCalendar() {
    const newEpisodes = await getAniworldCalendar();
    // const calendar = await getAniworldCalendarFromFile();
    // calendar[new Date().getTime()] = newEpisodes;
    // await fs.promises.writeFile(filePath, JSON.stringify(calendar, null, 2));
    // return calendar;
}

export async function getAniworldCalendarFromFile() {
    // if (fs.existsSync(filePath) == false) {
    //     await fs.promises.writeFile(filePath, JSON.stringify({}, null, 2));
    // }
    // const fileData = await fs.promises.readFile(filePath, 'utf-8');
    // const releases = JSON.parse(fileData) as Releases<AniworldReleaseEntry>;
    // return releases;
}