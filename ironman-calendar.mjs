import { fetchPublicPage } from './pto-import.mjs';

// The professional schedule supplies dates, purses and fields. Organizer pages supply race photos.
const events = {
  'Lanzarote': ['im-lanzarote', 'ES', 'Puerto del Carmen, Spain'],
  'Chattanooga': ['im703-chattanooga', 'US', 'Chattanooga, Tennessee'],
  'Pennsylvania Happy Valley': ['im703-pennsylvania', 'US', 'State College, Pennsylvania'],
  'St. Pölten': ['im703-st-polten', 'AT', 'St. Pölten, Austria'],
  'Kraichgau': ['im703-kraichgau', 'DE', 'Kraichgau, Germany'],
  'Tours Métropole': ['im703-tours', 'FR', 'Tours, France'],
  'Hamburg': ['im-hamburg', 'DE', 'Hamburg, Germany'],
  'Omaha': ['im703-omaha', 'US', 'Omaha, Nebraska'],
  'Cairns': ['im-cairns', 'AU', 'Cairns, Australia'],
  'Brazil': ['im-brazil', 'BR', 'Florianópolis, Brazil'],
  'Austria': ['im-austria', 'AT', 'Klagenfurt, Austria', 'silver'],
  'Mont-Tremblant': ['im703-mont-tremblant', 'CA', 'Mont-Tremblant, Canada'],
  'Elsinore': ['im703-elsinore', 'DK', 'Helsingør, Denmark'],
  'Frankfurt': ['im-frankfurt', 'DE', 'Frankfurt, Germany'],
  'Jönköping': ['im703-jonkoping', 'SE', 'Jönköping, Sweden'],
  'Swansea': ['im703-swansea', 'GB', 'Swansea, Wales'],
  'Vitoria-Gasteiz': ['im703-vitoria-gasteiz', 'ES', 'Vitoria-Gasteiz, Spain'],
  'Musselman': ['im703-musselman', 'US', 'Geneva, New York'],
  'Lake Placid': ['im-lake-placid', 'US', 'Lake Placid, New York'],
  'Rio de Janeiro': ['im703-rio-de-janeiro', 'BR', 'Rio de Janeiro, Brazil'],
  'Leipzig': ['im703-leipzig', 'DE', 'Leipzig, Germany'],
  'Lapu-Lapu': ['im703-lapu-lapu', 'PH', 'Lapu-Lapu City, Philippines'],
  'Kalmar': ['im-kalmar', 'SE', 'Kalmar, Sweden'],
  'Copenhagen': ['im-copenhagen', 'DK', 'Copenhagen, Denmark'],
  'Tallinn': ['im703-tallinn', 'EE', 'Tallinn, Estonia'],
  '70.3 World Championship': ['im703-world-championship', 'US', 'Chattanooga, Tennessee', 'diamond'],
  'Zell am See': ['im703-zell-am-see', 'AT', 'Zell am See, Austria'],
  'World Championship': ['im-world-championship', 'US', 'Kailua-Kona, Hawaii', 'diamond']
};

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const cellText = value => value.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();

export async function organizerPhoto(url, load = fetchPublicPage) {
  const html = await load(url).catch(() => '');
  const photo = /property="og:image"\s+content="(https:[^"]+)"/i.exec(html)?.[1].replace(/&amp;/g, '&');
  return photo && !photo.includes('ironman-og.png') ? { photo, photoSource: url } : {};
}

export function parseIronmanSchedule(html, source) {
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].flatMap(([, row]) => {
    const [dayLabel, title, purse, slots] = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(([, cell]) => cellText(cell));
    const dateMatch = /^(\d{2})\.(\d{2})\.2027$/.exec(dayLabel);
    if (!dateMatch || !title) return [];
    const details = events[title.startsWith('IRONMAN 70.3 World Championship') ? '70.3 World Championship' :
      title.replace(/^IRONMAN (?:70\.3 )?/, '').split(/ – | \(/)[0]];
    if (!details) return [];
    const [id, country, location, tier = null] = details;
    const [, day, month] = dateMatch;
    const date = '2027-' + month + '-' + day;
    const divisionText = /\([MW]PRO\)/.exec(title)?.[0] ?? slots;
    const divisions = ['m', 'w'].filter(division => divisionText?.includes(division === 'm' ? 'MPRO' : 'WPRO'));
    const half = title.includes('70.3');
    const name = title.split(' – Pro Series')[0].replace(/ \([^)]*PRO\)/, '');
    return [{
      id: 'organizer-' + id, name: id === 'im-austria' ? 'IRONMAN Austria-Klagenfurt' : name,
      country, location, date, dateLabel: id === 'im703-world-championship' ? '28–29 Aug 2027' : dateFormat.format(new Date(date)),
      series: title.includes('Pro Series') ? 'IRONMAN Pro Series' : 'IRONMAN',
      tier, prize: purse?.replace('.', ','), divisions,
      distance: half ? 'Half-Iron (70.3 miles)' : 'Iron (140.6 miles)',
      ptoStatus: 'unconfirmed', source, organizerUrl: 'https://www.ironman.com/races/' + id
    }];
  });
}
