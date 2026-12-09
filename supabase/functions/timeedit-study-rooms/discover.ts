/**
 * supabase/functions/timeedit-study-rooms/discover.ts
 *
 * One-off local helper: prints the TimeEdit ids the edge function needs
 * as config (room type id, custom field ids). Not deployed.
 *
 *   deno run --allow-net --allow-env --env-file=supabase/functions/.env \
 *     supabase/functions/timeedit-study-rooms/discover.ts
 *
 * Needs TIMEEDIT_API_KEY and TIMEEDIT_ORG_ID (TIMEEDIT_REGION optional).
 * Run once to list types; set TIMEEDIT_ROOM_TYPE_ID and run again to
 * list that type's fields plus one sample room.
 */
import { authenticate, findAll, TimeEditConfig } from './timeedit.ts';

const env = (key: string) => Deno.env.get(key);
const cfg = {
  baseUrl: env('TIMEEDIT_BASE_URL') || 'https://api.timeedit.net/v1',
  orgId: env('TIMEEDIT_ORG_ID') ?? '',
  region: env('TIMEEDIT_REGION') || 'EU_EES',
  apiKey: env('TIMEEDIT_API_KEY') ?? '',
} as TimeEditConfig;
if (!cfg.orgId || !cfg.apiKey) throw new Error('Set TIMEEDIT_API_KEY and TIMEEDIT_ORG_ID');

const token = await authenticate(cfg);
const roomTypeId = env('TIMEEDIT_ROOM_TYPE_ID');

if (!roomTypeId) {
  const types = await findAll(cfg, token, '/types/find', {});
  console.table(types.map((t) => ({ id: t.id, extId: t.extId, name: t.name, locationType: t.locationType })));
  console.log('Set TIMEEDIT_ROOM_TYPE_ID to the room type id above and run again.');
} else {
  const fields = await findAll(cfg, token, '/fields/find', { typeId: Number(roomTypeId) });
  console.table(fields.map((f) => ({ id: f.id, extId: f.extId, name: f.name, fieldType: f.fieldType })));
  const [sample] = await findAll(cfg, token, '/objects/find', { typeId: Number(roomTypeId), limit: 1 });
  console.log('Sample room:', JSON.stringify(sample?.fields, null, 2));
}
