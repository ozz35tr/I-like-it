import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils.js';
import { handleResolveMapsLink } from '../server/externalResolvers.js';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleResolveMapsLink(req, res);
}
