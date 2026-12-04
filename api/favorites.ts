import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleFavorites } from '../server/apiHandlers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleFavorites(req, res);
}
