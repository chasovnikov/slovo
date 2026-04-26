import type { WebSocket } from '@fastify/websocket';

// In-memory registry of active WebSocket connections.
// Single-process in Phase 1 — replace with Redis Pub/Sub for multi-node.
const connections = new Map<string, WebSocket>();

export function registerConnection(userId: string, ws: WebSocket): void {
  connections.set(userId, ws);
}

export function removeConnection(userId: string): void {
  connections.delete(userId);
}

export function getConnection(userId: string): WebSocket | undefined {
  return connections.get(userId);
}

export function isOnline(userId: string): boolean {
  return connections.has(userId);
}
