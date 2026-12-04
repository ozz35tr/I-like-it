import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleReviewLikes } from '../server/apiHandlers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleReviewLikes(req, res);
}
