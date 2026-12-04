import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleResolveMapsLink } from '../server/externalResolvers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleResolveMapsLink(req, res);
}
