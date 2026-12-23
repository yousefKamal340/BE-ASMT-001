import { INestApplication } from '@nestjs/common';
import { RequestStatus } from '@prisma/client';
import request from 'supertest';
import {
  accounts,
  createTestApp,
  prisma,
  resetDatabase,
  sampleTrip,
  TEST_PASSWORD,
} from './helpers';

describe('Service request assignment API (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  async function login(email: string) {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(200);

    return response.body.accessToken as string;
  }

  async function createRequest(token: string) {
    const response = await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', `Bearer ${token}`)
      .send(sampleTrip)
      .expect(201);

    return response.body;
  }

  it('authenticates a seeded user and rejects a bad password', async () => {
    const ok = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: accounts.customer, password: TEST_PASSWORD })
      .expect(200);

    expect(ok.body.accessToken).toBeDefined();
    expect(ok.body.user.role).toBe('CUSTOMER');
    expect(ok.body.user.passwordHash).toBeUndefined();

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: accounts.customer, password: 'wrong-password' })
      .expect(401);
  });

  it('lets a customer create a request and an available provider accept it', async () => {
    const customerToken = await login(accounts.customer);
    const providerToken = await login(accounts.provider);

    const created = await createRequest(customerToken);
    expect(created.status).toBe(RequestStatus.PENDING);
    expect(created.assignedProviderId).toBeNull();
    expect(created.customerId).toBeDefined();
    expect(created.pickup.latitude).toBeCloseTo(30.0444);

    const accepted = await request(app.getHttpServer())
      .post(`/requests/${created.id}/accept`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);

    expect(accepted.body.status).toBe(RequestStatus.ACCEPTED);
    expect(accepted.body.assignedProviderId).toBeDefined();

    const stored = await prisma.serviceRequest.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(stored.status).toBe(RequestStatus.ACCEPTED);
    expect(stored.assignedProviderId).toBe(accepted.body.assignedProviderId);
  });

  it('allows only one provider to win a simultaneous accept race', async () => {
    const customerToken = await login(accounts.customer);
    const providerToken = await login(accounts.provider);
    const provider2Token = await login(accounts.provider2);
    const created = await createRequest(customerToken);

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post(`/requests/${created.id}/accept`)
        .set('Authorization', `Bearer ${providerToken}`),
      request(app.getHttpServer())
        .post(`/requests/${created.id}/accept`)
        .set('Authorization', `Bearer ${provider2Token}`),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);

    const stored = await prisma.serviceRequest.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(stored.status).toBe(RequestStatus.ACCEPTED);
    expect(stored.assignedProviderId).toBeTruthy();

    const winnerToken = first.status === 200 ? providerToken : provider2Token;
    const winner = await request(app.getHttpServer())
      .get('/requests')
      .set('Authorization', `Bearer ${winnerToken}`)
      .expect(200);

    const assigned = winner.body.find((item: { id: string }) => item.id === created.id);
    expect(assigned.assignedProviderId).toBe(stored.assignedProviderId);
  });

  it('treats a repeated accept by the same provider as idempotent', async () => {
    const customerToken = await login(accounts.customer);
    const providerToken = await login(accounts.provider);
    const created = await createRequest(customerToken);

    const first = await request(app.getHttpServer())
      .post(`/requests/${created.id}/accept`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);

    const second = await request(app.getHttpServer())
      .post(`/requests/${created.id}/accept`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);

    expect(second.body.assignedProviderId).toBe(first.body.assignedProviderId);

    const count = await prisma.serviceRequest.count({
      where: { id: created.id },
    });
    expect(count).toBe(1);
  });

  it('prevents a provider from holding two active requests', async () => {
    const customerToken = await login(accounts.customer);
    const providerToken = await login(accounts.provider);

    const first = await createRequest(customerToken);
    const second = await createRequest(customerToken);

    await request(app.getHttpServer())
      .post(`/requests/${first.id}/accept`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/requests/${second.id}/accept`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(409);

    const accepted = await prisma.serviceRequest.findMany({
      where: { status: RequestStatus.ACCEPTED },
    });
    expect(accepted).toHaveLength(1);
    expect(accepted[0].id).toBe(first.id);
  });

  it('enforces one active assignment per provider at the database level', async () => {
    const customer = await prisma.user.findUniqueOrThrow({
      where: { email: accounts.customer },
    });
    const provider = await prisma.user.findUniqueOrThrow({
      where: { email: accounts.provider },
    });

    await prisma.serviceRequest.create({
      data: {
        customerId: customer.id,
        assignedProviderId: provider.id,
        status: RequestStatus.ACCEPTED,
        pickupLatitude: 30.0444,
        pickupLongitude: 31.2357,
        destinationLatitude: 30.0131,
        destinationLongitude: 31.2089,
      },
    });

    await expect(
      prisma.serviceRequest.create({
        data: {
          customerId: customer.id,
          assignedProviderId: provider.id,
          status: RequestStatus.ACCEPTED,
          pickupLatitude: 30.05,
          pickupLongitude: 31.24,
          destinationLatitude: 30.02,
          destinationLongitude: 31.21,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects accept attempts from an unavailable provider', async () => {
    const customerToken = await login(accounts.customer);
    const providerToken = await login(accounts.unavailableProvider);
    const created = await createRequest(customerToken);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/accept`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(409);
  });

  it('lets a provider update availability', async () => {
    const providerToken = await login(accounts.unavailableProvider);

    const updated = await request(app.getHttpServer())
      .patch('/providers/me/availability')
      .set('Authorization', `Bearer ${providerToken}`)
      .send({ availability: 'AVAILABLE' })
      .expect(200);

    expect(updated.body.availability).toBe('AVAILABLE');
  });

  it('hides another customer’s requests and blocks unrelated access', async () => {
    const customerToken = await login(accounts.customer);
    const otherCustomerToken = await login(accounts.customer2);
    const providerToken = await login(accounts.provider);
    const created = await createRequest(customerToken);

    const otherList = await request(app.getHttpServer())
      .get('/requests')
      .set('Authorization', `Bearer ${otherCustomerToken}`)
      .expect(200);
    expect(otherList.body).toEqual([]);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/cancel`)
      .set('Authorization', `Bearer ${otherCustomerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/accept`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/requests')
      .expect(401);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/accept`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/complete`)
      .set('Authorization', `Bearer ${otherCustomerToken}`)
      .expect(403);
  });

  it('rejects invalid status transitions', async () => {
    const customerToken = await login(accounts.customer);
    const providerToken = await login(accounts.provider);
    const provider2Token = await login(accounts.provider2);
    const created = await createRequest(customerToken);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/complete`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/accept`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(409);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/complete`)
      .set('Authorization', `Bearer ${provider2Token}`)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/complete`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/complete`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(409);

    await request(app.getHttpServer())
      .post(`/requests/${created.id}/accept`)
      .set('Authorization', `Bearer ${provider2Token}`)
      .expect(409);
  });

  it('lets the owning customer cancel a pending request', async () => {
    const customerToken = await login(accounts.customer);
    const created = await createRequest(customerToken);

    const cancelled = await request(app.getHttpServer())
      .post(`/requests/${created.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    expect(cancelled.body.status).toBe(RequestStatus.CANCELLED);
    expect(cancelled.body.assignedProviderId).toBeNull();
  });

  it('validates coordinates and required auth on protected routes', async () => {
    const customerToken = await login(accounts.customer);

    await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        pickup: { latitude: 120, longitude: 31.2 },
        destination: { latitude: 30.0, longitude: 31.2 },
      })
      .expect(400);

    await request(app.getHttpServer()).post('/requests').send(sampleTrip).expect(401);
  });

  it('discovers nearby available providers and hides unavailable ones', async () => {
    const customerToken = await login(accounts.customer);
    const providerToken = await login(accounts.provider);

    const nearby = await request(app.getHttpServer())
      .get('/providers/nearby')
      .query({ latitude: 30.0444, longitude: 31.2357, radiusKm: 10 })
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    expect(nearby.body.length).toBeGreaterThanOrEqual(2);
    expect(nearby.body[0].name).toBe('Karim Provider');
    expect(nearby.body[0].distanceKm).toBeLessThan(nearby.body[1].distanceKm);
    expect(
      nearby.body.some((provider: { name: string }) => provider.name === 'Salma Provider'),
    ).toBe(false);
    expect(nearby.body[0].email).toBeUndefined();

    await request(app.getHttpServer())
      .get('/providers/nearby')
      .query({ latitude: 30.0444, longitude: 31.2357 })
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(403);
  });

  it('lets a provider update location used by nearby search', async () => {
    const providerToken = await login(accounts.provider);
    const customerToken = await login(accounts.customer);

    const updated = await request(app.getHttpServer())
      .patch('/providers/me/location')
      .set('Authorization', `Bearer ${providerToken}`)
      .send({ latitude: 30.05, longitude: 31.24 })
      .expect(200);

    expect(updated.body.location.latitude).toBeCloseTo(30.05);

    const nearby = await request(app.getHttpServer())
      .get('/providers/nearby')
      .query({ latitude: 30.05, longitude: 31.24, radiusKm: 2 })
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    expect(nearby.body[0].name).toBe('Karim Provider');
  });

  it('does not serve a stale cached request list after a new request is created', async () => {
    const customerToken = await login(accounts.customer);

    const empty = await request(app.getHttpServer())
      .get('/requests')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(empty.body).toEqual([]);

    await createRequest(customerToken);

    const afterCreate = await request(app.getHttpServer())
      .get('/requests')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(afterCreate.body).toHaveLength(1);
  });
});
