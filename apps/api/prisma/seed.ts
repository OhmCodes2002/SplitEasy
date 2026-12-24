import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { computeSplits } from '@spliteasy/shared';
import bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const DEMO_PASSWORD = 'password123';

const DEMO_USERS = [
  { email: 'aarav@demo.spliteasy.app', name: 'Aarav Sharma' },
  { email: 'priya@demo.spliteasy.app', name: 'Priya Menon' },
  { email: 'rohan@demo.spliteasy.app', name: 'Rohan Kulkarni' },
  { email: 'meera@demo.spliteasy.app', name: 'Meera Iyer' },
] as const;

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  const users = await Promise.all(
    DEMO_USERS.map((u) =>
      prisma.user.upsert({
        where: { email: u.email },
        update: { name: u.name, passwordHash },
        create: {
          email: u.email,
          name: u.name,
          passwordHash,
        },
      }),
    ),
  );

  const [aarav, priya, rohan, meera] = users;
  if (!aarav || !priya || !rohan || !meera) {
    throw new Error('Failed to create demo users');
  }

  // Clean up previous demo groups created by demo accounts so seeding is idempotent
  await prisma.group.deleteMany({
    where: {
      createdBy: { in: users.map((u) => u.id) },
    },
  });

  // Group 1: Goa New Year Trip (all 4 members, 4 split modes + 1 settlement)
  const goa = await prisma.group.create({
    data: {
      name: 'Goa New Year Trip',
      currency: 'INR',
      createdBy: aarav.id,
      members: {
        create: [
          { userId: aarav.id, role: 'OWNER' },
          { userId: priya.id, role: 'MEMBER' },
          { userId: rohan.id, role: 'MEMBER' },
          { userId: meera.id, role: 'MEMBER' },
        ],
      },
    },
  });

  await prisma.activity.createMany({
    data: [
      {
        groupId: goa.id,
        actorId: aarav.id,
        type: 'GROUP_CREATED',
        payload: { name: goa.name, currency: 'INR' },
      },
      {
        groupId: goa.id,
        actorId: aarav.id,
        type: 'MEMBER_ADDED',
        payload: { userId: priya.id, name: priya.name, email: priya.email },
      },
      {
        groupId: goa.id,
        actorId: aarav.id,
        type: 'MEMBER_ADDED',
        payload: { userId: rohan.id, name: rohan.name, email: rohan.email },
      },
      {
        groupId: goa.id,
        actorId: meera.id,
        type: 'MEMBER_JOINED_VIA_INVITE',
        payload: {},
      },
    ],
  });

  // 1) EQUAL: Beach Villa (₹24,000.00 = 2400000 paise)
  const villaSplits = computeSplits(2_400_000, 'EQUAL', [
    { userId: aarav.id },
    { userId: priya.id },
    { userId: rohan.id },
    { userId: meera.id },
  ]);
  const villa = await prisma.expense.create({
    data: {
      groupId: goa.id,
      paidBy: aarav.id,
      createdBy: aarav.id,
      description: 'Anjuna Beach Villa (3 nights)',
      amountMinor: 2_400_000n,
      splitType: 'EQUAL',
      expenseDate: new Date('2026-12-06T00:00:00.000Z'),
      category: 'Accommodation',
      splits: {
        create: villaSplits.map((s) => ({
          userId: s.userId,
          owedMinor: BigInt(s.owedMinor),
          inputValue: null,
        })),
      },
    },
  });

  // 2) EXACT: Seafood Dinner (₹4,250.00 = 425000 paise)
  const dinnerSplits = computeSplits(425_000, 'EXACT', [
    { userId: aarav.id, value: 110_000 },
    { userId: priya.id, value: 125_000 },
    { userId: rohan.id, value: 100_000 },
    { userId: meera.id, value: 90_000 },
  ]);
  const dinner = await prisma.expense.create({
    data: {
      groupId: goa.id,
      paidBy: priya.id,
      createdBy: priya.id,
      description: 'Seafood Dinner at Thalassa',
      amountMinor: 425_000n,
      splitType: 'EXACT',
      expenseDate: new Date('2026-12-07T00:00:00.000Z'),
      category: 'Food & Drink',
      splits: {
        create: dinnerSplits.map((s) => ({
          userId: s.userId,
          owedMinor: BigInt(s.owedMinor),
          inputValue: s.inputValue,
        })),
      },
    },
  });

  // 3) SHARES: Scooter Rentals (₹3,000.00 = 300000 paise, shares 2:1:1:1)
  const scooterSplits = computeSplits(300_000, 'SHARES', [
    { userId: aarav.id, value: 1 },
    { userId: priya.id, value: 1 },
    { userId: rohan.id, value: 2 },
    { userId: meera.id, value: 1 },
  ]);
  const scooters = await prisma.expense.create({
    data: {
      groupId: goa.id,
      paidBy: rohan.id,
      createdBy: rohan.id,
      description: 'Scooter Rentals & Fuel',
      amountMinor: 300_000n,
      splitType: 'SHARES',
      expenseDate: new Date('2026-12-08T00:00:00.000Z'),
      category: 'Transport',
      splits: {
        create: scooterSplits.map((s) => ({
          userId: s.userId,
          owedMinor: BigInt(s.owedMinor),
          inputValue: s.inputValue,
        })),
      },
    },
  });

  // Partial settlement: Meera paid Aarav ₹3,000.00 via UPI
  const settlement = await prisma.settlement.create({
    data: {
      groupId: goa.id,
      fromUser: meera.id,
      toUser: aarav.id,
      amountMinor: 300_000n,
      note: 'Paid via UPI',
    },
  });

  await prisma.activity.createMany({
    data: [
      {
        groupId: goa.id,
        actorId: aarav.id,
        type: 'EXPENSE_CREATED',
        payload: {
          expenseId: villa.id,
          description: villa.description,
          amountMinor: 2_400_000,
          splitType: 'EQUAL',
        },
      },
      {
        groupId: goa.id,
        actorId: priya.id,
        type: 'EXPENSE_CREATED',
        payload: {
          expenseId: dinner.id,
          description: dinner.description,
          amountMinor: 425_000,
          splitType: 'EXACT',
        },
      },
      {
        groupId: goa.id,
        actorId: rohan.id,
        type: 'EXPENSE_CREATED',
        payload: {
          expenseId: scooters.id,
          description: scooters.description,
          amountMinor: 300_000,
          splitType: 'SHARES',
        },
      },
      {
        groupId: goa.id,
        actorId: meera.id,
        type: 'SETTLEMENT_CREATED',
        payload: {
          settlementId: settlement.id,
          fromUser: meera.id,
          fromName: meera.name,
          toUser: aarav.id,
          toName: aarav.name,
          amountMinor: 300_000,
          note: 'Paid via UPI',
        },
      },
    ],
  });

  // Group 2: Flat 402 Monthly Bills (Aarav, Priya, Rohan — PERCENTAGE split)
  const flat = await prisma.group.create({
    data: {
      name: 'Flat 402 Monthly Bills',
      currency: 'INR',
      createdBy: priya.id,
      members: {
        create: [
          { userId: priya.id, role: 'OWNER' },
          { userId: aarav.id, role: 'MEMBER' },
          { userId: rohan.id, role: 'MEMBER' },
        ],
      },
    },
  });

  const rentSplits = computeSplits(4_500_000, 'PERCENTAGE', [
    { userId: priya.id, value: 40 },
    { userId: aarav.id, value: 35 },
    { userId: rohan.id, value: 25 },
  ]);
  const rent = await prisma.expense.create({
    data: {
      groupId: flat.id,
      paidBy: priya.id,
      createdBy: priya.id,
      description: 'December Rent + Maintenance',
      amountMinor: 4_500_000n,
      splitType: 'PERCENTAGE',
      expenseDate: new Date('2026-12-01T00:00:00.000Z'),
      category: 'Rent & Utilities',
      splits: {
        create: rentSplits.map((s) => ({
          userId: s.userId,
          owedMinor: BigInt(s.owedMinor),
          inputValue: s.inputValue,
        })),
      },
    },
  });

  await prisma.activity.createMany({
    data: [
      {
        groupId: flat.id,
        actorId: priya.id,
        type: 'GROUP_CREATED',
        payload: { name: flat.name, currency: 'INR' },
      },
      {
        groupId: flat.id,
        actorId: priya.id,
        type: 'EXPENSE_CREATED',
        payload: {
          expenseId: rent.id,
          description: rent.description,
          amountMinor: 4_500_000,
          splitType: 'PERCENTAGE',
        },
      },
    ],
  });

  console.log('Seeded SplitEasy demo data:');
  console.log('  Accounts (password: password123):');
  for (const u of DEMO_USERS) {
    console.log(`    - ${u.name}: ${u.email}`);
  }
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
