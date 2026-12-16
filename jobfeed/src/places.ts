import { normalize } from "./text.ts";

/** Country -> words that point to it in a location line (names, native names, big cities). */
const COUNTRIES: Record<string, string[]> = {
  romania: [
    "romania",
    "romania",
    "bucharest",
    "bucuresti",
    "timisoara",
    "cluj",
    "cluj napoca",
    "iasi",
    "brasov",
    "constanta",
    "sibiu",
    "oradea",
    "craiova",
    "arad",
    "ploiesti",
  ],
  spain: [
    "spain",
    "espana",
    "madrid",
    "barcelona",
    "valencia",
    "sevilla",
    "seville",
    "malaga",
    "bilbao",
    "zaragoza",
  ],
  germany: [
    "germany",
    "deutschland",
    "berlin",
    "munich",
    "munchen",
    "hamburg",
    "frankfurt",
    "cologne",
    "koln",
    "stuttgart",
    "dusseldorf",
    "leipzig",
    "bremen",
    "hannover",
    "nuremberg",
    "nurnberg",
  ],
  netherlands: [
    "netherlands",
    "nederland",
    "holland",
    "amsterdam",
    "rotterdam",
    "the hague",
    "den haag",
    "utrecht",
    "eindhoven",
  ],
  france: [
    "france",
    "paris",
    "lyon",
    "marseille",
    "toulouse",
    "lille",
    "nantes",
    "bordeaux",
  ],
  italy: [
    "italy",
    "italia",
    "milan",
    "milano",
    "rome",
    "roma",
    "turin",
    "torino",
    "bologna",
    "naples",
    "napoli",
  ],
  poland: [
    "poland",
    "polska",
    "warsaw",
    "warszawa",
    "krakow",
    "wroclaw",
    "gdansk",
    "poznan",
    "lodz",
  ],
  ireland: ["ireland", "dublin", "cork", "galway", "limerick"],
  belgium: [
    "belgium",
    "belgique",
    "brussels",
    "bruxelles",
    "antwerp",
    "antwerpen",
    "ghent",
    "gent",
  ],
  austria: ["austria", "osterreich", "vienna", "wien", "graz", "linz"],
  portugal: ["portugal", "lisbon", "lisboa", "porto"],
  czechia: ["czechia", "czech republic", "czech", "prague", "praha", "brno"],
  sweden: ["sweden", "sverige", "stockholm", "gothenburg", "goteborg", "malmo"],
  denmark: ["denmark", "danmark", "copenhagen", "kobenhavn", "aarhus"],
  finland: ["finland", "suomi", "helsinki", "espoo", "tampere"],
  hungary: ["hungary", "magyarorszag", "budapest", "debrecen"],
  greece: ["greece", "athens", "thessaloniki"],
  bulgaria: ["bulgaria", "sofia", "plovdiv", "varna"],
  croatia: ["croatia", "hrvatska", "zagreb", "split"],
  slovakia: ["slovakia", "bratislava", "kosice"],
  slovenia: ["slovenia", "ljubljana"],
  lithuania: ["lithuania", "vilnius", "kaunas"],
  latvia: ["latvia", "riga"],
  estonia: ["estonia", "tallinn", "tartu"],
  luxembourg: ["luxembourg"],
  malta: ["malta", "valletta"],
  cyprus: ["cyprus", "nicosia", "limassol", "larnaca"],
  "united kingdom": [
    "united kingdom",
    "uk",
    "u k",
    "great britain",
    "britain",
    "england",
    "scotland",
    "wales",
    "northern ireland",
    "london",
    "manchester",
    "birmingham",
    "edinburgh",
    "glasgow",
    "leeds",
    "bristol",
    "cambridge",
    "oxford",
  ],
  switzerland: [
    "switzerland",
    "schweiz",
    "suisse",
    "zurich",
    "geneva",
    "geneve",
    "basel",
    "lausanne",
    "bern",
    "zug",
  ],
  norway: ["norway", "norge", "oslo", "bergen"],
  iceland: ["iceland", "reykjavik"],
  serbia: ["serbia", "belgrade", "beograd", "novi sad"],
  moldova: ["moldova", "chisinau"],
  ukraine: ["ukraine", "kyiv", "kiev", "lviv"],
  turkey: ["turkey", "turkiye", "istanbul", "ankara", "izmir"],
  "united arab emirates": [
    "united arab emirates",
    "uae",
    "u a e",
    "dubai",
    "abu dhabi",
    "sharjah",
  ],
  "saudi arabia": ["saudi arabia", "ksa", "riyadh", "jeddah", "dammam"],
  qatar: ["qatar", "doha"],
  israel: ["israel", "tel aviv", "jerusalem", "haifa"],
  egypt: ["egypt", "cairo", "alexandria"],
  "south africa": ["south africa", "johannesburg", "cape town", "durban"],
  morocco: ["morocco", "casablanca", "rabat"],
  nigeria: ["nigeria", "lagos", "abuja"],
  kenya: ["kenya", "nairobi"],
  "united states": [
    "united states",
    "united states of america",
    "usa",
    "us",
    "u s",
    "u s a",
    "new york",
    "nyc",
    "san francisco",
    "seattle",
    "austin",
    "boston",
    "chicago",
    "los angeles",
    "denver",
    "atlanta",
    "miami",
    "dallas",
    "houston",
    "washington dc",
    "san jose",
    "san diego",
    "philadelphia",
    "phoenix",
    "remote us",
    "california",
    "texas",
    "florida",
    "illinois",
    "massachusetts",
    "colorado",
    "georgia usa",
    "north carolina",
    "virginia",
    "new jersey",
    "pennsylvania",
    "ohio",
    "michigan",
    "arizona",
    "oregon",
    "minnesota",
    "tennessee",
    "utah",
  ],
  canada: ["canada", "toronto", "vancouver", "montreal", "ottawa", "calgary"],
  india: [
    "india",
    "bangalore",
    "bengaluru",
    "mumbai",
    "delhi",
    "hyderabad",
    "pune",
    "chennai",
    "noida",
    "gurgaon",
    "gurugram",
  ],
  singapore: ["singapore"],
  australia: ["australia", "sydney", "melbourne", "brisbane", "perth"],
  brazil: ["brazil", "brasil", "sao paulo", "rio de janeiro"],
  mexico: ["mexico", "mexico city", "guadalajara", "monterrey"],
  philippines: ["philippines", "manila"],
  japan: ["japan", "tokyo", "osaka"],
  china: ["china", "beijing", "shanghai", "shenzhen"],
};

const EU = [
  "romania",
  "spain",
  "germany",
  "netherlands",
  "france",
  "italy",
  "poland",
  "ireland",
  "belgium",
  "austria",
  "portugal",
  "czechia",
  "sweden",
  "denmark",
  "finland",
  "hungary",
  "greece",
  "bulgaria",
  "croatia",
  "slovakia",
  "slovenia",
  "lithuania",
  "latvia",
  "estonia",
  "luxembourg",
  "malta",
  "cyprus",
];
const EUROPE = [
  ...EU,
  "united kingdom",
  "switzerland",
  "norway",
  "iceland",
  "serbia",
  "moldova",
  "ukraine",
];
const MIDDLE_EAST = [
  "united arab emirates",
  "saudi arabia",
  "qatar",
  "israel",
  "turkey",
  "egypt",
];
const AFRICA = ["south africa", "morocco", "nigeria", "kenya", "egypt"];

/** Region -> countries, plus the region's own words. */
const REGIONS: Record<string, { countries: string[]; words: string[] }> = {
  eu: { countries: EU, words: ["eu", "european union", "europe"] },
  "european union": {
    countries: EU,
    words: ["eu", "european union", "europe"],
  },
  europe: { countries: EUROPE, words: ["europe", "eu", "european union"] },
  emea: {
    countries: [...EUROPE, ...MIDDLE_EAST, ...AFRICA],
    words: ["emea", "europe", "eu", "middle east", "africa"],
  },
  "middle east": {
    countries: MIDDLE_EAST,
    words: ["middle east", "mena", "gcc"],
  },
  gcc: {
    countries: ["united arab emirates", "saudi arabia", "qatar"],
    words: ["gcc", "middle east"],
  },
  africa: { countries: AFRICA, words: ["africa"] },
};

/** Short names people type for a country. */
const COUNTRY_ALIASES: Record<string, string> = {
  uk: "united kingdom",
  gb: "united kingdom",
  britain: "united kingdom",
  england: "united kingdom",
  us: "united states",
  usa: "united states",
  america: "united states",
  uae: "united arab emirates",
  emirates: "united arab emirates",
  dubai: "united arab emirates",
  ksa: "saudi arabia",
  czech: "czechia",
  "czech republic": "czechia",
  holland: "netherlands",
  "the netherlands": "netherlands",
};

const US_STATES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(
    " ",
  ),
);

function phraseRegex(words: Iterable<string>): RegExp | null {
  const parts = [...new Set(words)]
    .filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (parts.length === 0) return null;
  return new RegExp(`(?:^| )(?:${parts.join("|")})(?: |$)`);
}

/** All words for one persona place ("EU", "Romania", "Dubai", "remote EMEA", or any free text). */
export function placeWords(place: string): string[] {
  const p = normalize(place)
    .replace(/^remote /, "")
    .trim();
  if (!p) return [];
  const region = REGIONS[p];
  if (region) {
    return [
      ...region.words,
      ...region.countries.flatMap((c) => COUNTRIES[c] ?? [c]),
    ];
  }
  const country = COUNTRY_ALIASES[p] ?? p;
  if (COUNTRIES[country]) return COUNTRIES[country];
  return [p];
}

const ALL_KNOWN = phraseRegex([
  ...Object.values(COUNTRIES).flat(),
  ...Object.values(REGIONS).flatMap((r) => r.words),
  "americas",
  "latam",
  "apac",
  "asia",
  "north america",
]) as RegExp;

const ANYWHERE =
  /(?:^| )(?:worldwide|anywhere|global|globally|international|any location|work from anywhere)(?: |$)/;

/** Location line plus inferred words (US state codes, source country hint), normalized. */
export function locationText(location: string, countryHint?: string): string {
  let extra = "";
  const state = location.match(/,\s*([A-Z]{2})\b/);
  if (state && US_STATES.has(state[1] as string)) extra += " united states";
  if (countryHint) extra += ` ${normalize(countryHint)}`;
  return ` ${normalize(location)}${extra} `.replace(/\s+/g, " ");
}

export interface PlaceMatcher {
  /** True when an on-site job in this location is acceptable. */
  onSite(loc: string): boolean;
  /** True when a remote job with this location line is acceptable. */
  remote(loc: string): boolean;
}

export function placeMatcher(
  places: string[],
  acceptRemote: boolean,
): PlaceMatcher {
  // "remote EMEA" means: remote jobs limited to EMEA are fine, on-site jobs there are not.
  const remoteOnly = places.filter((p) => /^remote\s/i.test(p.trim()));
  const onSitePlaces = places.filter((p) => !remoteOnly.includes(p));
  const re = phraseRegex(onSitePlaces.flatMap(placeWords));
  const remoteRe = phraseRegex(remoteOnly.flatMap(placeWords));
  const words = places.flatMap(placeWords);
  const europeish = words.some(
    (w) => EUROPE.includes(w) || w === "europe" || w === "eu",
  );
  const remoteRegion = europeish
    ? phraseRegex([
        "europe",
        "eu",
        "emea",
        "european union",
        "cet",
        "cest",
        "eet",
      ])
    : null;
  const onSite = (loc: string) => (re ? re.test(loc) : false);
  return {
    onSite,
    remote(loc: string) {
      if (!acceptRemote) return false;
      if (onSite(loc) || remoteRe?.test(loc) || ANYWHERE.test(loc)) return true;
      if (remoteRegion?.test(loc)) return true;
      // Remote with no place limit at all.
      return !ALL_KNOWN.test(loc);
    },
  };
}
