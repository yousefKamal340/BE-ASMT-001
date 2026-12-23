import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { CacheService } from '../cache/cache.service';
import { PrismaService } from '../prisma/prisma.service';
import { NearbyProvidersQueryDto } from './dto/nearby-providers-query.dto';
import { UpdateAvailabilityDto } from './dto/update-availability.dto';
import { UpdateLocationDto } from './dto/update-location.dto';

type NearbyProviderRow = {
  id: string;
  name: string;
  availability: string;
  lastLatitude: number;
  lastLongitude: number;
  distanceKm: number;
};

@Injectable()
export class ProvidersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  async updateAvailability(providerId: string, dto: UpdateAvailabilityDto) {
    await this.requireProvider(providerId);

    const updated = await this.prisma.user.update({
      where: { id: providerId },
      data: { availability: dto.availability },
      select: this.providerProfileSelect,
    });

    await this.cache.invalidateRequestLists();
    return this.toProviderProfile(updated);
  }

  async updateLocation(providerId: string, dto: UpdateLocationDto) {
    await this.requireProvider(providerId);

    const updated = await this.prisma.user.update({
      where: { id: providerId },
      data: {
        lastLatitude: dto.latitude,
        lastLongitude: dto.longitude,
      },
      select: this.providerProfileSelect,
    });

    return this.toProviderProfile(updated);
  }

  async findNearby(query: NearbyProvidersQueryDto) {
    const radiusKm = query.radiusKm ?? 10;

    const rows = await this.prisma.$queryRaw<NearbyProviderRow[]>`
      SELECT
        id,
        name,
        availability,
        "lastLatitude",
        "lastLongitude",
        "distanceKm"
      FROM (
        SELECT
          id,
          name,
          availability::text AS availability,
          last_latitude::float8 AS "lastLatitude",
          last_longitude::float8 AS "lastLongitude",
          (
            6371 * acos(
              LEAST(
                1,
                GREATEST(
                  -1,
                  cos(radians(${query.latitude})) * cos(radians(last_latitude::float8))
                  * cos(radians(last_longitude::float8) - radians(${query.longitude}))
                  + sin(radians(${query.latitude})) * sin(radians(last_latitude::float8))
                )
              )
            )
          ) AS "distanceKm"
        FROM users
        WHERE role = 'SERVICE_PROVIDER'
          AND availability = 'AVAILABLE'
          AND last_latitude IS NOT NULL
          AND last_longitude IS NOT NULL
      ) nearby
      WHERE "distanceKm" <= ${radiusKm}
      ORDER BY "distanceKm" ASC
    `;

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      availability: row.availability,
      location: {
        latitude: Number(row.lastLatitude),
        longitude: Number(row.lastLongitude),
      },
      distanceKm: Number(Number(row.distanceKm).toFixed(3)),
    }));
  }

  private async requireProvider(providerId: string) {
    const provider = await this.prisma.user.findUnique({
      where: { id: providerId },
    });

    if (!provider) {
      throw new NotFoundException('Provider not found');
    }

    if (provider.role !== UserRole.SERVICE_PROVIDER) {
      throw new ForbiddenException('Only service providers can perform this action');
    }

    return provider;
  }

  private readonly providerProfileSelect = {
    id: true,
    email: true,
    name: true,
    role: true,
    availability: true,
    lastLatitude: true,
    lastLongitude: true,
    updatedAt: true,
  } as const;

  private toProviderProfile(provider: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    availability: string | null;
    lastLatitude: { toString(): string } | number | null;
    lastLongitude: { toString(): string } | number | null;
    updatedAt: Date;
  }) {
    return {
      id: provider.id,
      email: provider.email,
      name: provider.name,
      role: provider.role,
      availability: provider.availability,
      location:
        provider.lastLatitude !== null && provider.lastLongitude !== null
          ? {
              latitude: Number(provider.lastLatitude),
              longitude: Number(provider.lastLongitude),
            }
          : null,
      updatedAt: provider.updatedAt,
    };
  }
}
