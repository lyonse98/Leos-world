// GENERATED — do not hand-edit. Built by
// scripts/route-mode/build-story-dates.mjs from TWO gated
// inputs resolved against the custody export of record
// (shelf-export-2026-12-06-wave-i5-close.json): the library's key-dates seed
// (70 entries) and the library's gated
// date index (868 entries, date-index.json).
// 623 dated entries keyed over 398 tellings and
// 251 distinct dates. Excluded: 54 seed entries and
// 222 index entries by the §13 state gate (their tellings
// are text-state — the tours hold no telling to prefer, and
// the pre-render fence forbids minting one); 23 index
// entries gate-held (their flags govern presentation, and
// the app would assert the day flatly); 0 index entries
// with no row in the export of record; 16 index entries
// already keyed at the same (telling, month-day) — the seed
// stands. The App joins library rows to this map at
// runtime — no DB change, no per-serve fetch: the date
// rides the app bundle exactly like the memorial set and
// the route tags.

/**
 * The On This Day date index (Dec 5, 2026; expanded
 * Dec 6, 2026): one HISTORICAL layer — anniversaries and
 * dated happenings from the record, keyed to the exact
 * telling each gated entry names. A date in this index is
 * a claim: every entry traces 1:1 to a gated key-dates or
 * date-index entry AND to the audio telling it dates. A
 * telling may carry several keyed dates (its record holds
 * several dated happenings); its list is calendar-ordered.
 * No prose-mined dates (a date string appearing
 * incidentally in another telling's text is not that
 * telling's date), no live events, no feed. Dates whose
 * subjects fall under the D4 exclusion do not exist here
 * at all — the generator aborts rather than key one. A
 * telling absent from this map simply has no keyed date
 * — the safe direction: a day with nothing keyed to the
 * pool at hand degrades silently to the standing
 * composition.
 */
export interface StoryDate {
  /** Month of the happening, 1–12. */
  month: number;
  /** Day of the month. */
  day: number;
  /** The year it happened (the anniversary's root). */
  year: number;
  /** The gated entry's own record of the happening. */
  label: string;
}

/** place_key + '|' + angle → the telling's keyed dates, calendar-ordered. */
export const STORY_DATES: Record<string, StoryDate[]> = {
  "adalbertos|landmark_origin": [{ month: 5, day: 10, year: 2026, label: "This article is partly an obituary: on May 10, 2026, after thirty-eight years, it closed." }],
  "addie mcgill/david o dryden house spec house no 1|landmark_origin": [
    { month: 6, day: 23, year: 2011, label: "The house stands within the blocks that four years later, on June 23, 2011, became the North Park Dryden Historic District — the six-block concentration of 136 homes along Pershing Avenue and 28th Street, more than a hundred of them contributing, twenty credited to Dryden himself." },
    { month: 9, day: 27, year: 2007, label: "The register's numbering is a catalogue, not a chronology: No. 1 is simply the first of Dryden's Pershing-and-28th speculations to be individually designated, which it was on September 27, 2007." },
  ],
  "adolphus hatcher house|landmark_origin": [
    { month: 8, day: 6, year: 1888, label: "University Heights was subdivided by the College Hill Land Association in 1887, and its subdivision map was filed on August 6, 1888, on the promise that a branch college of what would become the University of Southern California would rise on the mesa." },
    { month: 10, day: 22, year: 2015, label: "On October 22, 2015, the city's Historical Resources Board designated the Adolphus Hatcher House as a historical resource under Criterion C, with a period of significance of 1910 — the designation formally excluding a 170-square-foot rear bedroom addition built outside that period." },
  ],
  "adolphus hatcher house|landmark_people": [{ month: 10, day: 22, year: 2015, label: "On October 22, 2015, the Historical Resources Board designated the house — under Criterion C, period of significance 1910, as the house's origin story records — and the name it designated was not an architect's or a developer's." }],
  "ah quin|landmark_people": [{ month: 12, day: 5, year: 1848, label: "He was born on December 5, 1848, in a small village in the Kaiping district of Guangdong Province, southern China, and immigrated to the United States in 1868, at twenty, intending to send money home to lift his family's sagging fortunes." }],
  "ah sweet residences|landmark_origin": [
    { month: 2, day: 26, year: 1986, label: "In 1987 the property entered the National Register of Historic Places — entered on April 16, 1987, reference number 87000621 — and it had already been designated San Diego Historical Site 200 on February 26, 1986, on the local register." },
    { month: 4, day: 16, year: 1987, label: "In 1987 the property entered the National Register of Historic Places — entered on April 16, 1987, reference number 87000621 — and it had already been designated San Diego Historical Site 200 on February 26, 1986, on the local register." },
  ],
  "aizo and komume sogo farm|landmark_origin": [
    { month: 2, day: 26, year: 1954, label: "On February 26, 1954, their son Power Bunmei Sogo transferred the Bay Park property to his parents as joint owners." },
    { month: 7, day: 17, year: 1953, label: "On July 17, 1953, Aizo and Komume were among the first five Japanese-born residents naturalised in San Diego; Aizo was 80 and Komume was 59." },
  ],
  "albert and anna kenyon/archibald mccorkle house|landmark_origin": [{ month: 7, day: 28, year: 2011, label: "The Albert and Anna Kenyon/Archibald McCorkle House at 2832 Granada Avenue, in the South Park neighbourhood east of Balboa Park, was designated on July 28, 2011, under two of the city's criteria at once: Criterion C, for embodying the distinctive characteristics of the Craftsman style, and Criterion D, as a notable work of a master builder." }],
  "alberta security company/martin v melhorn spec house # 6|landmark_origin": [{ month: 10, day: 27, year: 2016, label: "On October 27, 2016, the city's Historical Resources Board designated the house under Criteria C and D, with a period of significance of 1923 — Criterion C for its architecture, Criterion D as a notable work of Master Builder Martin V. Melhorn." }],
  "alberta security company/martin v melhorn spec house #2|landmark_origin": [{ month: 10, day: 30, year: 2008, label: "The house came before the Historical Resources Board on October 30, 2008." }],
  "alberta security company/martin v melhorn spec house #4|landmark_origin": [{ month: 11, day: 20, year: 2015, label: "The house was designated on November 20, 2015, passing on the board's consent agenda under Criteria C and D with a period of significance of 1917 — architecture, and the notable work of Master Builder Martin V. Melhorn." }],
  "alexander schreiber spec house #2|landmark_origin": [{ month: 9, day: 22, year: 2005, label: "On September 22, 2005, the Historical Resources Board took up the house with a staff recommendation to designate under Criteria C and D — a distinctive example of its style, and a notable work of Master Builder Alexander Schreiber." }],
  "alexander schreiber spec house #3|landmark_origin": [{ month: 7, day: 27, year: 2006, label: "The city's designation, on July 27, 2006, put the point precisely: the house was designated under Criterion C as a distinctive example of a late expression of the Craftsman style, retaining good integrity, and under Criterion D as the notable work of Master Builder Alexander Schreiber." }],
  "alexander schreiber speculation house #5|landmark_origin": [{ month: 1, day: 26, year: 2012, label: "When the Historical Resources Board considered 4167 Palmetto Way on January 26, 2012, staff recommended designation under Criteria C and D with a period of significance of 1918, excluding the 1982 detached garage and the 1983 hobby shop later converted to an apartment." }],
  "alfred and jessica phinney/thomas l shepherd house|landmark_origin": [{ month: 10, day: 27, year: 2011, label: "When the Board acted on October 27, 2011, it designated the house with a period of significance of 1962 under two criteria." }],
  "alfred and julia southard house|landmark_origin": [{ month: 3, day: 27, year: 2008, label: "The Alfred and Julia Southard House came before the Historical Resources Board on March 27, 2008 (Report No. HRB-08-020)." }],
  "alice lee residence|landmark_origin": [{ month: 10, day: 4, year: 1974, label: "Seeing that impulse adapted to an urban San Diego canyon rim is rare enough that the city placed the home on its local historic register for that significance: the Alice Lee Residence is Historical Resource 99, designated on October 4, 1974, alongside its sister cottage at 98." }],
  "alonzo and sophia finley house|landmark_origin": [{ month: 2, day: 24, year: 2011, label: "1911 period of significance, and on February 24, 2011 the board passed the Finley House on its consent agenda — no debate, no opposition, the paperwork of a house whose case was its carpentry." }],
  "ammen and henrietta farenholt/ cliff may house|landmark_origin": [{ month: 10, day: 22, year: 2015, label: "The Historical Resources Board designated it on October 22, 2015, under Criterion C for its architecture and Criterion D as a notable work of Cliff May — passing it on the consent agenda, without discussion, which is its own kind of verdict." }],
  "anna dyblie spec house #1|landmark_origin": [{ month: 4, day: 26, year: 2018, label: "The Board designated the house on April 26, 2018, as Site No. 1295; the city's landmark list records it as a Spanish Colonial Revival house built in 1928." }],
  "anna vickers house|landmark_origin": [{ month: 9, day: 28, year: 2017, label: "The Board's report is candid about the architects' status: neither Webber, Staunton & Spaulding nor builder Henry Barkey has been established as a Master Architect or Master Builder, and staff recommended against designation under Criterion D. The house was designated on September 28, 2017, under Criterion C alone — for the style itself, and for how completely the 1928 fabric still conveys it." }],
  "augustus and louise cosgrove/chris cosgrove house|landmark_origin": [{ month: 10, day: 26, year: 2017, label: "At 3202 Curtis Street in Loma Portal, on a corner lot a few blocks inland from San Diego Bay, stands a one-storey house the City of San Diego added to its Register of Historic Resources on October 26, 2017, as Site No. 1272." }],
  "b franklin and helen mahoney/richard requa house|landmark_origin": [{ month: 1, day: 24, year: 2013, label: "The house was designated on January 24, 2013, under Criteria C and D, with a period of significance of 1921: Criterion C for the Spanish Eclectic design, Criterion D as a notable work of Master Architect Richard Requa." }],
  "balboa park golf course|landmark_sports": [{ month: 4, day: 5, year: 1919, label: "The Balboa Park Golf Course, laid out across the canyons and mesa east of Balboa Park's museum row, opened on April 5, 1919 as the city's first municipal course: nine holes, 2,700 yards, dirt fairways and oiled sand greens, built for $1,845.81 to a design by a local club professional, Frank Szarfinzky." }],
  "balboa park|landmark_event": [
    { month: 2, day: 28, year: 1948, label: "The road opened on February 28, 1948 as U.S. 395, the Cabrillo Freeway — the first freeway in San Diego County." },
    { month: 3, day: 25, year: 1941, label: "On March 25, 1941, that vote was held on a 200-foot-wide right-of-way through Cabrillo Canyon, the deep gorge that runs under the Cabrillo Bridge at the park's western edge." },
    { month: 10, day: 2, year: 1935, label: "Six years earlier the park had hosted the California Pacific International Exposition, and on October 2, 1935 President Franklin D. Roosevelt had crossed the bridge — as he had first done in 1914 as Assistant Secretary of the Navy — and addressed a crowd at Balboa Stadium for the exposition." },
  ],
  "balboa park|landmark_origin": [
    { month: 2, day: 4, year: 1870, label: "The California Legislature ratified the grant on February 4, 1870." },
    { month: 5, day: 26, year: 1868, label: "The city's trustees set aside 1,400 acres as a public park" },
  ],
  "balboa park|landmark_people": [
    { month: 3, day: 24, year: 1940, label: "She died on March 24, 1940. A bronze statue of her was erected in the park in 1998, and her fuller story stands in the library at Kate Sessions." },
    { month: 9, day: 22, year: 1935, label: "At the California Pacific International Exposition, on September 22, 1935, a day was dedicated to Sessions and she was named the \"Mother of Balboa Park\"." },
  ],
  "ballast point|landmark_origin": [
    { month: 2, day: 5, year: 1858, label: "By February 5, 1858, the Packard company had killed twelve grey whales and recovered five, for 150 barrels of oil worth $2,000: a first season that already contained the industry's whole arithmetic, in which most of the work and most of the whales were lost to the sea." },
    { month: 12, day: 6, year: 1932, label: "Today the spit lies inside Naval Base Point Loma, closed ground, with the state landmark plaques standing in a half-circle at the end of Rosecrans Street — California Historical Landmark No. 50, registered December 6, 1932, the plaque text giving the compressed version: the brothers came late in 1857, operations began the next year, the government took the property in 1869, whaling ended in 1873." },
  ],
  "bazaar del mundo|landmark_origin": [
    { month: 3, day: 15, year: 2005, label: "Powers protested the bid and lost; the state issued its notice to vacate effective March 15, 2005, and Delaware North took over on June 1, 2005." },
    { month: 6, day: 1, year: 2005, label: "Powers protested the bid and lost; the state issued its notice to vacate effective March 15, 2005, and Delaware North took over on June 1, 2005." },
    { month: 6, day: 21, year: 1971, label: "The state and Bazaar del Mundo had entered their concession agreement on June 21, 1971." },
    { month: 10, day: 17, year: 2003, label: "On October 17, 2003, the state issued its notice of intent to award the concession to Delaware North, a Buffalo-based stadium-food company." },
    { month: 11, day: 4, year: 1971, label: "November 4, 1971. The state and Bazaar del Mundo had entered their concession agreement on June 21, 1971." },
    { month: 12, day: 19, year: 2024, label: "In 2023 the California Restaurant Association gave her its Lifetime Achievement Award, and on December 19, 2024, the city unveiled an honorary street name in her honour: Diane Powers Way, on San Diego Avenue at Twiggs Street, a short walk from the plaza where the boarded-up motel stood." },
  ],
  "belmont park|landmark_building": [
    { month: 7, day: 4, year: 1925, label: "It opened on July 4, 1925. Contemporary and later accounts agree on the speed of the build, if not the exact count: a crew of more than a hundred men raised it in a matter of weeks." },
    { month: 12, day: 27, year: 1978, label: "The coaster was designated a San Diego historic landmark in 1973, added to the National Register of Historic Places on December 27, 1978, and designated a National Historic Landmark in 1987 — listed, in the Park Service's words, as a significant example of an early-20th-century wooden roller coaster and one of the only remaining structures of the Mission Beach Amusement Center." },
  ],
  "belmont park|landmark_event": [
    { month: 3, day: 18, year: 1981, label: "The coaster — renamed Earthquake in its last operating years — was damaged by two arson attacks, on February 27 and March 18, 1981, nineteen days apart." },
    { month: 8, day: 11, year: 1990, label: "August 11, 1990. The reopening was scheduled for August 7, 1990, and delayed by a broken sprocket." },
  ],
  "belmont park|landmark_origin": [
    { month: 6, day: 7, year: 1926, label: "Spreckels died on June 7, 1926, less than a year after opening day, and his organisation granted the entertainment centre to the city of San Diego." },
    { month: 7, day: 4, year: 1925, label: "The park opened on July 4, 1925, as the Mission Beach Amusement Center, built by sugar magnate John D. Spreckels on a narrow sandbar between the Pacific and Mission Bay — and, as the National Park Service puts it plainly, Spreckels built the amusement center and its roller coaster \"in order to stimulate real estate sales and attract people to his street car line.\"" },
    { month: 8, day: 11, year: 1990, label: "What followed is the park's defining episode, and I give it its own telling in the years the coaster nearly died: demolition threats, two arson fires in 1981, and a citizens' committee that fought the wrecking ball with paperwork — a National Register listing in 1978 and National Historic Landmark designation in 1987 — until a full restoration returned the Dipper to service on August 11, 1990." },
  ],
  "belmont park|landmark_people": [
    { month: 6, day: 7, year: 1926, label: "He died on June 7, 1926, the wealthiest man in San Diego, eleven months after his amusement centre opened." },
    { month: 8, day: 16, year: 1853, label: "John Diedrich Spreckels was born in Charleston, South Carolina, on August 16, 1853, grew up in San Francisco, and studied chemistry and mechanical engineering in Hanover, Germany, before going to work in his father Claus's sugar business." },
  ],
  "ben and frieda kaplan house|landmark_origin": [{ month: 6, day: 28, year: 2012, label: "When the city's Historical Resources Board designated it on June 28, 2012, staff's finding was precise — the house embodies the distinctive characteristics of Custom Ranch architecture and retains a good level of integrity from its 1958 construction." }],
  "ben and ruth rubin house|landmark_origin": [{ month: 3, day: 28, year: 2019, label: "The Historical Resources Board took up the house on March 28, 2019, and voted 8–1 to designate it, on staff's recommendation, with a period of significance of 1949–1951 under Criterion C — the criterion for a resource that embodies the distinctive characteristics of a style, type or period." }],
  "benjamin f dillingham iii house|landmark_origin": [{ month: 9, day: 28, year: 2023, label: "On September 28, 2023, the City of San Diego's Historical Resources Board designated the house as a historical resource with a period of significance of 1983 to 2017 under HRB Criterion B — the criterion for association with a significant person — by a vote of 10-0." }],
  "bertha b mitchell house|landmark_origin": [{ month: 7, day: 28, year: 2011, label: "On July 28, 2011, the Historical Resources Board designated the Bertha B. Mitchell House as a historical resource under Criterion C, with a period of significance of c." }],
  "bertram goodhue|landmark_people": [
    { month: 1, day: 1, year: 1915, label: "The exposition opened on January 1, 1915. Visitors walked into a plaster-and-timber dreamscape — the halls were temporary construction, staff ornament over light framing, as the park's building history tells — and declined to treat it as temporary." },
    { month: 4, day: 23, year: 1924, label: "He died on April 23, 1924, five days short of his fifty-fifth birthday, survived by his wife Lydia and a son." },
    { month: 4, day: 28, year: 1869, label: "Bertram Grosvenor Goodhue was born on April 28, 1869 in Pomfret, Connecticut." },
  ],
  "blanche barry apartments|landmark_origin": [{ month: 11, day: 18, year: 2021, label: "The building was identified in the 2016 Uptown Community Plan Area Historic Resources Survey as appearing individually eligible for local listing, and on November 18, 2021, the Historical Resources Board designated the Blanche Barry Apartments as a historical resource under Criterion C, with a period of significance of 1926 — the designation excluding the rear additions and two garage apartments modified outside that period." }],
  "buddhist temple of san diego|landmark_origin": [
    { month: 1, day: 19, year: 1943, label: "On January 19, 1943, vandals broke in and set a fire, apparently to cover the theft of the stored belongings; the blaze extensively damaged the second floor, including the Hondo, the main hall, and the Onaijin, the altar section." },
    { month: 1, day: 27, year: 1916, label: "On January 27, 1916, after two weeks of rain, the Otay Dam broke, and the flood through the Otay Valley killed eleven people, Japanese farmers living in a camp there among them." },
    { month: 3, day: 24, year: 1942, label: "The temple grounds were leased out — first, on March 24, 1942, to the National Youth Administration, which built barracks on the parking lot as dormitories for defence workers — and members' belongings were stored in the building." },
    { month: 5, day: 26, year: 1926, label: "The discussions took ten years to bear fruit: on May 26, 1926, the first Buddhist church in San Diego was formed, holding services on the second floor of a building at Sixth Avenue and Market Street." },
    { month: 8, day: 1, year: 1943, label: "The United Service Organizations signed a lease on August 1, 1943, and held the property until July 1947." },
    { month: 10, day: 31, year: 1942, label: "When the NYA lease lapsed on October 31, 1942, the temple sat vacant." },
  ],
  "buddhist temple of san diego|landmark_people": [
    { month: 3, day: 24, year: 1942, label: "Before the removal, on March 24, 1942, the property had been leased to the National Youth Administration, which used the grounds as dormitories for defence workers; the congregation's belongings were stored inside the building itself." },
    { month: 8, day: 1, year: 1943, label: "On August 1, 1943, the United Service Organizations signed a lease on the building — a lease whose income helped fund the repairs." },
    { month: 10, day: 31, year: 1942, label: "The NYA did not renew its lease, and from October 31, 1942, the temple sat vacant." },
  ],
  "burlingame|landmark_origin": [
    { month: 1, day: 13, year: 1912, label: "When Joseph McFadden and George Buxton filed the subdivision map on January 13, 1912 — map number 1402, a date the city's designation record still treats as the district's founding document — they marketed the tract, in the Greater North Park community above Switzer Canyon, as \"The Tract of Character.\"" },
    { month: 6, day: 12, year: 2002, label: "The district was established as a Voluntary/Traditional Historical District on June 12, 2002, and amended to a Geographic/Traditional Historic District on November 29, 2007 — the second designation removing the voluntary element and covering the whole geography." },
    { month: 11, day: 29, year: 2007, label: "The district was established as a Voluntary/Traditional Historical District on June 12, 2002, and amended to a Geographic/Traditional Historic District on November 29, 2007 — the second designation removing the voluntary element and covering the whole geography." },
  ],
  "c arnholt smith/ ralph l frank house|landmark_origin": [{ month: 1, day: 22, year: 2009, label: "The house at 2293 San Juan Road was built in 1936, and on January 22, 2009 the Historical Resources Board designated it with a period of significance of 1936–1967 under Criteria B, C and D — for its association with a significant person, as an example of its architecture, and as the work of master architect Ralph L. Frank." }],
  "cabrillo national monument|landmark_event": [
    { month: 6, day: 24, year: 1542, label: "Juan Rodríguez Cabrillo sailed from Navidad, on Mexico's Pacific coast, on June 24, 1542 — the National Park Service counts 103 days to San Diego — in command of the San Salvador, La Victoria, and San Miguel, vessels he inherited from Pedro de Alvarado's aborted expedition after the viceroy of New Spain, Antonio de Mendoza, placed him in command on June 24, 1542." },
    { month: 9, day: 28, year: 1542, label: "On September 28, 1542, his ships entered the enclosed harbour below Point Loma, and the expedition named it for the day: Puerto de San Miguel, for Saint Michael." },
  ],
  "cabrillo national monument|landmark_origin": [
    { month: 9, day: 28, year: 1542, label: "Cabrillo sails into the bay he names San Miguel" },
    { month: 10, day: 14, year: 1913, label: "The monument arrived on October 14, 1913, when President Woodrow Wilson set aside the lighthouse and the surrounding half-acre as Cabrillo National Monument." },
  ],
  "captain manuel rosa house|landmark_origin": [{ month: 7, day: 25, year: 2013, label: "The Historical Resources Board's staff brought it forward on July 25, 2013, as the Horton and Helen Titus House: Horton and Helen Titus built it in 1928 as their personal residence, the A.M. Southard Company constructed it, and staff recommended designation under Criterion C alone, as a good example of Spanish Eclectic architecture." }],
  "carl and ethel mae sharp house|landmark_origin": [{ month: 1, day: 26, year: 2023, label: "January 26, 2023 was, by coincidence, a Sharp family double-header." }],
  "carl h heilbron/nathan rigdon house|landmark_origin": [
    { month: 5, day: 26, year: 2005, label: "The designation of May 26, 2005 — HRB Site 710 — is one of the fuller findings on this shelf of the register: Criterion B for Carl H. Heilbron, Criterion C for the Prairie architecture, Criterion D for Rigdon as master builder." },
    { month: 8, day: 22, year: 1880, label: "Carl H. Heilbron was born in Sacramento on August 22, 1880, and moved to San Diego with his family in 1888." },
  ],
  "casa de bandini|landmark_origin": [{ month: 12, day: 9, year: 1846, label: "Two months later, on December 9, 1846, Commodore Robert F. Stockton, who had made the house his headquarters, received an urgent message here: General Stephen W. Kearny's men were trapped near San Pasqual, and the rescue had to be ordered from this room." }],
  "casa de bandini|landmark_people": [{ month: 4, day: 5, year: 1851, label: "That very same year, on April 5, 1851, daughter Ysidora married Cave Johnson Couts Sr., a prominent San Diego rancher; they had eight children." }],
  "casa de carrillo|landmark_origin": [
    { month: 4, day: 15, year: 1829, label: "On April 15, 1829, Josefa slipped out — by one account with the help of her cousin Pío Pico, later a governor of California himself — rode to the bay, and boarded Fitch's vessel." },
    { month: 12, day: 6, year: 1932, label: "In late 1821 he built this house beside those trees for his close relative and fellow soldier Joaquín Carrillo and Joaquín's large family — the state's landmark record, California Historical Landmark No. 74, registered on December 6, 1932, gives the building its date and its builder in those terms." },
  ],
  "casa de la paz / the dunes|landmark_origin": [{ month: 5, day: 23, year: 2002, label: "It was during Robertson's ownership, on May 23, 2002, that the city designated the property, as Site No. 520; the city's landmark list describes it as a Spanish Eclectic house built in 1922." }],
  "casa de lopez|landmark_origin": [
    { month: 7, day: 29, year: 1846, label: "On July 29, 1846, the house stood close enough to events to witness them: Lopez's granddaughter Prudencia, drawing water from the nearby river bed, saw a troop of Frémont's volunteers marching towards the town and ran through the streets shouting, in Spanish, \"Here come a million Americans!\"" },
    { month: 12, day: 6, year: 1932, label: "The house was designated California Historical Landmark No. 60 — the state list dates the registration to December 6, 1932." },
  ],
  "casa de manana - casa madre|landmark_origin": [{ month: 12, day: 2, year: 1987, label: "On December 2, 1987, the Historical Site Board designated four structures: the Casa Madre at 849 Coast Boulevard, Ullrich's small office at 722 Coast Boulevard, and two cottages at 809 and 825 Coast Boulevard — entered on the register as Site Nos." }],
  "cave store and professor shultz' tunnel leading to the sunny jim cove|landmark_origin": [
    { month: 4, day: 28, year: 1999, label: "Municipal registers are not given to whimsy, but the City of San Diego's entry, word for word, is \"Cave Store & Professor Shultz' Tunnel Leading to the Sunny Jim Cove\" — a shop, a tunnel, and a cave, designated as one historical resource on April 28, 1999, as Site No. 380." },
    { month: 12, day: 18, year: 1902, label: "The rivalry turned physical: on December 18, 1902, the San Diego Union reported \"a little difficulty\" between Diamond and Schultz, ending in Diamond's arrest on a charge of battery on the professor." },
  ],
  "cecil roper house|landmark_origin": [{ month: 1, day: 28, year: 2010, label: "On January 28, 2010, the Historical Resources Board voted 6–1 to designate the house, adjusting the period of significance to 1963–1964." }],
  "charles and flora butler house|landmark_origin": [{ month: 6, day: 22, year: 2006, label: "When the Historical Resources Board designated the house on June 22, 2006, the staff recommendation was unusually warm in its economy: designation under Criterion C as an excellent early example of the Craftsman style, utilising many characteristics of the style such as form, detail, workmanship and materials." }],
  "charles and hazel hassell house|landmark_origin": [{ month: 4, day: 24, year: 2014, label: "The Historical Resources Board designated the house on April 24, 2014, under HRB Criterion C, with a period of significance of 1929 — and the designation is unusually honest about what it does not cover." }],
  "charles and marie brenner spec house #1|landmark_origin": [{ month: 3, day: 22, year: 2012, label: "\" The certified local government record of the designation, made on March 22, 2012, nonetheless lists the property under the name Charles and Marie Brenner Spec." }],
  "charles and matie sumner house|landmark_origin": [{ month: 6, day: 20, year: 1914, label: "It is broad, horizontal and composed, a Prairie School design in a city that was about to fall headlong for Spanish fantasy, and it carries a documented pedigree: the architects were Bristow and Lyman, the commission came from Charles Sumner, and the building permit was filed on June 20, 1914." }],
  "charles d and laura k larkins house|landmark_origin": [{ month: 8, day: 23, year: 2007, label: "At number 347 stands the Charles D. and Laura K. Larkins House, built in 1931 and designated by the City of San Diego on August 23, 2007, as Site No. 830 on the Register of Historic Resources." }],
  "charles freson house|landmark_origin": [{ month: 11, day: 17, year: 2005, label: "At 4185 Jackdaw Street in Mission Hills, on the mesa rim where the street grid pitches down toward the freeway canyon, stands a single-storey bungalow that the city designated on November 17, 2005 — under Criterion C, architecture, and no other." }],
  "charles hatfield|landmark_people": [
    { month: 1, day: 5, year: 1916, label: "Rain began on January 5, 1916, and grew heavier day by day." },
    { month: 1, day: 12, year: 1958, label: "He died on January 12, 1958, and took his formula with him." },
    { month: 12, day: 8, year: 1915, label: "On December 8, 1915, the council received Hatfield's letter." },
  ],
  "chicano park|landmark_event": [
    { month: 3, day: 23, year: 1973, label: "The organised beginning came on March 23, 1973, when nearly 300 people helped paint over a single weekend; members of the Royal Chicano Air Force, the Sacramento artists' collective, took part alongside Los Toltecas en Aztlán and local painters." },
    { month: 12, day: 23, year: 2016, label: "The park was listed on the National Register of Historic Places in 2013 for its association with the Chicano movement, and on December 23, 2016, it was designated a National Historic Landmark, the nomination describing the Monumental Murals as a significant and unique example of public Chicana/o master mural artwork in the United States." },
  ],
  "chicano park|landmark_origin": [
    { month: 1, day: 23, year: 2013, label: "The recognition came in stages, each one a reversal of the ground's original status in official eyes: designated a San Diego historic site in 1980, its murals recognised as public art in 1987, listed on the National Register of Historic Places on January 23, 2013, and designated a National Historic Landmark on December 23, 2016 — the sequence is traced in the park's recent history." },
    { month: 4, day: 22, year: 1970, label: "Chicano Park was founded that day, April 22, 1970 — coincidentally the first Earth Day." },
    { month: 12, day: 23, year: 2016, label: "The recognition came in stages, each one a reversal of the ground's original status in official eyes: designated a San Diego historic site in 1980, its murals recognised as public art in 1987, listed on the National Register of Historic Places on January 23, 2013, and designated a National Historic Landmark on December 23, 2016 — the sequence is traced in the park's recent history." },
  ],
  "chicano park|landmark_people": [{ month: 6, day: 20, year: 2011, label: "On June 20, 2011, five of the original artists — Felipe Adame, Victor Ochoa, Norma Montoya, Guillermo Rosette and Michael Schnorr — put paint to concrete and began the restoration in earnest, nine years after the grant's approval, working with the Chicano Park Steering Committee." }],
  "chicano park|landmark_recent": [
    { month: 1, day: 23, year: 2013, label: "On January 23, 2013, it was listed on the National Register of Historic Places, owing to its association with the Chicano movement." },
    { month: 10, day: 8, year: 2022, label: "After years of grassroots organising, the Chicano Park Museum and Cultural Center opened on October 8, 2022, at 1960 National Avenue, a short walk from the pylons." },
    { month: 12, day: 23, year: 2016, label: "Then, on December 23, 2016, the Secretary of the Interior designated it a National Historic Landmark — the highest level of recognition the federal system gives — with the designation taking practical effect in the new year." },
  ],
  "children's pool|landmark_building": [
    { month: 3, day: 27, year: 1931, label: "On March 27, 1931, the crews closed the wall's four wooden grillages — the sluiceway structures that let water circulate while breaking its force." },
    { month: 4, day: 4, year: 1931, label: "The Children's Pool and its seawall were completed on April 4, 1931, and dedicated on May 31, 1931." },
    { month: 5, day: 31, year: 1931, label: "The Children's Pool and its seawall were completed on April 4, 1931, and dedicated on May 31, 1931." },
    { month: 9, day: 17, year: 1930, label: "\" Construction began on September 17, 1930, with a timber trestle assembled as a working platform over the surf, trenching, and a pile driver — building a wall against the ocean from inside the ocean, hampered throughout, the record says, by the unruly water it was meant to tame." },
  ],
  "children's pool|landmark_event": [{ month: 1, day: 1, year: 2010, label: "In 2009 the state amended the 1931 trust to allow the beach to serve as a marine mammal sanctuary, effective January 1, 2010, and the city chose to let the seals stay." }],
  "children's pool|landmark_origin": [{ month: 4, day: 4, year: 1931, label: "The Children's Pool was completed on April 4, 1931, and dedicated on May 31." }],
  "chula vista bayfront|landmark_place": [
    { month: 4, day: 2, year: 2025, label: "On April 2, 2025, the Port opened Sweetwater Park — 39 acres of new public recreation space, the Port's largest park — on the northern bayfront beside the refuge, tied by a bicycle path and promenade to the marinas and to the Living Coast Discovery Center on Gunpowder Point." },
    { month: 5, day: 15, year: 2025, label: "And on May 15, 2025, the anchor arrived: the Gaylord Pacific Resort, whose opening closed a planning saga older than most of the people who checked in that week." },
  ],
  "coronado brewing company|landmark_origin": [{ month: 8, day: 30, year: 1996, label: "When the doors officially swung open on August 30, 1996, it was simply an earnest neighbourhood spot where the town could gather over fresh local pints." }],
  "councilman fred heilbron house|landmark_origin": [
    { month: 4, day: 15, year: 1926, label: "On April 15, 1926, at Councilman Heilbron's request, the City of San Diego filed its application to divert 155 cubic feet per second from the Colorado River — a claim respectable engineers considered fantasy, and the foundation every later pipeline depended on." },
    { month: 6, day: 9, year: 1944, label: "When wartime military growth drained the region's stored water, the San Diego County Water Authority was organised on June 9, 1944 under his leadership." },
    { month: 8, day: 24, year: 1877, label: "Heilbron was born in Sacramento on August 24, 1877, and arrived in San Diego with his family in 1888, when water was sold from horse-drawn wagons at twenty-five cents a pail." },
  ],
  "councilman fred heilbron house|landmark_people": [
    { month: 2, day: 14, year: 1973, label: "\" He died at the Mission Hills house on February 14, 1973, aged ninety-five, having told a reporter gathering material for his obituary not to worry: he had already outlasted four reporters assigned the same job." },
    { month: 6, day: 9, year: 1944, label: "When wartime San Diego began draining its reservoirs, the San Diego County Water Authority was organised on June 9, 1944, under Heilbron's leadership, and he chaired it for almost thirty years." },
    { month: 8, day: 24, year: 1877, label: "Fred Heilbron was born in Sacramento on August 24, 1877, the son of J. H. Frederich Heilbron, a Hanover-born, architecture-trained immigrant who had come to California in 1866." },
    { month: 12, day: 29, year: 1969, label: "On December 29, 1969, aged ninety-two, he typed his resignation to the Metropolitan board." },
  ],
  "crystal pier|landmark_origin": [
    { month: 4, day: 25, year: 1925, label: "On April 25, 1925, he placed a classified ad in the San Diego Union announcing plans for a million-dollar pier in Pacific Beach." },
    { month: 7, day: 4, year: 1927, label: "Pickering's Pleasure Pier opens over the Pacific Beach surf" },
  ],
  "david and beverly reed house|landmark_origin": [{ month: 9, day: 26, year: 2013, label: "On September 26, 2013, the Historical Resources Board designated the David and Beverly Reed House at 1541 Garrison Place, in the Peninsula community, as a historical resource under Criterion C — the architecture criterion — with a period of significance of 1955–1957." }],
  "david o dryden spec house #1|landmark_origin": [
    { month: 3, day: 25, year: 2010, label: "On March 25, 2010, the Board designated it under Criterion D alone — as the work of Master Builder David O. Dryden." },
    { month: 8, day: 25, year: 2011, label: "On August 25, 2011, the Board amended the designation to include Criterion C, with a period of significance of 1915." },
  ],
  "david o dryden spec house #2|landmark_origin": [
    { month: 1, day: 26, year: 2012, label: "On January 26, 2012, the board designated it under Criterion D — the master-builder criterion — with a period of significance of 1916, as a notable work of Master Builder David O. Dryden." },
    { month: 6, day: 23, year: 2011, label: "First, on June 23, 2011, it entered the register as a contributing resource — Site 1008-039 — to the North Park Dryden Historic District, under Criterion F: one of the hundred-odd houses whose collective survival makes the district significant." },
  ],
  "david o dryden spec house #2|landmark_people": [
    { month: 1, day: 26, year: 2012, label: "And on January 26, 2012, this house — the one he had lived in and sold to the dentist in the last good winter — was individually designated under Criterion D as his notable work." },
    { month: 6, day: 23, year: 2011, label: "On June 23, 2011, his body of work was recognised at landscape scale when the board designated the North Park Dryden Historic District — a hundred-plus houses, twenty of them his, the largest concentration of his work in the city." },
  ],
  "dean and mabel calland spec house #1|landmark_origin": [{ month: 7, day: 26, year: 2018, label: "The Historical Resources Board designated it on July 26, 2018, under HRB Criterion C, with a period of significance of 1929, on a research report prepared by Legacy 106, Inc." }],
  "delawie residence iii - the village|landmark_origin": [{ month: 11, day: 8, year: 2007, label: "The Board designated the house on November 8, 2007 — while the architect was still living, and indeed in the room: the minutes close the consent action by recording the chair's thanks to Homer Delawie for coming to the meeting." }],
  "depew building company / edward depew spec house #1|landmark_origin": [{ month: 10, day: 27, year: 2016, label: "On October 27, 2016, the Historical Resources Board designated it under Criteria C and D, with a period of significance of 1939, expressly excluding the rear addition of 1969." }],
  "derbys dike|landmark_event": [{ month: 6, day: 10, year: 1936, label: "The state's landmark text, registered as California Historical Landmark No. 244 on June 10, 1936, is admirably blunt about the outcome's limits: the river was not fully harnessed until the 1950s." }],
  "dixon house|landmark_origin": [{ month: 1, day: 27, year: 2000, label: "At 3838 Dixon Place it is, instead, 1898: a Queen Anne Victorian, built by Albert Dixon, designated San Diego Historic Landmark No. 401 on January 27, 2000." }],
  "dog beach and south mission beach|landmark_origin": [{ month: 5, day: 30, year: 1972, label: "Ordinance 10843 makes Dog Beach official" }],
  "donna and harold lush house|landmark_origin": [{ month: 4, day: 25, year: 2002, label: "At 1576 Willow Street stands the Donna and Harold Lush House, a Spanish Eclectic house built in 1928 and designated San Diego Historic Landmark No. 516 on April 25, 2002." }],
  "dr david and margaret higbee house|landmark_origin": [{ month: 5, day: 25, year: 2017, label: "The city designated it on May 25, 2017 — Historic Site No. 1252 — under Criterion C, for the architecture alone, excluding a rear addition built in 1945." }],
  "dr frank p and elizabeth k lenahan residence|landmark_origin": [{ month: 4, day: 27, year: 2000, label: "At number 2154 stands the residence of Dr. Frank P. Lenahan and his wife Elizabeth: a low-slung, timber-forward Arts and Crafts house, all broad roofline and deep shade, designated by the city on April 27, 2000 as Historic Site No. 414." }],
  "dryden historic district|landmark_origin": [{ month: 6, day: 23, year: 2011, label: "The Historical Resources Board approved the district on June 23, 2011 — the culmination, the Historical Society says, of a formal effort lasting over four years and an informal one going back almost twenty." }],
  "dutch flats|landmark_origin": [
    { month: 2, day: 25, year: 1927, label: "Charles A. Lindbergh, backed by St. Louis businessmen, contracted Ryan Airlines on February 25, 1927, to build an aeroplane to fly New York to Paris nonstop." },
    { month: 4, day: 28, year: 1927, label: "The aeroplane was assembled at the Ryan factory and flight-tested here: on April 28, 1927, Lindbergh took the Spirit of St. Louis up from Dutch Flats for twenty minutes, watched by the people who had built it." },
    { month: 5, day: 10, year: 1927, label: "\" Lindbergh departed the field on May 10, 1927, for St. Louis, then New York, then Paris — the first solo nonstop transatlantic flight, on May 20–21." },
  ],
  "ea and effie tindula house|landmark_origin": [{ month: 9, day: 25, year: 2009, label: "The house was designated on September 25, 2009, as HRB Site No. 931, under Criterion C. The board's own discussion that day is a small lesson in how preservation actually works: the members amended the staff's wording before passing it, restyling the house in the resolution as a Craftsman Bungalow with Colonial Revival stylistic influences, and writing specific features into the designation by name — the single-car detached garage, the front porch with its columns and clipped gable roof, and the scored concrete walkway." }],
  "earl and rosalie verdeckberg house|landmark_origin": [{ month: 2, day: 24, year: 2011, label: "When the Historical Resources Board designated the Earl and Rosalie Verdeckberg House at 3747 Milan Street on February 24, 2011 — it became Historical Landmark No. 983 — staff's recommendation specified a period of significance of 1931 under Criterion C, and added a clause: the designation excludes the family room and the second-story rear addition." }],
  "ed fletcher spec house|landmark_origin": [{ month: 1, day: 26, year: 2006, label: "The Historical Resources Board's own minutes of January 26, 2006 preserve the essentials." }],
  "ed fletcher spec house|landmark_people": [
    { month: 10, day: 15, year: 1955, label: "Fletcher died on October 15, 1955. Nearly every horizon in the county was touched by his ambition — and the smallest artifact of it still stands on B Street, dwarfed by the modern city: a one-storey bungalow built on spec, the quiet anchor for a fifteen-year-old who showed up with almost nothing, looked at a sun-baked desert, and decided to carve a civilisation out of the canyons." },
    { month: 12, day: 31, year: 1872, label: "Ed Fletcher was born in Littleton, Massachusetts, on December 31, 1872, a son of Charles Kimball and Anna Holton Fletcher." },
  ],
  "edmund and elsie herman/russell forester house|landmark_origin": [{ month: 3, day: 22, year: 2012, label: "When the Herman house came before the Historical Resources Board on March 22, 2012, staff recommended designation under three criteria: B, for association with a significant person; C, for architecture; and D, as a notable work of a master architect, with a period of significance of 1961–1980." }],
  "edward and iris bascomb/sim bruce richards house|landmark_origin": [{ month: 8, day: 23, year: 2018, label: "On August 23, 2018, city staff stood before the Historical Resources Board with a slide deck for a house at 887 Golden Park Avenue, and the recommendation was designation under two criteria: C, for its Organic Geometric architecture, and D, as a notable work of Master Architect Sim Bruce Richards." }],
  "edward and mabel rohde house|landmark_origin": [{ month: 9, day: 22, year: 2011, label: "On September 22, 2011, the Historical Resources Board took up its designation — report HRB-11-055, trailed from the August meeting — and the item passed on the consent agenda, the board's quiet way of saying the case was clear." }],
  "edwin and rose emerson/hurlburt and tifal house|landmark_origin": [
    { month: 1, day: 29, year: 1924, label: "Only then could the chain of sales run its course — Esther Cullen to realtor Josephine Shields, and Shields to Edwin A. and Rose L. Emerson, by deed recorded January 29, 1924." },
    { month: 11, day: 12, year: 1924, label: "Emerson filed for sewer connection in June 1924 and water that October; the Notice of Completion is dated November 12, 1924." },
  ],
  "edwin k hurlbert/gustav hanssen house|landmark_origin": [
    { month: 1, day: 25, year: 2018, label: "The designation, recorded March 5, 2018, as HRB Site No. 1285 after a public hearing on January 25, 2018, runs to two findings." },
    { month: 3, day: 5, year: 2018, label: "The designation, recorded March 5, 2018, as HRB Site No. 1285 after a public hearing on January 25, 2018, runs to two findings." },
  ],
  "elmer and ida hall house|landmark_origin": [{ month: 11, day: 18, year: 2011, label: "The city designated it on November 18, 2011, as HRB Site No. 1030, with a period of significance of 1932, under Criterion C. One storey of the full vocabulary." }],
  "elmer and katherine muhl house|landmark_origin": [{ month: 3, day: 28, year: 2013, label: "When the property came before the Historical Resources Board on March 28, 2013, city staff recommended against designation, arguing that alterations — replacement windows among them — had cost the house its integrity." }],
  "emma spargle chanter/martin v melhorn house|landmark_origin": [{ month: 5, day: 26, year: 2011, label: "The city's Historical Resources Board designated it on May 26, 2011, under Criteria C and D, with a period of significance of 1922 — and the double name on the designation, Emma Spargle Chanter and Martin V. Melhorn, is the whole story in one line: the woman who commissioned the house, and the builder who made it worth keeping." }],
  "estelle and william mckenna spec house #1|landmark_origin": [{ month: 9, day: 24, year: 2015, label: "At 3315 Elliott Street in Loma Portal, the wager is still standing: the Estelle and William McKenna Spec House 1, built in 1933, designated by the City of San Diego's Historical Resources Board on September 24, 2015." }],
  "famosa slough|landmark_place": [{ month: 11, day: 16, year: 1990, label: "In September 1990 San Diego acquired the 25-acre southern portion as a wetlands preserve, on the Southern California Wetlands Recovery Project's account; a distinct parcel in the same acquisition — 20.45 acres of the slough lands, recorded in the City Council minutes — was acquired that November, on November 16, 1990, for $3,500,000 and dedicated as parkland, alongside the channel parcel that links the slough to the river — and in 1991 the slough was formally set aside as a public park." }],
  "fashion valley|landmark_building": [{ month: 10, day: 12, year: 1969, label: "Fashion Valley opened on October 12, 1969, after a soft launch that September, on a 78-acre site at 7007 Friars Road, developed by Ernest W. Hahn at a cost of $50 million." }],
  "fiesta island|landmark_recent": [{ month: 6, day: 10, year: 2021, label: "The fight ended, narrowly, on June 10, 2021, when the California Coastal Commission voted 6–5 to leave the dog park as it is — approving the city's Option B approach for the southwest corner." }],
  "fiesta island|landmark_sports": [{ month: 9, day: 25, year: 1974, label: "September 25, 1974. The race was conceived and directed by Jack Johnstone and Don Shanahan of the San Diego Track Club." }],
  "fort rosecrans national cemetery|landmark_building": [{ month: 10, day: 5, year: 1879, label: "Its first recorded burial was Private John T. Welch, on October 5, 1879, in a plot of about eight acres." }],
  "fort rosecrans national cemetery|landmark_event": [
    { month: 1, day: 7, year: 1908, label: "\" It was dedicated on January 7, 1908, before an estimated 2,500 people; the city closed its schools at noon so children could attend." },
    { month: 7, day: 21, year: 1905, label: "One face reads, \"To the Bennington's dead July 21, 1905.\"" },
  ],
  "fort rosecrans national cemetery|landmark_origin": [
    { month: 7, day: 21, year: 1905, label: "On the morning of July 21, 1905, the gunboat USS Bennington lay at anchor in San Diego Bay, raising steam to go to the aid of USS Wyoming, which had lost a propeller at sea." },
    { month: 7, day: 23, year: 1905, label: "At Fort Rosecrans, on the crest of Point Loma between San Diego Bay and the Pacific, that moment can be dated: July 23, 1905, when eight horse-drawn wagons came up the dirt road from downtown carrying the dead of the USS Bennington." },
    { month: 10, day: 5, year: 1879, label: "The National Cemetery Administration's National Register nomination gives the post cemetery its first recorded burial: Private John T. Welch, on October 5, 1879, in a plot of about eight acres attached to the San Diego Barracks." },
    { month: 12, day: 6, year: 1846, label: "In 1882, the remains of soldiers of the First Dragoons killed at the Battle of San Pasqual on December 6, 1846, were brought here for reinterment — the cemetery's first act of gathering the dead from somewhere else." },
  ],
  "fort rosecrans national cemetery|landmark_people": [
    { month: 1, day: 7, year: 1908, label: "Families later brought twelve of those men home; thirty-five remain in the plot, beneath the granite obelisk their fellow sailors of the Pacific Squadron paid for themselves and dedicated on January 7, 1908." },
    { month: 7, day: 23, year: 1905, label: "The largest single company in the early cemetery arrived on July 23, 1905." },
    { month: 10, day: 5, year: 1879, label: "The post cemetery's first recorded burial was Private John T. Welch, laid to rest on October 5, 1879, when the plot was an eight-acre burial ground for the San Diego Barracks." },
    { month: 12, day: 6, year: 1846, label: "Three years later the Army gathered an older group into the same ground: the remains of soldiers of the First Dragoons who had died at the Battle of San Pasqual on December 6, 1846, during the Mexican-American War, were reinterred here in 1882." },
  ],
  "francis w parker school|landmark_origin": [
    { month: 1, day: 1, year: 1913, label: "The main building was dedicated on January 1, 1913; an auditorium followed in 1919–20; the full quadrangle was completed in 1924." },
    { month: 9, day: 21, year: 2001, label: "The city designated the campus on September 21, 2001, as Historic Site No. 482 — and the designation recognises something more interesting than a pretty school." },
  ],
  "frank and frances young house|landmark_origin": [
    { month: 2, day: 25, year: 2016, label: "The detached garage is original 1927 work too; the designation, adopted February 25, 2016, excludes only the garage's 1964 laundry-room addition." },
    { month: 7, day: 8, year: 1896, label: "Francis \"Frank\" E. Young was born in Pennsylvania on July 8, 1896, took a civil engineering degree from the Carnegie Institute of Technology, and worked as a chief draftsman and contracting-firm manager before moving to San Diego in 1925 and founding the F.E. Young Construction Company." },
    { month: 12, day: 9, year: 1927, label: "In September 1927 his company bought Lot 16 in Block 8 of Sunset Cliffs, and completed the house on it by December 9, 1927." },
  ],
  "frank and mark claussen house|landmark_origin": [{ month: 4, day: 1, year: 1873, label: "The Frank and Mary Claussen House — the name the city's designation record carries, at 3544 Texas Street — was built in 1913, in Pauly's Addition, a subdivision whose map was filed with the county recorder on April 1, 1873." }],
  "frank sessions/emmor brooke weaver house|landmark_origin": [{ month: 3, day: 25, year: 2004, label: "The city designated it on March 25, 2004, as Historic Site No. 657, under three criteria at once — B for the person, C for the architecture, D for the master builder — and the double name on the designation tells both halves of the story: Frank Sessions, who commissioned it, and Emmor Brooke Weaver, who built it." }],
  "fred and harriet young spec house #1|landmark_origin": [{ month: 8, day: 26, year: 2021, label: "The Historical Resources Board took the house up on August 26, 2021, as report HRB-21-046, and designated it with a period of significance of 1927 under HRB Criterion C. The SOHO designation summary describes what the board saw: a Mission Revival style bungalow, circa 1927, with Spanish Eclectic influences, significant for exemplary architecture." }],
  "fred w osburn house|landmark_origin": [
    { month: 5, day: 24, year: 2012, label: "The board heard the item on May 24, 2012, and continued it — the minutes record one member wrestling aloud with how a \"vernacular\" house earns designation without the whole story behind it." },
    { month: 7, day: 26, year: 2012, label: "The board returned to the question on July 26, 2012, and designated the house." },
  ],
  "fredrick and ada sedgwick/pear pearson house|landmark_origin": [{ month: 5, day: 26, year: 2011, label: "On May 26, 2011, the Historical Resources Board designated the house on its consent agenda, following staff's recommendation: a period of significance of 1921, under HRB Criterion C and Criterion D together." }],
  "gaslamp quarter|landmark_origin": [{ month: 3, day: 24, year: 1869, label: "He spent about $50,000 building a wharf at the foot of Fifth Avenue, making Fifth the spine of the new town; on March 24, 1869, he sold $5,500 worth of lots in a single day." }],
  "gate one|landmark_origin": [{ month: 4, day: 30, year: 1997, label: "The base closed on April 30, 1997, and the gate stopped being a checkpoint." }],
  "gaylord pacific resort|landmark_recent": [
    { month: 2, day: 2, year: 2013, label: "Then, on the morning of February 2, 2013, it was imploded before thousands of spectators — the event recorded at the power plant site's page — and the cleared ground was remediated." },
    { month: 4, day: 2, year: 2025, label: "The resort is the anchor of the first phase of the Chula Vista Bayfront redevelopment — a phase that also delivered the 39-acre Sweetwater Park, opened April 2, 2025, and the expansion of Harbor Park." },
    { month: 5, day: 15, year: 2025, label: "The Gaylord Pacific Resort & Convention Center opened on Thursday, May 15, 2025, with a ribbon cutting attended by the Port of San Diego, the City of Chula Vista, developer RIDA Chula Vista, LLC, and representatives of Marriott and Gaylord Hotels." },
    { month: 7, day: 27, year: 2022, label: "The partnership closed its financing in May 2022, the ceremonial groundbreaking followed on July 27, 2022, and local planning had preceded the formal start by more than twenty years." },
  ],
  "genevieve howard house|landmark_origin": [{ month: 11, day: 21, year: 2019, label: "On November 21, 2019, the San Diego Historical Resources Board took up the house at 1025 Devonshire Drive, on the Sunset Cliffs ridge above the Pacific." }],
  "george and alice hazzard house|landmark_origin": [{ month: 11, day: 20, year: 2009, label: "Nineteen months later, on November 20, 2009, the board took it up again." }],
  "george and beatrice bown house|landmark_origin": [{ month: 7, day: 23, year: 2009, label: "When it came before San Diego's Historical Resources Board on July 23, 2009, it arrived under the name Casa de la Torre — house of the tower." }],
  "george and ethel worthington spec house|landmark_origin": [{ month: 6, day: 10, year: 1911, label: "On June 10, 1911, Dr. George B. and Ethel M. Worthington bought Lot 1, Block 14 of the Mission Hills subdivision from W. S. Kelly — a large, irregular lot in the subdivision George Marston's syndicate had mapped in 1908." }],
  "george and helen corbit spec house no 1|landmark_origin": [{ month: 8, day: 23, year: 2007, label: "On August 23, 2007, the Historical Resources Board took up the item as the George Corbit Spec House No. 1, and staff's recommendation, which the designation followed, was to designate it under HRB Criterion C as a good example of Mission Revival architecture." }],
  "george and kathagene mccormack house|landmark_origin": [{ month: 6, day: 27, year: 2013, label: "On June 27, 2013, the Historical Resources Board designated it on consent, with a period of significance of 1928 — the construction year, the whole argument in one date." }],
  "george burnham house|landmark_origin": [
    { month: 5, day: 1, year: 1912, label: "Loma Portal Section No. 1 was ready for sale on May 1, 1912." },
    { month: 10, day: 24, year: 2002, label: "On October 24, 2002, the Board designated the house — as HRB Site 555 — under Criterion A, for exemplifying the early development of Loma Portal, and Criterion B, for Burnham." },
  ],
  "george f hopkins house|landmark_origin": [{ month: 5, day: 26, year: 2011, label: "The board minutes of May 26, 2011 preserve an unusually honest debate." }],
  "george jenks spec house #1|landmark_origin": [{ month: 1, day: 20, year: 1908, label: "Mission Hills began as a map: George Marston's syndicate filed the subdivision on January 20, 1908, its streets curving with the topography, and the Fort Stockton streetcar line soon tied the mesa to downtown." }],
  "george jenks spec house #1|landmark_people": [
    { month: 1, day: 10, year: 1938, label: "The group had three months to submit plans; Gill delivered the completed drawings in February 1936, and the building was finished on January 10, 1938." },
    { month: 3, day: 7, year: 1937, label: "In 1916, Dr. Harry Wegeforth chose Louis as the original architect of the San Diego Zoo; he served on the Zoological Society's executive staff for over twenty years, designed the zoo's original buildings, cages and grottos, and — according to the Journal of San Diego History's biography of Louis Gill — finished his zoo work with the largest bird cage in the world, dedicated on March 7, 1937." },
  ],
  "george klicka/david o dryden house|landmark_origin": [{ month: 1, day: 25, year: 2018, label: "On January 25, 2018, the board designated the house under Criteria C and D with a 1917 period of significance — and then, in a second motion, designated it under Criterion B as well, for George Klicka's role in the residential and community development of North Park during his 1921–1925 residence, naming the lumber company, the mortgage company and the Business Club." }],
  "george marston house|landmark_origin": [
    { month: 12, day: 4, year: 1970, label: "The city designated the house a San Diego Historic Landmark — Site No. 40 — on December 4, 1970." },
    { month: 12, day: 16, year: 1974, label: "On December 16, 1974, it was added to the National Register of Historic Places, the nomination recording that the house stood practically unaltered from its construction." },
  ],
  "george p and carrie goodman muchmore house|landmark_origin": [{ month: 7, day: 22, year: 2010, label: "The Historical Resources Board formalised the reading on July 22, 2010." }],
  "georgia street bridge|landmark_building": [{ month: 2, day: 12, year: 1999, label: "The rehabilitation that followed the bridge's designation — city Historic Site No. 325 in 1994, National Register listing on February 12, 1999 — was designed to be invisible." }],
  "georgia street bridge|landmark_event": [{ month: 2, day: 12, year: 1999, label: "The preservationists' counter-move followed: on the application of the University Heights Historical Society, the bridge was listed on the National Register of Historic Places on February 12, 1999." }],
  "georgia street bridge|landmark_origin": [{ month: 2, day: 12, year: 1999, label: "The bridge and walls were designated city Historical Site No. 325 in 1994 and listed on the National Register of Historic Places on February 12, 1999, on the University Heights Historical Society's application, with a period of significance of 1914–1949 — the streetcar years, exactly." }],
  "gersom kruse and louis kruse house|landmark_origin": [{ month: 10, day: 27, year: 2016, label: "On October 27, 2016, continued from the September meeting, the Board designated it on consent under HRB Criterion C, the architecture criterion." }],
  "gertrude ossenburg house|landmark_origin": [{ month: 9, day: 27, year: 2007, label: "On September 27, 2007, the City of San Diego's Historical Resources Board designated the property as Historical Resource No. 838, a Spanish Eclectic house built in 1933." }],
  "gilbert and alberta mcclure house|landmark_origin": [{ month: 5, day: 28, year: 2009, label: "The house came before the Historical Resources Board on May 28, 2009, and the minutes preserve a flicker of the room." }],
  "gilbert and alberta mcclure rental house and apartments|landmark_origin": [{ month: 3, day: 24, year: 2011, label: "On March 24, 2011, the Historical Resources Board designated the property (Report HRB-11-018) under Criterion C, with a period of significance of 1929." }],
  "glen and agnes mosher house|landmark_origin": [{ month: 1, day: 26, year: 2006, label: "The house came before the Historical Resources Board on January 26, 2006, on an application by Ruth Alter of Archaeos on behalf of owner Jane Madruga." }],
  "glen fucheon/douglas t kelley house|landmark_origin": [{ month: 8, day: 22, year: 2002, label: "The Historical Resources Board designated the Glen Funcheon/Douglas T. Kelley House on August 22, 2002, as Historical Resource No. 533, under Criteria A, B and C: community development, historical persons, and architecture." }],
  "grant school|landmark_origin": [{ month: 2, day: 29, year: 1968, label: "The Calvary Cemetery site itself was among the city's earliest historic designations, listed as San Diego Historic Landmark No. 5 on February 29, 1968 — protected, in the same season it was being unmade, as a place of memory." }],
  "hal huldah hotchkiss house|landmark_origin": [{ month: 2, day: 27, year: 2003, label: "The Historical Resources Board designated the house on February 27, 2003, as Historical Resource No. 580 — a Colonial Revival style house built in 1936." }],
  "hans and mabel hirte house|landmark_origin": [{ month: 6, day: 28, year: 2012, label: "The house was designated on June 28, 2012, under Criterion C, for its Spanish Eclectic design, with a period of significance of 1923." }],
  "harbor island|landmark_surroundings": [
    { month: 1, day: 26, year: 1911, label: "On January 26, 1911, Glenn Curtiss flew his hydroaeroplane from North Island across the bay — the first seaplane flight in America — and naval aviation grew up around the shoreline from there." },
    { month: 8, day: 16, year: 1928, label: "The city dedicated its municipal airport, Lindbergh Field, on August 16, 1928, on tidelands at the north end of the bay — itself filled with material dredged from the harbour." },
  ],
  "harlan and charlotte perrill house|landmark_origin": [{ month: 11, day: 17, year: 2016, label: "The firm that documented it for designation, IS Architecture, calls it a rare showcase example of the Pueblo Revival style in San Diego — and on November 17, 2016, the Historical Resources Board designated it under Criterion C, for architecture, as Historic Site No. 1241." }],
  "harper cup|landmark_sports": [
    { month: 4, day: 18, year: 2015, label: "San Diego State won the first meeting 8–7 in La Jolla on April 19, 2002, and went on to win 13 of the first 14 Harper Cups; the Aztecs' last win in the series came on April 18, 2015, 6–3." },
    { month: 4, day: 19, year: 2002, label: "San Diego State won the first meeting 8–7 in La Jolla on April 19, 2002, and went on to win 13 of the first 14 Harper Cups; the Aztecs' last win in the series came on April 18, 2015, 6–3." },
  ],
  "harry and hattie stone house|landmark_origin": [{ month: 5, day: 26, year: 2011, label: "The City of San Diego placed the house on the local register of historic resources on May 26, 2011." }],
  "hazel wood waterman|landmark_people": [
    { month: 5, day: 5, year: 1865, label: "Emma Hazel Wood was born on May 5, 1865, in Tuskegee, Alabama, and raised in California; she took a partial course at the University of California, Berkeley, in 1882–83, and married Waldo Sprague Waterman in April 1889." },
    { month: 7, day: 22, year: 1948, label: "Waterman retired to Berkeley and died there on July 22, 1948." },
  ],
  "hb and helen silvey house|landmark_origin": [{ month: 10, day: 24, year: 2019, label: "On October 24, 2019, the Historical Resources Board designated the house on consent, with a period of significance of 1926 under HRB Criterion C. The designation excludes the rear second-storey addition, which was built outside the period of significance — the standard drafting courtesy by which the register protects the 1926 house and declines to pretend the addition is part of it." }],
  "henry and emma neustadt spec house #1|landmark_origin": [{ month: 6, day: 22, year: 2006, label: "When the Historical Resources Board took up the house on June 22, 2006, the agenda described it as a two-storey Colonial Revival residence built in 1910, standing on a post-and-pier, perimeter concrete foundation above a large basement." }],
  "henry g fenton house|landmark_origin": [{ month: 2, day: 27, year: 2014, label: "The Henry G. Fenton House, at 2630 Chatsworth Boulevard, was brought to the Historical Resources Board for who lived in it — and its hearing, on February 27, 2014, became the most human document in the designation files." }],
  "herbert kunzel/robert mosher house|landmark_origin": [
    { month: 5, day: 26, year: 2005, label: "Then, on May 26, 2005, the board designated it again, as Site No. 715, under a staff recommendation that ran to five criteria: A (cultural landscape), B (historical person), C (architecture), D (master architect) and E (eligible for the state or national register)." },
    { month: 11, day: 21, year: 2003, label: "The Historical Resources Board first designated it on November 21, 2003, as Site No. 633." },
  ],
  "hildred r and marion m peckham house|landmark_origin": [{ month: 12, day: 20, year: 2000, label: "At 2905 Nichols Street stands the Hildred R. and Marion M. Peckham House: a Mediterranean style house built in 1927, designed by architect William Templeton Johnson, and designated by the Historical Resources Board on December 20, 2000, as Historical Resource No. 453." }],
  "hodads|landmark_origin": [
    { month: 2, day: 5, year: 2015, label: "Mike Hardin died on February 5, 2015. The community built a makeshift memorial in front of the Newport Avenue restaurant, the restaurants closed on February 6 and 7, and hundreds of people attended a public memorial at Petco Park in late March." },
    { month: 7, day: 5, year: 2012, label: "The family expanded carefully, and on its own terms — a second location downtown at 10th Avenue and Broadway in 2011, roughly twice the size of the original, and a stand inside Petco Park from 2012, a partnership Mike marked by throwing the first pitch at a Padres game on July 5, 2012." },
  ],
  "hodads|landmark_people": [{ month: 2, day: 5, year: 2015, label: "Mike Hardin died on February 5, 2015, of a heart attack." }],
  "hotel del coronado|landmark_legends": [
    { month: 11, day: 24, year: 1892, label: "She arrived on Thanksgiving Day, November 24, 1892, and signed the register as \"Mrs. Lottie A. Bernard, Detroit.\"" },
    { month: 11, day: 29, year: 1892, label: "Kate Morgan is found dead on the Del's beach steps" },
  ],
  "howard and helen taylor house|landmark_origin": [
    { month: 2, day: 22, year: 2018, label: "The Historical Resources Board designated it on February 22, 2018, as a good example of the Custom Ranch style, with a period of significance of 1956." },
    { month: 4, day: 27, year: 2017, label: "The house first came before the board on April 27, 2017, and staff were not recommending designation." },
  ],
  "ingimore and veiga johnson spec house #1|landmark_origin": [{ month: 10, day: 14, year: 1887, label: "The house stands on Lots 43 and 44, Block 75 of Park Villas, a subdivision map filed with the county recorder on October 14, 1887 — one of the paper neighbourhoods of San Diego's 1880s boom, waiting decades for its streets to fill." }],
  "ingram plaza|landmark_people": [
    { month: 8, day: 4, year: 1887, label: "Ingram was born on August 4, 1887, in Oneonta, and enlisted in November 1903 as an apprentice seaman; he made the Navy his career." },
    { month: 10, day: 15, year: 1917, label: "On October 15, 1917, he was serving aboard the destroyer USS Cassin, about twenty miles off the southern coast of Ireland, where the ship was searching for the German submarine U-61." },
  ],
  "isaac and flora walker house|landmark_origin": [
    { month: 1, day: 24, year: 1906, label: "The land beneath it carries the older paper: Lots 29 and 30, Block 6 of Blair's Highland Addition, a map filed with the county recorder on January 24, 1906." },
    { month: 10, day: 27, year: 2011, label: "The house is HRB Site 1028, designated by the Historical Resources Board on October 27, 2011, on consent, with a period of significance of 1912 under Criterion C. The nomination's case." },
  ],
  "j b draper spec house no 1|landmark_origin": [{ month: 9, day: 27, year: 2007, label: "On September 27, 2007, the board heard the item — the minutes record discussion of the applicant's presentation and of the rehabilitation of the entry porch piers — and the house took its place on the register." }],
  "jack murphy stadium|landmark_event": [
    { month: 1, day: 25, year: 1998, label: "On January 25, 1998, 68,912 people watched Super Bowl XXXII under its lights — John Elway's Denver Broncos beating the Green Bay Packers 31–24, the quarterback's famous helicopter spin through the air on a third-down run becoming the game's enduring image." },
    { month: 3, day: 22, year: 2021, label: "San Diego State bought the site, the final sporting event — the Holiday Bowl of December 27, 2019 — was played, and demolition ran from December 2020 to March 22, 2021, when the last freestanding section fell." },
    { month: 8, day: 20, year: 1967, label: "It opened on August 20, 1967 as San Diego Stadium — renamed for sportswriter Jack Murphy, who had campaigned for its construction, in 1981, after his death — and served as home to the Chargers from 1967 to 2016 and the Padres from 1969 to 2003." },
    { month: 12, day: 27, year: 2019, label: "San Diego State bought the site, the final sporting event — the Holiday Bowl of December 27, 2019 — was played, and demolition ran from December 2020 to March 22, 2021, when the last freestanding section fell." },
  ],
  "jacobs medical center|landmark_recent": [{ month: 11, day: 20, year: 2016, label: "Jacobs Medical Center opened for patient care on November 20, 2016." }],
  "james a wilson spec house #1|landmark_origin": [{ month: 11, day: 20, year: 2009, label: "On November 20, 2009, the board voted 8–0–1 to designate it under Criterion A, as a special element of La Jolla's beach cottage history, with a period of significance of 1909." }],
  "james and evangeline walker house|landmark_origin": [{ month: 6, day: 28, year: 2012, label: "The city designated it a historical resource — the designation was recorded on June 28, 2012, and the house stands on the register as HRB Site No. 1055 — celebrated for its French Eclectic architecture, a genuine rarity on this coast." }],
  "james and margaret anderson house|landmark_origin": [{ month: 5, day: 23, year: 2019, label: "On May 23, 2019, the Historical Resources Board took up the James and Margaret Anderson House at 3427 Elliott Street as Item 8, on a staff recommendation to designate it with a period of significance of 1925 under HRB Criterion C, in Report No. HRB 19-022." }],
  "jb draper speculation house #2|landmark_origin": [{ month: 9, day: 25, year: 2014, label: "The J.B. Draper Speculation House 2, at 3393 28th Street in North Park, was built in 1917 — but it was not designated until September 25, 2014, a full seven years after its sibling, Draper Spec House 1 on the same street, had entered the register in the great designation season of 2007." }],
  "jennie haas house|landmark_origin": [{ month: 10, day: 29, year: 2020, label: "The Jennie Haas House is a 1913 Arts and Crafts bungalow, designated by the city's Historical Resources Board on October 29, 2020, as Designated Historical Resource Site No. 1387." }],
  "jesse and dora fleming house|landmark_origin": [{ month: 9, day: 26, year: 2019, label: "On September 26, 2019, the Historical Resources Board designated the house as Historic Resource Site No. 1346, under Criterion C — the architecture criterion — with a period of significance of 1920." }],
  "jewish north park|landmark_cultural": [{ month: 12, day: 6, year: 1953, label: "In March 1950 the congregation bought land at 4473 30th Street, near Meade Avenue, and on December 6, 1953, dedicated the new Beth Jacob Synagogue and Center: an auditorium seating 600, school rooms and a fully equipped kosher kitchen." }],
  "john and augusta kaidel house|landmark_origin": [{ month: 5, day: 23, year: 2019, label: "On May 23, 2019, the Historical Resources Board designated the house under Criterion C — the architecture criterion — with a period of significance of 1926, on staff report HRB 19-021." }],
  "john and beatrice mcgregor house|landmark_origin": [{ month: 10, day: 30, year: 2008, label: "When it returned on October 30, 2008, staff recommended designation under HRB Criterion C, the architecture criterion." }],
  "john and cleo zweck house|landmark_origin": [{ month: 7, day: 23, year: 2009, label: "When the Historical Resources Board designated the John and Cleo Zweck House on July 23, 2009, it set the period of significance at 1948 — a full generation after the revival boom the house belongs to in spirit — under HRB Criterion C, the architecture criterion." }],
  "john and joan lightner/roy drew house|landmark_origin": [{ month: 10, day: 22, year: 2015, label: "The staff report (HRB-15-048, heard October 22, 2015) designates the house with a period of significance of 1965–1969 under two criteria." }],
  "john and joan vondracek house|landmark_origin": [
    { month: 5, day: 31, year: 1956, label: "John and Joan Vondracek took ownership of the property on May 31, 1956, and built the house as their personal residence; the Notice of Completion is dated September 22, 1959." },
    { month: 9, day: 22, year: 1959, label: "John and Joan Vondracek took ownership of the property on May 31, 1956, and built the house as their personal residence; the Notice of Completion is dated September 22, 1959." },
    { month: 11, day: 29, year: 2012, label: "The designation, on November 29, 2012, was not unanimous, and the disagreement is the most human page in the file." },
  ],
  "john r and florence porterfield beardsley house|landmark_origin": [
    { month: 10, day: 28, year: 2011, label: "In September 2011 the Historical Resources Board recommended the listing; on October 28, 2011, the California State Historical Resources Commission found the house eligible for the National Register under Criterion C, at the local level of significance, as the first commissioned work of Cliff May and an outstanding example of his early work." },
    { month: 11, day: 18, year: 2011, label: "\" Local designation followed on November 18, 2011, under HRB Criterion E — the criterion for resources listed on, or found eligible for, the National Register — with a period of significance of 1933." },
  ],
  "joseph and esten shreve house|landmark_origin": [{ month: 7, day: 28, year: 2005, label: "The designation, made on July 28, 2005, runs under two criteria: Criterion A, for exemplifying the historical, cultural and architectural development of Sunset Cliffs, and Criterion C, as a valuable example of Spanish Eclectic architecture." }],
  "joseph kelly spec house #1|landmark_origin": [{ month: 11, day: 29, year: 2012, label: "On November 29, 2012, the Historical Resources Board designated the Joseph Kelly Spec House 1 on the consent agenda, in Report No. HRB-12-073, with a period of significance of 1928 under HRB Criterion C — the architecture criterion." }],
  "josephine and albert anderson house|landmark_origin": [{ month: 4, day: 25, year: 2019, label: "On April 25, 2019, the Historical Resources Board took up Item 6: the Josephine and Albert Anderson House at 821 Armada Terrace." }],
  "juan rodriguez cabrillo|landmark_people": [
    { month: 1, day: 3, year: 1543, label: "In the Channel Islands the expedition stopped at an island they renamed for him, and there, in January 1543, he died — of an infection following a broken arm suffered in an accident the previous autumn, on January 3, 1543, by the older monument accounts." },
    { month: 9, day: 28, year: 1542, label: "On September 28, 1542, three vessels out of Navidad, Mexico — the San Salvador, La Victoria, and San Miguel — entered the harbour below Point Loma." },
  ],
  "julia french and george r metcalf house|landmark_origin": [{ month: 10, day: 28, year: 2010, label: "Yet on October 28, 2010, the Board voted 7-0 to designate this house — and the record of why is more interesting than the plaque." }],
  "julia goodell house|landmark_origin": [{ month: 1, day: 28, year: 2021, label: "What keeps this one standing is paperwork: on January 28, 2021, the City of San Diego's Historical Resources Board designated the Julia Goodell House as Historical Resource Site No. 1400, under Criterion C, with a period of significance of a single year — 1924, the year it was built." }],
  "kansas city barbeque|landmark_origin": [{ month: 6, day: 26, year: 2008, label: "June 26, 2008. The punchline arrived twenty-two years after the film." }],
  "karl strauss brewing company|landmark_origin": [
    { month: 2, day: 2, year: 1989, label: "When it opened on February 2, 1989, it was the first brewery of any type to operate in San Diego since 1953, and the first brewpub the city had ever had." },
    { month: 12, day: 21, year: 2006, label: "He stayed involved as the company's master brewer and public face — his voice fronted its radio advertising — until his death on December 21, 2006." },
  ],
  "kathryn and rudolph blankenburg/william sterling hebbard house|landmark_people": [{ month: 5, day: 28, year: 1901, label: "When Governor Gage appointed the original State Board of Architecture in 1901, Hebbard was the only San Diego architect at the table — one of ten founding members, appointed on May 28, 1901." }],
  "kettenburg boat works|landmark_origin": [{ month: 2, day: 28, year: 2008, label: "Read the designation closely, because it is unusual: San Diego Historic Landmark No. 855, designated February 28, 2008, at 2810 Carleton Street (with 1271 Scott Street), applies to the site only and not to structures — designated, in the register's summary, for its importance as the place where Kettenburg boats were built." }],
  "kinsey, martha, house|landmark_origin": [{ month: 8, day: 7, year: 1992, label: "On August 7, 1992, it was entered in the National Register of Historic Places (reference number 92000968), under the criterion for architecture and engineering." }],
  "la jolla cove|landmark_origin": [{ month: 9, day: 18, year: 2023, label: "The city first closed Point La Jolla seasonally, an emergency closure in 2021 becoming a May-to-October closure, and then, on September 18, 2023, the City Council voted 8–0 to close Point La Jolla and part of Boomer Beach year-round, with the California Coastal Commission approving the permit." }],
  "la jolla cove|landmark_recent": [{ month: 9, day: 18, year: 2023, label: "On September 18, 2023, the City Council heard the item to amend the municipal code and convert the closure to year-round, and supported it; the Coastal Commission approved the corresponding permit amendment (No. 6-22-0113-A1), and the year-round closure of Point La Jolla and portions of Boomer Beach took effect." }],
  "la jolla cove|landmark_surroundings": [
    { month: 6, day: 16, year: 2026, label: "The Museum of History and Culture La Jolla — the former La Jolla Historical Society — appealed on June 16, 2026, arguing that the city failed to weigh the effect on the district as a whole, or the feasible preservation alternatives." },
    { month: 10, day: 26, year: 2020, label: "Early on October 26, 2020, fire gutted the Red Rest and damaged the Red Roost." },
  ],
  "la jolla playhouse|landmark_event": [{ month: 10, day: 5, year: 2004, label: "Jersey Boys premiered at the Playhouse on October 5, 2004, and ran there into January 2005 before transferring to Broadway, where it won four Tony Awards including Best Musical." }],
  "la jolla shores|landmark_origin": [
    { month: 7, day: 22, year: 1927, label: "In April 1926 a group of prominent businessmen, including F. W. Kellogg, a Pasadena newspaper publisher, acquired fourteen acres on Long Beach to build the La Jolla Beach and Yacht Club; the club was founded on July 22, 1927." },
    { month: 8, day: 19, year: 1935, label: "On August 19, 1935, F. W. Kellogg bought the property outright, transferring it to himself and his wife, Florence Scripps Kellogg — a niece of Ellen Browning Scripps." },
  ],
  "la valencia hotel|landmark_origin": [{ month: 12, day: 15, year: 1926, label: "It opened on December 15, 1926 — it marks its centennial in 2026 — and the strangest thing about it is the thing everyone knows: the pink." }],
  "lane field|landmark_origin": [
    { month: 1, day: 28, year: 1936, label: "On January 28, 1936, Lane signed the contract to relocate the club to San Diego, where no suitable professional venue existed." },
    { month: 3, day: 31, year: 1936, label: "The renamed San Diego Padres opened it on March 31, 1936, beating the Seattle Indians 6–2 before 8,178 fans." },
  ],
  "lane field|landmark_sports": [{ month: 3, day: 31, year: 1936, label: "The crowds came anyway — 8,178 for the first game on March 31, 1936, and 5,505,922 across the park's twenty-one seasons." }],
  "laura a tyler house|landmark_origin": [{ month: 3, day: 26, year: 2009, label: "On March 26, 2009, the Historical Resources Board took up the Laura A. Tyler House and approved its designation on the consent agenda, acting on a nomination that had been prepared as early as 2004." }],
  "laura slemmons spec house #1|landmark_origin": [{ month: 11, day: 21, year: 2019, label: "On November 21, 2019, the Historical Resources Board designated the house under Criterion C, with a period of significance of 1908 — for the architecture, not for an event or a person; staff expressly did not recommend designation under the criteria for events or persons." }],
  "leroy wright house|landmark_people": [
    { month: 10, day: 27, year: 1910, label: "Every time someone in San Diego says the words Balboa Park, they are repeating a decision made by exactly three men on October 27, 1910." },
    { month: 11, day: 1, year: 1910, label: "The name became official on November 1, 1910." },
  ],
  "levi and hannah lindskoog spec house #1|landmark_origin": [{ month: 3, day: 27, year: 2014, label: "On March 27, 2014, the Board designated the house under Criterion C, with a period of significance of 1929." }],
  "lewis and annie dodge spec house #1|landmark_origin": [{ month: 7, day: 25, year: 2013, label: "On July 25, 2013, the Historical Resources Board designated the house at 4545 Alhambra Street as a historical resource (Report HRB 13-036), with a period of significance of 1927, under Criterion C — the architecture criterion — for its Spanish Eclectic character." }],
  "lewis and annie dodge spec house #1|landmark_people": [{ month: 7, day: 25, year: 2013, label: "When the Board designated Spec House 1 on July 25, 2013, under Criterion C with a 1927 period of significance, the interior elements were expressly included: the living room fireplace, detailed down to its decorative quoins and mantel, and the dining room's custom built-in buffet." }],
  "liberty station|landmark_cultural": [{ month: 4, day: 30, year: 1997, label: "The bones of Liberty Station are naval: the Naval Training Center commissioned in 1923, nearly 550 acres and over 300 buildings at its height, closed by the Navy on April 30, 1997, and reborn as a mixed-use village after the city selected the Corky McMillin Companies as master developer in 1999." }],
  "liberty station|landmark_origin": [{ month: 4, day: 30, year: 1997, label: "Then, at the Cold War's end, the 1993 Base Realignment and Closure commission marked it for closure, and on April 30, 1997, all active military use of the base ended." }],
  "liberty station|landmark_people": [{ month: 4, day: 30, year: 1997, label: "The base underneath it — the Naval Training Center, commissioned in 1923, grown to almost 550 acres and over 300 buildings — ended its military life on April 30, 1997." }],
  "lillie and james north houses|landmark_building": [{ month: 6, day: 27, year: 2013, label: "On June 27, 2013, the Historical Resources Board considered the property as Item 13, on staff report HRB-13-034, and the recommendation the Board adopted was designation under Criterion C with a period of significance of 1908: the houses matter for what they are, as architecture." }],
  "lillie and james north houses|landmark_origin": [{ month: 6, day: 27, year: 2013, label: "On June 27, 2013, the Historical Resources Board designated the property under Criterion C, on staff report HRB-13-034, with a period of significance of 1908 — significance carried by the design, not by an event or a famous resident." }],
  "ln and elizabeth horton / edward bryans spec house|landmark_origin": [
    { month: 6, day: 27, year: 2019, label: "It was built in 1920, a one-storey Craftsman bungalow of wood frame on a raised concrete foundation, and it was designated on June 27, 2019, ninety-nine years after its water permit was issued — a survivor of North Park's foundational building boom that the city's own surveyors had walked straight past." },
    { month: 7, day: 21, year: 1920, label: "The documentary trail the nomination assembled is pleasingly plain: no Notice of Completion was ever found, but the water permit is dated July 21, 1920, the sewer permit September 10, 1920, and a deed from the date of construction September 16, 1920." },
    { month: 9, day: 10, year: 1920, label: "The documentary trail the nomination assembled is pleasingly plain: no Notice of Completion was ever found, but the water permit is dated July 21, 1920, the sewer permit September 10, 1920, and a deed from the date of construction September 16, 1920." },
    { month: 9, day: 16, year: 1920, label: "The documentary trail the nomination assembled is pleasingly plain: no Notice of Completion was ever found, but the water permit is dated July 21, 1920, the sewer permit September 10, 1920, and a deed from the date of construction September 16, 1920." },
  ],
  "lomaland|landmark_origin": [
    { month: 4, day: 17, year: 1911, label: "Its first major production under Tingley was The Aroma of Athens, opened to the public on April 17, 1911; Shakespeare followed, with A Midsummer Night's Dream in 1915, and Greek tragedy returned with Eumenides in 1922." },
    { month: 7, day: 1, year: 1901, label: "Lomaland's most durable gift stands at the head of a natural canyon above the surf: the Greek Theatre, excavated beginning July 1, 1901 — the first Greek theatre built in North America, with a Doric stoa added in 1910–11." },
    { month: 7, day: 11, year: 1929, label: "Tingley died on July 11, 1929, of a heart attack in Sweden, three weeks after a car accident in Germany broke both her legs." },
  ],
  "long-waterman house|landmark_origin": [
    { month: 1, day: 8, year: 1891, label: "His term ended on January 8, 1891. He bought the unfinished house for $17,000, poured in the funds to complete every bracket and bay, and moved in with his wife Jane to spend his retirement above the bay." },
    { month: 4, day: 12, year: 1891, label: "He died on April 12, 1891 — about three months after leaving office." },
    { month: 6, day: 14, year: 1976, label: "It was recorded by the Historic American Buildings Survey in the summer of 1975 and entered the National Register of Historic Places on June 14, 1976." },
  ],
  "long-waterman house|landmark_people": [
    { month: 1, day: 8, year: 1891, label: "He served the remainder of the term, declined the nomination for a second, and left office on January 8, 1891." },
    { month: 4, day: 12, year: 1891, label: "He died on April 12, 1891, three months after leaving office, and was buried at Mount Hope Cemetery in San Diego." },
    { month: 12, day: 15, year: 1826, label: "Waterman was born in Fairfield, New York, on December 15, 1826, and moved to Illinois at thirteen to clerk in a general store." },
  ],
  "louis and bertha feller/homer delawie house|landmark_origin": [{ month: 11, day: 8, year: 2007, label: "On November 8, 2007, the Historical Resources Board designated the house (Report HRB-07-082) under Criterion C, as an excellent example of the Modern style, and under Criterion D, as the work of Master Architects Homer Delawie and Lloyd Ruocco." }],
  "louis and jane florentin house|landmark_origin": [{ month: 7, day: 28, year: 2005, label: "On July 28, 2005, the Historical Resources Board designated it under Criterion C — architecture — on staff report HRB-05-029, passing on the consent agenda by a 10-0 vote." }],
  "luckys golden phenix|landmark_origin": [{ month: 12, day: 30, year: 2024, label: "Wong Chong died on December 30, 2024, at the age of 86 — in his restaurant, the place he had run for nearly fifty years." }],
  "luckys golden phenix|landmark_people": [
    { month: 7, day: 19, year: 2016, label: "When Lyons eventually opened his own restaurant, Tribute Pizza, in the former post office across the street, Lucky encouraged him through the process — teasing him, Lyons wrote, to just bring the pizza oven over — and on Tribute's opening day, July 19, 2016, Lucky brought him a lucky money tree as a blessing for the new business." },
    { month: 12, day: 30, year: 2024, label: "Wong Chong died on December 30, 2024, at eighty-six, in his restaurant." },
  ],
  "lucy killea house|landmark_origin": [
    { month: 1, day: 18, year: 2017, label: "Killea died on January 18, 2017, at the age of ninety-four." },
    { month: 9, day: 25, year: 2009, label: "On September 25, 2009, that board designated her house." },
  ],
  "luke easter|landmark_legends": [
    { month: 2, day: 19, year: 1949, label: "Cleveland owner Bill Veeck signed him on February 19, 1949, out of the Negro National League's Homestead Grays, and optioned him to San Diego for seasoning; Hank Greenberg had discovered him for Cleveland." },
    { month: 5, day: 22, year: 1949, label: "Fans flocked to ballparks across the Coast League in hopes of seeing one of his enormous drives; when the Padres visited Hollywood, box and reserved seats sold out weeks in advance and hundreds of extra seats were added at Gilmore Field, and on May 22, 1949 an overflow crowd of 23,366 — a Sunday record — turned out at San Francisco's Seals Stadium largely to watch him." },
    { month: 6, day: 23, year: 1950, label: "On June 23, 1950, Easter hit what stands as the longest home run in the history of Cleveland Stadium — the verified, measured counterpart to the freight-car tale." },
    { month: 8, day: 11, year: 1949, label: "Easter played that season on an injured right knee, travelled to Cleveland for surgery on his kneecap on July 12, and never returned to San Diego; after a month's rehabilitation he made his American League debut for Cleveland on August 11, 1949, a week past his thirty-fourth birthday." },
  ],
  "major myles molan house|landmark_origin": [
    { month: 3, day: 22, year: 1984, label: "Along the ridge of Bankers Hill, inland from San Diego Bay and north of downtown, the Major Myles Molan House stands at 2214–2224 Second Avenue between the canyons and the harbour — a survivor from the neighbourhood's first wave of ambition, and, on paper, a double landmark: Historical Site No. 153 on the city's register, designated July 7, 1981, and listed on the National Register of Historic Places on March 22, 1984." },
    { month: 7, day: 7, year: 1981, label: "Along the ridge of Bankers Hill, inland from San Diego Bay and north of downtown, the Major Myles Molan House stands at 2214–2224 Second Avenue between the canyons and the harbour — a survivor from the neighbourhood's first wave of ambition, and, on paper, a double landmark: Historical Site No. 153 on the city's register, designated July 7, 1981, and listed on the National Register of Historic Places on March 22, 1984." },
  ],
  "marguerite robinson/lilian jenette rice house|landmark_origin": [{ month: 7, day: 24, year: 2008, label: "San Diego designated the property a historical resource on July 24, 2008; the landmarks inventory records it as HRB 878, a 1929 Colonial Revival house." }],
  "marine corps recruit depot san diego|landmark_origin": [
    { month: 1, day: 1, year: 1948, label: "On January 1, 1948 it took its present name: Marine Corps Recruit Depot, San Diego." },
    { month: 1, day: 8, year: 1916, label: "The Navy General Board approved the establishment of a base on January 8, 1916, and a naval appropriation bill of August 29, 1916 authorised the base on the Dutch Flats, in large part through the efforts of Congressman William Kettner." },
    { month: 3, day: 1, year: 1924, label: "In 1923 the west coast recruit depot moved down from Mare Island Navy Shipyard, and on March 1, 1924 the base became, officially, Marine Corps Base, San Diego, a name it kept for twenty-four years." },
    { month: 8, day: 29, year: 1916, label: "The Navy General Board approved the establishment of a base on January 8, 1916, and a naval appropriation bill of August 29, 1916 authorised the base on the Dutch Flats, in large part through the efforts of Congressman William Kettner." },
    { month: 9, day: 6, year: 1914, label: "On September 6, 1914, he stood up at the U.S. Grant Hotel downtown as guest speaker and made the case to the city's civic leaders for a permanent Marine base; the same season, he wrote to the Commandant in Washington about the conditions at Camp Howard and proposed the permanent post." },
    { month: 12, day: 1, year: 1921, label: "On December 1, 1921, Pendleton — by then a general — placed the base in commission as the Marine Advanced Expeditionary Base, San Diego." },
  ],
  "marine corps recruit depot san diego|landmark_people": [{ month: 7, day: 21, year: 1956, label: "On July 21, 1956, all 603 drill instructors of the recruit training command received their new hats." }],
  "martin j healy house|landmark_origin": [{ month: 8, day: 20, year: 1927, label: "This house was one of several he developed along 28th Street, and its notice of completion is dated August 20, 1927." }],
  "mason street school- first school|landmark_origin": [{ month: 9, day: 14, year: 1955, label: "Rescue, when it came, came from the San Diego County Historical Days Association, which acquired the building in 1952, moved it to its present site, and restored it by popular subscription; the schoolhouse entered the register as California Historical Landmark No. 538 on September 14, 1955, and its landmark plaque was placed that year." }],
  "maynard and bessie heatherly house|landmark_origin": [{ month: 7, day: 28, year: 2005, label: "On July 28, 2005, the Historical Resources Board designated the Heatherly House under Criterion C — architecture — on staff report HRB-05-033, the nomination brought by Ronald V. May." }],
  "mcclintock storage warehouse|landmark_origin": [{ month: 10, day: 3, year: 1980, label: "The warehouse's nomination to the National Register, listed on October 3, 1980, rests on three stated areas of significance: commerce, engineering and architecture, with a period of significance running from 1925." }],
  "mcconaughy house|landmark_origin": [{ month: 8, day: 25, year: 1976, label: "The Christian, Bushyhead and Burton houses were moved in the week of August 25, 1976, at a cost of $427,000; the temple was cut in half for its move." }],
  "mercy hospital|landmark_origin": [{ month: 7, day: 9, year: 1890, label: "With a fifty-dollar gift from Father Antonio Urbach, the pastor of San Diego, she and Sister Mary Alphonsus signed a six-month lease on space at Sixth and H Streets — now Market Street — and opened St Joseph's Dispensary on July 9, 1890, the day after her thirty-seventh birthday." }],
  "mercy hospital|landmark_people": [
    { month: 7, day: 9, year: 1890, label: "She opened St Joseph's Dispensary on July 9, 1890, the day after her thirty-seventh birthday, and ran the sisters' San Diego work for the next thirty-two years: the sanitarium, the nursing school, the ranch that fed the patients." },
    { month: 10, day: 6, year: 1922, label: "On October 6, 1922, she died of a heart attack, aged sixty-nine, while the ground at Fifth and Washington was still dirt and blueprints." },
    { month: 11, day: 14, year: 1871, label: "Her older sister Margaret joined the Sisters of Mercy at seventeen and died shortly afterwards; Rose Anna followed her into the order on November 14, 1871, taking the name Sister Mary Michael." },
  ],
  "mertzmann-winans residence|landmark_origin": [{ month: 3, day: 23, year: 1983, label: "The city's register gives the house its facts: built in 1908, designated on March 23, 1983, as Historical Resource Site No. 174." }],
  "midway drive-in|landmark_origin": [
    { month: 7, day: 31, year: 1946, label: "The Midway Drive-In Theatre Corporation was incorporated on July 31, 1946, with Floyd Bernard Jr. as president; Bernard built the theatre, and in February 1947 it screened its first film, Body and Soul, starring John Garfield." },
    { month: 9, day: 6, year: 1980, label: "The Midway showed its last film — That's Entertainment Part 1 — on Saturday night, September 6, 1980." },
  ],
  "miguel and ella gonzalez house|landmark_origin": [
    { month: 7, day: 23, year: 1910, label: "Ella, born Ella Ibs to German parents in Mexico, married Miguel on July 23, 1910." },
    { month: 7, day: 28, year: 2011, label: "Why the designation is under Criterion A. On July 28, 2011, the Historical Resources Board designated the house — Historic Resource Site No. 1012 — under Criterion A, the criterion for properties that reflect special elements of a community's historical and social development, with a period of significance of 1916–1961 and the 1965 additions and detached garage excluded." },
  ],
  "miguel and ernestina platt lopez house|landmark_origin": [{ month: 10, day: 22, year: 2015, label: "Nineteen months later, on October 22, 2015, the board voted the other way." }],
  "mission beach|landmark_origin": [
    { month: 7, day: 4, year: 2019, label: "All that remained of the 1925 park was the coaster and the Plunge; the redeveloped park reopened in the summer of 1988, the Dipper returned in 1990, and the Plunge — closed again in 2014 — reopened on July 4, 2019, after a $12 million renovation." },
    { month: 12, day: 14, year: 1914, label: "In 1914 a syndicate headed by John D. Spreckels and real-estate man George L. Barney filed subdivision plans; the official map was surveyed in June 1914 and adopted by the Common Council on December 14, 1914 — the first official map of Mission Beach." },
  ],
  "mission valley center|landmark_building": [{ month: 2, day: 20, year: 1961, label: "Construction followed in 1959, and on February 20, 1961, Mission Valley Center held its grand opening: two large anchor stores, Montgomery Ward and the May Company, seventy smaller shops, and a broad central courtyard, all of it standing in a floodplain that had grown alfalfa within living memory." }],
  "monteiro family residence|landmark_origin": [{ month: 2, day: 24, year: 1999, label: "The designation came on February 24, 1999, and the minutes of the Historical Site Board a month later show what designation actually had to do here." }],
  "morley field sports complex|landmark_origin": [{ month: 6, day: 28, year: 1934, label: "The name came on June 28, 1934, when the Park Commission adopted a resolution, prompted by a letter from a group calling itself the \"San Diegans,\" declaring that \"the Recreation Area in Balboa Park along Upas Street from Alabama to Arnold Streets be, and it is hereby officially named 'Morley Field.'\"" }],
  "morley field sports complex|landmark_people": [
    { month: 6, day: 28, year: 1934, label: "During the Great Depression he created the recreational area in the park's northeast section — the ground that the Park Commission, on June 28, 1934, officially named Morley Field, while its namesake was still on the job." },
    { month: 11, day: 17, year: 1911, label: "San Diego hired him on November 17, 1911. What he inherited was mostly a promise." },
  ],
  "morley field sports complex|landmark_sports": [{ month: 4, day: 25, year: 1971, label: "The Balboa Tennis Club's courts — 25 in the city's count — are centred on Maureen Connolly Brinker Stadium, a 1,500-seat stadium dedicated on April 25, 1971 to Maureen Connolly, the San Diego tennis legend the sporting world knew as \"Little Mo.\"" }],
  "mormon battalion historic site|landmark_event": [
    { month: 1, day: 29, year: 1847, label: "On January 29, 1847, the main body reached San Diego: 335 men and four women under Lieutenant Colonel Philip St. George Cooke, the rest scattered to sick detachments wintering at Pueblo, Colorado." },
    { month: 3, day: 17, year: 1847, label: "After a brief move to Mission San Luis Rey, Company B returned to San Diego on March 17, 1847, for garrison duty that ran into July." },
  ],
  "mormon battalion historic site|landmark_origin": [
    { month: 1, day: 29, year: 1847, label: "On January 29, 1847, the survivors — 335 men and four women — reached San Diego, at the foot of the hill where the Serra Museum now stands above Old Town." },
    { month: 7, day: 16, year: 1846, label: "The result, mustered at Council Bluffs, Iowa, on July 16, 1846, was the Mormon Battalion: nearly five hundred volunteers, the only faith-based unit in American military history, accompanied at the start by some thirty-three women — twenty of them serving as paid laundresses — and fifty-one children." },
    { month: 11, day: 3, year: 1972, label: "The Mormon Battalion Historic Site at 2510 Juan Street was dedicated on November 3, 1972, and opened to the public three days later, on ground just south of where Interstate 8 now cuts toward the coast." },
    { month: 11, day: 28, year: 1846, label: "The column crossed the Continental Divide on November 28, 1846." },
  ],
  "mormon battalion historic site|landmark_people": [{ month: 1, day: 29, year: 1847, label: "What reached San Diego on January 29, 1847, was 335 men — and four women, the wives of officers, who had walked the entire distance." }],
  "mount hope cemetery|landmark_people": [{ month: 1, day: 7, year: 1909, label: "He died on January 7, 1909, and was buried, as the History Center's account of the city's cemeteries puts it, at the family plot at Mount Hope — the municipal ground whose founding committee he had chaired in 1869." }],
  "mount soledad national veterans memorial|landmark_origin": [
    { month: 5, day: 31, year: 1989, label: "On May 31, 1989, Philip Paulson, a Vietnam combat veteran, sued the City of San Diego, arguing that a Christian cross on city-owned parkland violated the Establishment Clause of the U.S. Constitution and the No Preference Clause of the California Constitution." },
    { month: 7, day: 20, year: 2015, label: "On July 20, 2015, the Association bought the roughly half-acre parcel from the Department of Defense for $1.4 million." },
  ],
  "myrtle v and george f reuter house|landmark_origin": [{ month: 7, day: 25, year: 2002, label: "On July 25, 2002, the Historical Resources Board designated the Myrtle V. and George F. Reuter House at 1570 Willow Street as San Diego Historic Landmark No. 529: a Spanish Eclectic house, built in 1928." }],
  "naval air station north island|landmark_role": [{ month: 5, day: 9, year: 1927, label: "The Navy's own station history lists the sequence: the first seaplane flight in 1911, flown from the Spanish Bight; the first mid-air refuelling and the first non-stop transcontinental flight, both in 1923; and Charles Lindbergh's departure from North Island on May 9, 1927, at the start of the journey that ended over Paris in an aircraft built in San Diego." }],
  "naval base point loma|landmark_event": [
    { month: 1, day: 3, year: 1543, label: "Cabrillo sailed north charting a coast no European had charted, and the voyage ended the way the Park Service states it: wintering in the Channel Islands, he fell during a skirmish, shattered a limb, and \"died of complications on January 3, 1543.\"" },
    { month: 9, day: 28, year: 1542, label: "The state's own landmark register fixes the moment: \"on September 28, 1542, Iberian navigator Juan Rodríguez Cabrillo brought his three ships to Ballast Point, the first European landing on the coast of Alta California.\"" },
  ],
  "naval base point loma|landmark_origin": [
    { month: 3, day: 22, year: 1803, label: "Its one famous action came on March 22, 1803, when, in the landmark register's words, its guns fought the \"Battle of San Diego Bay\" with the American brig Lelia Byrd, \"which was smuggling sea otter pelts.\"" },
    { month: 9, day: 28, year: 1542, label: "The state's landmark register records the landing that made it famous — Cabrillo's three ships at Ballast Point on September 28, 1542, the first European landing on the Alta California coast — and the National Park Service notes he probably came ashore at Ballast Point itself, where he claimed the land for Spain." },
    { month: 10, day: 1, year: 1998, label: "A lighthouse followed — the fixed light remembered at Ballast Point Lighthouse — and in 1959 the ground passed to the Navy, becoming a submarine support facility in 1963 and, on October 1, 1998, part of the consolidated Naval Base Point Loma." },
  ],
  "naval base point loma|landmark_surroundings": [{ month: 10, day: 1, year: 1998, label: "Above it, the military reservation set aside in 1852 became Fort Rosecrans; the Navy's base history records that Fort Rosecrans was turned over to the Navy in 1959, that a submarine support facility followed in 1963, and that the six naval installations on Point Loma were consolidated as Naval Base Point Loma on October 1, 1998." }],
  "norman and eleanore roulette house|landmark_origin": [{ month: 9, day: 22, year: 2011, label: "At 2574 Plum Street stands the house the city designated on September 22, 2011 as the Norman and Eleanore Roulette House — a one-storey Spanish Eclectic home built in 1927, and a designated historic resource under the register's Criterion C. Criterion C is the architecture criterion: a property that \"embodies distinctive characteristics of a style, type, period or method of construction.\"" }],
  "norman and toba rubin house|landmark_origin": [{ month: 6, day: 28, year: 2018, label: "On June 28, 2018, the board did exactly that." }],
  "north chapel|landmark_building": [{ month: 4, day: 30, year: 1997, label: "When the Navy closed the training centre — all active military use ended April 30, 1997 — the chapel passed with the rest of the grounds into the city's hands and then into Liberty Station, where it was restored and reopened, its pews and tile and glass intact." }],
  "north park theatre|landmark_event": [{ month: 1, day: 17, year: 1929, label: "The opening night was January 17, 1929, and the bill tells you exactly what was being sold." }],
  "north park theatre|landmark_people": [{ month: 9, day: 30, year: 2005, label: "After five years of work the Birch North Park Theatre was re-dedicated on September 30, 2005 — and the building's story continues today as the Observatory, the concert room inside the same walls." }],
  "ntc barracks|landmark_building": [{ month: 4, day: 30, year: 1997, label: "It was redesignated a Naval Training Center in 1944, trained sailors through the Cold War, and closed for good: \"On April 30, 1997 all active military use of the base ended.\"" }],
  "ntc command center|landmark_building": [
    { month: 4, day: 30, year: 1997, label: "It was headquarters from the Second World War through the Cold War to the closure — all active military use of the base ended April 30, 1997 — and when the grounds became Liberty Station, the building reopened to the public in 2006 as a community conference centre and the gateway to the Arts District, its hallways given over to exhibits: the Point Loma Legacy Exhibit, and a tribute to Vice Admiral James Stockdale and his wife Sybil." },
    { month: 11, day: 10, year: 2014, label: "On November 10, 2014, the NTC Command Center was officially rededicated as the Dick Laub NTC Command Center, \"thanks to a one-time $1.5 million donation in memory of long-time Point Loman Richard 'Dick' Laub from his wife Dorothea.\"" },
  ],
  "ntc mess hall|landmark_recent": [
    { month: 4, day: 30, year: 1997, label: "All active military use of the training centre ended on April 30, 1997, and the mess hall — like the barracks rows and the command center — sat empty while the grounds were argued over, transferred to the city in 2000, and slowly reborn as Liberty Station." },
    { month: 5, day: 15, year: 2013, label: "May 15, 2013. The turn came when Stone Brewing took on the mess hall and its adjoining historic buildings." },
  ],
  "ob rag|landmark_origin": [{ month: 9, day: 17, year: 1970, label: "The first OB People's Rag comes off the mimeograph" }],
  "ocean beach cottages|landmark_origin": [{ month: 6, day: 2, year: 1999, label: "The cottage district's application is filed with the state" }],
  "ocean beach pier|landmark_origin": [{ month: 7, day: 2, year: 1966, label: "The Ocean Beach Pier is dedicated" }],
  "ocean beach pier|landmark_recent": [
    { month: 4, day: 1, year: 2023, label: "The replacement process began before the old pier's final closure, with the first community workshop on April 1, 2023." },
    { month: 10, day: 26, year: 2024, label: "Five workshops ran through October 26, 2024, run by the city with its engineering consultants Moffatt & Nichol." },
  ],
  "ocean beach|landmark_legends": [{ month: 2, day: 5, year: 2015, label: "Mike Hardin died on February 5, 2015, of a heart attack." }],
  "ocean beach|landmark_origin": [
    { month: 5, day: 28, year: 1887, label: "Carlson and Higgins file the subdivision map that founds Ocean Beach" },
    { month: 7, day: 4, year: 1913, label: "Wonderland Park opened on July 4, 1913, on eight oceanfront acres at Voltaire and Abbott streets: the largest roller coaster on the coast, a dance pavilion, a menagerie, a petting zoo with some 500 monkeys, and 22,000 electric lights outlining the buildings." },
  ],
  "old point loma lighthouse|landmark_building": [
    { month: 3, day: 23, year: 1891, label: "When the light was extinguished on March 23, 1891, the Israels packed the house and moved downhill to the new lighthouse at the water's edge, where Robert served one more year before resigning after an argument with the authorities." },
    { month: 11, day: 15, year: 1855, label: "The building was finished by the end of August 1854, but its French third-order Fresnel lens took more than a year to arrive and be fitted, and the light was first shown on November 15, 1855." },
  ],
  "old point loma lighthouse|landmark_origin": [
    { month: 3, day: 23, year: 1891, label: "The verdict came on a date the record keeps precisely: \"On March 23, 1891, after just thirty-six years of service, Point Loma's light was extinguished, and the light from the newly constructed metal tower at the foot of Point Loma was first exhibited.\"" },
    { month: 11, day: 15, year: 1855, label: "The station's own reference history records the debut: \"Finally, on November 15, 1855 the wicks of the lamp were lit, and the light from a third-order Fresnel lens shown out to sea for the first time.\"" },
  ],
  "old town san diego state historic park|landmark_origin": [{ month: 5, day: 29, year: 1851, label: "The San Diego Herald — the town's first newspaper — prints its first issue on the plaza" }],
  "old trieste|landmark_origin": [
    { month: 5, day: 30, year: 2019, label: "May 30, 2019. The closure, when it came, was not a failure story." },
    { month: 7, day: 3, year: 1998, label: "Tommy died on July 3, 1998, having run the restaurant since 1963; his son Larry, who had worked beside his father from the age of 13, took over and ran it for the remaining two decades." },
  ],
  "orange avenue|landmark_origin": [{ month: 11, day: 13, year: 1886, label: "Lots along that line were worth more than lots off it, which is why the auction of November 13, 1886 could raise a million dollars in an afternoon — buyers were not purchasing sand, they were purchasing position on the avenue." }],
  "orange avenue|landmark_role": [{ month: 3, day: 18, year: 1947, label: "On opening night, March 18, 1947, people queued for blocks; the 9,000-square-foot, single-screen house became the community's unofficial gathering place." }],
  "our lady of angels rectory|landmark_origin": [
    { month: 7, day: 28, year: 1906, label: "The congregation's first home was a rented armoury hall on National Avenue; the church that followed rose at 24th and G streets, its cornerstone laid on July 28, 1906, with the first Mass celebrated inside the unfinished building on Christmas Day of that year and the dedication following on December 8, 1907." },
    { month: 12, day: 8, year: 1907, label: "The congregation's first home was a rented armoury hall on National Avenue; the church that followed rose at 24th and G streets, its cornerstone laid on July 28, 1906, with the first Mass celebrated inside the unfinished building on Christmas Day of that year and the dedication following on December 8, 1907." },
  ],
  "our lady of angels rectory|landmark_people": [
    { month: 7, day: 28, year: 1906, label: "The cornerstone of the new church was laid on July 28, 1906, Bishop Conaty officiating." },
    { month: 11, day: 1, year: 1909, label: "In October 1909 he was promoted to the pastorate of St. Andrew's in Pasadena, and on November 1, 1909, Father Eugene A. Heffernan succeeded him at Our Lady of Angels." },
    { month: 12, day: 8, year: 1907, label: "The formal dedication followed on December 8, 1907, the same date on which the parish's western boundary was redrawn from Sixteenth Street to Twelfth, a small bureaucratic marker of how fast the congregation was growing toward downtown." },
  ],
  "page manor/walter keller house|landmark_origin": [{ month: 3, day: 25, year: 2010, label: "On March 25, 2010, the City of San Diego's Historical Resources Board designated the Page Manor/Walter Keller House as a historical resource, passing the item on its consent agenda." }],
  "paul and charlotte hutchinson house|landmark_origin": [{ month: 9, day: 27, year: 2012, label: "On September 27, 2012, the Historical Resources Board designated the house under Criterion C, with a period of significance of about 1931 — the designation expressly excluding the surviving 1980s additions at the rear." }],
  "paul e stake/george w schilling house|landmark_origin": [{ month: 4, day: 22, year: 1998, label: "On April 22, 1998, the city's Historical Site Board designated it Site No. 356 in the Register of Historic Landmarks, by a vote of 12-0." }],
  "pechanga arena|landmark_music": [
    { month: 4, day: 24, year: 1976, label: "The arena's own institutional history lists the parade that followed the same pattern: the Stone Poneys in January 1968, Elvis Presley on November 15, 1970, and again on April 24, 1976, ABBA on their 1979 world tour, the Scorpions in 1984." },
    { month: 5, day: 24, year: 1969, label: "The accident's most famous document was cut on May 24, 1969, when the Jimi Hendrix Experience played the Sports Arena." },
    { month: 11, day: 15, year: 1970, label: "The arena's own institutional history lists the parade that followed the same pattern: the Stone Poneys in January 1968, Elvis Presley on November 15, 1970, and again on April 24, 1976, ABBA on their 1979 world tour, the Scorpions in 1984." },
  ],
  "pekin cafe chop suey|landmark_origin": [
    { month: 2, day: 24, year: 1982, label: "A fire on October 21, 1981 extensively damaged the kitchen; the restaurant reopened on February 24, 1982, repaired and redecorated, the private booths eliminated." },
    { month: 10, day: 21, year: 1981, label: "A fire on October 21, 1981 extensively damaged the kitchen; the restaurant reopened on February 24, 1982, repaired and redecorated, the private booths eliminated." },
  ],
  "petco park|landmark_origin": [
    { month: 3, day: 11, year: 2004, label: "The first game in the park was not the Padres' at all: San Diego State met the University of Houston there on March 11, 2004." },
    { month: 11, day: 3, year: 1998, label: "San Diego voters approved the ballpark plan, Proposition C, on November 3, 1998." },
  ],
  "petco park|landmark_people": [
    { month: 4, day: 8, year: 2004, label: "The first game is played at Petco Park" },
    { month: 4, day: 9, year: 2021, label: "On April 9, 2021, Joe Musgrove — a Grossmont High School graduate from El Cajon, pitching for the team he grew up on — threw a no-hitter at Texas." },
    { month: 5, day: 3, year: 2000, label: "Ground broke on May 3, 2000. The design went to Populous, then called HOK Sport, the era's dominant stadium firm — and, as the gamble inside the gamble, to Antoine Predock, a desert modernist who had never designed a sports venue in his life." },
    { month: 7, day: 21, year: 2007, label: "Gwynn's statue, ten feet tall, was unveiled there on July 21, 2007; the ballpark's address is 19 Tony Gwynn Way, for his number, retired in 2004." },
  ],
  "peterson, robert o-russell forester house|landmark_origin": [
    { month: 4, day: 11, year: 2014, label: "Then, on April 11, 2014, the National Park Service listed it on the National Register of Historic Places (NRIS 14000136)." },
    { month: 5, day: 27, year: 2010, label: "At the May 27, 2010 hearing, a board member asked that a note be placed on the register referring to this house as “The house that Jack in the Box built.”" },
  ],
  "pio pico|landmark_people": [
    { month: 5, day: 5, year: 1801, label: "Pío de Jesús Pico was born on May 5, 1801, at Mission San Gabriel Arcángel, the son of José María Pico, a soldier of the presidial guard, and María Eustaquia Gutiérrez." },
    { month: 9, day: 11, year: 1894, label: "The end of the story is documented with uncomfortable precision: past eighty, he signed a deed he believed was a mortgage and lost El Ranchito itself; evicted in 1892, he died on September 11, 1894, aged ninety-three, landless and penniless, living on the charity of family and friends — the California State Library's summary is blunt: poor business dealings and a multitude of lawsuits left him \"landless, penniless and living on the charity of family and friends by the end of his life in 1894.\"" },
  ],
  "point loma nazarene university|landmark_origin": [
    { month: 1, day: 1, year: 1974, label: "Classes began that fall; on January 1, 1974, the Point Loma property officially became the college's home." },
    { month: 7, day: 28, year: 1902, label: "Before there was a college there was a Bible College Prayer Circle — six laywomen who began meeting in 1897 to pray for a Nazarene school on the Pacific coast — and when Bresee founded Pacific Bible College on July 28, 1902, he understood himself to be answering them." },
  ],
  "port of san diego|landmark_origin": [{ month: 12, day: 18, year: 1962, label: "The California Legislature passed the San Diego Unified Port District Act in 1962 — Senate Bill 41 in the legislative record — creating a special district to hold the bay's tidelands in trust for the public, and the voters of the five cities approved its creation that year; the district opened on December 18, 1962." }],
  "portola expedition|landmark_event": [
    { month: 3, day: 24, year: 1769, label: "Captain Fernando Rivera's advance party left Velicatá on March 24, 1769 — twenty-five leather-jacket soldiers, muleteers, and some forty Indigenous labourers from the old missions, with Father Juan Crespí as diarist — and sighted the ships' masts on May 13, reaching San Diego the next day." },
    { month: 4, day: 11, year: 1769, label: "The San Antonio, under Juan Pérez, reached San Diego Bay on April 11, 1769, after fifty-four days — and even her company was ravaged by scurvy." },
  ],
  "portside pier|landmark_recent": [
    { month: 1, day: 31, year: 2018, label: "After more than seventy years serving seafood on San Diego Bay, Anthony's Fish Grotto closed its downtown location after service on January 31, 2018." },
    { month: 7, day: 20, year: 2020, label: "The Port and the Brigantine held the ribbon-cutting on July 20, 2020, and Portside Pier opened for business on July 28, 2020 — in the middle of the pandemic summer, with its terraces and outdoor decks open to diners." },
    { month: 7, day: 28, year: 2020, label: "The Port and the Brigantine held the ribbon-cutting on July 20, 2020, and Portside Pier opened for business on July 28, 2020 — in the middle of the pandemic summer, with its terraces and outdoor decks open to diners." },
  ],
  "portuguese chapel of san diego|landmark_origin": [
    { month: 1, day: 26, year: 2017, label: "The City of San Diego's Historical Resources Board reviewed it on January 26, 2017, and voted unanimously to support it." },
    { month: 2, day: 3, year: 2017, label: "On February 3, 2017, the nomination reached the State Historical Resources Commission, with three UPSES members — Geri Lauriano, John Lauriano, and past UPSES president Carl Silva — travelling to Sacramento for the hearing." },
  ],
  "presidio park|landmark_building": [{ month: 7, day: 16, year: 1929, label: "His architect was William Templeton Johnson, one of the city's leading designers, who worked on the plans through 1927 and 1928; construction began in February 1929, and the building was finished in time for its dedication on July 16, 1929 — the 160th anniversary of Serra's founding on the hill." }],
  "presidio park|landmark_event": [
    { month: 1, day: 29, year: 1847, label: "On January 29, 1847, they reached Mission San Diego." },
    { month: 7, day: 16, year: 1846, label: "The Mormon Battalion was a volunteer unit of The Church of Jesus Christ of Latter-day Saints, formed on July 16, 1846, during the Mexican-American War — about five hundred men, accompanied at the start by thirty-three women and fifty-one children serving as cooks and laundresses." },
  ],
  "presidio park|landmark_origin": [
    { month: 1, day: 1, year: 1774, label: "On July 16, Junípero Serra founded Mission San Diego de Alcalá on the hill, and on January 1, 1774, the outpost was officially proclaimed a royal presidio, El Presidio Real de San Diego." },
    { month: 5, day: 17, year: 1769, label: "Spanish forces occupied Presidio Hill in May 1769 — the California Office of Historic Preservation's landmark record dates the occupation to May 17, 1769, with soldiers, sailors and Franciscan missionaries from New Spain — after Portolá's expedition reached the bay in a state of collapse." },
    { month: 9, day: 25, year: 1848, label: "The post was abandoned on September 25, 1848." },
  ],
  "quality building and securities company speculative house #1|landmark_origin": [{ month: 3, day: 25, year: 2010, label: "On March 25, 2010, the Historical Resources Board took up the house as Item 10 of its agenda, on a staff recommendation to designate it under HRB Criterion C — the architecture criterion — in Report No. HRB-10-015." }],
  "r douglas and eunice maw/dennstedt company house|landmark_origin": [{ month: 11, day: 17, year: 2016, label: "At its meeting of November 17, 2016, a motion was put to designate the R. Douglas Maw and Eunice Maw House with a period of significance of 1929 under Criterion C, for its retained Spanish Eclectic character, and Criterion D, as a notable work of the Dennstedt Construction Company as master builder." }],
  "rady shell at jacobs park|landmark_origin": [
    { month: 8, day: 5, year: 2021, label: "The facility was officially opened with a ribbon-cutting on August 5, 2021, and the opening performance followed the next evening — music by Mozart, Gershwin, Saint-Saëns and Stravinsky, with a six-course dinner and fireworks." },
    { month: 8, day: 29, year: 2019, label: "Ground was broken on August 29, 2019. The venue — initially called the Bayside Performance Park — was designed by the San Diego firm Tucker Sadler Architects as lead designer, with the performance shell itself designed by the London-based firm Soundforms, adapting its award-winning acoustic shell concept to hold a full orchestra, chorus and soloists." },
  ],
  "raymond and doris worrell house|landmark_origin": [{ month: 8, day: 27, year: 2009, label: "It was designated under HRB Criterion C — the criterion for a property that embodies the distinctive characteristics of a style, type, period or method of construction — passing on the consent agenda at the board's meeting of August 27, 2009, on the application of the Marcella & Frank Plant Family Trust." }],
  "raymond and margaret taylor house|landmark_origin": [{ month: 8, day: 27, year: 2009, label: "The house came before the Historical Resources Board on August 27, 2009, with a staff recommendation to designate it with a period of significance of 1927 under HRB Criterion C — the architecture criterion." }],
  "richard alf|landmark_people": [{ month: 1, day: 4, year: 2012, label: "He died on January 4, 2012, aged 59; his papers were donated to SDSU's library after his death." }],
  "robert kelly house|landmark_origin": [
    { month: 1, day: 20, year: 1908, label: "It stands on Lot 4, Block 4 of the Mission Hills Subdivision, whose map was filed on January 20, 1908 — the same subdivision campaign, driven by civic leader George Marston and his circle, that set the neighbourhood's street plan and its tone." },
    { month: 10, day: 26, year: 2017, label: "When the Historical Resources Board took it up on October 26, 2017, staff recommended designation under a single ground — Criterion C, architecture — and the Board designated it as Site No. 1274, with a period of significance of 1913, the designation taking in the parcel and the exterior while excluding the rear additions and a garage built outside that period." },
  ],
  "roller coaster|landmark_origin": [
    { month: 7, day: 4, year: 1925, label: "Everywhere else it is the Giant Dipper, the white wooden twister at the northeast corner of Belmont Park, and it has been rattling over the Mission Beach sandbar since July 4, 1925." },
    { month: 8, day: 11, year: 1990, label: "Then came the years this library tells in the fight for the coaster: a City Council vote to remove it in 1978, a National Register listing the same year, two arson fires in 1981, the Save the Coaster Committee, National Historic Landmark designation in 1987, and a restoration of about $2 million that returned it to service on August 11, 1990, under its original name." },
  ],
  "rose vollmer / richard lareau rental house|landmark_origin": [{ month: 5, day: 22, year: 2025, label: "The same May 22, 2025 hearing that designated the Lareau building also designated, under Criterion A, the neighbouring Corbin House — incorporating the last two surviving sleeping cottages directly associated with the early twentieth-century Theosophical Society." }],
  "rosecroft|landmark_origin": [{ month: 9, day: 22, year: 2003, label: "But when the federal government placed the estate on the National Register of Historic Places on September 22, 2003, the listing's areas of significance were Agriculture and Architecture, in that order." }],
  "russell and emma bates house|landmark_origin": [{ month: 7, day: 28, year: 2005, label: "The Historical Resources Board designated it on July 28, 2005, under Criterion C — the architecture criterion." }],
  "ruth lindley/nathan rigdon house|landmark_origin": [{ month: 7, day: 25, year: 2013, label: "When it came before the Historical Resources Board on July 25, 2013, city staff recommended against designation altogether, judging that alterations — the porch above all — had cost the house its integrity." }],
  "samuel and della campbell spec house|landmark_origin": [{ month: 11, day: 18, year: 2021, label: "On November 18, 2021, the Historical Resources Board designated the house as a historical resource with a period of significance of 1938 under HRB Criterion C, the architecture criterion — the board's finding, in effect, that the building itself is the document." }],
  "san diego and arizona railway|landmark_event": [{ month: 11, day: 15, year: 1919, label: "It was inscribed, \"Spike driven, by John D. Spreckels, President,\" and \"Last spike driven, San Diego & Arizona Railway, in Carriso Gorge [sic] – November 15, 1919.\"" }],
  "san diego central library|landmark_building": [{ month: 9, day: 3, year: 2013, label: "The ground level carries the auditorium; the middle floors carry the general collections; and on the sixth and seventh floors sits the building's most unusual tenant, e3 Civic High, a public charter high school for roughly 500 students in grades nine to twelve — billed as the only school in the United States housed within a public library, and opened on September 3, 2013, a few weeks before the library itself." }],
  "san diego central library|landmark_origin": [
    { month: 3, day: 1, year: 1872, label: "With Charles S. Hamilton he had established the San Diego Free Reading Room Association on March 1, 1872, a decade before the public library existed, to keep periodicals and a reading room available until a true library could be put on a working basis." },
    { month: 5, day: 19, year: 1882, label: "The San Diego Public Library was established on May 19, 1882, by an elected board of library trustees, one of whom was the civic leader and philanthropist George W. Marston." },
    { month: 6, day: 9, year: 2013, label: "The old library closed permanently on June 9, 2013, and over ten weeks the staff transferred a collection of 2.6 million items across downtown." },
    { month: 6, day: 27, year: 1954, label: "The Carnegie building was demolished in 1952, and its replacement — a modern building on the same E Street site — opened on June 27, 1954, designed for a navy town of under half a million." },
    { month: 7, day: 15, year: 1882, label: "The Commercial Bank offered the use of a suite of five rooms in its building at Fifth and G streets, free for six months, and the library opened its doors to the public for the first time on July 15, 1882 — a collection assembled substantially from citizens' donations, in a town of a few thousand people, a few blocks from where the Marston Building and the rest of commercial Fifth Avenue were rising." },
    { month: 9, day: 28, year: 2013, label: "The new building — nine storeys, $184.9 million, designed by Rob Wellington Quigley — was dedicated on September 28, 2013, and opened to the public on September 30." },
  ],
  "san diego central library|landmark_recent": [
    { month: 6, day: 9, year: 2013, label: "On June 9, 2013, the E Street building closed permanently, and the ten-week transfer of the 2.6-million-item collection to the new library at 330 Park Boulevard began." },
    { month: 6, day: 27, year: 1954, label: "The old Central Library, on E Street, had opened on June 27, 1954, replacing the demolished Carnegie library on the same site." },
    { month: 9, day: 30, year: 2013, label: "The library's official dedication followed on September 28, and the doors opened to the public on September 30, 2013." },
  ],
  "san diego chicken|landmark_cultural": [
    { month: 4, day: 9, year: 1974, label: "He attended the Padres' home opener on April 9, 1974, in the costume, mainly to get in free, and discovered the field: mime, jokes with players and umpires, an instinct for the crowd." },
    { month: 5, day: 4, year: 1979, label: "Giannoulas's ambitions outgrew the station's management, and when he performed in Seattle on May 4, 1979, without displaying the KGB logo, he was fired and sued for $250,000." },
    { month: 6, day: 29, year: 1979, label: "On June 29, 1979, the start of the game was delayed thirty-six minutes by a four-mile traffic jam." },
  ],
  "san diego county administration center|landmark_origin": [
    { month: 7, day: 16, year: 1938, label: "On July 16, 1938 — the anniversary, as Save Our Heritage Organisation notes, of the consecration of Mission San Diego de Alcalá in 1769 — President Roosevelt dedicated the building before a crowd estimated at 25,000 people, hailing it as a monument to national recovery." },
    { month: 12, day: 23, year: 1938, label: "The dedication ran ahead of the building: construction was not formally completed until December 23, 1938." },
  ],
  "san diego international airport|landmark_building": [{ month: 8, day: 13, year: 2013, label: "The Green Build — the $907 million expansion of Terminal 2 that opened to passengers on August 13, 2013 — is the moment the airport proved it could rebuild itself in mid-operation, stacking roads and decks over its own footprint without closing the single runway that keeps the city connected." }],
  "san diego international airport|landmark_cultural": [{ month: 8, day: 16, year: 1928, label: "On August 16, 1928, the city dedicated San Diego Municipal Airport – Lindbergh Field on the tide flats along the harbour, and the ceremony's centrepiece was a flyover of 222 military aircraft — 140 Navy planes and 82 Army planes in formation over the bay." }],
  "san diego international airport|landmark_origin": [
    { month: 3, day: 5, year: 1967, label: "The current Terminal 1 opened under the Port on March 5, 1967." },
    { month: 8, day: 16, year: 1928, label: "The new field — San Diego Municipal Airport – Lindbergh Field — was dedicated on August 16, 1928, with a flyover of 140 Navy and 82 Army aircraft, the christening this library recounts in its cultural account of the airport." },
    { month: 11, day: 7, year: 2006, label: "On November 7, 2006, county voters rejected the advisory joint-use measure, 62 to 38 per cent." },
  ],
  "san diego international airport|landmark_recent": [
    { month: 3, day: 5, year: 1967, label: "The building being retired had opened on March 5, 1967, in the first confidence of the jet age — and had been declared temporary even then, approved on a mayor's assurance that a replacement airport would one day be found." },
    { month: 9, day: 22, year: 2025, label: "On the evening of September 22, 2025, the last departures rolled out of the old Terminal 1 — the low-ceilinged 1967 concourse that generations of San Diegans had shuffled through — while the first arriving flights were already being received, with water salutes from the fire department, at the new terminal next door." },
  ],
  "san diego rental car center|landmark_recent": [
    { month: 1, day: 15, year: 2016, label: "Built by an Austin/Sundt joint venture for $316 million, with work begun in 2013 and a ceremonial ribbon cut on January 15, 2016 — on land that had belonged to the airport's industrial border since Consolidated Aircraft arrived in 1935, a chapter told in the airport's origin account — it houses the rental companies in one shared perimeter: companies representing sixteen brands at opening (fourteen companies in the building, room for nineteen brands), a customer service building laid out on a \"mini-mall\" principle — each company behind its own storefront rather than along a counter row — a quick-turnaround preparation facility with car washes, and ready/return space for more than 5,000 vehicles." },
    { month: 1, day: 20, year: 2016, label: "It is a four-level concrete slab along Pacific Highway on the airfield's north rim — the consolidated Rental Car Center, opened on January 20, 2016 — and it quietly re-engineered how the city moves, by abolishing one of its most familiar traffic jams." },
  ],
  "san diego rowing club|landmark_origin": [
    { month: 6, day: 1, year: 1888, label: "The club was organised on June 1, 1888, as the Excelsior Rowing and Swimming Club, by charter members who included George Marston, the merchant who would become one of the city's great civic philanthropists." },
    { month: 8, day: 30, year: 1979, label: "And yet the building is on the National Register of Historic Places, listed August 30, 1979, under the entertainment and recreation criterion — preservationists, led by the Save Our Heritage Organisation, pushed the nomination through even as the club itself was leaving." },
  ],
  "san diego tuna fleet|landmark_cultural": [{ month: 1, day: 1, year: 1977, label: "Richardson decision of 1976 upheld a ban on setting nets on dolphins from January 1, 1977." }],
  "san diego tuna fleet|landmark_event": [{ month: 10, day: 21, year: 1972, label: "A Journal of San Diego History study of the Act's role in the fleet's decline notes the bitter detail: the regulations were designed to bring marine mammal mortality to \"levels approaching zero,\" and the National Marine Fisheries Service, lacking the required stock data, gave the industry a two-year waiver on October 21, 1972 — the argument about what \"approaching zero\" meant would run for decades." }],
  "san diego tuna fleet|landmark_role": [
    { month: 2, day: 16, year: 1942, label: "On February 16, 1942, tuna fishermen attended a meeting conducted by Commander W. J. Morcott at the Naval Reserve Armory; 600 tuna fishermen signed up, skippers and engineers receiving warrant ratings, the rest petty officer ratings by age and experience." },
    { month: 2, day: 25, year: 1942, label: "Within ten days, a fleet of sixteen tuna clippers, painted grey and marked with YP numbers as yard patrol vessels, left San Diego harbour — on February 25, 1942, bound for picket duty protecting the Panama Canal." },
  ],
  "san diego zoo|landmark_origin": [
    { month: 9, day: 16, year: 1916, label: "By his own account, Dr. Harry Wegeforth was returning to his office after an operation at St. Joseph Hospital on September 16, 1916, driving down Sixth Avenue with his brother Paul, when he heard the lions roaring in their exposition cages." },
    { month: 10, day: 2, year: 1916, label: "The Zoological Society of San Diego is organized" },
    { month: 12, day: 31, year: 1916, label: "When the exposition closed on December 31, 1916, Wonderland had closed too, and the animals needed a home and a caretaker." },
  ],
  "san diego zoo|landmark_recent": [{ month: 3, day: 11, year: 2022, label: "On March 11, 2022, the site reopened as the Denny Sanford Wildlife Explorers Basecamp, a 3.2-acre landscape of eight buildings and habitats arranged in four zones — Rainforest, Wild Woods, Marsh Meadows and Desert Dunes — funded by a major philanthropic gift from Denny Sanford." }],
  "san diego–coronado bridge|landmark_building": [{ month: 8, day: 3, year: 1969, label: "The bridge opened on August 3, 1969, during the celebration of the 200th anniversary of the founding of San Diego: 11,179 feet of roadway, ascending from Coronado at a 4.67 per cent grade before curving 80 degrees toward San Diego — the curve being, as the bridge's own mechanism shows, not decoration but the device that makes the climb possible." }],
  "san diego–coronado bridge|landmark_event": [{ month: 8, day: 3, year: 1969, label: "The bridge the fear produced opened on August 3, 1969, and its building and its famous mechanism are told elsewhere in this library." }],
  "san diego–coronado bridge|landmark_origin": [{ month: 8, day: 3, year: 1969, label: "The bridge opened to traffic on August 3, 1969, in the middle of the celebrations for the 200th anniversary of the founding of San Diego." }],
  "san salvador|landmark_building": [{ month: 9, day: 4, year: 2015, label: "On September 4, 2015, during the Festival of Sail, the replica was commissioned, making her public debut leading the parade of tall ships into the bay she was built beside." }],
  "sarah brock/william templeton johnson/brawner and hunter house|landmark_origin": [{ month: 6, day: 22, year: 2006, label: "On June 22, 2006, the Historical Resources Board designated the house under Criterion C as, in the board's words, an excellent example of the Spanish Eclectic style with Pueblo influences, and under Criterion D as a representative work of Master Architect William Templeton Johnson and of Master Builders Brawner & Hunter, noted for their quality of construction and enduring methods." }],
  "seaworld san diego|landmark_event": [
    { month: 3, day: 12, year: 2022, label: "Emperor (March 12, 2022) — a Bolliger & Mabillard dive coaster, 153 feet tall with a 90-degree drop past 60 mph; billed as the tallest, fastest and longest dive coaster in California." },
    { month: 3, day: 21, year: 1964, label: "The park opened on March 21, 1964, on the south shore of Mission Bay, the first SeaWorld anywhere." },
    { month: 5, day: 10, year: 2018, label: "Electric Eel (May 10, 2018) — a Premier Rides Sky Rocket II, 150 feet tall, up to 62 mph." },
    { month: 5, day: 26, year: 2012, label: "The sequence is worth listing plainly, because its pace is the story: Manta (May 26, 2012) — a Mack launched coaster, two launches to 43 mph over 2,800 feet of track, with a bat-ray aquarium and touch pool built into the ride." },
    { month: 6, day: 2, year: 2023, label: "Arctic Rescue (June 2, 2023) — an Intamin straddle coaster with three launches and snowmobile-style seating, billed as the fastest and longest straddle coaster on the West Coast, built to raise awareness of Arctic animals with a conservation partner, the Alaska SeaLife Center." },
  ],
  "seaworld san diego|landmark_origin": [{ month: 3, day: 21, year: 1964, label: "SeaWorld opens on the Mission Bay mudflat" }],
  "seaworld san diego|landmark_recent": [{ month: 3, day: 21, year: 1964, label: "SeaWorld San Diego opened on March 21, 1964 — the first park in the chain, founded by four UCLA graduates whose underwater-restaurant concept collapsed into a marine park instead." }],
  "shelter island|landmark_surroundings": [{ month: 10, day: 26, year: 1986, label: "The memorial was dedicated on October 26, 1986, a year and a half after Mascarenhas's death." }],
  "sherman heights historic district|landmark_origin": [{ month: 5, day: 27, year: 1987, label: "On May 27, 1987, the city made the survival official, designating the Sherman Heights Historic District; the pre-designation survey had classified some 70 per cent of the properties within the boundaries as contributing or potentially contributing, and the designation protected nearly four hundred contributing buildings." }],
  "sherman heights historic district|landmark_people": [{ month: 12, day: 17, year: 1889, label: "By December 17, 1889, the Villa and all its furnishings were sold to David D. Dare for $29,000; Shepard gave half the proceeds back to the High brothers, though he was not obliged to give any." }],
  "sherman-doig house|landmark_origin": [{ month: 1, day: 20, year: 1888, label: "On January 20, 1888, legal title passed from Sherman to John Rankin Doig — the Doig of the hyphenated name." }],
  "si fox home|landmark_people": [{ month: 2, day: 26, year: 1862, label: "Samuel I. Fox was born on February 26, 1862, into the Jewish community of Eperjes, Hungary, the son of Jonas Fox, a wealthy merchant and landowner whose fortune was ravaged in the Franco-Prussian War." }],
  "silver strand|landmark_event": [{ month: 1, day: 26, year: 1911, label: "Seaplanes used it as a runway: Glenn Curtiss flew the world's first seaplane from its calm waters on January 26, 1911 — the first seaplane flight of Glenn Curtiss." }],
  "sim bruce richards house i|landmark_origin": [{ month: 3, day: 25, year: 2021, label: "On March 25, 2021, the Historical Resources Board designated the house with a period of significance of 1948–1958 under HRB Criterion D, as a notable work of Master Architect Sim Bruce Richards." }],
  "south bay power plant site|landmark_event": [{ month: 2, day: 2, year: 2013, label: "The date was February 2, 2013 — Groundhog Day, a coincidence the crowd appreciated." }],
  "south bay power plant site|landmark_origin": [
    { month: 1, day: 1, year: 2011, label: "In October 2010 the California Independent System Operator terminated the plant's \"must run\" status, clearing the way for decommissioning; on New Year's Eve 2010 the plant shut down for good, and Dynegy began decommissioning on January 1, 2011, with asbestos abatement following that August and an agreement to remove the plant by the end of 2014." },
    { month: 2, day: 2, year: 2013, label: "The removal's public moment — the implosion of February 2, 2013, watched by thousands from the shoreline — is told at the site's event page." },
  ],
  "south park historic district|landmark_origin": [{ month: 5, day: 1, year: 1906, label: "May 1, 1906. Picture Webster standing in the dust in early 1906, watching the steel ties get hammered into the dirt." }],
  "south park historic district|landmark_people": [{ month: 10, day: 26, year: 2017, label: "On October 26, 2017, the city's Historical Resources Board finally took up the petition." }],
  "spirit of st louis|landmark_building": [
    { month: 4, day: 30, year: 1928, label: "The aircraft's final flight came on April 30, 1928, from St. Louis to Washington, where Lindbergh presented it to the Smithsonian Institution." },
    { month: 9, day: 21, year: 1927, label: "On September 21, 1927, Lindbergh flew the Spirit back to Dutch Flats, where more than 60,000 San Diegans welcomed him at Balboa Stadium." },
  ],
  "spreckels organ pavilion|landmark_building": [{ month: 12, day: 31, year: 1914, label: "The money was serious and split precisely: $33,500 for the organ, $66,500 for the pavilion, $100,000 in all, given by John D. Spreckels and his brother Adolph B. Spreckels and dedicated on December 31, 1914, the night the fair opened." }],
  "spreckels organ pavilion|landmark_music": [{ month: 7, day: 27, year: 1915, label: "The pavilion's early audiences were enormous and civic: former president Theodore Roosevelt spoke there on July 27, 1915, before nearly 19,000 people." }],
  "spreckels organ pavilion|landmark_origin": [{ month: 12, day: 31, year: 1914, label: "The gift was formally made on December 31, 1914, the night the exposition opened: John D. Spreckels and his brother Adolph B. Spreckels gave the organ and pavilion to the city — $33,500 for the instrument, $66,500 for the building — as a gift to the people of San Diego and to the people of all the world, with free entertainment as its stated purpose." }],
  "spreckels park|landmark_event": [{ month: 5, day: 13, year: 1922, label: "The first show opened on May 13, 1922, in East Plaza, the open block along Orange Avenue that would not take the Spreckels name for another five years." }],
  "spreckels park|landmark_origin": [{ month: 6, day: 7, year: 1926, label: "John D. Spreckels, the Hawaiian sugar magnate who had taken ownership of the Hotel del Coronado in 1890 and built an empire of the island's ferries, water company and land, died on June 7, 1926, described at his death as the wealthiest man in San Diego." }],
  "ss monte carlo|landmark_origin": [
    { month: 4, day: 12, year: 1918, label: "On April 12, 1918, with the First World War consuming every plate of steel the yards could roll, President Woodrow Wilson approved a programme of ships built from reinforced concrete, overseen by the Emergency Fleet Corporation." },
    { month: 5, day: 7, year: 1932, label: "She opened for business off Long Beach on May 7, 1932." },
  ],
  "star of india|landmark_origin": [
    { month: 11, day: 13, year: 1966, label: "She was listed on the National Register of Historic Places on November 13, 1966, and is both a California Historical Landmark and a National Historic Landmark." },
    { month: 11, day: 14, year: 1863, label: "The Euterpe — the future Star of India — is launched on the Isle of Man" },
  ],
  "stephen b and fannie marks house|landmark_origin": [{ month: 10, day: 30, year: 2008, label: "On October 30, 2008, the city's Historical Resources Board designated the house — HRB Site No. 887 — under Criterion C, as a good example of the Victorian Queen Anne cottage, retaining a good level of architectural integrity from its 1888–1893 period of significance." }],
  "stephen b and fannie marks house|landmark_people": [{ month: 10, day: 30, year: 2008, label: "On October 30, 2008, the Historical Resources Board had designated the house a historical resource — HRB Site No. 887 — under Criterion C, for its Victorian Queen Anne character." }],
  "stingaree building|landmark_origin": [{ month: 11, day: 24, year: 1881, label: "The name was in print early — on November 24, 1881, the San Diego Union dryly reported that the dilapidated wooden structures along lower Fifth Avenue, known locally as \"Stingaree Row\", were receiving a much-needed application of paint, soap and water." }],
  "stingaree|landmark_cultural": [
    { month: 1, day: 8, year: 1912, label: "On January 8, 1912, the council passed Ordinance No. 4623, creating a restricted district of 49 blocks that took in Soapbox Row and made it unlawful to hold meetings, speak or lecture on the streets there — on penalties of a fine of $25 to $100, up to 30 days in jail, or both." },
    { month: 2, day: 7, year: 2012, label: "On February 7, 2012, the City Council issued a proclamation repudiating the ordinance, and on April 26, 2012, the city's Historical Resources Board unanimously approved the site at Heller's Corner as the San Diego Free Speech Site." },
    { month: 2, day: 8, year: 1912, label: "An emergency clause waived the usual twenty-day wait; the ordinance took formal effect on February 8, 1912." },
    { month: 4, day: 26, year: 2012, label: "On February 7, 2012, the City Council issued a proclamation repudiating the ordinance, and on April 26, 2012, the city's Historical Resources Board unanimously approved the site at Heller's Corner as the San Diego Free Speech Site." },
    { month: 5, day: 20, year: 1912, label: "Governor Hiram Johnson sent Harris Weinstock, a state labour official, to investigate; his report, released May 20, 1912, concluded that prisoners had not been mistreated in the jail and that the IWW had not been responsible for violence — and, critics noted, it left out the gravest incidents, which undercut its findings with both sides." },
  ],
  "strawn house|landmark_origin": [{ month: 6, day: 17, year: 2005, label: "The Historical Resources Board took the Strawn House up on June 17, 2005, with staff recommending designation under HRB Criterion C — architecture." }],
  "street scene|landmark_event": [{ month: 5, day: 12, year: 1984, label: "Rob Hagey launched it as a fundraiser for his nonprofit San Diego Jazz Festival, and the first edition, held May 12, 1984, occupied two stages on a single block of Fifth Avenue between J and K Streets in the Gaslamp Quarter." }],
  "t claude ryan house|landmark_origin": [
    { month: 5, day: 22, year: 2008, label: "On May 22, 2008, the Historical Resources Board designated the house under HRB Criterion B, staff's recommendation being designation \"as the primary residence of historic person T. Claude Ryan.\"" },
    { month: 5, day: 26, year: 1934, label: "Ryan formed a new Ryan Aeronautical Company on May 26, 1934, and its first design, the Ryan ST, flew from Lindbergh Field on June 8, 1934." },
    { month: 6, day: 8, year: 1934, label: "Ryan formed a new Ryan Aeronautical Company on May 26, 1934, and its first design, the Ryan ST, flew from Lindbergh Field on June 8, 1934." },
  ],
  "ted williams|landmark_cultural": [{ month: 5, day: 12, year: 1992, label: "The San Diego City Council had voted 7–1 on May 12, 1992 to name it for Williams — over a competing suggestion to name it for a former governor and San Diego mayor — and because Williams was still living, the state had to approve the name, which the Legislature did the following year." }],
  "ted williams|landmark_people": [
    { month: 6, day: 26, year: 1936, label: "On June 26, 1936, the seventeen-year-old signed — the SABR account says the contract, $150 a month, was signed on the kitchen table at a neighbour's house on Utah Street." },
    { month: 8, day: 30, year: 1918, label: "Theodore Samuel Williams was born in San Diego on August 30, 1918, and from 1924 the family home was 4121 Utah Street, in the bungalow grid northeast of Balboa Park." },
  ],
  "tenth avenue marine terminal|landmark_origin": [{ month: 11, day: 21, year: 1958, label: "The terminal was built in the late 1950s; the Port's correspondence in the San Diego State University archives tracks its completion and dedication on Friday, November 21, 1958." }],
  "the bernard and dora junker/rear admiral cyrus cole house|landmark_origin": [
    { month: 6, day: 21, year: 1876, label: "Rear Admiral Cyrus Willard Cole, U.S. Navy — born June 21, 1876, died July 29, 1952 — is buried at Fort Rosecrans National Cemetery, on the peninsula his Rosecrans Street address faced toward." },
    { month: 7, day: 29, year: 1952, label: "Rear Admiral Cyrus Willard Cole, U.S. Navy — born June 21, 1876, died July 29, 1952 — is buried at Fort Rosecrans National Cemetery, on the peninsula his Rosecrans Street address faced toward." },
  ],
  "the clermont/coast hotel|landmark_origin": [{ month: 12, day: 20, year: 2001, label: "In 1999 the descendants of Harlem of the West fought the demolition in earnest, and on December 20, 2001, the city's Historic Resources Board designated the Clermont/Coast Hotel under Criterion A for its significance in association with segregation and San Diego's African American community." }],
  "the faulk-klauber house|landmark_people": [
    { month: 1, day: 24, year: 1831, label: "Born on January 24, 1831, in Zdeslav, he was the grandson of a rabbi; when his father died in 1844, the thirteen-year-old went to work as a clerk in a merchant's grocery." },
    { month: 3, day: 6, year: 1869, label: "In the early morning hours of March 6, 1869, he boarded the steamer Sierra Nevada for the three-day journey down the coast to investigate for himself." },
    { month: 3, day: 12, year: 1859, label: "He expanded that mercantile empire through the Sierra foothills and across into Nevada — the operation at Genoa supplied all the goods needed by that community — outfitting entire pioneer communities, and became an American citizen on March 12, 1859." },
    { month: 3, day: 30, year: 1869, label: "On March 30, 1869, he bought two lots in Alonzo Horton's New Town — Lots K and L of Block 112 in Horton's Addition, at $250 each — and by the autumn of that year he and his partner Samuel Steiner had opened their general merchandise store there." },
    { month: 7, day: 23, year: 1911, label: "Klauber died in San Diego on July 23, 1911, at the age of eighty." },
    { month: 10, day: 27, year: 1855, label: "\" While other merchants gouged the prospectors, Klauber ran on a radical business model, recorded in the Volcano Weekly Ledger of October 27, 1855: \"Our motto is Quick Sales and Small Profits.\"" },
  ],
  "the lewis and annie dodge / charles salyers / dodge construction company spec house #2|landmark_origin": [{ month: 10, day: 24, year: 2019, label: "On October 24, 2019, the Historical Resources Board designated it on consent, adopting the staff recommendation: a period of significance of 1927, under HRB Criteria C and D — C for the architecture, D for the masters behind it." }],
  "the light that was too high|landmark_origin": [
    { month: 3, day: 23, year: 1891, label: "When the end came, it came as a demotion by geography: on March 23, 1891, the old light was extinguished for good, and a new light station opened at Pelican Point, down at the southern tip of the peninsula near sea level, where the beam could sweep along underneath the fog bank." },
    { month: 11, day: 15, year: 1855, label: "When its third-order Fresnel lens was first lit on the evening of November 15, 1855, the flame sat 462 feet above the water — the highest navigational beacon in the United States." },
  ],
  "the observatory north park|landmark_origin": [
    { month: 9, day: 30, year: 2005, label: "On October 14, 2005 the house reopened as the Birch North Park Theatre, home of the Lyric Opera — re-dedicated, by the Historical Society's account, on September 30, 2005, and named for a founding gift from the Stephen and Mary Birch Foundation." },
    { month: 10, day: 14, year: 2005, label: "On October 14, 2005 the house reopened as the Birch North Park Theatre, home of the Lyric Opera — re-dedicated, by the Historical Society's account, on September 30, 2005, and named for a founding gift from the Stephen and Mary Birch Foundation." },
  ],
  "the old globe|landmark_event": [{ month: 3, day: 8, year: 1978, label: "On March 8, 1978, an arson fire destroyed the landmark theatre." }],
  "the old globe|landmark_origin": [{ month: 12, day: 2, year: 1937, label: "The remodelled theatre opened on December 2, 1937, with John Van Druten's The Distaff Side — and in that production, aged twenty-two, was Craig Noel." }],
  "the streetcar city|landmark_origin": [
    { month: 4, day: 24, year: 1949, label: "On April 24, 1949, the most senior operator on the system, N. A. Holmquist, drove car No. 446 into the Adams Avenue car barn in the small hours — closing, as the San Diego Union noted, his own 42-year career as a motorman along with the era." },
    { month: 7, day: 3, year: 1886, label: "San Diego's first streetcars were horse-drawn: the San Diego Street Car Company opened a single line up 5th Street on July 3, 1886." },
    { month: 11, day: 30, year: 1891, label: "On November 30, 1891, John D. Spreckels — the sugar heir who was buying up San Diego's wharves, water and newspapers — incorporated the San Diego Electric Railway Company, and set about purchasing the city's failed and failing transit lines and consolidating them into one electric network." },
  ],
  "the streetcar city|landmark_people": [
    { month: 1, day: 6, year: 1912, label: "On January 6, 1912, an off-duty constable drove his car into a soapbox crowd, horns blaring; the crowd mobbed the car and slashed its tyres, and police broke up the meeting." },
    { month: 1, day: 8, year: 1912, label: "Two days later, on January 8, 1912, the council passed Ordinance No. 4623, creating a 49-block restricted zone covering all of Soapbox Row, with an emergency clause that killed free speech in the zone immediately rather than after the customary twenty days." },
  ],
  "the thomas i and florence m stephens house|landmark_origin": [{ month: 9, day: 21, year: 2001, label: "And yet at 2772 Evergreen Street sits a designated monument to the Tudor Revival: the Thomas I. and Florence M. Stephens House, an English Tudor cottage built in 1925–1926 by the Ideal Building Company and placed on the city's register of historic resources on September 21, 2001, as Historical Resource Site No. 490." }],
  "the-impossible-railroad|landmark_origin": [
    { month: 11, day: 15, year: 1919, label: "On November 15, 1919, at Carrizo Gorge Station, Spreckels drove the golden spike himself." },
    { month: 12, day: 14, year: 1906, label: "On December 14, 1906, the San Diego and Arizona Railway was chartered, and the following September ground was broken at Main and 26th Streets." },
  ],
  "thomas and katherine carter/lincoln rogers house|landmark_origin": [{ month: 2, day: 28, year: 2013, label: "On February 28, 2013, the Historical Resources Board designated the house with a period of significance of 1927, under Criterion C for its Spanish Eclectic character and Criterion D as a notable work of both Rogers and the Carter Construction Company." }],
  "thomas faulconer house|landmark_origin": [{ month: 3, day: 24, year: 2016, label: "The Board's agenda for March 24, 2016 records the shape of the case." }],
  "thomas hamilton house|landmark_origin": [{ month: 12, day: 9, year: 1998, label: "It was built about 1910, and the City of San Diego designated it on December 9, 1998, as Historical Resource Site No. 371 — one of only a handful of designated Point Loma houses that pre-date 1920." }],
  "thomas j and maud b brownrigg house|landmark_origin": [{ month: 7, day: 22, year: 2010, label: "On July 22, 2010, the Historical Resources Board designated the house under Criterion C as an example of Craftsman Bungalow architecture retaining integrity from its 1913 period of significance — and the board took the unusual extra step of amending the resolution to add the house's plastered chimney to the protected features by name." }],
  "ulysses s grant jr|landmark_people": [
    { month: 7, day: 22, year: 1852, label: "Ulysses S. Grant Jr. was born on July 22, 1852, in Bethel, Ohio." },
    { month: 9, day: 25, year: 1929, label: "He kept at it until his death on September 25, 1929." },
    { month: 10, day: 15, year: 1910, label: "On October 15, 1910, the scaffolding came down and the eleven-storey palace opened: 437 rooms, a roof garden, a palm court, a grand ballroom." },
  ],
  "university heights|landmark_origin": [
    { month: 4, day: 3, year: 1997, label: "Community funds were allocated in 1994; a design contest followed in 1995; Kevin Whaley's winning design, worked up from the community's own history, was built by the Young Electric Sign Company, and the sign was unveiled and lit for the first time on April 3, 1997." },
    { month: 8, day: 6, year: 1888, label: "On August 6, 1888, subdivision map No. 558 was filed with the county recorder, delineating University Heights." },
  ],
  "uriah and clara barkey house|landmark_origin": [{ month: 6, day: 22, year: 2006, label: "When the Historical Resources Board took up the house on June 22, 2006, staff recommended designation under two criteria, and the Board agreed." }],
  "us grant hotel|landmark_origin": [{ month: 10, day: 15, year: 1910, label: "The hotel opened on October 15, 1910, with 437 rooms — 350 of them with private baths — a roof garden, a palm court and a grand ballroom." }],
  "us grant hotel|landmark_people": [
    { month: 7, day: 23, year: 1885, label: "He finished them three days before his death on July 23, 1885." },
    { month: 10, day: 15, year: 1910, label: "When the doors swung open on October 15, 1910, Buck hung portraits of his parents throughout the grand salons and welcomed thousands of San Diegans to toast the general's memory." },
  ],
  "us post office-downtown station|landmark_origin": [{ month: 1, day: 11, year: 1985, label: "On January 11, 1985, the Downtown Station was entered on the National Register of Historic Places, listed for its architecture as part of the multiple-property listing of California post offices built between 1900 and 1941." }],
  "uss recruit|landmark_building": [{ month: 7, day: 27, year: 1949, label: "She was commissioned on July 27, 1949, by Rear Admiral Wilder D. Baker, and for much of her career she was the only landlocked ship in the U.S. Navy holding commissioned status." }],
  "vida rhodes/alexander schreiber house|landmark_origin": [{ month: 6, day: 22, year: 2023, label: "The Vida Rhodes/Alexander Schreiber House entered the register as HRB Site No. 1497, designated on June 22, 2023 — among the most recent additions in the neighbourhood, proof that the Board is still finding the first building wave worth protecting a century on." }],
  "viggo and tommye effenberger house|landmark_origin": [{ month: 10, day: 28, year: 2004, label: "At number 2628, on the inland side of that rush, stands the Viggo and Tommye Effenberger House — a Spanish Eclectic residence from the neighbourhood's original residential boom, and a designated entry on the City of San Diego's register of historic resources: Historical Resource Site No. 691, designated on October 28, 2004." }],
  "village theatre|landmark_building": [
    { month: 3, day: 18, year: 1947, label: "The theatre opened on March 18, 1947, with lines around the block for Irish Eyes Are Smiling in Technicolor — a double feature, with The Well Groomed Bride, on its first night." },
    { month: 6, day: 25, year: 2011, label: "On June 25, 2011 — SOHO's account gives the date; some accounts say June 23 — the etched glass doors opened to overflow audiences, and Alspaugh received the Coronado Historical Association's Cobb-MacCartee Preservation Award for the work." },
    { month: 7, day: 1, year: 2026, label: "When the Vintage Cinemas lease expired the following year, the theatre passed to a new operator: UltraStar Cinemas, under Evolved Multi-tainment Management, reopened the Village on July 1, 2026." },
  ],
  "w w and hazel hummon house|landmark_origin": [{ month: 11, day: 29, year: 2012, label: "On November 29, 2012, the Historical Resources Board designated it under Criterion C, with a period of significance of 1928 — the year it was built, and the year it still describes." }],
  "walter and emilie albrecht house|landmark_origin": [{ month: 9, day: 27, year: 2012, label: "The City of San Diego designated it a historical resource on September 27, 2012, with the designation recorded by the county on November 6 of that year." }],
  "walter munk|landmark_people": [
    { month: 2, day: 8, year: 2019, label: "He died at his home in La Jolla on February 8, 2019, aged 101, still holding the Secretary of the Navy Chair in Oceanography." },
    { month: 6, day: 5, year: 1944, label: "\" What happened on June 5, 1944, is that high winds forced General Eisenhower to postpone the invasion by twenty-four hours; the forecasters, working with the Sverdrup–Munk method, predicted a break in the storm and conditions that would be difficult but not impossible." },
    { month: 10, day: 19, year: 1917, label: "Munk was born in Vienna on October 19, 1917, sent to New York at fourteen to prepare for banking, disliked banking, and took himself west to the California Institute of Technology, where he earned a bachelor's degree in 1939 and a master's in geophysics in 1940." },
  ],
  "waterfront bar & grill|landmark_origin": [{ month: 12, day: 5, year: 1933, label: "When Prohibition ended on December 5, 1933, the Waterfront opened at 2044 Kettner Boulevard, founded by Chaffee Grant — a grandson of President Ulysses S. Grant — and shipbuilder Claire Blakley." }],
  "watts building|landmark_origin": [{ month: 4, day: 26, year: 1979, label: "The Watts Building held on, and on April 26, 1979, it was entered on the National Register of Historic Places, recognised for both its commerce and its architecture." }],
  "westgate park|landmark_origin": [
    { month: 4, day: 28, year: 1958, label: "The park that opened on April 28, 1958, with a day-night doubleheader against the Phoenix Giants, startled its first customers." },
    { month: 9, day: 3, year: 1967, label: "The final game at Westgate was played on September 3, 1967, before a record crowd of 15,229 — nearly double the park's listed capacity." },
  ],
  "whaley house museum|landmark_legends": [{ month: 9, day: 18, year: 1852, label: "Yankee Jim is hanged on the Old Town lot where the Whaley House will rise" }],
  "whitehead-kunzel-bowers house|landmark_people": [
    { month: 2, day: 16, year: 1959, label: "On February 16, 1959, President Dwight D. Eisenhower nominated Kunzel to the United States District Court for the Southern District of California, to a seat vacated by Judge Jacob Weinberger." },
    { month: 6, day: 2, year: 1901, label: "Born June 2, 1901, in Buffalo, New York. United States Army private, 1917–1919 — an enlisted artilleryman, by the surviving account with the 65th Coast Artillery, a San Diego outfit, in the First World War while still in his teens." },
    { month: 9, day: 9, year: 1959, label: "The Senate confirmed him on September 9, 1959; his commission issued the next day." },
    { month: 11, day: 19, year: 1969, label: "He served as chief judge from 1967 until his death on November 19, 1969, at the age of sixty-eight." },
  ],
  "why the flat-tops live at north island|landmark_mechanism": [{ month: 8, day: 3, year: 1969, label: "Then there is the gate every carrier must pass to reach the sea: the San Diego–Coronado Bridge, opened on August 3, 1969." }],
  "william and edith potter spec house #1|landmark_origin": [{ month: 4, day: 25, year: 2013, label: "The Historical Resources Board's staff recommendation of April 25, 2013 is precise about what was being protected: the William and Edith Potter Spec House 1, period of significance 1920, designated under HRB Criterion C — the criterion for a resource that embodies the distinctive characteristics of a style." }],
  "william and ida cook house|landmark_origin": [{ month: 3, day: 24, year: 2011, label: "The Historical Resources Board designated the house on March 24, 2011, passing it on the consent agenda with staff's recommendation: the William and Ida Cook House at 3819 Pringle Street, period of significance 1926, under HRB Criterion C — the architecture criterion." }],
  "william and minerva welton house|landmark_origin": [{ month: 10, day: 24, year: 2013, label: "At 3033 Elliott Street stands the William and Minerva Welton House: a one-storey Spanish Eclectic residence that William and Minerva Welton constructed in 1926 as their personal residence, and that the Historical Resources Board designated on October 24, 2013, under Criterion C, with a period of significance of 1926." }],
  "william chadwick spec house #2|landmark_origin": [{ month: 9, day: 22, year: 2011, label: "Chadwick worked this way repeatedly, and the city's register keeps the sequence: his Spec House 1, at 3134 Dale Street in North Park, was designated by the Historical Resources Board on September 22, 2011, under Criterion C with a period of significance of 1920 — a one-storey Craftsman bungalow with a low-pitched front-gabled roof, overhanging eaves, exposed rafter tails and horizontal wood lap siding, recognised, in the Board's naming practice, as a house its original owner constructed as a speculation house." }],
  "william scripps kellogg house|landmark_origin": [
    { month: 5, day: 19, year: 1941, label: "He was managing trustee of the F. W. Kellogg Trust until November 1973, and the club's own history credits him as the driving force behind its success as a tennis and holiday destination: he completed the Marine Room, which opened on May 19, 1941, added a nine-hole par-3 golf course, expanded the Beach Club Apartments in 1948 and added the North Wing in 1957." },
    { month: 8, day: 19, year: 1935, label: "The Kellogg side arrived through his father, Frederick William Kellogg, a newspaper publisher who, with other businessmen, conceived the La Jolla Beach and Yacht Club in 1926 and bought the property outright with Florence on August 19, 1935, after the yacht-harbour scheme and the Depression had finished the original venture." },
    { month: 8, day: 26, year: 2004, label: "In a neighbourhood where coastal parcels have spent fifty years being bought, cleared and rebuilt at compound scale, a 1938 house carrying its owner's name on the city register is a deliberate survival: the designation, granted on August 26, 2004, fixes the building in the public record regardless of what the lot beneath it might fetch." },
    { month: 9, day: 4, year: 1940, label: "He died on September 4, 1940, on a trans-Pacific cruise to Japan." },
    { month: 10, day: 1, year: 1940, label: "William Scripps Kellogg, then publisher of the Glendale News-Press, arrived in La Jolla on October 1, 1940, and took over." },
  ],
  "wills and jane fletcher/ ralph l frank and milton sessions house|landmark_origin": [{ month: 4, day: 22, year: 2010, label: "On April 22, 2010, the Historical Resources Board designated it on its consent agenda, with a period of significance of 1941, under two criteria — Criterion C for its architecture, and Criterion D for the notable work of the men who made it." }],
  "wonderland park|landmark_origin": [
    { month: 1, day: 1, year: 1915, label: "On January 1, 1915, the Panama-California Exposition opened in Balboa Park, and San Diego's crowds went inland to gawk at gleaming pavilions instead of riding a coaster in the sea wind." },
    { month: 7, day: 4, year: 1913, label: "Wonderland opens at the foot of Voltaire — a third of the city comes" },
  ],
};

/** Every keyed date for one telling (empty when it carries none). */
export function datesFor(placeKey: string, angle: string): StoryDate[] {
  return STORY_DATES[`${placeKey}|${angle}`] ?? [];
}

/**
 * The keyed date for one telling: with a month/day, the
 * entry keyed to that day (or null); without, the
 * telling's first keyed date in calendar order (or null
 * when the telling carries none). Day-aware readers (the
 * composer, the Tour) always pass the day.
 */
export function dateFor(
  placeKey: string,
  angle: string,
  month?: number,
  day?: number,
): StoryDate | null {
  const all = STORY_DATES[`${placeKey}|${angle}`];
  if (!all || all.length === 0) return null;
  if (month !== undefined && day !== undefined) {
    return all.find(d => d.month === month && d.day === day) ?? null;
  }
  return all[0];
}
