import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';

const dbUrl = (process.env.DATABASE_URL || './dev.db').replace(/^file:/, '');
const adapter = new PrismaBetterSqlite3({ url: dbUrl });
const prisma = new PrismaClient({ adapter });


// Official ONS Local Authority District (oslaua) codes for NI's 11 Councils
const NI_COUNCIL_CODES: Record<string, string> = {
    N09000001: 'Antrim and Newtownabbey',
    N09000002: 'Armagh City, Banbridge and Craigavon',
    N09000003: 'Belfast',
    N09000004: 'Causeway Coast and Glens',
    N09000005: 'Derry City and Strabane',
    N09000006: 'Fermanagh and Omagh',
    N09000007: 'Lisburn and Castlereagh',
    N09000008: 'Mid and East Antrim',
    N09000009: 'Mid Ulster',
    N09000010: 'Newry, Mourne and Down',
    N09000011: 'Ards and North Down',
};

async function main() {
    console.log('🌱 Starting Comhairleoir database seed...');

    // 1. Seed Council Policies
    const anPolicy = await prisma.councilPolicy.upsert({
        where: { councilArea: 'Antrim and Newtownabbey' },
        update: {},
        create: {
            councilArea: 'Antrim and Newtownabbey',
            petitionPercent: 0.3334, // 1/3 (33.3%) initial petition threshold
            canvassPercent: 0.6667,  // 2/3 (66.7%) postal canvass threshold
            countNonResponsesAs: 'NO',
            basis: 'ELECTORAL_REGISTER',
            monthlyQuota: 3,
        },
    });

    await prisma.councilPolicy.upsert({
        where: { councilArea: 'Belfast' },
        update: {},
        create: {
            councilArea: 'Belfast',
            petitionPercent: 0.0001, // 1 resident triggers initial assessment
            canvassPercent: 0.15,    // 15% of surveyed occupiers
            countNonResponsesAs: 'IGNORE',
            basis: 'ELECTORAL_REGISTER',
            monthlyQuota: null,
        },
    });

    console.log('✅ Seeded Council Policies');

    // 2. Seed Default Bilingual Street Signage Campaign
    const campaign = await prisma.campaign.upsert({
        where: { slug: 'sraidainm' },
        update: {},
        create: {
            slug: 'sraidainm',
            title: 'Bilingual Street Signage',
            titleGa: 'Feachtas Sráidainmneacha Dátheangacha',
            description: 'Resident-led applications for dual-language street signs.',
            type: 'STREET_SIGNAGE',
            status: 'ACTIVE',
            githubLabel: 'sraidainm',
        },
    });

    console.log(`✅ Seeded Campaign: ${campaign.title}`);

    // 3. Parse and Deduplicate Overpass Raw JSON into Streets
    const rawOsmPath = path.join(process.cwd(), 'prisma', 'data', 'antrim_newtownabbey_raw.json');
    if (fs.existsSync(rawOsmPath)) {
        console.log('🗺️  Parsing Overpass street geometries...');
        const rawData = JSON.parse(fs.readFileSync(rawOsmPath, 'utf-8'));

        // Group OSM road segments by street name
        const streetMap = new Map<
            string,
            {
                nameEn: string;
                nameGa: string | null;
                coords: number[][][]; // Array of LineString coordinate arrays
                allLats: number[];
                allLons: number[];
            }
        >();

        for (const el of rawData.elements || []) {
            if (el.type === 'way' && el.tags?.name && Array.isArray(el.geometry)) {
                const nameEn = el.tags.name.trim();
                const nameGa = el.tags['name:ga']?.trim() || null;

                if (!streetMap.has(nameEn)) {
                    streetMap.set(nameEn, {
                        nameEn,
                        nameGa,
                        coords: [],
                        allLats: [],
                        allLons: [],
                    });
                }

                const entry = streetMap.get(nameEn)!;
                if (!entry.nameGa && nameGa) entry.nameGa = nameGa;

                const lineCoords: number[][] = [];
                for (const pt of el.geometry) {
                    lineCoords.push([pt.lon, pt.lat]); // GeoJSON uses [lon, lat]
                    entry.allLats.push(pt.lat);
                    entry.allLons.push(pt.lon);
                }
                entry.coords.push(lineCoords);
            }
        }

        console.log(`📍 Found ${streetMap.size} unique named streets. Inserting into database...`);

        const streetRecords = Array.from(streetMap.values()).map((s) => {
            const avgLat = s.allLats.reduce((a, b) => a + b, 0) / s.allLats.length;
            const avgLon = s.allLons.reduce((a, b) => a + b, 0) / s.allLons.length;

            const geoJson = JSON.stringify({
                type: 'MultiLineString',
                coordinates: s.coords,
            });

            return {
                campaignId: campaign.id,
                councilPolicyId: anPolicy.id,
                nameEn: s.nameEn,
                nameGa: s.nameGa,
                deaWards: 'Airport and Glengormley Urban', // Refined once Open Register / Postcodes link
                councilArea: 'Antrim and Newtownabbey',
                latitude: avgLat,
                longitude: avgLon,
                geometryJson: geoJson,
            };
        });

        // Batch insert streets (SQLite/Postgres safe)
        const BATCH_SIZE = 250;
        for (const street of streetRecords) {
            await prisma.street.upsert({
                where: {
                    campaignId_nameEn_councilPolicyId: {
                        campaignId: street.campaignId,
                        nameEn: street.nameEn,
                        councilPolicyId: street.councilPolicyId,
                    },
                },
                update: {},
                create: street,
            });
        }

        console.log(`✅ Inserted ${streetRecords.length} streets for Antrim and Newtownabbey.`);
    } else {
        console.warn('⚠️  antrim_newtownabbey_raw.json not found, skipping streets.');
    }

    // 4. Stream ONSPD_NOV_2026_UK.csv and filter ONLY live NI (BT) postcodes
    const onspdPath = path.join(process.cwd(), 'ONSPD_NOV_2026_UK.csv');
    if (fs.existsSync(onspdPath)) {
        console.log('📮 Streaming ONSPD_NOV_2026_UK.csv for Northern Ireland (BT) postcodes...');

        const fileStream = fs.createReadStream(onspdPath);
        const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

        let headers: string[] = [];
        let idxPcds = -1;
        let idxDoterm = -1;
        let idxOslaua = -1;
        let idxOsward = -1;

        let postcodeBatch: {
            postcode: string;
            deaWard: string;
            councilArea: string;
        }[] = [];
        let totalInserted = 0;
        // Deduplicate postcodes in memory before inserting
        const uniquePostcodes = new Map<
            string,
            { postcode: string; deaWard: string; councilArea: string }
        >();

        for await (const line of rl) {
            const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());

            if (headers.length === 0) {
                headers = cols.map((h) => h.toLowerCase());
                idxPcds = headers.indexOf('pcds');
                idxDoterm = headers.indexOf('doterm');
                idxOslaua = headers.findIndex((h) => h === 'lad26cd' || h === 'oslaua');
                idxOsward = headers.findIndex((h) => h === 'wd26cd' || h === 'osward');
                continue;
            }

            const rawPostcode = cols[idxPcds];
            const terminated = cols[idxDoterm];
            const councilCode = cols[idxOslaua];
            const wardCode = cols[idxOsward];

            if (
                rawPostcode &&
                rawPostcode.startsWith('BT') &&
                !terminated &&
                NI_COUNCIL_CODES[councilCode]
            ) {
                const cleanPostcode = rawPostcode.replace(/\s+/g, '').toUpperCase();
                uniquePostcodes.set(cleanPostcode, {
                    postcode: cleanPostcode,
                    deaWard: wardCode || 'UNKNOWN',
                    councilArea: NI_COUNCIL_CODES[councilCode],
                });
            }
        }

        // Clear old postcode rows so re-runs never hit a unique constraint error
        await prisma.postcodeLookup.deleteMany({});

        const allPostcodes = Array.from(uniquePostcodes.values());
        const BATCH_SIZE = 1000;
        for (let i = 0; i < allPostcodes.length; i += BATCH_SIZE) {
            await prisma.postcodeLookup.createMany({
                data: allPostcodes.slice(i, i + BATCH_SIZE),
            });
        }

        console.log(`✅ Inserted ${allPostcodes.length} active Northern Ireland (BT) postcodes!`);

    } else {
        console.warn('⚠️  ONSPD_NOV_2026_UK.csv not found in root, skipping postcodes.');
    }

    console.log('🎉 Seed complete!');
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
