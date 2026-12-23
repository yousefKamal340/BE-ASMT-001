import { PrismaClient, ProviderAvailability, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

const TEST_PASSWORD = 'Password123!';

const seedUsers = [
  {
    email: 'hannah.customer@example.com',
    name: 'Amina Customer',
    role: UserRole.CUSTOMER,
    availability: null,
    lastLatitude: null,
    lastLongitude: null,
  },
  {
    email: 'youssef.customer@example.com',
    name: 'Youssef Customer',
    role: UserRole.CUSTOMER,
    availability: null,
    lastLatitude: null,
    lastLongitude: null,
  },
  {
    email: 'karim.provider@example.com',
    name: 'Karim Provider',
    role: UserRole.SERVICE_PROVIDER,
    availability: ProviderAvailability.AVAILABLE,
    lastLatitude: 30.0444,
    lastLongitude: 31.2357,
  },
  {
    email: 'nour.provider@example.com',
    name: 'Nour Provider',
    role: UserRole.SERVICE_PROVIDER,
    availability: ProviderAvailability.AVAILABLE,
    lastLatitude: 30.0626,
    lastLongitude: 31.2497,
  },
  {
    email: 'salma.provider@example.com',
    name: 'Salma Provider',
    role: UserRole.SERVICE_PROVIDER,
    availability: ProviderAvailability.UNAVAILABLE,
    lastLatitude: 30.0131,
    lastLongitude: 31.2089,
  },
];

async function main() {
  const rounds = Number(process.env.BCRYPT_ROUNDS ?? 10);
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, rounds);

  for (const user of seedUsers) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: {
        name: user.name,
        role: user.role,
        availability: user.availability,
        lastLatitude: user.lastLatitude,
        lastLongitude: user.lastLongitude,
        passwordHash,
      },
      create: {
        email: user.email,
        name: user.name,
        role: user.role,
        availability: user.availability,
        lastLatitude: user.lastLatitude,
        lastLongitude: user.lastLongitude,
        passwordHash,
      },
    });
  }

  console.log(`Seeded ${seedUsers.length} test users.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
