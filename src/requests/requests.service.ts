import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ProviderAvailability,
  RequestStatus,
  ServiceRequest,
  UserRole,
} from '@prisma/client';
import { CacheService } from '../cache/cache.service';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { CreateRequestDto } from './dto/create-request.dto';
import { toRequestResponse } from './request.mapper';

type LockedUser = {
  id: string;
  role: UserRole;
  availability: ProviderAvailability | null;
};

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly realtime: RealtimeService,
  ) {}

  async create(customerId: string, dto: CreateRequestDto) {
    const request = await this.prisma.serviceRequest.create({
      data: {
        customerId,
        assignedProviderId: null,
        status: RequestStatus.PENDING,
        pickupLatitude: dto.pickup.latitude,
        pickupLongitude: dto.pickup.longitude,
        destinationLatitude: dto.destination.latitude,
        destinationLongitude: dto.destination.longitude,
      },
    });

    const response = toRequestResponse(request);
    await this.cache.invalidateRequestLists();
    this.realtime.emitToProviders('request.created', response);
    this.realtime.emitToUser(customerId, 'request.created', response);
    return response;
  }

  async listForUser(user: AuthenticatedUser) {
    const cacheKey = this.cache.requestListKey(user.id);
    const cached = await this.cache.getJson<ReturnType<typeof toRequestResponse>[]>(
      cacheKey,
    );
    if (cached) {
      return cached;
    }

    const where =
      user.role === UserRole.CUSTOMER
        ? { customerId: user.id }
        : {
            OR: [
              { status: RequestStatus.PENDING },
              { assignedProviderId: user.id },
            ],
          };

    const requests = await this.prisma.serviceRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    const response = requests.map(toRequestResponse);
    await this.cache.setJson(cacheKey, response);
    return response;
  }

  async accept(requestId: string, provider: AuthenticatedUser) {
    try {
      const accepted = await this.prisma.$transaction(
        async (tx) => {
          // Serialize accepts from the same provider before touching the request.
          const lockedProviders = await tx.$queryRaw<LockedUser[]>`
            SELECT id, role, availability
            FROM users
            WHERE id = ${provider.id}::uuid
            FOR UPDATE
          `;

          const lockedProvider = lockedProviders[0];
          if (!lockedProvider || lockedProvider.role !== UserRole.SERVICE_PROVIDER) {
            throw new ForbiddenException('Only service providers can accept requests');
          }

          if (lockedProvider.availability !== ProviderAvailability.AVAILABLE) {
            throw new ConflictException(
              'Only available providers can accept service requests',
            );
          }

          const activeAssignment = await tx.serviceRequest.findFirst({
            where: {
              assignedProviderId: provider.id,
              status: RequestStatus.ACCEPTED,
            },
          });

          const lockedRequests = await tx.$queryRaw<ServiceRequest[]>`
            SELECT
              id,
              customer_id AS "customerId",
              assigned_provider_id AS "assignedProviderId",
              status,
              pickup_latitude AS "pickupLatitude",
              pickup_longitude AS "pickupLongitude",
              destination_latitude AS "destinationLatitude",
              destination_longitude AS "destinationLongitude",
              created_at AS "createdAt",
              updated_at AS "updatedAt"
            FROM service_requests
            WHERE id = ${requestId}::uuid
            FOR UPDATE
          `;

          const request = lockedRequests[0];
          if (!request) {
            throw new NotFoundException('Service request not found');
          }

          // Idempotent retry: the same provider accepting the same request again
          // returns the existing assignment instead of creating a duplicate.
          if (
            request.status === RequestStatus.ACCEPTED &&
            request.assignedProviderId === provider.id
          ) {
            return request;
          }

          if (activeAssignment && activeAssignment.id !== request.id) {
            throw new ConflictException(
              'A provider cannot hold multiple active requests',
            );
          }

          if (request.status !== RequestStatus.PENDING) {
            throw new ConflictException(
              `Request cannot be accepted from status ${request.status}`,
            );
          }

          // Conditional update is the race winner check: only a still-pending,
          // unassigned row can be claimed.
          const updatedCount = await tx.$executeRaw`
            UPDATE service_requests
            SET
              status = 'ACCEPTED',
              assigned_provider_id = ${provider.id}::uuid,
              updated_at = NOW()
            WHERE id = ${requestId}::uuid
              AND status = 'PENDING'
              AND assigned_provider_id IS NULL
          `;

          if (updatedCount !== 1) {
            throw new ConflictException(
              'Request was already accepted by another provider',
            );
          }

          const updated = await tx.serviceRequest.findUniqueOrThrow({
            where: { id: requestId },
          });
          return updated;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );

      const response = toRequestResponse(accepted);
      await this.cache.invalidateRequestLists();
      this.realtime.emitToUser(accepted.customerId, 'request.accepted', response);
      this.realtime.emitToUser(provider.id, 'request.accepted', response);
      this.realtime.emitToProviders('request.accepted', response);
      return response;
    } catch (error) {
      if (this.isUniqueActiveAssignmentViolation(error)) {
        throw new ConflictException(
          'A provider cannot hold multiple active requests',
        );
      }
      throw error;
    }
  }

  async complete(requestId: string, provider: AuthenticatedUser) {
    const updatedCount = await this.prisma.$executeRaw`
      UPDATE service_requests
      SET status = 'COMPLETED', updated_at = NOW()
      WHERE id = ${requestId}::uuid
        AND status = 'ACCEPTED'
        AND assigned_provider_id = ${provider.id}::uuid
    `;

    if (updatedCount === 1) {
      const completed = await this.prisma.serviceRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      const response = toRequestResponse(completed);
      await this.cache.invalidateRequestLists();
      this.realtime.emitToUser(completed.customerId, 'request.completed', response);
      this.realtime.emitToUser(provider.id, 'request.completed', response);
      return response;
    }

    return this.rejectInvalidLifecycleChange(requestId, provider, 'complete');
  }

  async cancel(requestId: string, customer: AuthenticatedUser) {
    const updatedCount = await this.prisma.$executeRaw`
      UPDATE service_requests
      SET status = 'CANCELLED', updated_at = NOW()
      WHERE id = ${requestId}::uuid
        AND status = 'PENDING'
        AND customer_id = ${customer.id}::uuid
        AND assigned_provider_id IS NULL
    `;

    if (updatedCount === 1) {
      const cancelled = await this.prisma.serviceRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      const response = toRequestResponse(cancelled);
      await this.cache.invalidateRequestLists();
      this.realtime.emitToUser(customer.id, 'request.cancelled', response);
      this.realtime.emitToProviders('request.cancelled', response);
      return response;
    }

    return this.rejectInvalidLifecycleChange(requestId, customer, 'cancel');
  }

  private async rejectInvalidLifecycleChange(
    requestId: string,
    user: AuthenticatedUser,
    action: 'complete' | 'cancel',
  ): Promise<never> {
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException('Service request not found');
    }

    if (action === 'complete') {
      if (request.assignedProviderId !== user.id) {
        throw new ForbiddenException(
          'Only the assigned provider can complete this request',
        );
      }
      throw new ConflictException(
        `Request cannot be completed from status ${request.status}`,
      );
    }

    if (request.customerId !== user.id) {
      throw new ForbiddenException(
        'Only the requesting customer can cancel this request',
      );
    }

    throw new ConflictException(
      `Request cannot be cancelled from status ${request.status}`,
    );
  }

  private isUniqueActiveAssignmentViolation(error: unknown): boolean {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
      return false;
    }

    if (error.code === 'P2002') {
      return true;
    }

    // Raw SQL unique violations surface as P2010 with Postgres code 23505.
    const meta = error.meta as { code?: string; message?: string } | undefined;
    const message = `${error.message} ${meta?.message ?? ''}`;
    return (
      error.code === 'P2010' &&
      (meta?.code === '23505' ||
        message.includes('service_requests_one_active_assignment_per_provider'))
    );
  }
}
