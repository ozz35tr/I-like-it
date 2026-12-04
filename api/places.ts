import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handlePlaces } from '../server/apiHandlers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handlePlaces(req, res);
}
