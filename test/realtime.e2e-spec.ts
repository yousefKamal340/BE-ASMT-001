import { INestApplication } from '@nestjs/common';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import {
  accounts,
  createTestApp,
  prisma,
  resetDatabase,
  sampleTrip,
  TEST_PASSWORD,
} from './helpers';

describe('Realtime request notifications (e2e)', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0);
    const address = app.getHttpServer().address();
    const port = typeof address === 'object' && address ? address.port : 3001;
    baseUrl = `http://127.0.0.1:${port}`;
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

  function connect(token: string) {
    return io(`${baseUrl}/realtime`, {
      transports: ['websocket'],
      auth: { token },
      forceNew: true,
    });
  }

  function waitForEvent<T>(socket: Socket, event: string) {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for ${event}`));
      }, 5000);
      socket.once(event, (payload: T) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  }

  it('notifies providers when a customer creates a request', async () => {
    const customerToken = await login(accounts.customer);
    const providerToken = await login(accounts.provider);
    const providerSocket = connect(providerToken);

    await new Promise<void>((resolve, reject) => {
      providerSocket.on('connect', () => resolve());
      providerSocket.on('connect_error', reject);
    });

    const createdEvent = waitForEvent<{ id: string; status: string }>(
      providerSocket,
      'request.created',
    );

    const created = await request(app.getHttpServer())
      .post('/requests')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(sampleTrip)
      .expect(201);

    const payload = await createdEvent;
    expect(payload.id).toBe(created.body.id);
    expect(payload.status).toBe('PENDING');

    providerSocket.removeAllListeners();
    providerSocket.close();
  });

  it('rejects websocket connections without a valid token', async () => {
    const socket = connect('not-a-real-token');

    const disconnected = await new Promise<boolean>((resolve) => {
      socket.on('disconnect', () => resolve(true));
      socket.on('connect_error', () => resolve(true));
      setTimeout(() => resolve(false), 3000);
    });

    expect(disconnected).toBe(true);
    socket.removeAllListeners();
    socket.close();
  });
});
