import { ServiceRequest } from '@prisma/client';

export function toRequestResponse(request: ServiceRequest) {
  return {
    id: request.id,
    customerId: request.customerId,
    assignedProviderId: request.assignedProviderId,
    status: request.status,
    pickup: {
      latitude: Number(request.pickupLatitude),
      longitude: Number(request.pickupLongitude),
    },
    destination: {
      latitude: Number(request.destinationLatitude),
      longitude: Number(request.destinationLongitude),
    },
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  };
}
