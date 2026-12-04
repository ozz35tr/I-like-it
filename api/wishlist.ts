import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleWishlist } from '../server/apiHandlers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleWishlist(req, res);
}
