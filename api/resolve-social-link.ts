import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleResolveSocialLink } from '../server/externalResolvers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleResolveSocialLink(req, res);
}
