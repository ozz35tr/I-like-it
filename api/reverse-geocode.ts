import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleReverseGeocode } from '../server/externalResolvers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleReverseGeocode(req, res);
}
