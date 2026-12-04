import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleReviews } from '../server/apiHandlers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleReviews(req, res);
}
