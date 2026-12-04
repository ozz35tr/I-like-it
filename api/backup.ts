import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleBackup } from '../server/apiHandlers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleBackup(req, res);
}
