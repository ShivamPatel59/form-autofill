import { norm } from './text';

const CODES = 'AF AL DZ AD AO AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MR MU MX MD MC MN ME MA MZ MM NA NP NL NZ NI NE NG KP MK NO OM PK PS PA PG PY PE PH PL PT PR QA RO RU RW SA SN RS SC SL SG SK SI SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM UG UA AE GB US UY UZ VE VN YE ZM ZW'.split(' ');
const ALIASES: Record<string, string> = {
  us: 'US', usa: 'US', 'u s': 'US', 'u s a': 'US', 'united states of america': 'US', america: 'US',
  uk: 'GB', 'u k': 'GB', 'great britain': 'GB', england: 'GB', uae: 'AE', holland: 'NL', netherlands: 'NL', 'the netherlands': 'NL',
  czechia: 'CZ', 'czech republic': 'CZ', turkey: 'TR', turkiye: 'TR', 'south korea': 'KR', 'republic of korea': 'KR',
  'hong kong': 'HK', russia: 'RU', 'russian federation': 'RU', vietnam: 'VN', ind: 'IN', gbr: 'GB', can: 'CA', aus: 'AU', deu: 'DE', fra: 'FR', sgp: 'SG', are: 'AE', nld: 'NL', irl: 'IE', 'viet nam': 'VN', bharat: 'IN',
};
const names = new Map<string, string>(Object.entries(ALIASES));
const display = new Intl.DisplayNames(['en'], { type: 'region' });
for (const code of CODES) names.set(norm(display.of(code)!), code);

/** ISO code when the whole text is a country name, ignoring a dialling code as in "India +91" or "India (+91)". */
export const countryCode = (text: string): string | undefined => names.get(norm(text.replace(/\(?\+\d[\d\s-]*\)?/g, ' ')));

const long = [...names.keys()].filter((n) => n.length > 3).sort((a, b) => b.length - a.length);
/** Every country mentioned in a sentence. "US" and "UK" count only in capitals, so "contact us" doesn't. */
export function countriesIn(sentence: string): string[] {
  const found = new Set<string>();
  if (/\bU\.?S\.?(A\.?)?(?![\w])/.test(sentence)) found.add('US');
  if (/\bU\.?K\.?(?![\w])/.test(sentence)) found.add('GB');
  if (/\bUAE\b/.test(sentence)) found.add('AE');
  let rest = ` ${norm(sentence)} `;
  for (const name of long) {
    if (!rest.includes(` ${name} `)) continue;
    found.add(names.get(name)!);
    rest = rest.replaceAll(` ${name} `, ' | ');
  }
  return [...found];
}
