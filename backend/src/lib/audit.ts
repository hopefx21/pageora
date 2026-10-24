import { db } from './supabase.js';
import { log } from './logger.js';

export async function audit(actorId: string | null, action: string, entity: string, entityId: string | null, details?: unknown) {
  const { error } = await db()
    .from('audit_log')
    .insert({ actor_id: actorId, action, entity, entity_id: entityId, details: details ?? null });
  if (error) log.warn('audit.write_failed', { action, message: error.message });
}
