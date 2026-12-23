import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  PrismaClient,
  ProviderAvailability,
  UserRole,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';

export const TEST_PASSWORD = 'Password123!';

export const prisma = new PrismaClient({
  datasources: {
    db: {
      url:
        process.env.DATABASE_URL ??
        'postgresql://beasmt:beasmt@localhost:5433/service_requests_test?schema=public',
    },
  },
});

export const accounts = {
  customer: 'hannah.customer@example.com',
  customer2: 'youssef.customer@example.com',
  provider: 'karim.provider@example.com',
  provider2: 'nour.provider@example.com',
  unavailableProvider: 'salma.provider@example.com',
};

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.init();
  return app;
}

export async function resetDatabase() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE service_requests, users RESTART IDENTITY CASCADE',
  );

  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 4);
  await prisma.user.createMany({
    data: [
      {
        email: accounts.customer,
        name: 'Amina Customer',
        role: UserRole.CUSTOMER,
        passwordHash,
      },
      {
        email: accounts.customer2,
        name: 'Youssef Customer',
        role: UserRole.CUSTOMER,
        passwordHash,
      },
      {
        email: accounts.provider,
        name: 'Karim Provider',
        role: UserRole.SERVICE_PROVIDER,
        availability: ProviderAvailability.AVAILABLE,
        lastLatitude: 30.0444,
        lastLongitude: 31.2357,
        passwordHash,
      },
      {
        email: accounts.provider2,
        name: 'Nour Provider',
        role: UserRole.SERVICE_PROVIDER,
        availability: ProviderAvailability.AVAILABLE,
        lastLatitude: 30.0626,
        lastLongitude: 31.2497,
        passwordHash,
      },
      {
        email: accounts.unavailableProvider,
        name: 'Salma Provider',
        role: UserRole.SERVICE_PROVIDER,
        availability: ProviderAvailability.UNAVAILABLE,
        lastLatitude: 30.0131,
        lastLongitude: 31.2089,
        passwordHash,
      },
    ],
  });
}

export const sampleTrip = {
  pickup: { latitude: 30.0444, longitude: 31.2357 },
  destination: { latitude: 30.0131, longitude: 31.2089 },
};
