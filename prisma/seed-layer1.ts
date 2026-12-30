import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const rawDbUrl = process.env.DATABASE_URL || 'file:./dev.db';
const isPostgres =
    rawDbUrl.startsWith('postgresql://') || rawDbUrl.startsWith('postgres://');

if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
    console.error('Refusing to seed production without ALLOW_PRODUCTION_SEED=true');
    process.exit(1);
}

let pgPool: Pool | undefined;
const prisma = isPostgres
    ? (() => {
          pgPool = new Pool({ connectionString: rawDbUrl });
          return new PrismaClient({ adapter: new PrismaPg(pgPool) });
      })()
    : new PrismaClient({
          adapter: new PrismaBetterSqlite3({ url: rawDbUrl.replace(/^file:/, '') }),
      });

async function main() {
    console.log('Seeding synthetic Airport DEA Layer 1 data...');

    const dea = await prisma.dea.upsert({
        where: { name: 'Airport' },
        update: {},
        create: {
            name: 'Airport',
            council: 'Antrim and Newtownabbey',
        },
    });

    await prisma.councillor.upsert({
        where: { councilEmail: 'airport.councillor.a@example.invalid' },
        update: { dea: 'Airport', active: true, role: 'councillor' },
        create: {
            name: 'Airport Councillor A',
            dea: 'Airport',
            party: 'Sinn Féin',
            councilEmail: 'airport.councillor.a@example.invalid',
            role: 'councillor',
        },
    });

    await prisma.councillor.upsert({
        where: { councilEmail: 'airport.councillor.b@example.invalid' },
        update: { dea: 'Airport', active: true, role: 'councillor' },
        create: {
            name: 'Airport Councillor B',
            dea: 'Airport',
            party: 'Sinn Féin',
            councilEmail: 'airport.councillor.b@example.invalid',
            role: 'councillor',
        },
    });

    const groups = [
        {
            name: 'Airport DEA Community Forum (synthetic)',
            ward: 'Aldergrove',
            type: 'community',
            outreachWave: 'wave-1',
            outreachStatus: 'not_contacted',
            fundingRoute: 'council small grants',
        },
        {
            name: 'Templepatrick Youth Club (synthetic)',
            ward: 'Templepatrick',
            type: 'youth',
            outreachWave: 'wave-1',
            outreachStatus: 'not_contacted',
            fundingRoute: 'youth small grants',
        },
        {
            name: 'Crumlin GAA Club (synthetic)',
            ward: 'Crumlin',
            type: 'sport',
            outreachWave: 'wave-2',
            outreachStatus: 'not_contacted',
            fundingRoute: 'sport NI',
        },
    ];

    for (const group of groups) {
        const existing = await prisma.communityGroup.findFirst({
            where: { name: group.name, deaId: dea.id },
        });
        if (!existing) {
            await prisma.communityGroup.create({
                data: { ...group, deaId: dea.id },
            });
        }
    }

    const fund = await prisma.fundingOpportunity.findFirst({
        where: { title: 'Airport groups small grant (synthetic)' },
    });
    const funding =
        fund ??
        (await prisma.fundingOpportunity.create({
            data: {
                title: 'Airport groups small grant (synthetic)',
                funder: 'Antrim and Newtownabbey Borough Council',
                opensOn: new Date('2026-01-06'),
                closesAt: new Date('2026-02-20'),
                amountMin: 250,
                amountMax: 1500,
                eligibility: 'Airport DEA constituted groups. Synthetic row only.',
                status: 'open',
            },
        }));

    const deadlineExists = await prisma.deadline.findFirst({
        where: { title: 'Airport small grant close (synthetic)' },
    });
    if (!deadlineExists) {
        await prisma.deadline.create({
            data: {
                title: 'Airport small grant close (synthetic)',
                dueAt: new Date('2026-02-20'),
                fundingId: funding.id,
                reminderDaysBefore: 14,
            },
        });
    }

    console.log('Layer 1 synthetic seed complete.');
}

main()
    .catch((error) => {
        console.error(error);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
        await pgPool?.end();
    });
