import { Injectable } from '@nestjs/common';
import { RealtimeGateway } from './realtime.gateway';

export type RequestEventName =
  | 'request.created'
  | 'request.accepted'
  | 'request.completed'
  | 'request.cancelled';

@Injectable()
export class RealtimeService {
  constructor(private readonly gateway: RealtimeGateway) {}

  emitToProviders(event: RequestEventName, payload: unknown) {
    this.gateway.emitToProviders(event, payload);
  }

  emitToUser(userId: string, event: RequestEventName, payload: unknown) {
    this.gateway.emitToUser(userId, event, payload);
  }
}
