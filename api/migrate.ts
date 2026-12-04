import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleMigrate } from '../server/apiHandlers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleMigrate(req, res);
}
